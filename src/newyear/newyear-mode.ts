import { NewYearDecorDOM } from './decor-dom';
import { I18N } from './i18n';
import { isMobileViewport, LedgeManager } from './ledges';
import { NewYearPanelUI } from './panel';
import { NewYearPhysics, MAX_FILL_SPREAD as MAX_FILL_SPREAD_HUD } from './physics';
import type { DragTarget } from './physics';
import { NewYearRenderer } from './renderer';
import type {
  AutoSeasonRange,
  BlackHoleAttractor,
  BlackHoleEatenResult,
  NewYearOptions,
  NewYearPublicState,
  NewYearSettings,
  NewYearStatus,
  WinterSceneSnapshot,
} from './types';

/** Legacy storage keys cleaned up once on startup so reloads always start from a clean slate */
const LEGACY_STORAGE_KEYS = [
  'fc_newyear_state_v5',
  'fc_newyear_state_v4',
  'fc_newyear_state_v3',
  'fc_newyear_user_enabled',
  '__ny_probe',
];

/** Frame delta clamp & fallback resilience constants */
const MAX_FRAME_DT = 0.05;
const FALLBACK_ERROR_THRESHOLD = 3;
const DEBUG_HUD_UPDATE_MS = 250;

function clearLegacyWinterStorage() {
  try {
    const ls = window.localStorage;
    if (ls) {
      for (const key of LEGACY_STORAGE_KEYS) ls.removeItem(key);
    }
  } catch {}
  try {
    const ss = window.sessionStorage;
    if (ss) {
      for (const key of LEGACY_STORAGE_KEYS) ss.removeItem(key);
    }
  } catch {}
}

function isDevEnvironment(): boolean {
  try {
    return Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  } catch {
    return false;
  }
}

function isDebugQueryEnabled(): boolean {
  if (!isDevEnvironment()) return false;
  try {
    const search = window.location.search || '';
    const hash = window.location.hash || '';
    return /(?:^|[?&])debug=1(?:&|$)/.test(search) || /(?:[?&])debug=1(?:&|$)/.test(hash);
  } catch {
    return false;
  }
}

/** `?debug=1&speed=10` accelerates the snow simulation (clamped to 1..30); always 1 without debug */
function getDebugSpeedMultiplier(): number {
  if (!isDebugQueryEnabled()) return 1;
  try {
    const src = `${window.location.search || ''}&${window.location.hash || ''}`;
    const m = /(?:^|[?&#])speed=([0-9.]+)/.exec(src);
    if (!m) return 1;
    const v = parseFloat(m[1]);
    if (!Number.isFinite(v)) return 1;
    return Math.max(1, Math.min(30, v));
  } catch {
    return 1;
  }
}

const DEFAULT_SETTINGS: NewYearSettings = {
  preset: 'snowfall',
  density: 70,
  accumulation: true,
  snowOnFixed: true,
  snowOnBottom: true,
  garlands: true,
  windStrength: 50,
  flakeSize: 100,
  maxDriftScale: 160,
  powerSave: 'auto',
  excludedSelectors: '',
};

function isDateInSeasonRange(range: AutoSeasonRange): boolean {
  const now = new Date();
  const mm = now.getMonth() + 1;
  const dd = now.getDate();
  const cur = mm * 100 + dd;
  const [fM, fD] = range.from.split('-').map(Number);
  const [tM, tD] = range.to.split('-').map(Number);
  const fromVal = fM * 100 + fD;
  const toVal = tM * 100 + tD;
  if (!Number.isFinite(fromVal) || !Number.isFinite(toVal)) return false;
  if (fromVal <= toVal) return cur >= fromVal && cur <= toVal;
  return cur >= fromVal || cur <= toVal;
}

class NewYearModeController {
  private initialized = false;
  private enabled = false;
  private paused = false;
  private hiddenPaused = false;
  private options: NewYearOptions = {};
  private settings: NewYearSettings = { ...DEFAULT_SETTINGS };
  private currentRouteKey = 'home';
  private pageShowBoundAttached = false;

  private decor: NewYearDecorDOM | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private ledges: LedgeManager | null = null;
  private physics: NewYearPhysics | null = null;
  private renderer: NewYearRenderer | null = null;
  private panel: NewYearPanelUI | null = null;
  private coarseMql: MediaQueryList | null = null;

  private rafId = 0;
  private resizeRafId = 0;
  private subViewRaf = 0;
  private subViewTimers: number[] = [];
  private lastFrameMs = 0;
  private fpsAvg = 60;

  private stableViewportW = 0;
  private stableViewportH = 0;
  private lastCanvasDpr = 0;

  private fallbackSimpleMode = false;
  private consecutiveErrors = 0;
  private lastError: string | null = null;
  private debugEl: HTMLDivElement | null = null;
  private lastDebugUpdateMs = 0;
  private usingTouchFallback = false;

  private drag: DragTarget | null = null;
  private dragTouchLockAttached = false;
  private prevPointerClientX = -1000;
  private prevPointerClientY = -1000;
  private prevPointerMs = 0;
  private listeners = new Set<(state: NewYearPublicState) => void>();

  private onResizeBound = () => this.scheduleViewportSync(false);
  private onOrientationBound = () => this.scheduleViewportSync(true);
  private onMediaChangeBound = () => this.scheduleViewportSync(true);

  private onTransitionBound = (e: Event) => {
    // Hover/press micro-transitions (transform, shadow, colors) never change layout: ignore them
    // so buttons don't trigger delayed rescans or false layout deltas.
    if (typeof TransitionEvent !== 'undefined' && e instanceof TransitionEvent) {
      const tEl = e.target as HTMLElement | null;
      if (
        !tEl?.classList?.contains('reveal-block') &&
        [
          'transform',
          'box-shadow',
          'background-color',
          'background',
          'background-image',
          'color',
          'border-color',
          'filter',
          'opacity',
        ].includes(e.propertyName)
      ) {
        return;
      }
    }
    const target = e.target instanceof Element ? e.target : null;
    if (
      target?.closest('[data-newyear-ui]') ||
      target?.closest('.ny-viewport-layer') ||
      target?.closest('.ny-doc-decor-layer') ||
      target?.closest('.ny-panel')
    ) {
      return;
    }
    this.ledges?.requestScan();
  };

  private onDragTouchMoveBound = (e: TouchEvent) => {
    if (this.drag && this.drag.kind !== 'pending-drift') {
      e.preventDefault();
    }
  };
  private attachDragTouchLock() {
    if (this.dragTouchLockAttached || typeof window === 'undefined') return;
    this.dragTouchLockAttached = true;
    window.addEventListener('touchmove', this.onDragTouchMoveBound, { passive: false });
  }
  private detachDragTouchLock() {
    if (!this.dragTouchLockAttached || typeof window === 'undefined') return;
    this.dragTouchLockAttached = false;
    window.removeEventListener('touchmove', this.onDragTouchMoveBound);
  }
  private cancelActiveDrag() {
    this.detachDragTouchLock();
    if (!this.drag) return;
    if (this.physics) {
      if (this.drag.kind === 'snowball') {
        const b = this.physics.snowballs.find((x) => x.id === this.drag?.id);
        if (b) b.dragging = false;
      } else if (this.drag.kind === 'snowman') {
        const sm = this.physics.snowmen.find((x) => x.id === this.drag?.id);
        if (sm) sm.dragging = false;
      } else if (this.drag.kind === 'tree') {
        const tr = this.physics.trees.find((x) => x.id === this.drag?.id);
        if (tr) tr.dragging = false;
      }
    }
    this.drag = null;
  }

  private onWindowBlurBound = () => this.cancelActiveDrag();
  private onVisibilityBound = () => {
    this.hiddenPaused = document.hidden;
    this.lastFrameMs = performance.now();
    if (document.hidden) {
      this.cancelActiveDrag();
    }
  };
  private onPageShowBound = (e: PageTransitionEvent) => {
    // Browser bfcache restore (Back/Forward in Safari/Firefox/Chrome): fully reset scene cleanly
    if (e.persisted) {
      this.initScene();
    }
  };
  private onPointerDownCaptureBound = (e: PointerEvent) => this.handlePointerDownCapture(e);
  private onPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private onPointerUpBound = (e: PointerEvent) => this.handlePointerUp(e);
  private onPointerLeaveBound = () => {
    this.prevPointerClientX = -1000;
    this.prevPointerClientY = -1000;
  };
  private onTouchStartFallbackBound = (e: TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    this.handlePointerDownCapture({
      clientX: t.clientX,
      clientY: t.clientY,
      pointerType: 'touch',
      target: e.target,
      preventDefault: () => e.preventDefault(),
      stopPropagation: () => e.stopPropagation(),
    } as unknown as PointerEvent);
  };
  private onTouchMoveFallbackBound = (e: TouchEvent) => {
    if (this.drag && this.drag.kind !== 'pending-drift') {
      e.preventDefault();
    }
    const t = e.touches[0];
    if (!t) return;
    this.handlePointerMove({
      clientX: t.clientX,
      clientY: t.clientY,
      pointerType: 'touch',
    } as unknown as PointerEvent);
  };
  private onTouchEndFallbackBound = () => this.handlePointerUp();

  init(options: NewYearOptions = {}) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    try {
      this.options = options;

      if (this.initialized) {
        this.rescan();
        return;
      }
      this.initialized = true;

      if (!this.pageShowBoundAttached) {
        this.pageShowBoundAttached = true;
        window.addEventListener('pageshow', this.onPageShowBound);
      }

      this.initScene();
    } catch (err) {
      this.recordError('init', err);
      this.updateDebugHud(true);
    }
  }

  /**
   * Single clean scene initializer: clears any legacy persisted storage and in-memory snapshots,
   * resets all state strictly to code defaults, and starts fresh (also called on bfcache restore).
   */
  initScene() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    try {
      clearLegacyWinterStorage();
      LedgeManager.clearAllSnapshots();

      if (this.enabled) {
        this.disable(false);
      }

      this.settings = { ...DEFAULT_SETTINGS };
      this.paused = false;
      this.activeBlackHoles = [];
      this.pendingExternalEaten = [];
      this.drag = null;

      if (isDebugQueryEnabled()) {
        this.mountDebugHud();
      }

      let shouldEnable =
        this.options.defaultEnabled !== undefined ? Boolean(this.options.defaultEnabled) : true;
      if (this.options.auto && isDateInSeasonRange(this.options.auto)) {
        shouldEnable = true;
      }

      if (shouldEnable) {
        this.enable(true);
      } else {
        this.emitState();
        this.updateDebugHud(true);
      }
    } catch (err) {
      this.recordError('initScene', err);
      this.updateDebugHud(true);
    }
  }

  enable(fromInit = false) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    try {
      if (this.enabled) {
        if (!fromInit) {
          this.paused = false;
          this.emitState();
        }
        return;
      }

      this.enabled = true;
      this.fallbackSimpleMode = false;
      this.consecutiveErrors = 0;
      if (!fromInit) {
        this.paused = false;
      }
      this.hiddenPaused = Boolean(document.hidden);

      if (isDebugQueryEnabled()) {
        this.mountDebugHud();
      }

      const decor = new NewYearDecorDOM();
      decor.mount();
      this.decor = decor;
      this.ctx = decor.canvas.getContext('2d');
      if (!this.ctx) {
        this.recordError('enable', new Error('Canvas 2D context is unavailable'));
        this.enabled = false;
        decor.unmount();
        this.decor = null;
        this.emitState();
        this.updateDebugHud(true);
        return;
      }

      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      this.ledges = new LedgeManager(
        this.options,
        () => this.settings,
        (particles) => this.physics?.addShedParticles(particles)
      );
      this.physics = new NewYearPhysics(
        this.ledges,
        () => this.settings,
        () => {
          this.emitState();
        }
      );
      this.physics.reducedMotion = reducedMotion;
      this.physics.debugEnabled = isDebugQueryEnabled();
      this.renderer = new NewYearRenderer();

      this.syncViewportSize(true);
      this.decor.syncDocHeight(this.ledges.getBottomRow().docHeight);
      this.decor.syncStaticFlags(this.settings.garlands, this.paused);
      this.decor.syncPlow(
        this.physics.snowplow,
        this.physics.viewportW,
        this.physics.viewportH
      );

      const dict = I18N[this.options.lang || 'ru'] || I18N.ru;
      this.panel = new NewYearPanelUI(dict, {
        onUpdateSettings: (patch) => this.updateSettings(patch),
        onRunSnowplow: () => {
          if (this.paused) {
            this.paused = false;
            this.decor?.syncStaticFlags(this.settings.garlands, false);
          }
          this.physics?.toggleSnowplow();
          if (this.decor && this.physics) {
            this.decor.syncPlow(
              this.physics.snowplow,
              this.physics.viewportW,
              this.physics.viewportH
            );
          }
          this.emitState();
        },
        onAddTree: () => {
          this.physics?.addTree(window.scrollY || 0);
        },
        onClearSnowballs: () => {
          this.physics?.clearSnowballs();
        },
        onClearObjects: () => {
          this.physics?.clearAllObjects();
        },
        onTogglePause: () => this.togglePause(),
        onStop: () => this.disable(true),
      });

      this.ledges.setRouteKey(this.currentRouteKey);
      this.ledges.start();
      this.panel.mount(this.getPublicState());

      window.addEventListener('resize', this.onResizeBound, { passive: true });
      window.addEventListener('orientationchange', this.onOrientationBound, { passive: true });
      if (typeof window.matchMedia === 'function') {
        this.coarseMql = window.matchMedia('(pointer: coarse)');
        this.coarseMql.addEventListener?.('change', this.onMediaChangeBound);
      }
      window.addEventListener('transitionend', this.onTransitionBound, { passive: true });
      window.addEventListener('animationend', this.onTransitionBound, { passive: true });
      window.addEventListener('blur', this.onWindowBlurBound);
      document.addEventListener('visibilitychange', this.onVisibilityBound);
      if (typeof window.PointerEvent !== 'undefined') {
        this.usingTouchFallback = false;
        window.addEventListener('pointerdown', this.onPointerDownCaptureBound, { capture: true });
        window.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
        window.addEventListener('pointerup', this.onPointerUpBound, { passive: true });
        window.addEventListener('pointercancel', this.onPointerUpBound, { passive: true });
        document.addEventListener('pointerleave', this.onPointerLeaveBound, { passive: true });
      } else {
        this.usingTouchFallback = true;
        window.addEventListener('touchstart', this.onTouchStartFallbackBound, {
          capture: true,
          passive: false,
        });
        window.addEventListener('touchmove', this.onTouchMoveFallbackBound, { passive: false });
        window.addEventListener('touchend', this.onTouchEndFallbackBound, { passive: true });
        window.addEventListener('touchcancel', this.onTouchEndFallbackBound, { passive: true });
      }

      const now = performance.now();
      this.lastFrameMs = now;
      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
      this.emitState();
      this.updateDebugHud(true);
    } catch (err) {
      this.recordError('enable', err);
      this.disable(false);
      this.updateDebugHud(true);
    }
  }

  disable(_byUser = true) {
    this.debugEl?.remove();
    this.debugEl = null;
    if (!this.enabled) {
      this.updateDebugHud(true);
      return;
    }
    this.enabled = false;
    this.paused = false;
    this.cancelActiveDrag();

    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    if (this.resizeRafId) {
      cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = 0;
    }
    this.clearSubViewTimers();

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('orientationchange', this.onOrientationBound);
    this.coarseMql?.removeEventListener?.('change', this.onMediaChangeBound);
    this.coarseMql = null;
    window.removeEventListener('transitionend', this.onTransitionBound);
    window.removeEventListener('animationend', this.onTransitionBound);
    window.removeEventListener('blur', this.onWindowBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    if (!this.usingTouchFallback) {
      window.removeEventListener('pointerdown', this.onPointerDownCaptureBound, { capture: true });
      window.removeEventListener('pointermove', this.onPointerMoveBound);
      window.removeEventListener('pointerup', this.onPointerUpBound);
      window.removeEventListener('pointercancel', this.onPointerUpBound);
      document.removeEventListener('pointerleave', this.onPointerLeaveBound);
    } else {
      window.removeEventListener('touchstart', this.onTouchStartFallbackBound, { capture: true });
      window.removeEventListener('touchmove', this.onTouchMoveFallbackBound);
      window.removeEventListener('touchend', this.onTouchEndFallbackBound);
      window.removeEventListener('touchcancel', this.onTouchEndFallbackBound);
      this.usingTouchFallback = false;
    }

    this.prevPointerClientX = -1000;
    this.prevPointerClientY = -1000;
    this.prevPointerMs = 0;
    this.stableViewportW = 0;
    this.stableViewportH = 0;
    this.lastCanvasDpr = 0;

    this.renderer?.dispose();
    this.renderer = null;
    this.ledges?.stop();
    this.ledges = null;
    this.physics?.resetAll();
    this.physics = null;
    this.panel?.unmount();
    this.panel = null;
    this.decor?.unmount();
    this.decor = null;
    this.ctx = null;

    this.emitState();
    this.updateDebugHud(true);
  }

  toggle(): boolean {
    if (this.enabled) this.disable(true);
    else this.enable(false);
    return this.enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  rescan() {
    this.decor?.mount();
    this.ledges?.requestScan();
  }

  private activeBlackHoles: BlackHoleAttractor[] = [];
  private pendingExternalEaten: number[] = [];

  /**
   * Feeds active 2D/3D black hole screen positions into New Year physics so every snowflake,
   * snowdrift, snowball, snowman, Christmas tree, running snowplow, AND pixel Nyamka get sucked in!
   * Returns consumed snow/object mass since the previous call so the black hole can grow.
   */
  setBlackHoles(holes: BlackHoleAttractor[]): BlackHoleEatenResult {
    this.activeBlackHoles = holes.length > 0 ? holes.map((h) => ({ ...h })) : [];
    const extRadii =
      this.pendingExternalEaten.length > 0 ? this.pendingExternalEaten.splice(0) : [];

    if (!this.enabled || !this.physics) {
      return { snowUnits: 0, objectRadii: extRadii };
    }
    if (holes.length > 0 && this.paused) {
      this.paused = false;
      this.decor?.syncStaticFlags(this.settings.garlands, false);
      this.emitState();
    }
    const res = this.physics.setBlackHoles(holes);
    if (extRadii.length > 0) {
      res.objectRadii.push(...extRadii);
    }
    return res;
  }

  /** Read-only query of live 2D/3D black hole screen coordinates (works even if snow mode is off). */
  getActiveBlackHoles(): BlackHoleAttractor[] {
    return this.activeBlackHoles;
  }

  /** Called when an external entity (like pixel Nyamka) is swallowed by an active black hole. */
  reportExternalEaten(radius: number) {
    if (Number.isFinite(radius) && radius > 0 && this.pendingExternalEaten.length < 64) {
      this.pendingExternalEaten.push(Math.min(500, radius));
    }
  }

  setRouteKey(routeKey: string) {
    if (!routeKey) return;
    this.currentRouteKey = routeKey;
    this.ledges?.setRouteKey(routeKey);
  }

  onRouteChange(nextRouteKey?: string) {
    this.activeBlackHoles = [];
    this.pendingExternalEaten = [];
    if (nextRouteKey) {
      this.currentRouteKey = nextRouteKey;
    }
    if (!this.enabled) {
      this.ledges?.setRouteKey(this.currentRouteKey);
      return;
    }
    this.cancelActiveDrag();
    this.clearSubViewTimers();
    if (this.decor) {
      this.decor.mount(); // Ensure mounted in #ny-doc-slot if DOM updated
    }
    this.ledges?.resetForRouteChange(this.currentRouteKey);
    if (this.ledges && this.physics && this.decor) {
      const { bottomDeltaY } = this.ledges.syncBottomRowImmediate(
        this.physics.viewportW,
        this.physics.viewportH
      );
      this.physics.applyLayoutDeltas([], bottomDeltaY);
      this.decor.syncDocHeight(this.ledges.getBottomRow().docHeight);
    }
    this.physics?.clearForRouteChange();
    if (this.decor && this.physics) {
      this.decor.syncPlow(
        this.physics.snowplow,
        this.physics.viewportW,
        this.physics.viewportH
      );
    }
  }

  onSubViewSwitch() {
    this.activeBlackHoles = [];
    if (!this.enabled) return;
    this.cancelActiveDrag();
    this.physics?.setBlackHoles([]);
    this.clearSubViewTimers();
    this.ledges?.beginSilentTransition(450);

    this.subViewRaf = requestAnimationFrame(() => {
      this.subViewRaf = 0;
      if (!this.enabled) return;
      this.physics?.cleanupDisconnectedObjects();
      this.ledges?.requestScan();
    });
    this.subViewTimers.push(
      window.setTimeout(() => {
        if (!this.enabled) return;
        this.physics?.cleanupDisconnectedObjects();
        this.ledges?.requestScan();
      }, 120),
      window.setTimeout(() => {
        if (!this.enabled) return;
        this.physics?.cleanupDisconnectedObjects();
        this.ledges?.requestScan();
      }, 400)
    );
  }

  private clearSubViewTimers() {
    if (this.subViewRaf) {
      cancelAnimationFrame(this.subViewRaf);
      this.subViewRaf = 0;
    }
    for (const id of this.subViewTimers) {
      window.clearTimeout(id);
    }
    this.subViewTimers = [];
  }

  /**
   * Read-only query for NyamkaCompanion to notice nearby trees, snowmen, or fast snowballs.
   */
  getNearbyWinterObject(
    clientX: number,
    clientY: number,
    maxDistPx = 165
  ): {
    kind: 'tree' | 'snowman' | 'snowball';
    screenX: number;
    screenY: number;
    vx: number;
    vy: number;
  } | null {
    if (!this.enabled || !this.physics) return null;
    const scrollX = window.scrollX || 0;
    const scrollY = window.scrollY || 0;

    // 1. Check fast-moving snowballs first (so Nyamka can playfully hop/react!)
    for (const b of this.physics.snowballs) {
      if (b.dragging) continue;
      const sx = b.x - scrollX;
      const sy = b.y - scrollY;
      const speed = Math.hypot(b.vx, b.vy);
      if (speed > 95 && Math.hypot(sx - clientX, sy - clientY) < 58) {
        return { kind: 'snowball', screenX: sx, screenY: sy, vx: b.vx, vy: b.vy };
      }
    }

    // 2. Check placed snowmen & Christmas trees on roughly the same horizontal level
    let best: {
      kind: 'tree' | 'snowman';
      screenX: number;
      screenY: number;
      vx: number;
      vy: number;
      dist: number;
    } | null = null;

    for (const sm of this.physics.snowmen) {
      if (sm.dragging) continue;
      const sx = sm.x - scrollX;
      const sy = sm.y - scrollY;
      const dy = Math.abs(sy - clientY);
      const dist = Math.hypot(sx - clientX, sy - clientY);
      if (dy < 36 && dist < maxDistPx && (!best || dist < best.dist)) {
        best = { kind: 'snowman', screenX: sx, screenY: sy, vx: sm.vx, vy: sm.vy, dist };
      }
    }

    for (const tr of this.physics.trees) {
      if (tr.dragging) continue;
      const sx = tr.x - scrollX;
      const sy = tr.y - scrollY;
      const dy = Math.abs(sy - clientY);
      const dist = Math.hypot(sx - clientX, sy - clientY);
      if (dy < 36 && dist < maxDistPx && (!best || dist < best.dist)) {
        best = { kind: 'tree', screenX: sx, screenY: sy, vx: tr.vx, vy: tr.vy, dist };
      }
    }

    return best
      ? {
          kind: best.kind,
          screenX: best.screenX,
          screenY: best.screenY,
          vx: best.vx,
          vy: best.vy,
        }
      : null;
  }

  getWinterSceneSnapshot(): WinterSceneSnapshot | null {
    if (!this.enabled || !this.physics) return null;
    return this.physics.getWinterSceneSnapshot(this.enabled, this.paused);
  }

  driveSnowball(ballId: number, targetVx: number, active: boolean): boolean {
    if (!this.enabled || this.paused || !this.physics) return false;
    return this.physics.driveSnowball(ballId, targetVx, active);
  }

  kickSnowball(ballId: number, impulseVx: number, impulseVy = 0): boolean {
    if (!this.enabled || this.paused || !this.physics) return false;
    return this.physics.kickSnowball(ballId, impulseVx, impulseVy);
  }

  spawnMiniSnowball(
    docX: number,
    docY: number,
    vx: number,
    vy: number,
    radius = 9.5,
    fromPet = true
  ): number | null {
    if (!this.enabled || this.paused || !this.physics) return null;
    return this.physics.spawnMiniSnowball(docX, docY, vx, vy, radius, fromPet);
  }

  spawnPetSnowman(docX: number, docY: number): number | null {
    if (!this.enabled || this.paused || !this.physics) return null;
    return this.physics.spawnPetSnowman(docX, docY);
  }

  nudgeSnowman(snowmanId: number, dir: 1 | -1, kind: 'pat' | 'sweat'): boolean {
    if (!this.enabled || this.paused || !this.physics) return false;
    return this.physics.nudgeSnowman(snowmanId, dir, kind);
  }

  shakeTree(treeId: number, dir: 1 | -1, strength = 1): boolean {
    if (!this.enabled || this.paused || !this.physics) return false;
    return this.physics.shakeTree(treeId, dir, strength);
  }

  spawnSnowBurst(docX: number, docY: number, count = 7, spreadVx = 130) {
    if (!this.enabled || this.paused || !this.physics) return;
    this.physics.spawnSnowBurst(docX, docY, count, spreadVx);
  }

  openSettings() {
    if (!this.enabled) this.enable(false);
    this.panel?.openPanel();
  }

  togglePause() {
    if (!this.enabled) return;
    this.cancelActiveDrag();
    this.paused = !this.paused;
    this.lastFrameMs = performance.now();
    this.decor?.syncStaticFlags(this.settings.garlands, this.paused);
    this.emitState();
  }

  updateSettings(patch: Partial<NewYearSettings>) {
    const sanitized: Partial<NewYearSettings> = { ...patch };
    if (sanitized.preset !== undefined && !['gentle', 'snowfall', 'blizzard'].includes(sanitized.preset)) {
      delete sanitized.preset;
    }
    if (sanitized.density !== undefined) {
      sanitized.density = Number.isFinite(sanitized.density)
        ? Math.max(10, Math.min(100, sanitized.density))
        : this.settings.density;
    }
    if (sanitized.maxDriftScale !== undefined) {
      sanitized.maxDriftScale = Number.isFinite(sanitized.maxDriftScale)
        ? Math.max(25, Math.min(300, sanitized.maxDriftScale))
        : this.settings.maxDriftScale;
    }
    if (sanitized.windStrength !== undefined) {
      sanitized.windStrength = Number.isFinite(sanitized.windStrength)
        ? Math.max(0, Math.min(100, sanitized.windStrength))
        : this.settings.windStrength;
    }
    if (sanitized.flakeSize !== undefined) {
      sanitized.flakeSize = Number.isFinite(sanitized.flakeSize)
        ? Math.max(25, Math.min(250, sanitized.flakeSize))
        : this.settings.flakeSize;
    }
    if (sanitized.powerSave !== undefined && !['auto', 'on', 'off'].includes(sanitized.powerSave)) {
      delete sanitized.powerSave;
    }
    if (sanitized.excludedSelectors !== undefined && typeof sanitized.excludedSelectors !== 'string') {
      sanitized.excludedSelectors = '';
    }
    this.settings = { ...this.settings, ...sanitized };
    if (
      sanitized.snowOnFixed !== undefined ||
      sanitized.maxDriftScale !== undefined ||
      sanitized.excludedSelectors !== undefined
    ) {
      this.ledges?.requestScan();
    }
    if (sanitized.maxDriftScale !== undefined && this.physics) {
      this.physics.ensureBottomProfile();
      this.physics.bottomDirty = true;
    }
    if (sanitized.garlands !== undefined) {
      this.decor?.syncStaticFlags(this.settings.garlands, this.paused);
    }
    this.emitState();
  }

  getPublicState(): NewYearPublicState {
    const status: NewYearStatus = !this.enabled
      ? 'stopped'
      : this.paused
        ? 'paused'
        : 'running';
    return {
      enabled: this.enabled,
      paused: this.paused,
      status,
      settings: { ...this.settings },
      snowplowActive: Boolean(this.physics?.snowplow.active),
      treeCount: this.physics?.trees.length || 0,
      snowmanCount: this.physics?.snowmen.length || 0,
      snowballCount: this.physics?.snowballs.length || 0,
    };
  }

  subscribe(fn: (state: NewYearPublicState) => void): () => void {
    this.listeners.add(fn);
    fn(this.getPublicState());
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emitState() {
    const st = this.getPublicState();
    this.panel?.sync(st);
    for (const fn of this.listeners) fn(st);
  }

  private scheduleViewportSync(forceOrientation: boolean) {
    if (this.resizeRafId) return;
    this.resizeRafId = requestAnimationFrame(() => {
      this.resizeRafId = 0;
      this.syncViewportSize(forceOrientation);
    });
  }

  private syncViewportSize(forceFull: boolean) {
    if (!this.decor || !this.ctx || !this.physics || !this.ledges) return;

    const rawW = Math.max(1, Math.round(window.innerWidth));
    const rawH = Math.max(1, Math.round(window.innerHeight));
    const rawDpr = Number(window.devicePixelRatio);
    const dpr = Number.isFinite(rawDpr) && rawDpr > 0 ? Math.min(Math.max(1, rawDpr), 2) : 1;
    const mobile = isMobileViewport(rawW);

    const widthChanged = Math.abs(rawW - this.stableViewportW) > 2;
    const dprChanged = dpr !== this.lastCanvasDpr;

    if (!forceFull && !widthChanged && !dprChanged && this.stableViewportH > 0) {
      if (mobile && Math.abs(rawH - this.stableViewportH) < 180) {
        if (rawH > this.stableViewportH) {
          this.stableViewportH = rawH;
          const pxW = Math.max(1, Math.min(8192, Math.round(this.stableViewportW * dpr)));
          const pxH = Math.max(1, Math.min(8192, Math.round(this.stableViewportH * dpr)));
          this.decor.canvas.width = pxW;
          this.decor.canvas.height = pxH;
          this.ctx.setTransform(pxW / this.stableViewportW, 0, 0, pxH / this.stableViewportH, 0, 0);
          this.physics.resize(this.stableViewportW, this.stableViewportH, false);
          this.panel?.clampOpenPanelToViewport();
        }
        return;
      }
      if (rawH === this.stableViewportH) {
        this.panel?.clampOpenPanelToViewport();
        return;
      }
    }

    this.stableViewportW = rawW;
    this.stableViewportH = rawH;
    this.lastCanvasDpr = dpr;

    const canvas = this.decor.canvas;
    const pxW = Math.max(1, Math.min(8192, Math.round(rawW * dpr)));
    const pxH = Math.max(1, Math.min(8192, Math.round(rawH * dpr)));
    canvas.width = pxW;
    canvas.height = pxH;
    this.ctx.setTransform(pxW / rawW, 0, 0, pxH / rawH, 0, 0);

    this.physics.resize(rawW, rawH, true);
    this.decor.syncDocHeight(this.ledges.getBottomRow().docHeight);
    this.decor.syncPlow(this.physics.snowplow, rawW, rawH);
    this.panel?.clampOpenPanelToViewport();
    this.ledges.requestScan();
  }

  private handlePointerDownCapture(e: PointerEvent) {
    if (!this.enabled || this.paused || !this.physics) return;
    if (this.drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const targetEl = e.target instanceof Element ? e.target : null;
    if (targetEl?.closest('[data-newyear-ui]') || targetEl?.closest('.lightbox-backdrop')) {
      return;
    }

    const docX = e.clientX + (window.scrollX || 0);
    const docY = e.clientY + (window.scrollY || 0);
    const hit = this.physics.hitTestInteractive(docX, docY, e.clientX, e.clientY);
    if (!hit) return;

    if (e.pointerType === 'touch' && hit.kind === 'pending-drift') {
      return;
    }

    hit.pointerId = e.pointerId;
    this.drag = hit;

    if (hit.kind !== 'pending-drift') {
      e.preventDefault();
      e.stopPropagation();
      this.attachDragTouchLock();

      if (hit.kind === 'snowball') {
        const b = this.physics.snowballs.find((x) => x.id === hit.id);
        if (b) {
          b.dragging = true;
          b.host = null;
          b.fallStartY = null;
          b.vx = 0;
          b.vy = 0;
          b.lastRollX = b.x;
        }
      } else if (hit.kind === 'snowman') {
        const sm = this.physics.snowmen.find((x) => x.id === hit.id);
        if (sm) {
          sm.dragging = true;
          sm.host = null;
          sm.fallStartY = null;
          sm.vx = 0;
          sm.vy = 0;
        }
      } else if (hit.kind === 'tree') {
        const tr = this.physics.trees.find((x) => x.id === hit.id);
        if (tr) {
          tr.dragging = true;
          tr.host = null;
          tr.vy = 0;
        }
      }
    }
  }

  private handlePointerMove(e: PointerEvent) {
    if (!this.enabled || this.paused || !this.physics) return;
    const now = performance.now();
    const scrollX = window.scrollX || 0;
    const scrollY = window.scrollY || 0;
    const hasPrev = this.prevPointerClientX > -500 && now - this.prevPointerMs < 180;
    const vx = hasPrev ? e.clientX - this.prevPointerClientX : 0;
    const vy = hasPrev ? e.clientY - this.prevPointerClientY : 0;

    if (e.pointerType !== 'touch' && !this.drag && hasPrev) {
      this.decor?.brushGarlandAt(e.clientX, e.clientY, vx);
      this.physics.interactSnowWithCursor(
        this.prevPointerClientX,
        this.prevPointerClientY,
        e.clientX,
        e.clientY,
        scrollX,
        scrollY,
        vx,
        vy
      );
    }

    this.prevPointerClientX = e.clientX;
    this.prevPointerClientY = e.clientY;
    this.prevPointerMs = now;

    if (!this.drag) return;
    if (
      this.drag.pointerId !== undefined &&
      e.pointerId !== undefined &&
      e.pointerId !== this.drag.pointerId
    ) {
      return;
    }
    if (e.pointerType === 'mouse' && typeof e.buttons === 'number' && e.buttons === 0) {
      this.handlePointerUp(e);
      return;
    }

    const docX = e.clientX + scrollX;
    const docY = e.clientY + scrollY;
    const dx = docX - this.drag.lastX;
    const dy = docY - this.drag.lastY;
    this.drag.vx = this.drag.vx * 0.45 + dx * 28;
    this.drag.vy = this.drag.vy * 0.45 + dy * 28;
    this.drag.lastX = docX;
    this.drag.lastY = docY;

    if (this.drag.kind === 'pending-drift') {
      const moved = Math.hypot(docX - this.drag.startX, docY - this.drag.startY);
      if (moved < 7) return;
      const ball = this.physics.spawnSnowballFromDrag(this.drag);
      if (!ball) {
        this.drag = null;
        return;
      }
      this.attachDragTouchLock();
      this.drag = {
        kind: 'snowball',
        id: ball.id,
        pointerId: this.drag.pointerId,
        startX: this.drag.startX,
        startY: this.drag.startY,
        lastX: docX,
        lastY: docY,
        vx: this.drag.vx,
        vy: this.drag.vy,
      };
      return;
    }

    const docW = this.physics.docWidth || window.innerWidth;
    const bottomDocY = this.ledges?.getBottomRow().docTop ?? scrollY + window.innerHeight;

    if (this.drag.kind === 'snowball') {
      const b = this.physics.snowballs.find((x) => x.id === this.drag?.id);
      if (b) {
        const prevBx = b.x;
        const prevBy = b.y;
        const minX = b.radius;
        const maxX = Math.max(minX, docW - b.radius);
        const minY = scrollY + b.radius;
        const maxY = Math.max(minY, bottomDocY - b.radius);
        b.x = Math.max(minX, Math.min(maxX, docX));
        b.y = Math.max(minY, Math.min(maxY, docY));
        // Keep release throw velocity aligned with clamped motion so wall presses don't slingshot
        if (b.x === prevBx) this.drag.vx *= 0.25;
        if (b.y === prevBy) this.drag.vy *= 0.25;
      }
    } else if (this.drag.kind === 'snowman') {
      const sm = this.physics.snowmen.find((x) => x.id === this.drag?.id);
      if (sm) {
        const prevSmX = sm.x;
        const prevSmY = sm.y;
        const halfW = Math.max(16, Math.max(...sm.tiers));
        const topR = sm.tiers[sm.tiers.length - 1] || 12;
        const bodyHeight = sm.y - this.physics.getSnowmanTopY(sm) + topR * 0.9;
        const minX = halfW;
        const maxX = Math.max(minX, docW - halfW);
        const minY = scrollY + bodyHeight;
        const maxY = Math.max(minY, bottomDocY);
        sm.x = Math.max(minX, Math.min(maxX, docX));
        sm.y = Math.max(minY, Math.min(maxY, docY + sm.tiers[0]));
        if (sm.x === prevSmX) this.drag.vx *= 0.25;
        if (sm.y === prevSmY) this.drag.vy *= 0.25;
      }
    } else if (this.drag.kind === 'tree') {
      const tr = this.physics.trees.find((x) => x.id === this.drag?.id);
      if (tr) {
        const halfW = Math.max(16, tr.width * 0.55);
        const minX = halfW;
        const maxX = Math.max(minX, docW - halfW);
        const minY = scrollY + tr.height;
        const maxY = Math.max(minY, bottomDocY);
        tr.x = Math.max(minX, Math.min(maxX, docX));
        tr.y = Math.max(minY, Math.min(maxY, docY + tr.height * 0.35));
      }
    }
  }

  private handlePointerUp(e?: PointerEvent) {
    if (
      this.drag?.pointerId !== undefined &&
      e?.pointerId !== undefined &&
      e.pointerId !== this.drag.pointerId
    ) {
      return;
    }
    this.detachDragTouchLock();
    if (!this.drag || !this.physics) {
      this.drag = null;
      return;
    }

    const movedDist = Math.hypot(
      this.drag.lastX - this.drag.startX,
      this.drag.lastY - this.drag.startY
    );

    if (this.drag.kind === 'snowball') {
      const idx = this.physics.snowballs.findIndex((x) => x.id === this.drag?.id);
      if (idx >= 0) {
        const b = this.physics.snowballs[idx];
        b.dragging = false;
        b.fallStartY = null;
        if (movedDist < 7) {
          this.physics.tapInteractiveObject('snowball', b.id, this.drag.startX);
        } else {
          b.vx = Math.max(-720, Math.min(720, this.drag.vx));
          b.vy = Math.max(-720, Math.min(720, this.drag.vy));
          this.physics.tryMergeSnowball(idx);
        }
      }
    } else if (this.drag.kind === 'snowman') {
      const sm = this.physics.snowmen.find((x) => x.id === this.drag?.id);
      if (sm) {
        sm.dragging = false;
        sm.fallStartY = null;
        const throwSpeed = Math.hypot(this.drag.vx, this.drag.vy);
        if (movedDist >= 7 && throwSpeed >= 120) {
          sm.vx = Math.max(-560, Math.min(560, this.drag.vx * 0.8));
          sm.vy = Math.max(-560, Math.min(560, this.drag.vy * 0.8));
        } else {
          sm.vx = 0;
          sm.vy = 0;
        }
      }
    } else if (this.drag.kind === 'tree') {
      const tr = this.physics.trees.find((x) => x.id === this.drag?.id);
      if (tr) {
        tr.dragging = false;
        tr.vy = 0;
        if (movedDist < 7) {
          this.physics.tapInteractiveObject('tree', tr.id, this.drag.startX);
        }
      }
    }

    this.drag = null;
  }

  private recordError(stage: string, err: unknown) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    this.lastError = `[${stage}] ${msg}`;
    try {
      console.error(`[NewYearMode] ${stage} failed:`, err);
    } catch {}
  }

  private mountDebugHud() {
    if (this.debugEl || typeof document === 'undefined' || !document.body) return;
    const el = document.createElement('div');
    el.className = 'ny-debug-hud';
    el.setAttribute('data-newyear-ui', 'true');
    el.setAttribute('data-snow', 'off');
    document.body.appendChild(el);
    this.debugEl = el;
  }

  private updateDebugHud(force = false) {
    if (!this.debugEl) return;
    const now = performance.now();
    if (!force && now - this.lastDebugUpdateMs < DEBUG_HUD_UPDATE_MS) return;
    this.lastDebugUpdateMs = now;

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';
    const hasRoundRect =
      typeof CanvasRenderingContext2D !== 'undefined' &&
      typeof (CanvasRenderingContext2D.prototype as unknown as { roundRect?: unknown }).roundRect ===
        'function';
    const hasResizeObs = typeof ResizeObserver !== 'undefined';
    const hasPointer = typeof window.PointerEvent !== 'undefined';
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const cw = this.decor?.canvas.width || 0;
    const ch = this.decor?.canvas.height || 0;
    const dpr = this.lastCanvasDpr || window.devicePixelRatio || 1;
    const modeLabel = !this.enabled
      ? 'disabled'
      : this.paused
        ? 'paused'
        : this.fallbackSimpleMode
          ? 'fallback-2d'
          : 'normal';
    const flakes = this.physics?.flakes.length || 0;
    const ledgesCount = this.ledges?.getActiveLedges().length || 0;
    const bottomSnowCols = this.physics
      ? this.physics.bottomCols.reduce((acc, h) => acc + (h > 0.5 ? 1 : 0), 0)
      : 0;
    const totalBalls = this.physics?.snowballs.length || 0;
    const petBalls = this.physics
      ? this.physics.snowballs.filter((b) => b.fromPet && !b.pushedOff).length
      : 0;

    const rollDbg = this.physics?.lastRollDebug;
    const rollLine = rollDbg
      ? `Roll: r=${rollDbg.r.toFixed(1)} w=${rollDbg.wanted.toFixed(1)} room=${rollDbg.room.toFixed(0)} av=${rollDbg.available.toFixed(0)} taken=${rollDbg.taken.toFixed(1)} drift=${rollDbg.driftBefore.toFixed(0)}->${rollDbg.driftAfter.toFixed(0)} fp=${rollDbg.halfWidth.toFixed(1)}`
      : `Roll: idle`;

    const ph = this.physics;
    const balanceLine = ph
      ? `Balance: mean=${(ph.meanFill * 100).toFixed(1)}% spread=${(ph.fillSpread * 100).toFixed(1)}% (min=${(ph.minFill * 100).toFixed(0)}%..max=${(ph.maxFill * 100).toFixed(0)}%, limit=${(MAX_FILL_SPREAD_HUD * 100).toFixed(0)}%) reach=${ph.reachableLedgeCount}`
      : `Balance: n/a`;
    const ledgeRows = (this.ledges?.getActiveLedges() || []).map((l) => {
      const st = l.stored;
      const label = (l.routeLedgeKey || l.el.className || 'ledge').slice(0, 30);
      return `${label}: fill=${st.fill.toFixed(2)} lim=${st.unitCapacity.toFixed(1)}px w=${st.catchWeight.toFixed(2)} mult=${st.catchMultiplier.toFixed(2)} caught=${st.caughtFlakes}${st.reachable ? '' : ' [unreach]'}`;
    });

    this.debugEl.textContent = [
      `FluffyCore Snow Debug (?debug=1)`,
      `Mode: ${modeLabel} | FPS: ${this.fpsAvg.toFixed(0)} | Speed: ${getDebugSpeedMultiplier()}x | SimT: ${(ph?.elapsed || 0).toFixed(1)}s | ResetOnReload: on`,
      `Canvas: ${cw}x${ch} (vw=${this.stableViewportW}x${this.stableViewportH} @${dpr.toFixed(2)}x)`,
      `Entities: flakes=${flakes} ledges=${ledgesCount} floorSnow=${bottomSnowCols} balls=${totalBalls} (Nyamka=${petBalls}/4)`,
      balanceLine,
      ...ledgeRows,
      rollLine,
      `APIs: 2D=${Boolean(this.ctx)} roundRect=${hasRoundRect} RO=${hasResizeObs} Ptr=${hasPointer} redMot=${reducedMotion}`,
      `UA: ${ua.slice(0, 96)}`,
      `LastErr: ${this.lastError || 'none'}`,
    ].join('\n');
  }

  private loop(nowMs: number) {
    if (!this.enabled) return;
    this.rafId = requestAnimationFrame((ts) => this.loop(ts));

    if (!this.ctx || !this.physics || !this.ledges || !this.renderer || !this.decor) return;
    if (this.hiddenPaused) return;

    try {
      const safeNow = Number.isFinite(nowMs) ? nowMs : performance.now();
      const rawDeltaSec = (safeNow - this.lastFrameMs) / 1000;
      this.lastFrameMs = safeNow;

      // Guard against 0, negative, NaN, or extreme tab-switch / high-Hz dt spikes
      const rawDt =
        Number.isFinite(rawDeltaSec) && rawDeltaSec > 0.0005 && rawDeltaSec < 1.0
          ? rawDeltaSec
          : 1 / 60;

      if (this.decor.canvas.width === 0 || this.decor.canvas.height === 0) {
        this.syncViewportSize(true);
      }

      const instantFps = Math.min(240, 1 / Math.max(0.004, rawDt));
      this.fpsAvg = this.fpsAvg * 0.92 + instantFps * 0.08;
      if (this.settings.powerSave === 'auto') {
        if (this.fpsAvg < 30) this.physics.perfScale = Math.max(0.5, this.physics.perfScale - 0.02);
        else if (this.fpsAvg > 45)
          this.physics.perfScale = Math.min(1, this.physics.perfScale + 0.02);
      } else {
        this.physics.perfScale = 1;
      }

      const scrollY = window.scrollY || 0;

      if (!this.paused) {
        const scanRes = this.ledges.update(safeNow, this.physics.viewportW, this.physics.viewportH);
        if (scanRes.ledgeDeltas.length > 0 || Math.abs(scanRes.bottomDeltaY) > 0.5) {
          this.physics.applyLayoutDeltas(scanRes.ledgeDeltas, scanRes.bottomDeltaY);
        }
        if (scanRes.docHeightChanged) {
          this.decor.syncDocHeight(this.ledges.getBottomRow().docHeight);
        }

        const clampedDt = Math.max(0.001, Math.min(MAX_FRAME_DT, rawDt));
        const speedMult = getDebugSpeedMultiplier();
        const totalSimDt = clampedDt * speedMult;
        const substeps = Math.min(40, Math.max(1, Math.ceil(totalSimDt / 0.02)));
        const subDt = totalSimDt / substeps;
        for (let sIdx = 0; sIdx < substeps; sIdx++) {
          this.physics.step(subDt, scrollY, this.drag);
        }

        this.decor.syncPlow(
          this.physics.snowplow,
          this.physics.viewportW,
          this.physics.viewportH
        );
      }

      if (this.fallbackSimpleMode) {
        this.renderer.renderSimpleFallback(this.ctx, this.physics, scrollY);
      } else {
        this.renderer.render(
          this.ctx,
          this.decor,
          this.physics,
          this.ledges,
          this.settings,
          scrollY,
          this.lastCanvasDpr || 1
        );
      }
      this.consecutiveErrors = 0;
    } catch (err) {
      this.consecutiveErrors += 1;
      this.recordError('loop', err);
      if (this.consecutiveErrors >= FALLBACK_ERROR_THRESHOLD && !this.fallbackSimpleMode) {
        this.fallbackSimpleMode = true;
      }
    }

    this.updateDebugHud(false);
  }
}

export const NewYearMode = new NewYearModeController();
