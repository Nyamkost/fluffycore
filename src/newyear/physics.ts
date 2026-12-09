import type {
  ActiveLedge,
  BlackHoleAttractor,
  BlackHoleEatenResult,
  ChristmasTree,
  Flake,
  NewYearSettings,
  PlowRouteSegment,
  ShedParticle,
  Snowball,
  Snowman,
  SnowplowState,
  SnowPreset,
  WinterSceneSnapshot,
  WinterSnowballSnapshot,
  WinterSnowmanSnapshot,
  WinterTreeSnapshot,
} from './types';
import { NewYearDecorDOM } from './decor-dom';
import {
  buildOrganicMaxProfile,
  COL_STEP,
  isMobileViewport,
  LedgeManager,
  recomputeStoredLedgeMetrics,
  SNOW_EPSILON,
} from './ledges';
import type { LedgeDeltaInfo } from './ledges';

const GRAVITY = 900;
const RESTITUTION = 0.25;
const MAX_SNOWMEN = 30;
const MAX_SNOWBALLS = 24;
export const MAX_TREES = 30;
export const MAX_SNOWBALL_RADIUS = 70; // 2.5x larger max snowball (28 * 2.5 = 70)
export const RIDEABLE_SNOWBALL_MIN_RADIUS = 24;
/** Shared base free-fall height (px) used by Nyamka's splat; snowball shatter multiplies this by BREAK_HEIGHT_MULTIPLIER */
export const FALL_BREAK_HEIGHT = 225;
/** Multiplier for snowball/snowman shatter height relative to Nyamka's splat threshold (tunable) */
export const BREAK_HEIGHT_MULTIPLIER = 0.875;
/** Optional size factor for snowball shatter height (1.0 = independent of snowball radius) */
export const BREAK_HEIGHT_SIZE_FACTOR = 1.0;
/** Particle limits for snowball/snowman shatter burst (reuses snowplow particle system & pool) */
const MAX_BREAK_PARTICLES = 48; // Upper bound on snowflakes spawned by a single shattered object
const MAX_SHED_PARTICLES = 420; // Global cap on active falling shed snowflakes
const SNOWMAN_THROW_BREAK_VY = 560; // Downward impact speed (px/s) when a hard downward throw also shatters a snowman
/** Allowed upper/lower radius ratio when stacking snowballs into a snowman */
const MIN_STACK_RATIO = 0.45; // Upper ball cannot be tiny compared to lower ball
const MAX_STACK_RATIO = 1.0; // Upper ball cannot be bigger than lower ball
const STACK_REJECT_FLASH_SEC = 0.4; // Brief red outline flash duration on rejected stack
/** Nyamka's autonomous 2-tier snowman sizing (+30% larger than original) */
const PET_SNOWMAN_BASE_MIN_R = 13.5;
const PET_SNOWMAN_BASE_SPAN_R = 2.5;
const PET_SNOWMAN_SCALE = 1.3;
const PET_SNOWMAN_HEAD_RATIO = 0.68;
// Unified snowball volume & snow-pickup model (single source of truth; tunable constants)
// Calibrated so a snowball grows from r=7 to r=70 in ~450-550px of rolling on a deep drift.
const SNOWBALL_MIN_RADIUS = 7; // Minimum snowball radius when snow is scarce
const SNOWBALL_DRAG_BASE_RADIUS = 9; // Initial target radius when dragging a snowball from a drift
const ROLL_PICKUP_K = 0.085; // Distance-based rolling pickup coefficient (calibrated for ~540px full growth on deep drift)
const PICKUP_DEPTH_RATIO = 0.25; // Max pickup depth relative to snowball radius
const FOOTPRINT_K = 0.8; // Contact footprint half-width relative to snowball radius
const MAX_FOOTPRINT_HALF_WIDTH = 30; // Upper cap on footprint half-width (never covers a whole drift)
const MAX_TAKE_FRACTION_PER_STEP = 0.1; // Safety cap: max share of available footprint snow per substep
const MAX_COLUMN_FRACTION_PER_STEP = 0.2; // Safety cap: max share of a single deep column height per substep
const MIN_PICKUP_HEIGHT = 4.0; // Shallow snow height (px) that a snowball clears cleanly in one pass
const MIN_SNOW_LAYER = 0; // Allow clearing snow completely down to bare ground (0)
const MAX_BALL_EATS_SNOW = false; // Max-radius snowball rolls cleanly without changing the drift
const ROLL_SUBSTEP_PX = 4; // Distance substep (px) so results are identical at 30, 60, and 144 FPS
const SCARF_COLORS = ['#e03e4b', '#d92638', '#ff5252', '#c92a2a'];

/** Snow ledge fill-balancing & sequential catch constants */
export const BALANCE_ALPHA = 1.5; // Exponent slowing catch weight as ledge fill approaches 1
export const MIN_CATCH_WEIGHT = 0.05; // Minimum base catch weight for non-full ledges (0 when full)
export const GROUND_WEIGHT = 1.0; // Weight of the ground in top-to-bottom sequential choice
export const BALANCE_STRENGTH = 6.0; // Feedback damping strength for ledges ahead of meanFill (tuned for 1..5 layer depth)
export const BALANCE_UPDATE_INTERVAL = 0.5; // Seconds between meanFill & multiplier updates
export const MAX_FILL_SPREAD = 0.35; // Target max allowed spread max(fill) - min(fill) across reachable ledges
export const EMPTY_FILL_THRESHOLD = 0.1; // Fill below which a lagging ledge is treated as almost empty
export const MIN_CATCH_WHEN_EMPTY = 0.9; // Min catch share on arriving flakes for an almost-empty lagging ledge
const LEDGE_FULL_FILL = 0.995; // Fill at/above which a ledge has weight 0 and passes 100% of snow
const CATCH_MULT_SMOOTH_TAU = 0.6; // Time constant (s) for smooth catchMultiplier transitions (prevents sawtooth)
const LOCAL_OVERFILL_DAMP = 1.4; // Within-ledge pass-through when a wind-fed edge column exceeds ledge mean fill
const FLAKE_DEPOSIT_SCALE = 1.85; // Calibrated deposit per single-crossing flake (~3-4 min to full cozy snow caps)
const MIN_REACHABLE_OPEN_FRAC = 0.2; // Ledges with <20% un-occluded columns are excluded as unreachable
const SPREAD_WARMUP_SECONDS = 5.0; // Startup grace period before spread warning checks
const SPREAD_WARN_DURATION = 10.0; // Seconds of continuous spread > MAX_FILL_SPREAD before console warning
const DEBUG_BALANCE_LOG_INTERVAL = 5.0; // Seconds between periodic ?debug=1 console balance snapshots

/** 2D side-view snowball volume (area in px^2), matching the 2D heightmap area (height * COL_STEP). */
export function volumeOf(r: number): number {
  if (!Number.isFinite(r) || r <= 0) return 0;
  return Math.PI * r * r;
}

/** Inverse of volumeOf: converts snowball area (px^2) back to radius (px). */
export function radiusOf(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.sqrt(v / Math.PI);
}

export type SnowSurface =
  | { kind: 'bottom' }
  | { kind: 'ledge'; ledge: ActiveLedge };

export interface SnowRollDebugInfo {
  r: number;
  wanted: number;
  room: number;
  available: number;
  taken: number;
  driftBefore: number;
  driftAfter: number;
  halfWidth: number;
}

export const PLOW_SPEED_MULTIPLIER = 3.0;
export const PLOW_SPEED = 380 * PLOW_SPEED_MULTIPLIER; // 1140 px/s (2x faster)
export const PLOW_MIN_SPEED = 150 * PLOW_SPEED_MULTIPLIER; // 450 px/s (2x faster)

export function getPlowSpeed(viewportW: number): number {
  return Math.max(
    PLOW_MIN_SPEED,
    Math.min(PLOW_SPEED, viewportW * 0.38 * PLOW_SPEED_MULTIPLIER)
  );
}

const PRESET_CONFIG: Record<
  SnowPreset,
  { countMult: number; speedMult: number; windBase: number; gustAmp: number; sway: number }
> = {
  gentle: { countMult: 0.58, speedMult: 0.72, windBase: 0, gustAmp: 14, sway: 18 },
  snowfall: { countMult: 1.0, speedMult: 1.0, windBase: 0, gustAmp: 24, sway: 24 },
  blizzard: { countMult: 1.65, speedMult: 1.6, windBase: 42, gustAmp: 90, sway: 32 },
};

export interface DragTarget {
  kind: 'snowball' | 'snowman' | 'tree' | 'pending-drift';
  id?: number;
  pointerId?: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  vx: number;
  vy: number;
  driftHost?: HTMLElement | 'bottom';
  driftLedge?: ActiveLedge;
}

export class NewYearPhysics {
  flakes: Flake[] = [];
  shedParticles: ShedParticle[] = [];
  private shedPool: ShedParticle[] = [];
  snowballs: Snowball[] = [];
  snowmen: Snowman[] = [];
  trees: ChristmasTree[] = [];

  bottomCols: Float32Array = new Float32Array(0);
  bottomMaxCols: Float32Array = new Float32Array(0);
  private bottomProfileSeed = 42.73;
  private bottomProfileMaxH = 0;
  bottomDirty = true;
  bottomOffscreen: HTMLCanvasElement;
  bottomOffCtx: CanvasRenderingContext2D | null;
  bottomPlacedX = -99999;
  bottomPlacedY = -99999;

  snowplow: SnowplowState = {
    active: false,
    isFixed: false,
    surfaceLeft: 0,
    surfaceRight: 1280,
    surfaceY: 720,
    localX: -100,
    prevLocalX: -100,
    dir: 1,
    nextStartDir: 1,
    speed: PLOW_SPEED,
    wheelAngle: 0,
    jumpOffset: 0,
    pushingSnow: 0,
    pileVolume: 0,
    routeQueue: [],
    routeIndex: 0,
    catchUpDone: false,
    suckedByHole: false,
    vortexScreenX: 0,
    vortexScreenY: 0,
    vortexVx: 0,
    vortexVy: 0,
    vortexRot: 0,
    vortexScale: 1,
  };

  blackHoles: BlackHoleAttractor[] = [];
  private consumedSnowUnits = 0;
  private consumedObjectRadii: number[] = [];
  private hadBlackHoles = false;

  elapsed = 0;
  viewportW = 1280;
  viewportH = 720;
  docWidth = 1280;
  isMobile = false;
  reducedMotion = false;
  perfScale = 1;
  debugEnabled = false;
  lastRollDebug: SnowRollDebugInfo | null = null;

  /** Snow fill balancing state (see updateSnowBalance) */
  meanCapacity = 24;
  meanFill = 0;
  minFill = 0;
  maxFill = 0;
  fillSpread = 0;
  reachableLedgeCount = 0;
  private balanceUpdateTimer = 0;
  private balanceInitialized = false;
  private spreadExceedDuration = 0;
  private lastSpreadWarnAt = -999;
  private debugLogTimer = 0;

  /** Automatic dynamic wind cycle (1-5 min per phase; 100% max gusts last shorter!) */
  currentWindStrength = 45;
  targetWindStrength = 45;
  windDirSign: 1 | -1 = 1;
  windPhaseTimer = 120;
  private wasMaxWind = false;

  private seq = 1;
  private hasInitializedSize = false;
  private ledges: LedgeManager;
  private getSettings: () => NewYearSettings;
  private onStateChanged: () => void;

  constructor(
    ledges: LedgeManager,
    getSettings: () => NewYearSettings,
    onStateChanged: () => void
  ) {
    this.ledges = ledges;
    this.getSettings = getSettings;
    this.onStateChanged = onStateChanged;

    this.bottomOffscreen = document.createElement('canvas');
    this.bottomOffscreen.className = 'ny-drift-canvas';
    this.bottomOffscreen.setAttribute('aria-hidden', 'true');
    this.bottomOffCtx = this.bottomOffscreen.getContext('2d');
    this.rollNextWindPhase(true);
  }

  /**
   * Picks the next automatic wind phase every 1-5 minutes (60-300s),
   * including minimal calm (5-18%), moderate (35-75%), and maximum (100%).
   * Maximum 100% wind always runs for a shorter window (60-105s).
   */
  rollNextWindPhase(initial = false) {
    const roll = Math.random();
    if (!initial && !this.wasMaxWind && roll < 0.22) {
      // Maximum wind (100%) - shorter duration (1.0 to 1.75 min)
      this.targetWindStrength = 100;
      this.windPhaseTimer = 60 + Math.random() * 45;
      this.wasMaxWind = true;
    } else if (roll < 0.52) {
      // Minimal calm wind - 1.5 to 5.0 min
      this.targetWindStrength = 6 + Math.random() * 12;
      this.windPhaseTimer = 90 + Math.random() * 210;
      this.wasMaxWind = false;
    } else {
      // Moderate / brisk wind - 1.25 to 5.0 min
      this.targetWindStrength = 35 + Math.random() * 40;
      this.windPhaseTimer = 75 + Math.random() * 225;
      this.wasMaxWind = false;
    }
    this.windDirSign = Math.random() < 0.5 ? 1 : -1;
    if (initial) {
      this.currentWindStrength = this.targetWindStrength;
    }
  }

  resize(w: number, h: number, rescaleFlakeY = true) {
    const prevW = this.hasInitializedSize ? Math.max(1, this.viewportW) : w;
    const prevH = this.hasInitializedSize ? Math.max(1, this.viewportH) : h;
    const prevDocW = this.hasInitializedSize ? Math.max(1, this.docWidth) : w;
    const prevMobile = this.isMobile;

    this.viewportW = Math.max(1, w);
    this.viewportH = Math.max(1, h);
    this.isMobile = isMobileViewport(this.viewportW);

    this.ledges.syncBottomRowImmediate(this.viewportW, this.viewportH);
    const bottomRow = this.ledges.getBottomRow();
    this.docWidth = Math.max(1, bottomRow.width);
    this.hasInitializedSize = true;

    const count = Math.max(8, Math.ceil(this.docWidth / COL_STEP) + 1);
    if (this.bottomCols.length !== count) {
      const next = new Float32Array(count);
      const oldLen = this.bottomCols.length;
      if (oldLen > 1) {
        for (let i = 0; i < count; i++) {
          const u = i / Math.max(1, count - 1);
          const src = u * (oldLen - 1);
          const i0 = Math.floor(src);
          const i1 = Math.min(oldLen - 1, i0 + 1);
          const frac = src - i0;
          next[i] = this.bottomCols[i0] * (1 - frac) + this.bottomCols[i1] * frac;
        }
      }
      this.bottomCols = next;
      this.bottomProfileMaxH = 0;
      this.ensureBottomProfile();
      this.bottomDirty = true;
    } else if (prevMobile !== this.isMobile) {
      this.bottomProfileMaxH = 0;
      this.ensureBottomProfile();
      this.bottomDirty = true;
    }

    if (
      this.flakes.length > 0 &&
      (prevW !== this.viewportW || (rescaleFlakeY && prevH !== this.viewportH))
    ) {
      const sx = this.viewportW / prevW;
      const sy = rescaleFlakeY ? this.viewportH / prevH : 1;
      for (let i = 0; i < this.flakes.length; i++) {
        const f = this.flakes[i];
        f.x *= sx;
        f.y *= sy;
        f.minLandY *= sy;
      }
    }

    const scaleDocX = this.docWidth / prevDocW;
    for (const b of this.snowballs) {
      if (!b.dragging && b.host === 'bottom') {
        b.x = Math.max(b.radius, Math.min(this.docWidth - b.radius, b.x * scaleDocX));
        b.y = bottomRow.docTop - b.radius;
        b.lastRollX = b.x;
      }
    }
    for (const sm of this.snowmen) {
      if (!sm.dragging && sm.host === 'bottom') {
        sm.x = Math.max(16, Math.min(this.docWidth - 16, sm.x * scaleDocX));
        sm.y = bottomRow.docTop;
      }
    }
    for (const tr of this.trees) {
      if (!tr.dragging && tr.host === 'bottom') {
        tr.x = Math.max(16, Math.min(this.docWidth - 16, tr.x * scaleDocX));
        tr.y = bottomRow.docTop;
      }
    }

    if (!this.snowplow.active) {
      this.snowplow.surfaceY = bottomRow.docTop;
      this.snowplow.surfaceRight = this.docWidth;
    }

    if (this.flakes.length === 0) {
      const target = this.getTargetFlakeCount();
      for (let i = 0; i < target; i++) {
        this.flakes.push(this.createFlake(true));
      }
    }
  }

  getBottomMaxH(): number {
    const base = this.isMobile ? 22 : 42;
    return Math.max(8, base * (this.getSettings().maxDriftScale / 100));
  }

  ensureBottomProfile() {
    const maxH = this.getBottomMaxH();
    if (
      this.bottomMaxCols.length !== this.bottomCols.length ||
      Math.abs(this.bottomProfileMaxH - maxH) > 0.25
    ) {
      this.bottomMaxCols = buildOrganicMaxProfile(
        this.bottomCols.length,
        maxH,
        this.bottomProfileSeed,
        true
      );
      this.bottomProfileMaxH = maxH;
      for (let i = 0; i < this.bottomCols.length; i++) {
        if (this.bottomCols[i] > this.bottomMaxCols[i]) {
          this.bottomCols[i] = this.bottomMaxCols[i];
        }
      }
      this.bottomDirty = true;
    }
  }

  getTargetFlakeCount(): number {
    const s = this.getSettings();
    if (this.reducedMotion) return 18;
    const preset = PRESET_CONFIG[s.preset] || PRESET_CONFIG.snowfall;
    const powerFactor = s.powerSave === 'on' ? 0.6 : s.powerSave === 'off' ? 1 : this.perfScale;

    if (this.isMobile) {
      const rawMobile =
        (40 + 40 * (s.density / 100)) * Math.min(1.18, preset.countMult) * powerFactor * 1.22;
      return Math.max(42, Math.min(90, Math.round(rawMobile)));
    }

    const areaFactor = Math.min(
      1.55,
      Math.max(0.55, (this.viewportW * this.viewportH) / (1280 * 720))
    );
    const base = 140 * areaFactor * preset.countMult * (s.density / 100) * powerFactor * 1.22;
    return Math.max(24, Math.min(320, Math.round(base)));
  }

  private createFlake(randomY: boolean): Flake {
    // Organic simultaneous mix of small, medium, and large snowflakes!
    const sizeRoll = Math.random();
    let layer: 0 | 1 | 2;
    let radius: number;
    let baseVy: number;
    let alpha: number;

    if (sizeRoll < 0.36) {
      // Small delicate flakes
      layer = 0;
      radius = 1.0 + Math.random() * 0.95;
      baseVy = 28 + Math.random() * 15;
      alpha = 0.48 + Math.random() * 0.2;
    } else if (sizeRoll < 0.74) {
      // Medium cozy flakes
      layer = 1;
      radius = 2.1 + Math.random() * 1.35;
      baseVy = 46 + Math.random() * 22;
      alpha = 0.68 + Math.random() * 0.2;
    } else {
      // Large fluffy flakes
      layer = 2;
      radius = 3.7 + Math.random() * 2.1;
      baseVy = 66 + Math.random() * 28;
      alpha = 0.86 + Math.random() * 0.14;
    }

    return {
      x: Math.random() * this.viewportW,
      y: randomY ? Math.random() * this.viewportH : -8 - Math.random() * 36,
      vx: 0,
      vy: baseVy,
      radius,
      layer,
      alpha,
      phase: Math.random() * Math.PI * 2,
      freq: 0.7 + Math.random() * 0.9,
      minLandY: 0,
    };
  }

  private spawnPooledParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    radius: number,
    alpha: number,
    maxLife: number,
    noDeposit: boolean,
    ignoreEl: HTMLElement | null = null
  ) {
    if (this.shedParticles.length >= MAX_SHED_PARTICLES) return;
    const p = this.shedPool.pop();
    if (p) {
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.radius = radius;
      p.alpha = alpha;
      p.life = 0;
      p.maxLife = maxLife;
      p.ignoreEl = ignoreEl;
      p.noDeposit = noDeposit;
      this.shedParticles.push(p);
    } else {
      this.shedParticles.push({
        x,
        y,
        vx,
        vy,
        radius,
        alpha,
        life: 0,
        maxLife,
        ignoreEl,
        noDeposit,
      });
    }
  }

  private releaseShedParticleAt(index: number) {
    const [removed] = this.shedParticles.splice(index, 1);
    if (removed && this.shedPool.length < MAX_SHED_PARTICLES) {
      removed.ignoreEl = null;
      this.shedPool.push(removed);
    }
  }

  addShedParticles(list: ShedParticle[]) {
    for (const p of list) {
      if (this.shedParticles.length < MAX_SHED_PARTICLES) {
        this.shedParticles.push(p);
      }
    }
  }

  applyLayoutDeltas(ledgeDeltas: LedgeDeltaInfo[], bottomDeltaY: number) {
    const bottomTop = this.ledges.getBottomRow().docTop;
    this.docWidth = Math.max(1, this.ledges.getBottomRow().width);

    if (Math.abs(bottomDeltaY) > 0.5) {
      for (const b of this.snowballs) {
        if (!b.dragging && b.host === 'bottom') b.y = bottomTop - b.radius;
      }
      for (const sm of this.snowmen) {
        if (!sm.dragging && sm.host === 'bottom') sm.y = bottomTop;
      }
      for (const tr of this.trees) {
        if (!tr.dragging && tr.host === 'bottom') tr.y = bottomTop;
      }
    }

    if (ledgeDeltas.length === 0) return;
    const map = new Map<HTMLElement, LedgeDeltaInfo>();
    for (const d of ledgeDeltas) map.set(d.ledge.el, d);

    for (const b of this.snowballs) {
      if (b.dragging || !(b.host instanceof HTMLElement)) continue;
      const d = map.get(b.host);
      if (d) {
        b.x = d.ledge.docLeft + b.hostRelX;
        b.y = d.ledge.docTop - b.radius;
        b.lastRollX = b.x;
      }
    }
    for (const sm of this.snowmen) {
      if (sm.dragging || !(sm.host instanceof HTMLElement)) continue;
      const d = map.get(sm.host);
      if (d) {
        sm.x = d.ledge.docLeft + sm.hostRelX;
        sm.y = d.ledge.docTop;
      }
    }
    for (const tr of this.trees) {
      if (tr.dragging || !(tr.host instanceof HTMLElement)) continue;
      const d = map.get(tr.host);
      if (d) {
        tr.x = d.ledge.docLeft + tr.hostRelX;
        tr.y = d.ledge.docTop;
      }
    }
  }

  interactSnowWithCursor(
    clientX0: number,
    clientY0: number,
    clientX1: number,
    clientY1: number,
    scrollX: number,
    scrollY: number,
    vx: number,
    vy: number
  ) {
    if (this.reducedMotion) return;
    const dist = Math.hypot(clientX1 - clientX0, clientY1 - clientY0);
    if (dist < 1.5) return;

    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      if (f.caught) continue;
      const dx = f.x - clientX1;
      const dy = f.y - clientY1;
      const dSq = dx * dx + dy * dy;
      if (dSq < 42 * 42) {
        const d = Math.max(4, Math.sqrt(dSq));
        const influence = (1 - d / 42) * 0.38;
        f.x += (vx * 0.45 + (dx / d) * 3.2) * influence;
        f.y += (vy * 0.25 + 1.4) * influence;
      }
    }

    const docX0 = clientX0 + scrollX;
    const docY0 = clientY0 + scrollY;
    const docX1 = clientX1 + scrollX;
    const docY1 = clientY1 + scrollY;

    const s = this.getSettings();
    if (!s.accumulation) return;

    const bottomTop = this.ledges.getBottomRow().docTop;
    const steps = Math.min(6, Math.max(1, Math.ceil(dist / 10)));

    for (let st = 1; st <= steps; st++) {
      const t = st / steps;
      const cx = clientX0 + (clientX1 - clientX0) * t;
      const cy = clientY0 + (clientY1 - clientY0) * t;
      const sx = docX0 + (docX1 - docX0) * t;
      const sy = docY0 + (docY1 - docY0) * t;

      const candidates = this.ledges.getLedgesAtX(sx);
      for (let j = 0; j < candidates.length; j++) {
        const ledge = candidates[j];
        const lx = ledge.isFixed ? cx : sx;
        const ly = ledge.isFixed ? cy : sy;
        const lLeft = ledge.isFixed ? ledge.fixedLeft : ledge.docLeft;
        const lTop = ledge.isFixed ? ledge.fixedTop : ledge.docTop;
        if (lx < lLeft || lx > lLeft + ledge.width) continue;
        const col = Math.floor((lx - lLeft) / COL_STEP);
        if (col < 0 || col >= ledge.stored.cols.length || ledge.stored.occ[col]) continue;
        const colH = ledge.stored.cols[col];
        if (colH > 0.7 && ly >= lTop - colH - 6 && ly <= lTop + 6) {
          const take = Math.min(colH, 2.4 + Math.min(10, dist * 0.22));
          const scooped = this.ledges.scoopFromLedge(
            ledge,
            ledge.docLeft + (lx - lLeft),
            12,
            take
          );
          if (scooped > 0.3 && this.shedParticles.length < 360) {
            const count = Math.min(5, Math.max(2, Math.ceil(scooped * 0.25)));
            const spawnDocY = ledge.isFixed ? scrollY + lTop : lTop;
            const spawnDocX = ledge.isFixed ? scrollX + lx : sx;
            for (let k = 0; k < count && this.shedParticles.length < 360; k++) {
              this.shedParticles.push({
                x: spawnDocX + (Math.random() - 0.5) * 8,
                y: spawnDocY - Math.random() * Math.min(colH, 14),
                vx: Math.max(-180, Math.min(180, vx * 8 + (Math.random() - 0.5) * 55)),
                vy: Math.max(-70, Math.min(90, vy * 4 - 16 - Math.random() * 28)),
                radius: 1.6 + Math.random() * 1.8,
                alpha: 0.94,
                life: 0,
                maxLife: 1.8 + Math.random() * 1.1,
                ignoreEl: ledge.el,
                noDeposit: false,
              });
            }
          }
        }
      }

      if (s.snowOnBottom && this.bottomCols.length > 0) {
        const bCol = Math.max(0, Math.min(this.bottomCols.length - 1, Math.floor(sx / COL_STEP)));
        const bH = this.bottomCols[bCol];
        if (bH >= SNOW_EPSILON && sy >= bottomTop - bH - 6 && sy <= bottomTop + 6) {
          const take = Math.min(bH, 2.6 + Math.min(9, dist * 0.2));
          const scooped = this.scoopBottom(sx, 12, take);
          if (scooped > 0.25 && this.shedParticles.length < 360) {
            const count = Math.min(4, Math.max(2, Math.ceil(scooped * 0.22)));
            for (let k = 0; k < count && this.shedParticles.length < 360; k++) {
              // Brushed bottom snow scatters and falls away instead of re-depositing onto the same spot
              this.spawnPooledParticle(
                sx + (Math.random() - 0.5) * 8,
                bottomTop - Math.random() * Math.min(bH, 14),
                Math.max(-160, Math.min(160, vx * 9 + (Math.random() - 0.5) * 50)),
                -55 - Math.random() * 80,
                1.6 + Math.random() * 1.7,
                0.92,
                0.65 + Math.random() * 0.45,
                true,
                null
              );
            }
          }
        }
      }
    }
  }

  clearForRouteChange() {
    this.balanceInitialized = false;
    this.balanceUpdateTimer = 0;
    this.spreadExceedDuration = 0;
    this.meanFill = 0;
    this.minFill = 0;
    this.maxFill = 0;
    this.fillSpread = 0;
    this.reachableLedgeCount = 0;
    this.blackHoles = [];
    this.hadBlackHoles = false;
    this.consumedSnowUnits = 0;
    this.consumedObjectRadii = [];
    this.shedParticles = [];
    this.snowballs = this.snowballs.filter((b) => b.host === 'bottom');
    this.snowmen = this.snowmen.filter((sm) => sm.host === 'bottom');
    this.trees = this.trees.filter((tr) => tr.host === 'bottom');
    for (const b of this.snowballs) {
      b.scale = 1;
      b.riderActive = false;
      b.riderDriveVx = 0;
      b.riderTimer = 0;
      b.squash = 0;
      b.squashVel = 0;
    }
    for (const sm of this.snowmen) {
      sm.scale = 1;
      sm.rot = 0;
      sm.rotVel = 0;
      sm.vx = 0;
      sm.crushed = 0;
      sm.crushedByBallId = null;
      sm.crushedTimer = 0;
      sm.hatTilt = 0;
      sm.waveTimer = 0;
      sm.sweatTimer = 0;
    }
    for (const tr of this.trees) {
      tr.scale = 1;
      tr.rot = 0;
      tr.rotVel = 0;
      tr.vx = 0;
      tr.crushed = 0;
      tr.crushedByBallId = null;
      tr.crushedTimer = 0;
      tr.sparkleTimer = 0;
    }
    if (this.snowplow.active) {
      this.snowplow.active = false;
      this.snowplow.suckedByHole = false;
      this.snowplow.catchUpDone = false;
      this.snowplow.routeQueue = [];
      this.snowplow.pileVolume = 0;
      this.snowplow.pushingSnow = 0;
    }
    this.onStateChanged();
  }

  setBlackHoles(holes: BlackHoleAttractor[]): BlackHoleEatenResult {
    this.blackHoles = holes.filter(
      (h) =>
        Number.isFinite(h.screenX) &&
        Number.isFinite(h.screenY) &&
        Number.isFinite(h.radius) &&
        h.radius > 0
    );
    if (this.blackHoles.length === 0 && this.hadBlackHoles) {
      this.hadBlackHoles = false;
      this.releaseFromBlackHoles();
    } else if (this.blackHoles.length > 0) {
      this.hadBlackHoles = true;
    }
    const res: BlackHoleEatenResult = {
      snowUnits: this.consumedSnowUnits,
      objectRadii: this.consumedObjectRadii,
    };
    this.consumedSnowUnits = 0;
    this.consumedObjectRadii = [];
    return res;
  }

  private releaseFromBlackHoles() {
    for (const b of this.snowballs) {
      b.scale = 1;
      b.riderActive = false;
      b.riderDriveVx = 0;
      b.riderTimer = 0;
      b.squash = 0;
      b.squashVel = 0;
    }
    for (const sm of this.snowmen) {
      sm.scale = 1;
      sm.rot = 0;
      sm.rotVel = 0;
      sm.vx = 0;
      sm.crushed = 0;
      sm.crushedByBallId = null;
      sm.crushedTimer = 0;
      sm.hatTilt = 0;
      sm.waveTimer = 0;
      sm.sweatTimer = 0;
    }
    for (const tr of this.trees) {
      tr.scale = 1;
      tr.rot = 0;
      tr.rotVel = 0;
      tr.vx = 0;
      tr.crushed = 0;
      tr.crushedByBallId = null;
      tr.crushedTimer = 0;
      tr.sparkleTimer = 0;
    }
    if (this.snowplow.suckedByHole) {
      this.snowplow.active = false;
      this.snowplow.suckedByHole = false;
      this.snowplow.catchUpDone = false;
      this.snowplow.routeQueue = [];
      this.snowplow.pileVolume = 0;
      this.snowplow.pushingSnow = 0;
      this.snowplow.vortexRot = 0;
      this.snowplow.vortexScale = 1;
      this.onStateChanged();
    }
  }

  private pickStrongestHole(screenX: number, screenY: number): BlackHoleAttractor {
    let best = this.blackHoles[0];
    let bestScore = Infinity;
    for (let i = 0; i < this.blackHoles.length; i++) {
      const h = this.blackHoles[i];
      const dist = Math.hypot(screenX - h.screenX, screenY - h.screenY);
      const score = dist / Math.max(16, h.radius);
      if (score < bestScore) {
        bestScore = score;
        best = h;
      }
    }
    return best;
  }

  /**
   * 2D & 3D Black Hole total suction:
   * Sucks in 100% of falling flakes, settled snowdrifts on ALL ledges & footer,
   * snowballs, snowmen, Christmas trees, and the snowplow (if currently driving).
   */
  private stepBlackHoleSuction(dt: number, scrollY: number) {
    let maxHoleR = 18;
    for (const h of this.blackHoles) {
      if (h.radius > maxHoleR) maxHoleR = h.radius;
    }

    // 1) Keep spawning snowflakes so snowfall NEVER stops, while pulling all flakes into the black hole!
    const targetFlakes = this.getTargetFlakeCount();
    if (this.flakes.length < targetFlakes) {
      const add = Math.min(3, targetFlakes - this.flakes.length);
      for (let i = 0; i < add; i++) {
        this.flakes.push(this.createFlake(false));
      }
    }

    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i];
      if (f.caught) {
        this.flakes.splice(i, 1);
        continue;
      }
      const bh = this.pickStrongestHole(f.x, f.y);
      const dx = bh.screenX - f.x;
      const dy = bh.screenY - f.y;
      const dist = Math.hypot(dx, dy);
      const captureR = Math.max(15, bh.radius * 0.58);
      const inward = 460 + 34000 / Math.max(20, dist);

      if (dist <= captureR || inward * dt >= dist - captureR * 0.5) {
        this.flakes.splice(i, 1);
        this.consumedSnowUnits += 1;
        continue;
      }

      const nx = dx / dist;
      const ny = dy / dist;
      const swirl = Math.min(420, 170 + 8500 / Math.max(20, dist));
      const goalVx = nx * inward - ny * swirl;
      const goalVy = ny * inward + nx * swirl;
      const blend = Math.min(1, dt * 9);
      f.vx += (goalVx - f.vx) * blend;
      f.vy += (goalVy - f.vy) * blend;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (dist < captureR * 2.6) {
        f.radius = Math.max(0.7, f.radius * Math.pow(0.25, dt));
      }
    }

    // 2) Strip settled snowdrifts from ALL active ledges (fixed header + document) AND bottom footer,
    //    releasing white vortex snow streams that fly straight into the black hole!
    const stripStep = (34 + maxHoleR * 0.45) * dt;
    let strippedTotal = 0;

    for (const ledge of this.ledges.getActiveLedges()) {
      const cols = ledge.stored.cols;
      let changed = false;
      for (let c = 0; c < cols.length; c++) {
        const cur = cols[c];
        if (cur <= 0) continue;
        const take = cur < 0.5 ? cur : Math.min(cur, stripStep * (0.8 + Math.random() * 0.45));
        cols[c] = Math.max(0, cur - take);
        strippedTotal += take;
        changed = true;

        if (this.shedParticles.length < 440 && Math.random() < 0.2) {
          const spawnDocX = ledge.docLeft + (c + 0.5) * COL_STEP;
          const spawnDocY = (ledge.isFixed ? scrollY + ledge.fixedTop : ledge.docTop) - cur * 0.5;
          this.shedParticles.push({
            x: spawnDocX,
            y: spawnDocY,
            vx: (Math.random() - 0.5) * 90,
            vy: -40 - Math.random() * 80,
            radius: 1.5 + Math.random() * 1.7,
            alpha: 0.92,
            life: 0,
            maxLife: 4.5,
            ignoreEl: null,
            noDeposit: true,
          });
        }
      }
      if (changed) {
        ledge.stored.dirty = true;
      }
    }

    const bottomDocY = this.ledges.getBottomRow().docTop;
    if (this.bottomCols.length > 0) {
      let bChanged = false;
      for (let c = 0; c < this.bottomCols.length; c++) {
        const cur = this.bottomCols[c];
        if (cur <= 0) continue;
        const take = cur < 0.5 ? cur : Math.min(cur, stripStep * (0.85 + Math.random() * 0.4));
        this.bottomCols[c] = Math.max(0, cur - take);
        strippedTotal += take;
        bChanged = true;

        if (this.shedParticles.length < 440 && Math.random() < 0.16) {
          this.shedParticles.push({
            x: (c + 0.5) * COL_STEP,
            y: bottomDocY - cur * 0.5,
            vx: (Math.random() - 0.5) * 90,
            vy: -55 - Math.random() * 90,
            radius: 1.6 + Math.random() * 1.8,
            alpha: 0.92,
            life: 0,
            maxLife: 4.5,
            ignoreEl: null,
            noDeposit: true,
          });
        }
      }
      if (bChanged) {
        this.bottomDirty = true;
      }
    }
    if (strippedTotal > 0) {
      this.consumedSnowUnits += strippedTotal * 0.04;
    }

    // 3) Pull all airborne / stripped shedParticles into the black hole
    for (let i = this.shedParticles.length - 1; i >= 0; i--) {
      const p = this.shedParticles[i];
      p.life += dt;
      const sx = p.x;
      const sy = p.y - scrollY;
      const bh = this.pickStrongestHole(sx, sy);
      const hx = bh.screenX;
      const hy = bh.screenY + scrollY;
      const dx = hx - p.x;
      const dy = hy - p.y;
      const dist = Math.hypot(dx, dy);
      const captureR = Math.max(16, bh.radius * 0.6);
      const inward = 580 + 38000 / Math.max(18, dist);

      if (dist <= captureR || inward * dt >= dist - captureR * 0.5 || p.life >= p.maxLife) {
        this.shedParticles.splice(i, 1);
        continue;
      }

      const nx = dx / dist;
      const ny = dy / dist;
      const swirl = Math.min(440, 200 + 8500 / Math.max(18, dist));
      const blend = Math.min(1, dt * 10);
      p.vx += (nx * inward - ny * swirl - p.vx) * blend;
      p.vy += (ny * inward + nx * swirl - p.vy) * blend;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    let objectsChanged = false;

    // 4) Suck in all Snowballs
    for (let i = this.snowballs.length - 1; i >= 0; i--) {
      const b = this.snowballs[i];
      b.dragging = false;
      b.host = null;
      const bh = this.pickStrongestHole(b.x, b.y - scrollY);
      const hx = bh.screenX;
      const hy = bh.screenY + scrollY;
      const dx = hx - b.x;
      const dy = hy - b.y;
      const dist = Math.hypot(dx, dy);
      const captureR = Math.max(18, bh.radius * 0.62);
      const inward = 500 + 35000 / Math.max(22, dist);

      if (dist <= captureR || inward * dt >= dist - captureR * 0.5) {
        this.snowballs.splice(i, 1);
        this.consumedObjectRadii.push(Math.max(10, b.radius * 0.78));
        objectsChanged = true;
        continue;
      }

      const nx = dx / dist;
      const ny = dy / dist;
      const swirl = Math.min(420, 210 + 9000 / Math.max(22, dist));
      const blend = Math.min(1, dt * 9);
      b.vx += (nx * inward - ny * swirl - b.vx) * blend;
      b.vy += (ny * inward + nx * swirl - b.vy) * blend;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rotation += 11 * dt;
      b.scale = Math.max(0.08, Math.min(1, dist / Math.max(115, bh.radius * 3.4)));
    }

    // 5) Suck in all Snowmen
    for (let i = this.snowmen.length - 1; i >= 0; i--) {
      const sm = this.snowmen[i];
      sm.dragging = false;
      sm.host = null;
      const halfH = 22 * sm.scale;
      const centerY = sm.y - halfH;
      const bh = this.pickStrongestHole(sm.x, centerY - scrollY);
      const hx = bh.screenX;
      const hy = bh.screenY + scrollY;
      const dx = hx - sm.x;
      const dy = hy - centerY;
      const dist = Math.hypot(dx, dy);
      const captureR = Math.max(18, bh.radius * 0.62);
      const inward = 480 + 34000 / Math.max(22, dist);

      if (dist <= captureR || inward * dt >= dist - captureR * 0.5) {
        this.snowmen.splice(i, 1);
        this.consumedObjectRadii.push(Math.max(20, (sm.tiers[0] || 16) * 1.45));
        objectsChanged = true;
        continue;
      }

      const nx = dx / dist;
      const ny = dy / dist;
      const swirl = Math.min(400, 195 + 8800 / Math.max(22, dist));
      const blend = Math.min(1, dt * 8.5);
      sm.vx += (nx * inward - ny * swirl - sm.vx) * blend;
      sm.vy += (ny * inward + nx * swirl - sm.vy) * blend;
      sm.x += sm.vx * dt;
      sm.scale = Math.max(0.08, Math.min(1, dist / Math.max(125, bh.radius * 3.5)));
      sm.y = centerY + sm.vy * dt + 22 * sm.scale;
      sm.rot += 340 * dt;
    }

    // 6) Suck in all Christmas Trees
    for (let i = this.trees.length - 1; i >= 0; i--) {
      const tr = this.trees[i];
      tr.dragging = false;
      tr.host = null;
      const halfH = tr.height * 0.45 * tr.scale;
      const centerY = tr.y - halfH;
      const bh = this.pickStrongestHole(tr.x, centerY - scrollY);
      const hx = bh.screenX;
      const hy = bh.screenY + scrollY;
      const dx = hx - tr.x;
      const dy = hy - centerY;
      const dist = Math.hypot(dx, dy);
      const captureR = Math.max(18, bh.radius * 0.62);
      const inward = 480 + 34000 / Math.max(22, dist);

      if (dist <= captureR || inward * dt >= dist - captureR * 0.5) {
        this.trees.splice(i, 1);
        this.consumedObjectRadii.push(Math.max(22, tr.height * 0.55));
        objectsChanged = true;
        continue;
      }

      const nx = dx / dist;
      const ny = dy / dist;
      const swirl = Math.min(400, 195 + 8800 / Math.max(22, dist));
      const blend = Math.min(1, dt * 8.5);
      tr.vx += (nx * inward - ny * swirl - tr.vx) * blend;
      tr.vy += (ny * inward + nx * swirl - tr.vy) * blend;
      tr.x += tr.vx * dt;
      tr.scale = Math.max(0.08, Math.min(1, dist / Math.max(125, bh.radius * 3.5)));
      tr.y = centerY + tr.vy * dt + tr.height * 0.45 * tr.scale;
      tr.rot += 320 * dt;
    }

    // 7) Suck in the Snowplow if it is currently driving!
    const sp = this.snowplow;
    if (sp.active) {
      if (!sp.suckedByHole) {
        const plowW = NewYearDecorDOM.getPlowWidthPx(this.viewportW);
        const plowH = NewYearDecorDOM.getPlowHeightPx(this.viewportW);
        const rawX = sp.surfaceLeft + sp.localX + plowW * 0.5;
        const rawY = (sp.isFixed ? sp.surfaceY : sp.surfaceY - scrollY) - plowH * 0.5;
        sp.suckedByHole = true;
        sp.vortexScreenX = Math.max(-36, Math.min(this.viewportW + 36, rawX));
        sp.vortexScreenY = Math.max(-36, Math.min(this.viewportH + 36, rawY));
        sp.vortexVx = sp.dir * sp.speed * 0.35;
        sp.vortexVy = -85;
        sp.vortexRot = 0;
        sp.vortexScale = 1;
      }

      const bh = this.pickStrongestHole(sp.vortexScreenX, sp.vortexScreenY);
      const dx = bh.screenX - sp.vortexScreenX;
      const dy = bh.screenY - sp.vortexScreenY;
      const dist = Math.hypot(dx, dy);
      const captureR = Math.max(20, bh.radius * 0.65);
      const inward = 490 + 35000 / Math.max(24, dist);

      if (dist <= captureR || inward * dt >= dist - captureR * 0.5) {
        sp.active = false;
        sp.suckedByHole = false;
        sp.catchUpDone = false;
        sp.routeQueue = [];
        sp.pileVolume = 0;
        sp.pushingSnow = 0;
        sp.vortexRot = 0;
        sp.vortexScale = 1;
        this.consumedObjectRadii.push(34);
        objectsChanged = true;
      } else {
        const nx = dx / dist;
        const ny = dy / dist;
        const swirl = Math.min(420, 210 + 9200 / Math.max(24, dist));
        const blend = Math.min(1, dt * 8.5);
        sp.vortexVx += (nx * inward - ny * swirl - sp.vortexVx) * blend;
        sp.vortexVy += (ny * inward + nx * swirl - sp.vortexVy) * blend;
        sp.vortexScreenX += sp.vortexVx * dt;
        sp.vortexScreenY += sp.vortexVy * dt;
        sp.vortexRot += 390 * dt * sp.dir;
        sp.vortexScale = Math.max(0.08, Math.min(1, dist / Math.max(135, bh.radius * 3.6)));
        sp.wheelAngle += dt * 48;
        sp.pileVolume *= Math.pow(0.08, dt);
        sp.pushingSnow = sp.pileVolume;
      }
    }

    if (objectsChanged) {
      this.onStateChanged();
    }
  }

  cleanupDisconnectedObjects() {
    const prevCount = this.snowballs.length + this.snowmen.length + this.trees.length;
    this.snowballs = this.snowballs.filter(
      (b) => !(b.host instanceof HTMLElement && this.ledges.isElementHidden(b.host))
    );
    this.snowmen = this.snowmen.filter(
      (sm) => !(sm.host instanceof HTMLElement && this.ledges.isElementHidden(sm.host))
    );
    this.trees = this.trees.filter(
      (tr) => !(tr.host instanceof HTMLElement && this.ledges.isElementHidden(tr.host))
    );
    const nextCount = this.snowballs.length + this.snowmen.length + this.trees.length;
    if (nextCount !== prevCount) {
      this.onStateChanged();
    }
  }

  /**
   * Snow fill balancing: every 0.5s recomputes ledge reachability, meanFill and the target
   * catch multiplier (ledges ahead of the mean are damped), and every frame smoothly eases
   * catchMultiplier / catchWeight so there are no sawtooth jumps.
   */
  private updateSnowBalance(dt: number, scrollY: number) {
    const activeLedges = this.ledges.getActiveLedges();
    if (activeLedges.length === 0) return;

    this.balanceUpdateTimer -= dt;
    if (!this.balanceInitialized || this.balanceUpdateTimer <= 0) {
      this.balanceUpdateTimer = BALANCE_UPDATE_INTERVAL;
      this.balanceInitialized = true;
      const safeTopY = this.ledges.getSafeTopY();

      let capSum = 0;
      let fillSum = 0;
      let minFill = Infinity;
      let maxFill = -Infinity;
      let maxNonFull = -Infinity;
      let anyFull = false;
      let reachableCount = 0;

      for (const l of activeLedges) {
        const { openCols, totalCols } = recomputeStoredLedgeMetrics(l.stored);
        const openEnough =
          openCols >= Math.max(2, Math.ceil(totalCols * MIN_REACHABLE_OPEN_FRAC)) &&
          l.stored.volumeCapacity > SNOW_EPSILON * COL_STEP;
        const leftScreen = l.isFixed ? l.fixedLeft : l.docLeft;
        const rightScreen = l.isFixed ? l.fixedLeft + l.width : l.docRight;
        const inHorizView = rightScreen > 4 && leftScreen < this.viewportW - 4;
        const inVertSnowZone =
          l.isFixed ||
          (l.docTop >= scrollY + safeTopY + 2 && l.docTop <= scrollY + this.viewportH - 4);
        l.stored.reachable = openEnough && inHorizView && inVertSnowZone;
        if (!l.stored.reachable) continue;

        reachableCount += 1;
        capSum += l.stored.unitCapacity;
        const fl = l.stored.fill;
        fillSum += fl;
        if (fl < minFill) minFill = fl;
        if (fl > maxFill) maxFill = fl;
        if (fl >= LEDGE_FULL_FILL) anyFull = true;
        else if (fl > maxNonFull) maxNonFull = fl;
      }

      this.reachableLedgeCount = reachableCount;
      if (reachableCount > 0) {
        this.meanCapacity = Math.max(1, capSum / reachableCount);
        this.meanFill = fillSum / reachableCount;
        this.minFill = minFill;
        this.maxFill = maxFill;
        this.fillSpread = maxFill - minFill;
      } else {
        this.meanFill = 0;
        this.minFill = 0;
        this.maxFill = 0;
        this.fillSpread = 0;
      }

      for (const l of activeLedges) {
        const st = l.stored;
        if (!st.reachable) {
          st.targetCatchMultiplier = 1;
          continue;
        }
        st.targetCatchMultiplier =
          st.fill > this.meanFill
            ? Math.max(0, Math.min(1, 1 - BALANCE_STRENGTH * (st.fill - this.meanFill)))
            : 1;
      }

      if (this.debugEnabled) {
        const effectiveSpread =
          anyFull && Number.isFinite(maxNonFull) ? Math.max(0, maxNonFull - minFill) : this.fillSpread;
        if (
          this.elapsed > SPREAD_WARMUP_SECONDS &&
          this.maxFill >= 0.05 &&
          reachableCount >= 2 &&
          effectiveSpread > MAX_FILL_SPREAD
        ) {
          this.spreadExceedDuration += BALANCE_UPDATE_INTERVAL;
          if (
            this.spreadExceedDuration >= SPREAD_WARN_DURATION &&
            this.elapsed - this.lastSpreadWarnAt >= SPREAD_WARN_DURATION
          ) {
            this.lastSpreadWarnAt = this.elapsed;
            console.warn(
              `[SnowBalance] spread=${this.fillSpread.toFixed(3)} (nonFull=${effectiveSpread.toFixed(3)}) > MAX_FILL_SPREAD (${MAX_FILL_SPREAD}) for ${this.spreadExceedDuration.toFixed(1)}s | meanFill=${this.meanFill.toFixed(3)}`
            );
          }
        } else {
          this.spreadExceedDuration = 0;
        }
      }
    }

    const smoothBlend = 1 - Math.exp(-dt / CATCH_MULT_SMOOTH_TAU);
    for (const l of activeLedges) {
      const st = l.stored;
      st.catchMultiplier += (st.targetCatchMultiplier - st.catchMultiplier) * smoothBlend;
      if (!st.reachable || st.fill >= LEDGE_FULL_FILL) {
        st.catchWeight = 0;
      } else {
        const capRatio = st.unitCapacity / Math.max(1, this.meanCapacity);
        const baseW = Math.max(
          MIN_CATCH_WEIGHT * (1 - st.fill),
          capRatio * Math.pow(1 - st.fill, BALANCE_ALPHA)
        );
        st.catchWeight = baseW * st.catchMultiplier;
      }
      l.catchProb = st.catchWeight;
    }

    if (this.debugEnabled) {
      this.debugLogTimer += dt;
      if (this.debugLogTimer >= DEBUG_BALANCE_LOG_INTERVAL) {
        this.debugLogTimer = 0;
        const rows = activeLedges.map(
          (l) =>
            `${l.routeLedgeKey || l.el.className}: fill=${l.stored.fill.toFixed(2)} lim=${l.stored.unitCapacity.toFixed(1)}px w=${l.stored.catchWeight.toFixed(2)} mult=${l.stored.catchMultiplier.toFixed(2)} caught=${l.stored.caughtFlakes}${l.stored.reachable ? '' : ' [unreach]'}`
        );
        console.log(
          `[SnowBalance] t=${this.elapsed.toFixed(1)}s mean=${this.meanFill.toFixed(3)} spread=${this.fillSpread.toFixed(3)}\n${rows.join('\n')}`
        );
      }
    }
  }

  /**
   * Probability that `ledge` catches a flake arriving at `col`, given the top-to-bottom sequential
   * choice among all reachable ledges below it in the same column plus the ground.
   */
  private computeLedgeCatchProb(
    ledge: ActiveLedge,
    candidates: ActiveLedge[],
    flakeX: number,
    col: number,
    scrollY: number,
    groundWeight: number
  ): number {
    const st = ledge.stored;
    if (st.fill >= LEDGE_FULL_FILL || st.catchWeight <= 0) return 0;
    const capCol = Math.min(st.colMaxH[col] ?? st.maxH, st.colCeiling[col] ?? Infinity);
    if (!(capCol > SNOW_EPSILON) || st.cols[col] >= capCol - 0.05) return 0;

    const selfScreenY = ledge.isFixed ? ledge.fixedTop : ledge.docTop - scrollY;
    let sumWeights = st.catchWeight;
    let minBelowFill = Infinity;
    for (let k = 0; k < candidates.length; k++) {
      const other = candidates[k];
      if (other === ledge) continue;
      const ost = other.stored;
      if (!ost.reachable || ost.fill >= LEDGE_FULL_FILL) continue;
      const otherScreenY = other.isFixed ? other.fixedTop : other.docTop - scrollY;
      if (otherScreenY <= selfScreenY + 2) continue;
      const oLeft = other.isFixed ? other.fixedLeft : other.docLeft;
      const oRight = other.isFixed ? other.fixedLeft + other.width : other.docRight;
      if (flakeX < oLeft || flakeX > oRight) continue;
      const oCol = Math.floor((flakeX - oLeft) / COL_STEP);
      if (oCol < 0 || oCol >= ost.cols.length || ost.occ[oCol]) continue;
      sumWeights += ost.catchWeight;
      if (ost.fill < minBelowFill) minBelowFill = ost.fill;
    }

    const denom = sumWeights + groundWeight;
    let prob = denom > 0 ? st.catchWeight / denom : 0;

    // Lagging ledges catch a higher share of arriving flakes so narrow/deep controls never stall behind meanFill
    if (this.meanFill > 0.008 && minBelowFill >= st.fill) {
      if (st.fill < EMPTY_FILL_THRESHOLD && st.fill < this.meanFill * 0.88) {
        const lagStrength =
          Math.min(1, (this.meanFill - st.fill) / Math.max(0.015, this.meanFill * 0.4)) *
          (1 - st.fill / EMPTY_FILL_THRESHOLD);
        prob = Math.max(prob, prob + (MIN_CATCH_WHEN_EMPTY - prob) * lagStrength);
      } else if (st.fill < this.meanFill * 0.85) {
        const relLag = Math.min(1, (this.meanFill * 0.85 - st.fill) / Math.max(0.035, this.meanFill * 0.3));
        const targetCatchUp = 0.8 * (1 - st.fill);
        if (targetCatchUp > prob) {
          prob += (targetCatchUp - prob) * relLag;
        }
      }
    }

    // Wind-fed edge columns that already exceed the ledge mean pass more snow along
    const localFill = st.cols[col] / capCol;
    if (localFill > st.fill + 0.08) {
      prob *= Math.max(0.15, 1 - LOCAL_OVERFILL_DAMP * (localFill - st.fill - 0.08));
    }

    return Math.max(0, Math.min(1, prob));
  }

  step(dt: number, scrollY: number, drag: DragTarget | null) {
    const s = this.getSettings();
    this.elapsed += dt;

    if (this.blackHoles.length > 0) {
      this.stepBlackHoleSuction(dt, scrollY);
      return;
    }

    if (this.reducedMotion) {
      const target = this.getTargetFlakeCount();
      while (this.flakes.length < target) this.flakes.push(this.createFlake(true));
      if (this.flakes.length > target) this.flakes.length = target;
      return;
    }

    this.windPhaseTimer -= dt;
    if (this.windPhaseTimer <= 0) {
      this.rollNextWindPhase(false);
    }
    this.currentWindStrength +=
      (this.targetWindStrength - this.currentWindStrength) * Math.min(1, dt * 0.35);

    const preset = PRESET_CONFIG[s.preset] || PRESET_CONFIG.snowfall;
    const windFactor = this.currentWindStrength / 50;
    const gust =
      (preset.windBase * this.windDirSign +
        Math.sin(this.elapsed * 0.27) * preset.gustAmp * this.windDirSign +
        Math.cos(this.elapsed * 0.71) * preset.gustAmp * 0.45) *
      windFactor;

    const safeTopY = this.ledges.getSafeTopY();
    const bottomRow = this.ledges.getBottomRow();
    const bottomDocY = bottomRow.docTop;
    const activeLedges = this.ledges.getActiveLedges();

    const targetFlakes = this.getTargetFlakeCount();
    if (this.flakes.length < targetFlakes) {
      const add = Math.min(4, targetFlakes - this.flakes.length);
      for (let i = 0; i < add; i++) this.flakes.push(this.createFlake(false));
    } else if (this.flakes.length > targetFlakes) {
      this.flakes.length = targetFlakes;
    }

    // 1) Update falling snowflakes across viewport & land on BOTH fixed header + document ledges (PC & Mobile!)
    if (s.accumulation && !this.snowplow.active) {
      this.updateSnowBalance(dt, scrollY);
    }
    const groundW = s.snowOnBottom ? GROUND_WEIGHT : 0.15;
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      const fallVy = f.vy * preset.speedMult;
      if (f.caught) {
        f.y += fallVy * dt;
        if (f.y > this.viewportH + 10) {
          this.flakes[i] = this.createFlake(false);
        }
        continue;
      }
      const prevY = f.y;
      const layerWindMult = f.layer === 0 ? 0.55 : f.layer === 1 ? 0.85 : 1.15;
      const sway = Math.sin(this.elapsed * f.freq + f.phase) * preset.sway * layerWindMult;
      f.vx = gust * layerWindMult + sway;

      f.x += f.vx * dt;
      f.y += fallVy * dt;

      if (f.x < -30) f.x = this.viewportW + 24;
      if (f.x > this.viewportW + 30) f.x = -24;

      const allowDeposit = s.accumulation && !this.snowplow.active;

      if (allowDeposit) {
        const prevDocY = scrollY + prevY;
        const curDocY = scrollY + f.y;
        let landed = false;

        if (f.y >= 3) {
          const candidates = this.ledges.getLedgesAtX(f.x);
          for (let j = 0; j < candidates.length; j++) {
            const ledge = candidates[j];
            if (ledge.isFixed) {
              // Fixed header controls (logo, nav tabs, sound/theme/Discord buttons, green dock, snowflake)
              if (f.x < ledge.fixedLeft + 1 || f.x > ledge.fixedLeft + ledge.width - 1) continue;
              const col = Math.floor((f.x - ledge.fixedLeft) / COL_STEP);
              if (col < 0 || col >= ledge.stored.cols.length || ledge.stored.occ[col]) continue;
              const surfY = ledge.fixedTop - ledge.stored.cols[col];
              if (prevY < surfY && f.y >= surfY) {
                const prob = this.computeLedgeCatchProb(
                  ledge,
                  candidates,
                  f.x,
                  col,
                  scrollY,
                  groundW
                );
                if (Math.random() < prob) {
                  const added = this.ledges.depositOnLedge(
                    ledge,
                    ledge.docLeft + (f.x - ledge.fixedLeft),
                    f.radius * 0.85 * FLAKE_DEPOSIT_SCALE
                  );
                  if (added > 0.02) {
                    ledge.stored.caughtFlakes += 1;
                    f.caught = true;
                    landed = true;
                    break;
                  }
                }
              }
            } else if (f.y >= safeTopY) {
              // Document-space cards, panels, buttons, chips on BOTH PC and Mobile!
              if (ledge.docTop < scrollY + safeTopY || ledge.docTop > scrollY + this.viewportH) {
                continue;
              }
              if (
                ledge.scrollHostLeft !== undefined &&
                ledge.scrollHostRight !== undefined &&
                (f.x < ledge.scrollHostLeft + 1 || f.x > ledge.scrollHostRight - 1)
              ) {
                continue;
              }
              if (f.x < ledge.docLeft + 1 || f.x > ledge.docRight - 1) continue;
              const col = Math.floor((f.x - ledge.docLeft) / COL_STEP);
              if (col < 0 || col >= ledge.stored.cols.length || ledge.stored.occ[col]) continue;
              const surfDocY = ledge.docTop - ledge.stored.cols[col];
              if (prevDocY < surfDocY && curDocY >= surfDocY) {
                const prob = this.computeLedgeCatchProb(
                  ledge,
                  candidates,
                  f.x,
                  col,
                  scrollY,
                  groundW
                );
                if (Math.random() < prob) {
                  const added = this.ledges.depositOnLedge(
                    ledge,
                    f.x,
                    f.radius * 0.88 * FLAKE_DEPOSIT_SCALE
                  );
                  if (added > 0.02) {
                    ledge.stored.caughtFlakes += 1;
                    f.caught = true;
                    landed = true;
                    break;
                  }
                }
              }
            }
          }
        }
        if (landed) continue;

        if (
          s.snowOnBottom &&
          this.bottomCols.length > 0 &&
          bottomDocY <= scrollY + this.viewportH + 4
        ) {
          const bCol = Math.max(
            0,
            Math.min(this.bottomCols.length - 1, Math.floor(f.x / COL_STEP))
          );
          const groundDocY = bottomDocY - this.bottomCols[bCol];
          if (curDocY >= groundDocY) {
            this.depositBottom(f.x, f.radius * (this.isMobile ? 0.65 : 0.9));
            f.caught = true;
            continue;
          }
        }
      }

      // Wrap cleanly to top when exiting viewport bottom; gently feed off-screen lower ledges & footer
      if (f.y > this.viewportH + 10) {
        if (allowDeposit && bottomDocY > scrollY + this.viewportH + 4) {
          const lowerCands = this.ledges.getLedgesAtX(f.x);
          let sumW = 0;
          const lowerList: { l: ActiveLedge; w: number }[] = [];
          for (const l of lowerCands) {
            if (l.isFixed || l.docTop <= scrollY + this.viewportH) continue;
            const ost = l.stored;
            if (ost.fill >= LEDGE_FULL_FILL) continue;
            if (f.x < l.docLeft + 1 || f.x > l.docRight - 1) continue;
            const w =
              (ost.unitCapacity / Math.max(1, this.meanCapacity)) *
              Math.pow(1 - ost.fill, BALANCE_ALPHA);
            if (w <= 0) continue;
            sumW += w;
            lowerList.push({ l, w });
          }
          let pickR = Math.random() * (sumW + groundW);
          let fedLedge = false;
          for (const entry of lowerList) {
            pickR -= entry.w;
            if (pickR <= 0) {
              const added = this.ledges.depositOnLedge(entry.l, f.x, f.radius * 0.72);
              if (added > 0.02) {
                entry.l.stored.caughtFlakes += 1;
                fedLedge = true;
              }
              break;
            }
          }
          if (!fedLedge && s.snowOnBottom && this.bottomCols.length > 0) {
            this.depositBottom(f.x, f.radius * (this.isMobile ? 0.55 : 0.72));
          }
        }
        this.flakes[i] = this.createFlake(false);
      }
    }

    // 2) Update document-space shed snow particles
    for (let i = this.shedParticles.length - 1; i >= 0; i--) {
      const p = this.shedParticles[i];
      const prevDocY = p.y;
      p.life += dt;
      p.vy += GRAVITY * dt;
      p.vx *= 0.992;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (
        p.life >= p.maxLife ||
        p.y > bottomDocY + 120 ||
        p.x < -60 ||
        p.x > this.docWidth + 60
      ) {
        this.releaseShedParticleAt(i);
        continue;
      }

      if (!p.noDeposit && s.accumulation && !this.snowplow.active && p.vy > 0) {
        let landed = false;
        const candidates = this.ledges.getLedgesAtX(p.x);
        for (const ledge of candidates) {
          if (ledge.isFixed || ledge.el === p.ignoreEl) continue;
          if (
            ledge.scrollHostLeft !== undefined &&
            ledge.scrollHostRight !== undefined &&
            (p.x < ledge.scrollHostLeft + 2 || p.x > ledge.scrollHostRight - 2)
          ) {
            continue;
          }
          if (p.x < ledge.docLeft + 2 || p.x > ledge.docRight - 2) continue;
          const col = Math.floor((p.x - ledge.docLeft) / COL_STEP);
          if (col < 0 || col >= ledge.stored.cols.length || ledge.stored.occ[col]) continue;
          const surfDocY = ledge.docTop - ledge.stored.cols[col];
          if (prevDocY <= surfDocY + 12 && p.y >= surfDocY - 2) {
            const added = this.ledges.depositOnLedge(ledge, p.x, p.radius * 0.4);
            if (added > 0.01) {
              this.releaseShedParticleAt(i);
              landed = true;
              break;
            }
          }
        }
        if (landed) continue;

        if (s.snowOnBottom && this.bottomCols.length > 0) {
          const bCol = Math.max(
            0,
            Math.min(this.bottomCols.length - 1, Math.floor(p.x / COL_STEP))
          );
          const groundDocY = bottomDocY - this.bottomCols[bCol];
          if (p.y >= groundDocY) {
            this.depositBottom(p.x, p.radius * 0.45);
            this.releaseShedParticleAt(i);
            continue;
          }
        }
      }
    }

    // 3) Interactive snowballs, snowmen, and Christmas trees
    this.stepSnowballs(dt, drag);
    this.stepSnowmen(dt);
    this.stepTrees(dt);
    if (!this.snowplow.active) {
      this.stepObjectInteractions(dt);
      this.separateSameSurfaceObjects(dt);
    }

    // 4) Surface-locked off-edge teleporting snowplow
    if (this.snowplow.active) {
      this.stepSnowplow(dt, scrollY);
    }
  }

  private stepSnowballs(dt: number, _drag: DragTarget | null) {
    const activeLedges = this.ledges.getActiveLedges();
    const bottomDocY = this.ledges.getBottomRow().docTop;
    let removedAny = false;

    for (let i = this.snowballs.length - 1; i >= 0; i--) {
      const b = this.snowballs[i];
      if (b.pushedOff) {
        if (b.vy !== 0 || b.y + b.radius < bottomDocY - 4) {
          b.vy += GRAVITY * dt;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.rotation += (b.vx * dt) / Math.max(8, b.radius);
        if (
          b.x < -b.radius - 36 ||
          b.x > this.docWidth + b.radius + 36 ||
          b.y > bottomDocY + 260
        ) {
          this.snowballs.splice(i, 1);
          removedAny = true;
        }
        continue;
      }
      if (b.riderTimer && b.riderTimer > 0) {
        b.riderTimer -= dt;
        if (b.riderTimer <= 0) {
          b.riderTimer = 0;
          b.riderActive = false;
          b.riderDriveVx = 0;
        }
      }
      if (b.rejectFlashTimer && b.rejectFlashTimer > 0) {
        b.rejectFlashTimer = Math.max(0, b.rejectFlashTimer - dt);
      }
      if (Math.abs(b.squash || 0) > 0.002 || Math.abs(b.squashVel || 0) > 0.002) {
        const sq = b.squash || 0;
        const sqv = b.squashVel || 0;
        const acc = -145 * sq - 13 * sqv;
        b.squashVel = sqv + acc * dt;
        b.squash = sq + b.squashVel * dt;
      }

      if (b.dragging) {
        b.riderActive = false;
        b.riderTimer = 0;
        b.fallStartY = null;
        this.growSnowballOnSurface(b);
        continue;
      }

      if (b.host instanceof HTMLElement) {
        const hostLedge = activeLedges.find((l) => l.el === b.host);
        if (!hostLedge || b.x < hostLedge.docLeft - 3 || b.x > hostLedge.docRight + 3) {
          b.host = null;
        }
      }

      const prevX = b.x;
      const prevY = b.y;
      const wasHost = b.host;

      b.vy += GRAVITY * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Track true downward free-fall start Y (distance-based, FPS-independent)
      if (!wasHost) {
        if (b.vy > 0) {
          if (b.fallStartY == null) {
            b.fallStartY = prevY;
          }
        } else {
          b.fallStartY = null;
        }
      } else {
        b.fallStartY = null;
      }

      if (b.x - b.radius < 0) {
        b.x = b.radius;
        b.vx = Math.abs(b.vx) > 24 ? Math.abs(b.vx) * RESTITUTION : 0;
      } else if (b.x + b.radius > this.docWidth) {
        b.x = this.docWidth - b.radius;
        b.vx = Math.abs(b.vx) > 24 ? -Math.abs(b.vx) * RESTITUTION : 0;
      }

      // Check snowman stacking BEFORE surface shatter so intentional assembly onto a snowman never shatters
      if (!b.riderActive && this.tryMergeSnowball(i)) {
        continue;
      }

      let resting = false;
      let shattered = false;

      const candidates = this.ledges.getLedgesAtX(b.x);
      for (const ledge of candidates) {
        if (ledge.isFixed) continue;
        if (b.x < ledge.docLeft - 2 || b.x > ledge.docRight + 2) continue;
        const surfY = ledge.docTop;
        if (b.vy >= 0 && prevY + b.radius <= surfY + 14 && b.y + b.radius >= surfY) {
          b.y = surfY - b.radius;
          const fallDist = b.fallStartY != null ? b.y - b.fallStartY : 0;
          const breakThreshold = this.getFallBreakHeight(b.radius);
          if (!b.riderActive && fallDist >= breakThreshold) {
            this.shatterSnowball(i, surfY);
            removedAny = true;
            shattered = true;
            break;
          }
          b.fallStartY = null;
          if (Math.abs(b.vy) > 95) {
            b.vy = -b.vy * RESTITUTION;
          } else {
            b.vy = 0;
            b.host = ledge.el;
            b.hostRelX = b.x - ledge.docLeft;
            resting = true;
          }
          break;
        }
      }
      if (shattered) continue;

      if (!resting && b.y + b.radius >= bottomDocY) {
        b.y = bottomDocY - b.radius;
        const fallDist = b.fallStartY != null ? b.y - b.fallStartY : 0;
        const breakThreshold = this.getFallBreakHeight(b.radius);
        if (!b.riderActive && fallDist >= breakThreshold) {
          this.shatterSnowball(i, bottomDocY);
          removedAny = true;
          continue;
        }
        b.fallStartY = null;
        if (Math.abs(b.vy) > 95) {
          b.vy = -b.vy * RESTITUTION;
        } else {
          b.vy = 0;
          b.host = 'bottom';
          resting = true;
        }
      }

      if (resting) {
        b.fallStartY = null;
        const rollDist = Math.abs(b.x - prevX);
        b.rotation += (b.x - prevX) / Math.max(6, b.radius);
        if (b.riderActive) {
          const goalVx = b.riderDriveVx || 0;
          b.vx += (goalVx - b.vx) * Math.min(1, dt * 7.5);
        } else {
          b.vx *= Math.pow(0.18, dt);
          if (Math.abs(b.vx) < 6) b.vx = 0;
        }
        if (rollDist > 0.2) {
          this.growSnowballOnSurface(b);
        }
        if (b.host instanceof HTMLElement) {
          const hostLedge = activeLedges.find((l) => l.el === b.host);
          if (hostLedge) b.hostRelX = b.x - hostLedge.docLeft;
        }
      } else {
        b.rotation += (b.vx * dt) / Math.max(8, b.radius);
        b.lastRollX = b.x;
      }

      if (!b.riderActive && this.tryMergeSnowball(i)) {
        continue;
      }
    }
    if (removedAny) {
      this.onStateChanged();
    }
  }

  private growSnowballOnSurface(b: Snowball) {
    const signedDx = b.x - b.lastRollX;
    const dx = Math.abs(signedDx);
    if (!Number.isFinite(dx) || dx < ROLL_SUBSTEP_PX) return;

    const dirSign = signedDx >= 0 ? 1 : -1;
    const steps = Math.min(16, Math.floor(dx / ROLL_SUBSTEP_PX));
    if (steps <= 0) return;

    const prevX = b.lastRollX;
    const consumedDx = steps * ROLL_SUBSTEP_PX;
    b.lastRollX = prevX + dirSign * consumedDx;
    if (!this.getSettings().accumulation) return;

    const bottomDocY = this.ledges.getBottomRow().docTop;
    let contactLedge: ActiveLedge | null = null;
    let onBottom = false;
    let surfaceY = 0;

    if (b.host instanceof HTMLElement) {
      const found = this.ledges.getActiveLedges().find((l) => l.el === b.host);
      if (found && b.x >= found.docLeft - 4 && b.x <= found.docRight + 4) {
        contactLedge = found;
        surfaceY = found.docTop;
      }
    } else if (this.getSettings().snowOnBottom && this.bottomCols.length > 0) {
      const bCol = Math.max(0, Math.min(this.bottomCols.length - 1, Math.floor(b.x / COL_STEP)));
      const driftH = this.bottomCols[bCol] || 0;
      const reach = Math.max(18, driftH + 10);
      if (
        b.host === 'bottom' ||
        (b.y + b.radius >= bottomDocY - reach && b.y - b.radius <= bottomDocY + 8)
      ) {
        onBottom = true;
        surfaceY = bottomDocY;
      }
    }

    if (!contactLedge && !onBottom) {
      for (const ledge of this.ledges.getLedgesAtX(b.x)) {
        if (ledge.isFixed || b.x < ledge.docLeft || b.x > ledge.docRight) continue;
        const col = Math.max(
          0,
          Math.min(ledge.stored.cols.length - 1, Math.floor((b.x - ledge.docLeft) / COL_STEP))
        );
        const driftH = ledge.stored.occ[col] ? 0 : ledge.stored.cols[col] || 0;
        const topReach = Math.max(16, driftH + 10);
        const ballBottom = b.y + b.radius;
        const ballTop = b.y - b.radius;
        if (ballBottom >= ledge.docTop - topReach && ballTop <= ledge.docTop + 16) {
          contactLedge = ledge;
          surfaceY = ledge.docTop;
          break;
        }
      }
    }

    if (!contactLedge && !onBottom) return;

    if (b.dragging) {
      b.rotation += (dirSign * consumedDx) / Math.max(6, b.radius);
    }

    const surface: SnowSurface = contactLedge
      ? { kind: 'ledge', ledge: contactLedge }
      : { kind: 'bottom' };

    // Max-radius snowball never eats snow when MAX_BALL_EATS_SNOW is false
    if (!MAX_BALL_EATS_SNOW && b.radius >= MAX_SNOWBALL_RADIUS - 0.001) {
      b.radius = MAX_SNOWBALL_RADIUS;
      if (this.debugEnabled) {
        const hw = Math.min(b.radius * FOOTPRINT_K, MAX_FOOTPRINT_HALF_WIDTH);
        const m = this.measureFootprintSnow(b.x, surface, hw);
        this.lastRollDebug = {
          r: b.radius,
          wanted: 0,
          room: 0,
          available: m.availableArea,
          taken: 0,
          driftBefore: m.totalDriftVolume,
          driftAfter: m.totalDriftVolume,
          halfWidth: hw,
        };
      }
      return;
    }

    // Fixed ROLL_SUBSTEP_PX increments guarantee bit-for-bit identical pickup at 30, 60, and 144 FPS
    const stepDx = ROLL_SUBSTEP_PX;
    let totalWanted = 0;
    let totalTaken = 0;
    let lastRoom = 0;
    let lastAvailable = 0;
    let lastHalfWidth = 0;
    const driftBefore = this.debugEnabled ? this.getSurfaceSnowVolume(surface) : 0;

    for (let s = 1; s <= steps; s++) {
      const curR = b.radius;
      const room = MAX_BALL_EATS_SNOW
        ? Infinity
        : Math.max(0, volumeOf(MAX_SNOWBALL_RADIUS) - volumeOf(curR));
      lastRoom = Number.isFinite(room) ? room : 0;
      if (room <= 0.001) break;

      const halfWidth = Math.min(curR * FOOTPRINT_K, MAX_FOOTPRINT_HALF_WIDTH);
      lastHalfWidth = halfWidth;
      const contactWidth = halfWidth * 2;
      const sampleX = prevX + dirSign * s * stepDx;
      const measured = this.measureFootprintSnow(sampleX, surface, halfWidth);
      lastAvailable = measured.availableArea;
      if (measured.availableArea <= 0 || measured.localHeight < SNOW_EPSILON) continue;

      const pickupDepthCap = curR * PICKUP_DEPTH_RATIO;
      const shallowLayer = measured.localHeight <= Math.max(MIN_PICKUP_HEIGHT, pickupDepthCap);
      const wanted =
        ROLL_PICKUP_K *
        stepDx *
        contactWidth *
        Math.min(measured.localHeight, pickupDepthCap);

      // On shallow remaining layers, clear cleanly down to bare ground instead of asymptotic decay
      const stepWanted = shallowLayer
        ? Math.max(wanted, stepDx * measured.localHeight * 2.5)
        : wanted;
      totalWanted += stepWanted;

      const maxByAvailable = shallowLayer
        ? measured.availableArea
        : measured.availableArea * MAX_TAKE_FRACTION_PER_STEP;
      const requested = Math.min(stepWanted, room, maxByAvailable);
      if (!Number.isFinite(requested) || requested <= 0.001) continue;

      const taken = this.takeSnow(sampleX, surface, halfWidth, requested, {
        allowShallowClear: shallowLayer,
        maxRoom: room,
      });
      if (taken > 0) {
        totalTaken += taken;
        // Exact conservation: snowball gains the exact snow volume removed from the drift
        b.radius = Math.min(MAX_SNOWBALL_RADIUS, radiusOf(volumeOf(curR) + taken));
        if (b.radius >= MAX_SNOWBALL_RADIUS - 0.01) {
          b.radius = MAX_SNOWBALL_RADIUS;
        }
        if (!b.dragging && surfaceY > 0) {
          b.y = surfaceY - b.radius;
        }
      }
    }

    if (this.debugEnabled) {
      const driftAfter = this.getSurfaceSnowVolume(surface);
      this.lastRollDebug = {
        r: b.radius,
        wanted: totalWanted,
        room: lastRoom,
        available: lastAvailable,
        taken: totalTaken,
        driftBefore,
        driftAfter,
        halfWidth: lastHalfWidth,
      };
    }
  }

  private getFallBreakHeight(radius: number): number {
    const base = FALL_BREAK_HEIGHT * BREAK_HEIGHT_MULTIPLIER;
    if (BREAK_HEIGHT_SIZE_FACTOR === 1.0) return base;
    return base * Math.pow(Math.max(0.5, radius / 20), BREAK_HEIGHT_SIZE_FACTOR - 1);
  }

  /**
   * Shatters a snowball that fell from >= FALL_BREAK_HEIGHT * BREAK_HEIGHT_MULTIPLIER:
   * scatters into many small snowplow-style snowflakes that fall and fade without
   * adding snow back to the drift heightmap, and removes the snowball cleanly.
   */
  private shatterSnowball(idx: number, impactY: number) {
    const b = this.snowballs[idx];
    if (!b) return;

    const count = Math.min(MAX_BREAK_PARTICLES, Math.max(12, Math.round(b.radius * 0.95)));
    const scatterR = Math.max(6, b.radius * 0.85);
    for (let k = 0; k < count; k++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * scatterR;
      const px = b.x + Math.cos(angle) * dist;
      const py = Math.min(impactY - 2, b.y + Math.sin(angle) * dist);
      // Match snowplow's crisp small white snowflake style (noDeposit: true -> falls & fades out)
      const dirSign = px >= b.x ? 1 : -1;
      const vx = dirSign * (30 + Math.random() * 115) + (Math.random() - 0.5) * 70;
      const vy = -55 - Math.random() * 115;
      const radius = 1.3 + Math.random() * 1.4;
      const alpha = 0.82 + Math.random() * 0.14;
      const maxLife = 0.52 + Math.random() * 0.42;
      this.spawnPooledParticle(px, py, vx, vy, radius, alpha, maxLife, true, null);
    }

    this.snowballs.splice(idx, 1);
  }

  private rejectStackAttempt(top: Snowball, lowerX: number) {
    if (top.rejectFlashTimer && top.rejectFlashTimer > 0.12) return;
    top.rejectFlashTimer = STACK_REJECT_FLASH_SEC;
    top.squash = 0.24;
    top.fallStartY = null;
    const away = top.x >= lowerX ? 1 : -1;
    top.vx = away * Math.max(85, Math.min(180, Math.abs(top.vx) * 0.5 + 85));
    top.vy = Math.min(top.vy, -95);
  }

  tryMergeSnowball(idx: number): boolean {
    const top = this.snowballs[idx];
    if (!top || top.dragging || top.riderActive) return false;

    // 1) Stacking a 3rd tier onto an existing 2-tier snowman
    for (const sm of this.snowmen) {
      if (sm.dragging || sm.tiers.length >= 3 || (sm.crushed || 0) > 0.15) continue;
      const smTopR = sm.tiers[sm.tiers.length - 1];
      const smTopY = this.getSnowmanTopY(sm);
      const dx = Math.abs(top.x - sm.x);
      const dy = Math.abs(top.y - (smTopY - top.radius * 0.5));
      if (dx < smTopR * 0.95 && dy < smTopR + top.radius && top.vy < 320) {
        const ratio = top.radius / Math.max(1, smTopR);
        if (ratio >= MIN_STACK_RATIO && ratio <= MAX_STACK_RATIO) {
          sm.tiers.push(Math.max(SNOWBALL_MIN_RADIUS, top.radius));
          sm.squash = 0;
          sm.waveTimer = 0;
          this.snowballs.splice(idx, 1);
          this.onStateChanged();
          return true;
        }
        // Mismatched size: reject cleanly with brief visual/physical feedback
        this.rejectStackAttempt(top, sm.x);
        return false;
      }
    }

    // 2) Stacking one snowball onto another to form a 2-tier snowman
    if (this.snowmen.length >= MAX_SNOWMEN) return false;
    for (let j = 0; j < this.snowballs.length; j++) {
      if (j === idx) continue;
      const base = this.snowballs[j];
      if (base.dragging || base.riderActive) continue;
      if (top.y >= base.y - 3 || top.vy > 380) continue;
      const dx = Math.abs(top.x - base.x);
      const dist = Math.hypot(top.x - base.x, top.y - base.y);
      if (dx < base.radius * 0.92 && dist <= base.radius + top.radius + 5) {
        const ratio = top.radius / Math.max(1, base.radius);
        if (ratio >= MIN_STACK_RATIO && ratio <= MAX_STACK_RATIO) {
          const bottomR = Math.max(SNOWBALL_MIN_RADIUS, base.radius);
          const upperR = Math.max(SNOWBALL_MIN_RADIUS, top.radius);
          // Anchor snowman strictly to the platform/floor baseline (independent of snow height)
          const activeLedge =
            base.host instanceof HTMLElement
              ? this.ledges.getActiveLedges().find((l) => l.el === base.host)
              : null;
          const baselineY =
            base.host === 'bottom'
              ? this.ledges.getBottomRow().docTop
              : activeLedge
                ? activeLedge.docTop
                : base.y + base.radius;
          const snowman: Snowman = {
            id: ++this.seq,
            x: base.x,
            y: baselineY,
            vx: 0,
            vy: 0,
            rot: 0,
            scale: 1,
            tiers: [bottomR, upperR],
            hatStyle: Math.random() < 0.65 ? 'tophat' : 'beanie',
            scarfColor: SCARF_COLORS[Math.floor(Math.random() * SCARF_COLORS.length)],
            noseDir: Math.random() < 0.5 ? 1 : -1,
            squash: 0,
            squashVel: 0,
            host: base.host,
            hostRelX: base.hostRelX,
            dragging: false,
          };
          this.snowmen.push(snowman);
          const hi = Math.max(idx, j);
          const lo = Math.min(idx, j);
          this.snowballs.splice(hi, 1);
          this.snowballs.splice(lo, 1);
          this.onStateChanged();
          return true;
        }
        // Mismatched size: reject cleanly without consuming either ball
        this.rejectStackAttempt(top, base.x);
        return false;
      }
    }
    return false;
  }

  getSnowmanTopY(sm: Snowman): number {
    let totalH = 0;
    for (let i = 0; i < sm.tiers.length; i++) {
      totalH += sm.tiers[i] * (i === 0 ? 2 : 1.62);
    }
    return sm.y - totalH;
  }

  /**
   * Shatters a snowman dropped/thrown from >= FALL_BREAK_HEIGHT * BREAK_HEIGHT_MULTIPLIER:
   * scatters into small snowplow-style snowflakes across all tiers without changing snowdrifts.
   */
  private shatterSnowman(idx: number, impactY: number) {
    const sm = this.snowmen[idx];
    if (!sm) return;

    const totalR = sm.tiers.reduce((acc, r) => acc + r, 0);
    const totalCount = Math.min(MAX_BREAK_PARTICLES, Math.max(16, Math.round(totalR * 0.95)));

    // Compute visual tier centers so flakes scatter naturally from the whole snowman silhouette
    const centers: { cy: number; r: number }[] = [];
    let curY = impactY;
    for (let t = 0; t < sm.tiers.length; t++) {
      const r = sm.tiers[t];
      const cy = t === 0 ? impactY - r : curY - r * 0.72;
      centers.push({ cy, r });
      curY = cy - r * 0.9;
    }

    for (let k = 0; k < totalCount; k++) {
      const tier = centers[k % centers.length];
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * Math.max(6, tier.r * 0.9);
      const px = sm.x + Math.cos(angle) * dist;
      const py = Math.min(impactY - 2, tier.cy + Math.sin(angle) * dist);
      const dirSign = px >= sm.x ? 1 : -1;
      const vx = dirSign * (35 + Math.random() * 125) + (Math.random() - 0.5) * 75;
      const vy = -60 - Math.random() * 125;
      const radius = 1.3 + Math.random() * 1.45;
      const alpha = 0.84 + Math.random() * 0.14;
      const maxLife = 0.52 + Math.random() * 0.44;
      this.spawnPooledParticle(px, py, vx, vy, radius, alpha, maxLife, true, null);
    }

    this.snowmen.splice(idx, 1);
  }

  private stepSnowmen(dt: number) {
    const activeLedges = this.ledges.getActiveLedges();
    const bottomDocY = this.ledges.getBottomRow().docTop;
    let removedAny = false;
    for (let i = this.snowmen.length - 1; i >= 0; i--) {
      const sm = this.snowmen[i];
      if (sm.pushedOff) {
        const halfW = Math.max(16, sm.tiers[0] || 16);
        if (sm.vy !== 0 || sm.y < bottomDocY - 4) {
          sm.vy += GRAVITY * dt;
          sm.rot += (sm.vx >= 0 ? 1 : -1) * 210 * dt;
        }
        sm.x += sm.vx * dt;
        sm.y += sm.vy * dt;
        if (
          sm.x < -halfW - 40 ||
          sm.x > this.docWidth + halfW + 40 ||
          sm.y > bottomDocY + 280
        ) {
          this.snowmen.splice(i, 1);
          removedAny = true;
        }
        continue;
      }

      // Keep snowmen completely static (no wobble, wave, sweat, hat tilt, or squash)
      sm.rot = 0;
      sm.rotVel = 0;
      sm.squash = 0;
      sm.squashVel = 0;
      sm.hatTilt = 0;
      sm.waveTimer = 0;
      sm.sweatTimer = 0;
      sm.crushed = 0;
      sm.crushedByBallId = null;
      sm.crushedTimer = 0;

      if (sm.dragging) {
        sm.fallStartY = null;
        continue;
      }

      // Snowmen always rest strictly on the level's baseline (platform or floor), independent of snow height
      if (sm.host instanceof HTMLElement) {
        const hostLedge = activeLedges.find((l) => l.el === sm.host);
        if (hostLedge && sm.x >= hostLedge.docLeft + 4 && sm.x <= hostLedge.docRight - 4) {
          sm.y = hostLedge.docTop;
          sm.vx = 0;
          sm.vy = 0;
          sm.fallStartY = null;
          continue;
        }
        sm.host = null;
      } else if (sm.host === 'bottom') {
        sm.y = bottomDocY;
        sm.vx = 0;
        sm.vy = 0;
        sm.fallStartY = null;
        continue;
      }

      const prevY = sm.y;
      const maxR = Math.max(14, ...sm.tiers);
      sm.vy += GRAVITY * dt;
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;

      if (sm.x - maxR < 0) {
        sm.x = maxR;
        sm.vx = Math.abs(sm.vx) > 24 ? Math.abs(sm.vx) * RESTITUTION : 0;
      } else if (sm.x + maxR > this.docWidth) {
        sm.x = this.docWidth - maxR;
        sm.vx = Math.abs(sm.vx) > 24 ? -Math.abs(sm.vx) * RESTITUTION : 0;
      }

      if (sm.vy > 0) {
        if (sm.fallStartY == null) {
          sm.fallStartY = prevY;
        }
      } else {
        sm.fallStartY = null;
      }

      let landed = false;
      let shattered = false;
      for (const ledge of this.ledges.getLedgesAtX(sm.x)) {
        if (ledge.isFixed || sm.x < ledge.docLeft + 8 || sm.x > ledge.docRight - 8) continue;
        if (sm.vy >= 0 && prevY <= ledge.docTop + 14 && sm.y >= ledge.docTop) {
          sm.y = ledge.docTop;
          const fallDist = sm.fallStartY != null ? sm.y - sm.fallStartY : 0;
          if (fallDist >= this.getFallBreakHeight(maxR) || sm.vy >= SNOWMAN_THROW_BREAK_VY) {
            this.shatterSnowman(i, ledge.docTop);
            removedAny = true;
            shattered = true;
            break;
          }
          sm.vx = 0;
          sm.vy = 0;
          sm.fallStartY = null;
          sm.host = ledge.el;
          sm.hostRelX = sm.x - ledge.docLeft;
          landed = true;
          break;
        }
      }
      if (shattered) continue;

      if (!landed && sm.y >= bottomDocY) {
        sm.y = bottomDocY;
        const fallDist = sm.fallStartY != null ? sm.y - sm.fallStartY : 0;
        if (fallDist >= this.getFallBreakHeight(maxR) || sm.vy >= SNOWMAN_THROW_BREAK_VY) {
          this.shatterSnowman(i, bottomDocY);
          removedAny = true;
          continue;
        }
        sm.vx = 0;
        sm.vy = 0;
        sm.fallStartY = null;
        sm.host = 'bottom';
      }
    }
    if (removedAny) {
      this.onStateChanged();
    }
  }

  private stepTrees(dt: number) {
    const activeLedges = this.ledges.getActiveLedges();
    const bottomDocY = this.ledges.getBottomRow().docTop;
    let removedAny = false;
    for (let i = this.trees.length - 1; i >= 0; i--) {
      const tr = this.trees[i];
      if (tr.pushedOff) {
        const halfW = Math.max(16, tr.width * 0.5);
        if (tr.vy !== 0 || tr.y < bottomDocY - 4) {
          tr.vy += GRAVITY * dt;
          tr.rot += (tr.vx >= 0 ? 1 : -1) * 190 * dt;
        }
        tr.x += tr.vx * dt;
        tr.y += tr.vy * dt;
        if (
          tr.x < -halfW - 40 ||
          tr.x > this.docWidth + halfW + 40 ||
          tr.y > bottomDocY + 280
        ) {
          this.trees.splice(i, 1);
          removedAny = true;
        }
        continue;
      }

      // Keep Christmas trees completely static (no wobble, sparkle, crush, or squash)
      tr.rot = 0;
      tr.rotVel = 0;
      tr.squash = 0;
      tr.squashVel = 0;
      tr.sparkleTimer = 0;
      tr.crushed = 0;
      tr.crushedByBallId = null;
      tr.crushedTimer = 0;

      if (tr.dragging) {
        continue;
      }

      if (tr.host instanceof HTMLElement) {
        const hostLedge = activeLedges.find((l) => l.el === tr.host);
        if (hostLedge && tr.x >= hostLedge.docLeft + 6 && tr.x <= hostLedge.docRight - 6) {
          tr.y = hostLedge.docTop;
          tr.vy = 0;
          continue;
        }
        tr.host = null;
      } else if (tr.host === 'bottom') {
        tr.y = bottomDocY;
        tr.vy = 0;
        continue;
      }

      const prevY = tr.y;
      const halfTreeW = Math.max(16, tr.width * 0.5);
      tr.x = Math.max(halfTreeW, Math.min(Math.max(halfTreeW, this.docWidth - halfTreeW), tr.x));
      tr.vy += GRAVITY * dt;
      tr.y += tr.vy * dt;

      let landed = false;
      for (const ledge of this.ledges.getLedgesAtX(tr.x)) {
        if (ledge.isFixed || tr.x < ledge.docLeft + 10 || tr.x > ledge.docRight - 10) continue;
        if (prevY <= ledge.docTop + 14 && tr.y >= ledge.docTop) {
          tr.y = ledge.docTop;
          tr.vy = 0;
          tr.host = ledge.el;
          tr.hostRelX = tr.x - ledge.docLeft;
          landed = true;
          break;
        }
      }

      if (!landed && tr.y >= bottomDocY) {
        tr.y = bottomDocY;
        tr.vy = 0;
        tr.host = 'bottom';
      }
    }
    if (removedAny) {
      this.onStateChanged();
    }
  }

  /**
   * Dissipative physical interactions for snowballs against static snowmen, Christmas trees,
   * and other snowballs. Uses smooth multi-circle colliders and pinch damping so a snowball
   * caught between objects never teleports or bounces endlessly.
   */
  private stepObjectInteractions(_dt: number) {
    const bottomDocY = this.ledges.getBottomRow().docTop;

    // Precompute static circle colliders per snowman and Christmas tree
    type StaticObstacle = { circles: { x: number; y: number; r: number }[] };
    const obstacles: StaticObstacle[] = [];

    for (const sm of this.snowmen) {
      if (sm.dragging || sm.pushedOff) continue;
      const circles: { x: number; y: number; r: number }[] = [];
      let curY = sm.y;
      for (let i = 0; i < sm.tiers.length; i++) {
        const r = sm.tiers[i];
        const cy = i === 0 ? sm.y - r : curY - r * 0.72;
        circles.push({ x: sm.x, y: cy, r: r * 0.94 });
        curY = cy - r * 0.9;
      }
      if (circles.length > 0) obstacles.push({ circles });
    }

    for (const tr of this.trees) {
      if (tr.dragging || tr.pushedOff) continue;
      const w = tr.width;
      const h = tr.height;
      obstacles.push({
        circles: [
          { x: tr.x, y: tr.y - h * 0.24, r: Math.max(8, w * 0.42) },
          { x: tr.x, y: tr.y - h * 0.54, r: Math.max(6, w * 0.31) },
          { x: tr.x, y: tr.y - h * 0.80, r: Math.max(4, w * 0.19) },
        ],
      });
    }

    // 1) Snowball <-> Static Obstacles (Snowmen & Christmas Trees)
    for (const b of this.snowballs) {
      if (b.pushedOff || b.dragging) continue;

      let contactCount = 0;
      let hitFromLeft = b.x <= b.radius + 1.5;
      let hitFromRight = b.x >= this.docWidth - b.radius - 1.5;
      let sumNx = 0;
      let sumNy = 0;
      let maxOverlap = 0;

      for (const obs of obstacles) {
        // Pick the deepest penetrating circle for this obstacle so one object counts once
        let bestOverlap = 0;
        let bestNx = 0;
        let bestNy = -1;

        for (const c of obs.circles) {
          const dx = b.x - c.x;
          const dy = b.y - c.y;
          const minDist = b.radius + c.r;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;

          const dist = Math.sqrt(distSq);
          const overlap = minDist - dist;
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            if (dist > 0.001) {
              bestNx = dx / dist;
              bestNy = dy / dist;
            } else {
              bestNx = b.x >= c.x ? 1 : -1;
              bestNy = -0.5;
            }
          }
        }

        if (bestOverlap > 0.01) {
          contactCount += 1;
          if (bestNx > 0.22) hitFromLeft = true;
          if (bestNx < -0.22) hitFromRight = true;
          sumNx += bestNx * bestOverlap;
          sumNy += bestNy * bestOverlap;
          if (bestOverlap > maxOverlap) maxOverlap = bestOverlap;
        }
      }

      if (contactCount === 0) continue;

      const pinched = contactCount >= 2 || (hitFromLeft && hitFromRight);
      const len = Math.hypot(sumNx, sumNy);
      let nx = len > 0.001 ? sumNx / len : 0;
      let ny = len > 0.001 ? sumNy / len : -1;

      // If symmetrically squeezed horizontally between two objects, push gently upward instead of oscillating X
      if (pinched && len < maxOverlap * 0.35) {
        nx = 0;
        ny = -1;
      }

      // Smooth bounded positional separation (never teleport across objects!)
      const pushDist = Math.min(maxOverlap, pinched ? 4.5 : 8);
      if (pinched) {
        // Only separate along non-conflicting axes when squeezed between two sides
        const onFloor = b.y + b.radius >= bottomDocY - 1.5;
        if (ny < -0.15) {
          b.y += ny * pushDist;
        } else if (!onFloor) {
          b.y += ny * pushDist * 0.5;
        }
        if (!(hitFromLeft && hitFromRight)) {
          b.x += nx * pushDist;
        }
      } else {
        b.x += nx * pushDist;
        b.y += ny * pushDist;
      }

      b.x = Math.max(b.radius, Math.min(this.docWidth - b.radius, b.x));
      if (b.y + b.radius > bottomDocY) {
        b.y = bottomDocY - b.radius;
        if (b.vy > 0) b.vy = 0;
      }

      // Strictly dissipative velocity response (never inject energy on contact!)
      const vn = b.vx * nx + b.vy * ny;
      if (pinched) {
        if (vn < 0) {
          b.vx -= vn * nx;
          b.vy -= vn * ny;
        }
        b.vx *= 0.4;
        if (Math.abs(b.vx) < 18) b.vx = 0;
        if (ny < -0.3 && Math.abs(b.vy) < 95) {
          b.vy = 0;
        }
      } else if (vn < 0) {
        const impactSpeed = -vn;
        const restitution = impactSpeed > 95 ? 0.36 : 0;
        b.vx -= (1 + restitution) * vn * nx;
        b.vy -= (1 + restitution) * vn * ny;
        if (impactSpeed <= 95) {
          b.vx *= 0.88;
          if (ny < -0.45 && Math.abs(b.vy) < 40) b.vy = 0;
        } else if (impactSpeed > 135) {
          b.squash = Math.max(b.squash || 0, Math.min(0.22, impactSpeed / 900));
          this.spawnSnowBurst(b.x - nx * b.radius * 0.6, b.y - ny * b.radius * 0.6, 5, 105);
        }
        if (Math.abs(b.vx) < 8) b.vx = 0;
      }
    }

    // 2) Snowball <-> Snowball dissipative bowling collisions
    for (let i = 0; i < this.snowballs.length; i++) {
      const a = this.snowballs[i];
      if (a.dragging || a.pushedOff) continue;
      for (let j = i + 1; j < this.snowballs.length; j++) {
        const b = this.snowballs[j];
        if (b.dragging || b.pushedOff) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDist * minDist || distSq < 0.001) continue;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = Math.min(minDist - dist, 8);

        const massA = Math.max(64, a.radius * a.radius);
        const massB = Math.max(64, b.radius * b.radius);
        const invSum = 1 / (massA + massB);

        const sepX = nx * overlap;
        a.x = Math.max(a.radius, Math.min(this.docWidth - a.radius, a.x - sepX * (massB * invSum)));
        b.x = Math.max(b.radius, Math.min(this.docWidth - b.radius, b.x + sepX * (massA * invSum)));
        if (!a.host || !b.host) {
          const sepY = ny * overlap;
          a.y = Math.min(bottomDocY - a.radius, a.y - sepY * (massB * invSum));
          b.y = Math.min(bottomDocY - b.radius, b.y + sepY * (massA * invSum));
        }

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal < 0) {
          const impactSpeed = Math.abs(velAlongNormal);
          const e = impactSpeed > 55 ? 0.5 : 0;
          const impulse = (-(1 + e) * velAlongNormal) / (1 / massA + 1 / massB);
          a.vx -= (impulse / massA) * nx;
          b.vx += (impulse / massB) * nx;
          if (!a.host) a.vy -= (impulse / massA) * ny * 0.6;
          if (!b.host) b.vy += (impulse / massB) * ny * 0.6;

          if (impactSpeed > 95) {
            const sq = Math.min(0.24, impactSpeed / 900);
            a.squash = Math.max(a.squash || 0, sq);
            b.squash = Math.max(b.squash || 0, sq);
            this.spawnSnowBurst((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, 5, 110);
          }
        }
      }
    }
  }

  spawnSnowBurst(docX: number, docY: number, count = 7, spreadVx = 130) {
    if (!Number.isFinite(docX) || !Number.isFinite(docY) || !Number.isFinite(spreadVx)) return;
    for (let k = 0; k < count && this.shedParticles.length < MAX_SHED_PARTICLES; k++) {
      this.spawnPooledParticle(
        docX + (Math.random() - 0.5) * 14,
        docY + (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * spreadVx * 2,
        -45 - Math.random() * 115,
        1.5 + Math.random() * 2.1,
        0.94,
        0.55 + Math.random() * 0.55,
        true,
        null
      );
    }
  }

  getSnowAmountAt(docX: number, docY: number): number {
    if (!this.getSettings().accumulation) return 0;
    const bottomDocY = this.ledges.getBottomRow().docTop;
    if (
      this.getSettings().snowOnBottom &&
      this.bottomCols.length > 0 &&
      Math.abs(docY - bottomDocY) < 26
    ) {
      const bCol = Math.max(0, Math.min(this.bottomCols.length - 1, Math.floor(docX / COL_STEP)));
      let best = 0;
      for (let o = -2; o <= 2; o++) {
        const idx = bCol + o;
        if (idx >= 0 && idx < this.bottomCols.length && this.bottomCols[idx] > best) {
          best = this.bottomCols[idx];
        }
      }
      if (best > 0) return best;
    }
    let bestLedgeSnow = 0;
    for (const ledge of this.ledges.getLedgesAtX(docX)) {
      if (ledge.isFixed) continue;
      if (Math.abs(docY - ledge.docTop) > 24) continue;
      if (docX < ledge.docLeft - 4 || docX > ledge.docRight + 4) continue;
      const center = Math.max(
        0,
        Math.min(ledge.stored.cols.length - 1, Math.floor((docX - ledge.docLeft) / COL_STEP))
      );
      for (let o = -2; o <= 2; o++) {
        const c = center + o;
        if (c >= 0 && c < ledge.stored.cols.length && !ledge.stored.occ[c]) {
          if (ledge.stored.cols[c] > bestLedgeSnow) bestLedgeSnow = ledge.stored.cols[c];
        }
      }
    }
    return bestLedgeSnow;
  }

  hasSnowAtPoint(docX: number, docY: number): boolean {
    return this.getSnowAmountAt(docX, docY) >= 2.0;
  }

  getWinterSceneSnapshot(enabled: boolean, paused: boolean): WinterSceneSnapshot {
    const activeLedges = this.ledges.getActiveLedges();
    const bottomRow = this.ledges.getBottomRow();

    const snowballs: WinterSnowballSnapshot[] = this.snowballs.map((b) => {
      let onSurface = false;
      let surfaceLeft = 0;
      let surfaceRight = this.docWidth;
      let surfaceY = bottomRow.docTop;

      if (b.host === 'bottom') {
        onSurface = true;
      } else if (b.host instanceof HTMLElement) {
        const l = activeLedges.find((a) => a.el === b.host);
        if (l) {
          onSurface = true;
          surfaceLeft = l.docLeft;
          surfaceRight = l.docRight;
          surfaceY = l.docTop;
        }
      }

      return {
        id: b.id,
        x: b.x,
        y: b.y,
        vx: b.vx,
        vy: b.vy,
        radius: b.radius,
        rotation: b.rotation,
        scale: b.scale,
        dragging: b.dragging,
        pushedOff: Boolean(b.pushedOff),
        onSurface,
        surfaceLeft,
        surfaceRight,
        surfaceY,
        rideable: b.radius >= RIDEABLE_SNOWBALL_MIN_RADIUS,
        fromPet: Boolean(b.fromPet),
      };
    });

    const snowmen: WinterSnowmanSnapshot[] = this.snowmen.map((sm) => ({
      id: sm.id,
      x: sm.x,
      y: sm.y,
      topY: this.getSnowmanTopY(sm),
      maxR: Math.max(...sm.tiers),
      dragging: sm.dragging,
      pushedOff: Boolean(sm.pushedOff),
      crushed: sm.crushed || 0,
      crushedByBallId: sm.crushedByBallId ?? null,
    }));

    const trees: WinterTreeSnapshot[] = this.trees.map((tr) => ({
      id: tr.id,
      x: tr.x,
      y: tr.y,
      width: tr.width,
      height: tr.height,
      dragging: tr.dragging,
      pushedOff: Boolean(tr.pushedOff),
      crushed: tr.crushed || 0,
    }));

    return {
      enabled,
      paused,
      snowballs,
      snowmen,
      trees,
      hasSnowAtPoint: (dx: number, dy: number) => this.hasSnowAtPoint(dx, dy),
      getSnowAmountAt: (dx: number, dy: number) => this.getSnowAmountAt(dx, dy),
    };
  }

  driveSnowball(ballId: number, targetVx: number, active: boolean): boolean {
    if (!Number.isFinite(targetVx)) return false;
    const b = this.snowballs.find((x) => x.id === ballId);
    if (!b || b.dragging || b.pushedOff) return false;
    b.riderActive = active;
    b.riderDriveVx = active ? Math.max(-260, Math.min(260, targetVx)) : 0;
    b.riderTimer = active ? 0.16 : 0;
    return true;
  }

  kickSnowball(ballId: number, impulseVx: number, impulseVy = 0): boolean {
    if (!Number.isFinite(impulseVx) || !Number.isFinite(impulseVy)) return false;
    const b = this.snowballs.find((x) => x.id === ballId);
    if (!b || b.dragging || b.pushedOff) return false;
    b.vx = Math.max(-680, Math.min(680, b.vx + impulseVx));
    if (impulseVy !== 0) {
      b.vy = Math.max(-520, Math.min(520, b.vy + impulseVy));
      if (impulseVy < -25) {
        b.host = null;
        b.fallStartY = null;
      }
    }
    b.squash = 0.22;
    this.spawnSnowBurst(b.x, b.y + b.radius * 0.5, 5, 110);
    return true;
  }

  spawnMiniSnowball(
    docX: number,
    docY: number,
    vx: number,
    vy: number,
    radius = 9.5,
    fromPet = true
  ): number | null {
    if (
      !Number.isFinite(docX) ||
      !Number.isFinite(docY) ||
      !Number.isFinite(vx) ||
      !Number.isFinite(vy) ||
      !Number.isFinite(radius)
    ) {
      return null;
    }
    const requestedR = Math.max(SNOWBALL_MIN_RADIUS, Math.min(14, radius));
    const requestedVol = volumeOf(requestedR);
    const halfWidth = Math.min(requestedR * FOOTPRINT_K, MAX_FOOTPRINT_HALF_WIDTH);

    const bottomDocY = this.ledges.getBottomRow().docTop;
    let host: HTMLElement | 'bottom' | null = null;
    let hostRelX = 0;
    let surfaceY = docY;
    let taken = 0;
    let clampedX = docX;

    if (Math.abs(docY - bottomDocY) < 26) {
      clampedX = Math.max(requestedR + 4, Math.min(this.docWidth - requestedR - 4, docX));
      taken = this.takeSnow(clampedX, { kind: 'bottom' }, halfWidth, requestedVol, {
        maxColumnFraction: 0.45,
      });
      host = 'bottom';
      hostRelX = clampedX;
      surfaceY = bottomDocY;
    } else {
      for (const l of this.ledges.getLedgesAtX(docX)) {
        if (!l.isFixed && Math.abs(docY - l.docTop) < 24) {
          clampedX = Math.max(l.docLeft + requestedR + 2, Math.min(l.docRight - requestedR - 2, docX));
          taken = this.takeSnow(clampedX, { kind: 'ledge', ledge: l }, halfWidth, requestedVol, {
            maxColumnFraction: 0.45,
          });
          host = l.el;
          hostRelX = clampedX - l.docLeft;
          surfaceY = l.docTop;
          break;
        }
      }
    }

    // If there wasn't enough snow at all, don't materialize a snowball out of thin air
    if (taken < volumeOf(SNOWBALL_MIN_RADIUS) * 0.2) return null;
    const r = Math.max(SNOWBALL_MIN_RADIUS, Math.min(requestedR, radiusOf(taken)));

    if (this.snowballs.length >= MAX_SNOWBALLS) {
      const oldestIdx = this.snowballs.findIndex((b) => !b.riderActive && !b.dragging && !b.fromPet);
      if (oldestIdx >= 0) {
        this.snowballs.splice(oldestIdx, 1);
      } else {
        const fallbackIdx = this.snowballs.findIndex((b) => !b.riderActive && !b.dragging);
        if (fallbackIdx >= 0) this.snowballs.splice(fallbackIdx, 1);
      }
    }

    const ball: Snowball = {
      id: ++this.seq,
      x: Math.max(r + 2, Math.min(this.docWidth - r - 2, clampedX)),
      y: surfaceY - r,
      vx: Math.max(-520, Math.min(520, vx)),
      vy: Math.max(-420, Math.min(420, vy)),
      radius: r,
      rotation: 0,
      scale: 1,
      lastRollX: clampedX,
      host: Math.abs(vy) < 15 ? host : null,
      hostRelX,
      dragging: false,
      squash: 0.14,
      fromPet,
    };
    this.snowballs.push(ball);
    this.spawnSnowBurst(ball.x, ball.y, 5, 85);
    this.onStateChanged();
    return ball.id;
  }

  spawnPetSnowman(docX: number, docY: number): number | null {
    if (!Number.isFinite(docX) || !Number.isFinite(docY)) return null;
    if (this.snowmen.length >= MAX_SNOWMEN) return null;
    const bottomR =
      (PET_SNOWMAN_BASE_MIN_R + Math.random() * PET_SNOWMAN_BASE_SPAN_R) * PET_SNOWMAN_SCALE;
    const headR = bottomR * PET_SNOWMAN_HEAD_RATIO;
    const ratio = headR / bottomR;
    if (ratio < MIN_STACK_RATIO || ratio > MAX_STACK_RATIO) return null;
    const clampedX = Math.max(bottomR + 8, Math.min(this.docWidth - bottomR - 8, docX));

    // Scoop snow and bind to host surface (bottom row or card ledge)
    const bottomDocY = this.ledges.getBottomRow().docTop;
    let host: HTMLElement | 'bottom' | null = null;
    let hostRelX = 0;
    let surfaceY = docY;
    if (Math.abs(docY - bottomDocY) < 26) {
      this.scoopBottom(clampedX, 20, 7.5);
      host = 'bottom';
      hostRelX = clampedX;
      surfaceY = bottomDocY;
    } else {
      for (const l of this.ledges.getLedgesAtX(clampedX)) {
        if (!l.isFixed && Math.abs(docY - l.docTop) < 22) {
          this.ledges.scoopFromLedge(l, clampedX, 18, 7.0);
          host = l.el;
          hostRelX = clampedX - l.docLeft;
          surfaceY = l.docTop;
          break;
        }
      }
    }

    const snowman: Snowman = {
      id: ++this.seq,
      x: clampedX,
      y: surfaceY,
      vx: 0,
      vy: 0,
      rot: 0,
      scale: 1,
      tiers: [bottomR, headR],
      hatStyle: Math.random() < 0.65 ? 'tophat' : 'beanie',
      scarfColor: SCARF_COLORS[Math.floor(Math.random() * SCARF_COLORS.length)],
      noseDir: Math.random() < 0.5 ? 1 : -1,
      squash: 0,
      squashVel: 0,
      host,
      hostRelX,
      dragging: false,
    };
    this.snowmen.push(snowman);
    this.spawnSnowBurst(snowman.x, snowman.y - bottomR * 1.15, 10, 115);
    this.onStateChanged();
    return snowman.id;
  }

  nudgeSnowman(snowmanId: number, _dir: 1 | -1, kind: 'pat' | 'sweat'): boolean {
    const sm = this.snowmen.find((x) => x.id === snowmanId);
    if (!sm || sm.dragging || sm.pushedOff) return false;
    // Snowmen stay completely static (no wobble, wave, squash, or sweat animation)
    if (kind === 'pat') {
      this.spawnSnowBurst(sm.x, this.getSnowmanTopY(sm) + 8, 4, 80);
    }
    return true;
  }

  shakeTree(treeId: number, _dir: 1 | -1, strength = 1): boolean {
    const tr = this.trees.find((x) => x.id === treeId);
    if (!tr || tr.dragging || tr.pushedOff) return false;
    const safeStrength = Number.isFinite(strength) ? Math.max(0.1, Math.min(5, strength)) : 1;
    // Trees stay completely static (only release a gentle snow burst)
    this.spawnSnowBurst(tr.x, tr.y - tr.height * 0.55, Math.round(5 * safeStrength), 110);
    return true;
  }

  tapInteractiveObject(
    kind: 'snowball' | 'snowman' | 'tree',
    id: number,
    clickDocX: number
  ) {
    if (kind === 'tree') {
      const tr = this.trees.find((x) => x.id === id);
      if (!tr || tr.pushedOff) return;
      const dir: 1 | -1 = clickDocX >= tr.x ? -1 : 1;
      this.shakeTree(tr.id, dir, 1.15);
    } else if (kind === 'snowball') {
      const b = this.snowballs.find((x) => x.id === id);
      if (!b || b.pushedOff) return;
      const pushDir = clickDocX >= b.x ? -1 : 1;
      this.kickSnowball(b.id, pushDir * (160 + b.radius * 2.2), -55);
    }
  }

  /**
   * Gently separates overlapping resting snowmen and Christmas trees on the same surface
   * so they stand shoulder-to-shoulder instead of clipping inside each other.
   */
  private separateSameSurfaceObjects(dt: number) {
    type StandingItem = {
      ref: Snowman | ChristmasTree;
      halfW: number;
      minX: number;
      maxX: number;
      ledgeLeft: number | null;
    };
    const activeLedges = this.ledges.getActiveLedges();
    const groups = new Map<HTMLElement | 'bottom', StandingItem[]>();

    const addItem = (ref: Snowman | ChristmasTree, halfW: number) => {
      if (ref.dragging || ref.pushedOff || !ref.host) return;
      let minX = halfW + 4;
      let maxX = this.docWidth - halfW - 4;
      let ledgeLeft: number | null = null;
      if (ref.host instanceof HTMLElement) {
        const l = activeLedges.find((a) => a.el === ref.host);
        if (!l) return;
        minX = l.docLeft + halfW + 2;
        maxX = l.docRight - halfW - 2;
        ledgeLeft = l.docLeft;
      }
      if (minX >= maxX) return;
      let arr = groups.get(ref.host);
      if (!arr) {
        arr = [];
        groups.set(ref.host, arr);
      }
      arr.push({ ref, halfW, minX, maxX, ledgeLeft });
    };

    for (const sm of this.snowmen) addItem(sm, Math.max(14, sm.tiers[0] || 16) * 0.92);
    for (const tr of this.trees) addItem(tr, Math.max(14, tr.width * 0.45));

    const pushStrength = Math.min(1, dt * 10);
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => a.ref.x - b.ref.x || a.ref.id - b.ref.id);
      for (let i = 0; i < list.length - 1; i++) {
        const a = list[i];
        const b = list[i + 1];
        const minGap = a.halfW + b.halfW + 2;
        const dx = b.ref.x - a.ref.x;
        if (dx < minGap) {
          const overlap = (minGap - dx) * 0.5 * pushStrength;
          a.ref.x = Math.max(a.minX, a.ref.x - overlap);
          b.ref.x = Math.min(b.maxX, b.ref.x + overlap);
          if (a.ledgeLeft !== null) a.ref.hostRelX = a.ref.x - a.ledgeLeft;
          if (b.ledgeLeft !== null) b.ref.hostRelX = b.ref.x - b.ledgeLeft;
        }
      }
    }
  }

  addTree(scrollY = 0): boolean {
    if (this.trees.length >= MAX_TREES) return false;
    const bottomDocY = this.ledges.getBottomRow().docTop;
    const ledges = this.ledges
      .getActiveLedges()
      .filter(
        (l) =>
          !l.isFixed &&
          l.docTop > scrollY + 70 &&
          l.docTop < scrollY + this.viewportH - 60 &&
          l.width >= 140
      );

    let x = this.docWidth * (0.18 + Math.random() * 0.64);
    let y = bottomDocY;
    let hostRelX = 0;

    if (ledges.length > 0) {
      const pick = ledges[Math.floor(Math.random() * ledges.length)];
      hostRelX = 28 + Math.random() * Math.max(20, pick.width - 56);
      x = pick.docLeft + hostRelX;
      y = pick.docTop;
    }

    const h = 42 + Math.random() * 14;
    this.trees.push({
      id: ++this.seq,
      x,
      y: y - 40,
      vx: 0,
      vy: 0,
      rot: 0,
      scale: 1,
      height: h,
      width: h * 0.72,
      phase: Math.random() * Math.PI * 2,
      squash: 0,
      squashVel: 0,
      host: null,
      hostRelX,
      dragging: false,
    });
    this.onStateChanged();
    return true;
  }

  clearSnowballs() {
    this.snowballs = [];
    this.onStateChanged();
  }

  clearAllObjects() {
    this.snowballs = [];
    this.snowmen = [];
    this.trees = [];
    this.onStateChanged();
  }

  private ledgeHasSnow(ledge: ActiveLedge, threshold = 0.55): boolean {
    const cols = ledge.stored.cols;
    const occ = ledge.stored.occ;
    for (let i = 0; i < cols.length; i++) {
      if (!occ[i] && cols[i] >= threshold) return true;
    }
    return false;
  }

  private ledgeHasObjects(ledge: ActiveLedge): boolean {
    if (ledge.isFixed) return false;
    for (const b of this.snowballs) {
      if (b.pushedOff) continue;
      if (
        b.host === ledge.el ||
        (Math.abs(b.y + b.radius - ledge.docTop) < 30 &&
          b.x >= ledge.docLeft - 16 &&
          b.x <= ledge.docRight + 16)
      ) {
        return true;
      }
    }
    for (const sm of this.snowmen) {
      if (sm.pushedOff) continue;
      if (
        sm.host === ledge.el ||
        (Math.abs(sm.y - ledge.docTop) < 30 &&
          sm.x >= ledge.docLeft - 16 &&
          sm.x <= ledge.docRight + 16)
      ) {
        return true;
      }
    }
    for (const tr of this.trees) {
      if (tr.pushedOff) continue;
      if (
        tr.host === ledge.el ||
        (Math.abs(tr.y - ledge.docTop) < 30 &&
          tr.x >= ledge.docLeft - 16 &&
          tr.x <= ledge.docRight + 16)
      ) {
        return true;
      }
    }
    return false;
  }

  private bottomHasSnow(threshold = 0.55): boolean {
    for (let i = 0; i < this.bottomCols.length; i++) {
      if (this.bottomCols[i] >= threshold) return true;
    }
    return false;
  }

  private bottomHasObjects(): boolean {
    const bottomDocY = this.ledges.getBottomRow().docTop;
    for (const b of this.snowballs) {
      if (!b.pushedOff && (b.host === 'bottom' || Math.abs(b.y + b.radius - bottomDocY) < 30)) {
        return true;
      }
    }
    for (const sm of this.snowmen) {
      if (!sm.pushedOff && (sm.host === 'bottom' || Math.abs(sm.y - bottomDocY) < 30)) {
        return true;
      }
    }
    for (const tr of this.trees) {
      if (!tr.pushedOff && (tr.host === 'bottom' || Math.abs(tr.y - bottomDocY) < 30)) {
        return true;
      }
    }
    return false;
  }

  private spawnObjectPlowSpray(docX: number, docY: number, dir: 1 | -1, count: number) {
    for (let k = 0; k < count && this.shedParticles.length < 380; k++) {
      this.shedParticles.push({
        x: docX + (Math.random() - 0.5) * 18,
        y: docY - 6 - Math.random() * 24,
        vx: dir * (70 + Math.random() * 160) + (Math.random() - 0.5) * 60,
        vy: -75 - Math.random() * 125,
        radius: 1.6 + Math.random() * 2.1,
        alpha: 0.94,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        ignoreEl: null,
        noDeposit: true,
      });
    }
  }

  /**
   * Groups contiguous snowy/occupied surfaces (`gap <= maxBridgeGap` so wheels NEVER hang in empty air!)
   * using Y-band clustering first (`|ly - bandY| <= 10`) and left-to-right X sorting within each band,
   * so buttons with slight height differences (e.g. `[☀️]` 38px & `[Discord ↗]` 42px) form one clean row,
   * ordered bottom-to-top: bottom footer -> lower rows -> upper rows -> fixed header!
   */
  private buildPlowRoute(
    plowW: number,
    threshold = 0.55,
    includeFallback = true
  ): PlowRouteSegment[] {
    const bottomRow = this.ledges.getBottomRow();
    const maxBridgeGap = Math.min(52, plowW * 0.85);
    const minDrivableWidth = 24;

    const groupLedges = (list: ActiveLedge[], isFixed: boolean): PlowRouteSegment[] => {
      if (list.length === 0) return [];

      // 1) Cluster into horizontal Y-bands (`<= 10px` tolerance) so 38px icon buttons & 42px pills merge!
      const byY = [...list].sort((a, b) => {
        const ya = isFixed ? a.fixedTop : a.docTop;
        const yb = isFixed ? b.fixedTop : b.docTop;
        return ya - yb;
      });

      const bands: { avgY: number; items: ActiveLedge[] }[] = [];
      for (const l of byY) {
        const ly = isFixed ? l.fixedTop : l.docTop;
        let placed = false;
        for (let b = bands.length - 1; b >= 0; b--) {
          if (Math.abs(ly - bands[b].avgY) <= 10) {
            const items = bands[b].items;
            bands[b].avgY = (bands[b].avgY * items.length + ly) / (items.length + 1);
            items.push(l);
            placed = true;
            break;
          }
        }
        if (!placed) {
          bands.push({ avgY: ly, items: [l] });
        }
      }

      // 2) Sort each Y-band strictly left-to-right and merge adjacent ledges across small button gaps
      const rawGroups: PlowRouteSegment[] = [];
      for (const band of bands) {
        band.items.sort((a, b) => {
          const xa = isFixed ? a.fixedLeft : a.docLeft;
          const xb = isFixed ? b.fixedLeft : b.docLeft;
          return xa - xb;
        });

        for (const l of band.items) {
          const ly = isFixed ? l.fixedTop : l.docTop;
          const lLeft = isFixed ? l.fixedLeft : l.docLeft;
          const lRight = lLeft + l.width;

          const prevSeg = rawGroups.length > 0 ? rawGroups[rawGroups.length - 1] : null;
          if (
            prevSeg &&
            Math.abs(ly - prevSeg.surfaceY) <= 10 &&
            lLeft <= prevSeg.surfaceRight + maxBridgeGap &&
            lRight >= prevSeg.surfaceLeft - maxBridgeGap
          ) {
            prevSeg.surfaceLeft = Math.min(prevSeg.surfaceLeft, lLeft);
            prevSeg.surfaceRight = Math.max(prevSeg.surfaceRight, lRight);
            prevSeg.ledges.push(l);
          } else {
            rawGroups.push({
              kind: 'ledges',
              isFixed,
              surfaceY: ly,
              surfaceLeft: lLeft,
              surfaceRight: lRight,
              ledges: [l],
            });
          }
        }
      }

      const valid: PlowRouteSegment[] = [];
      for (const seg of rawGroups) {
        if (seg.surfaceRight - seg.surfaceLeft >= minDrivableWidth) {
          valid.push(seg);
        } else {
          for (const orphan of seg.ledges) {
            orphan.stored.cols.fill(0);
            orphan.stored.dirty = true;
          }
        }
      }

      return valid;
    };

    const fixedTargets: ActiveLedge[] = [];
    const docTargets: ActiveLedge[] = [];
    for (const l of this.ledges.getActiveLedges()) {
      const alwaysPlowFeature = includeFallback && l.el.classList.contains('feature-pill-card');
      if (!alwaysPlowFeature && !this.ledgeHasSnow(l, threshold) && !this.ledgeHasObjects(l)) {
        continue;
      }
      if (l.isFixed) fixedTargets.push(l);
      else docTargets.push(l);
    }

    const queue: PlowRouteSegment[] = [
      ...groupLedges(fixedTargets, true),
      ...groupLedges(docTargets, false),
    ];

    if (
      (this.getSettings().snowOnBottom && this.bottomHasSnow(threshold)) ||
      this.bottomHasObjects()
    ) {
      queue.push({
        kind: 'bottom',
        isFixed: false,
        surfaceY: bottomRow.docTop,
        surfaceLeft: 0,
        surfaceRight: this.docWidth,
        ledges: [],
      });
    }

    if (queue.length === 0 && includeFallback) {
      queue.push({
        kind: 'bottom',
        isFixed: false,
        surfaceY: bottomRow.docTop,
        surfaceLeft: 0,
        surfaceRight: this.docWidth,
        ledges: [],
      });
    }

    // Clear from bottom to top (footer -> lower rows -> upper rows -> header)
    queue.reverse();
    return queue;
  }

  private mountPlowSegment(index: number, dir: 1 | -1) {
    const sp = this.snowplow;
    const seg = sp.routeQueue[index];
    const plowW = NewYearDecorDOM.getPlowWidthPx(this.viewportW);
    const segW = Math.max(1, seg.surfaceRight - seg.surfaceLeft);

    sp.routeIndex = index;
    sp.dir = dir;
    sp.isFixed = seg.isFixed;
    sp.surfaceLeft = seg.surfaceLeft;
    sp.surfaceRight = seg.surfaceRight;
    sp.surfaceY = seg.surfaceY;
    sp.localX = dir === 1 ? -plowW - 6 : segW + 6;
    sp.prevLocalX = sp.localX;
    sp.jumpOffset = 0;
    sp.pileVolume = 0;
    sp.pushingSnow = 0;
  }

  /**
   * Starts snowplow using deterministic alternating state `nextStartDir` (+1 <-> -1),
   * teleporting invisibly off-edge between segments with zero mid-air flight.
   */
  startSnowplow(): boolean {
    this.isMobile = isMobileViewport(this.viewportW);
    const plowW = NewYearDecorDOM.getPlowWidthPx(this.viewportW);
    const queue = this.buildPlowRoute(plowW, 0.45, true);

    const sp = this.snowplow;
    const startDir = sp.nextStartDir;
    sp.nextStartDir = startDir === 1 ? -1 : 1; // Flip deterministic state for the next run!

    sp.active = true;
    sp.suckedByHole = false;
    sp.catchUpDone = false;
    sp.vortexRot = 0;
    sp.vortexScale = 1;
    sp.speed = getPlowSpeed(this.viewportW);
    sp.routeQueue = queue;
    this.mountPlowSegment(0, startDir);

    this.onStateChanged();
    return true;
  }

  toggleSnowplow(): boolean {
    if (this.snowplow.active) {
      this.snowplow.active = false;
      this.snowplow.suckedByHole = false;
      this.snowplow.catchUpDone = false;
      this.snowplow.routeQueue = [];
      this.snowplow.pushingSnow = 0;
      this.snowplow.pileVolume = 0;
      this.onStateChanged();
      return false;
    }
    return this.startSnowplow();
  }

  private advanceToNextSegmentOrFinish() {
    const sp = this.snowplow;
    for (let nextIdx = sp.routeIndex + 1; nextIdx < sp.routeQueue.length; nextIdx++) {
      const candidate = sp.routeQueue[nextIdx];
      if (candidate.kind === 'bottom') {
        if (this.bottomHasSnow(0.35) || this.bottomHasObjects() || sp.routeQueue.length === 1) {
          const nextDir: 1 | -1 = sp.dir === 1 ? -1 : 1;
          this.mountPlowSegment(nextIdx, nextDir);
          return;
        }
      } else {
        const connected = candidate.ledges.filter(
          (l) =>
            !this.ledges.isElementHidden(l.el) &&
            (this.ledgeHasSnow(l, 0.35) || this.ledgeHasObjects(l))
        );
        if (connected.length > 0) {
          const nextDir: 1 | -1 = sp.dir === 1 ? -1 : 1;
          this.mountPlowSegment(nextIdx, nextDir);
          return;
        }
      }
    }

    // One catch-up pass if new snow landed on top/other buttons while plowing upward
    if (!sp.catchUpDone) {
      sp.catchUpDone = true;
      const plowW = NewYearDecorDOM.getPlowWidthPx(this.viewportW);
      const catchUpQueue = this.buildPlowRoute(plowW, 0.45, false);
      if (catchUpQueue.length > 0) {
        const nextDir: 1 | -1 = sp.dir === 1 ? -1 : 1;
        sp.routeQueue = catchUpQueue;
        this.mountPlowSegment(0, nextDir);
        return;
      }
    }

    sp.active = false;
    sp.suckedByHole = false;
    sp.catchUpDone = false;
    sp.routeQueue = [];
    sp.pileVolume = 0;
    sp.pushingSnow = 0;
    this.onStateChanged();
  }

  private stepSnowplow(dt: number, scrollY: number) {
    const sp = this.snowplow;
    const seg = sp.routeQueue[sp.routeIndex];
    if (!seg) {
      sp.active = false;
      this.onStateChanged();
      return;
    }

    const plowW = NewYearDecorDOM.getPlowWidthPx(this.viewportW);
    const speed = getPlowSpeed(this.viewportW);
    sp.speed = speed;

    // Live-sync surface geometry every frame so resizing/moving elements never leave wheels in air!
    if (seg.kind === 'bottom') {
      const bottomRow = this.ledges.getBottomRow();
      seg.surfaceLeft = 0;
      seg.surfaceRight = this.docWidth;
      seg.surfaceY = bottomRow.docTop;
      sp.surfaceLeft = 0;
      sp.surfaceRight = this.docWidth;
      sp.surfaceY = bottomRow.docTop;
    } else {
      const liveLedges = seg.ledges.filter((l) => !this.ledges.isElementHidden(l.el));
      if (liveLedges.length === 0) {
        this.advanceToNextSegmentOrFinish();
        return;
      }
      let minL = Infinity;
      let maxR = -Infinity;
      for (const l of liveLedges) {
        const lx = seg.isFixed ? l.fixedLeft : l.docLeft;
        const lr = lx + l.width;
        if (lx < minL) minL = lx;
        if (lr > maxR) maxR = lr;
      }
      seg.surfaceLeft = minL;
      seg.surfaceRight = maxR;
      sp.surfaceLeft = minL;
      sp.surfaceRight = maxR;

      const worldCenterX = seg.surfaceLeft + sp.localX + plowW * 0.5;
      let bestLedge = liveLedges[0];
      let bestDist = Infinity;
      for (const l of liveLedges) {
        const lx = seg.isFixed ? l.fixedLeft : l.docLeft;
        const lr = lx + l.width;
        const d = worldCenterX < lx ? lx - worldCenterX : worldCenterX > lr ? worldCenterX - lr : 0;
        if (d < bestDist) {
          bestDist = d;
          bestLedge = l;
        }
      }
      sp.surfaceY = seg.isFixed ? bestLedge.fixedTop : bestLedge.docTop;
      seg.surfaceY = sp.surfaceY;
    }

    const segW = Math.max(1, sp.surfaceRight - sp.surfaceLeft);
    const prevLocalX = sp.localX;
    const nextLocalX = prevLocalX + sp.dir * speed * dt;
    sp.prevLocalX = prevLocalX;
    sp.localX = nextLocalX;
    sp.wheelAngle += (speed * dt) / 6.5;
    sp.jumpOffset = 0;

    // Push snowballs, snowmen, and Christmas trees ahead of the snowplow blade as a
    // shoulder-to-shoulder non-overlapping army all the way off the map!
    const bladeFrac = sp.dir === 1 ? 0.84 : 0.16;
    const prevBladeWorldX = sp.surfaceLeft + prevLocalX + plowW * bladeFrac;
    const bladeWorldX = sp.surfaceLeft + nextLocalX + plowW * bladeFrac;

    if (!sp.isFixed) {
      type ArmyMember = {
        kind: 'snowball' | 'snowman' | 'tree';
        ref: Snowball | Snowman | ChristmasTree;
        halfW: number;
      };

      const hostSet =
        seg.kind === 'ledges' ? new Set<HTMLElement>(seg.ledges.map((l) => l.el)) : null;
      const army: ArmyMember[] = [];

      for (const b of this.snowballs) {
        if (b.pushedOff || b.dragging) continue;
        const onSurf =
          (seg.kind === 'bottom' && b.host === 'bottom') ||
          (hostSet && b.host instanceof HTMLElement && hostSet.has(b.host)) ||
          (Math.abs(b.y + b.radius - sp.surfaceY) < 34 &&
            b.x >= sp.surfaceLeft - b.radius - 12 &&
            b.x <= sp.surfaceRight + b.radius + 12);
        if (onSurf) {
          army.push({ kind: 'snowball', ref: b, halfW: b.radius });
        }
      }

      for (const sm of this.snowmen) {
        if (sm.pushedOff || sm.dragging) continue;
        const hw = Math.max(14, sm.tiers[0] || 16) * 0.92;
        const onSurf =
          (seg.kind === 'bottom' && sm.host === 'bottom') ||
          (hostSet && sm.host instanceof HTMLElement && hostSet.has(sm.host)) ||
          (Math.abs(sm.y - sp.surfaceY) < 34 &&
            sm.x >= sp.surfaceLeft - hw - 12 &&
            sm.x <= sp.surfaceRight + hw + 12);
        if (onSurf) {
          army.push({ kind: 'snowman', ref: sm, halfW: hw });
        }
      }

      for (const tr of this.trees) {
        if (tr.pushedOff || tr.dragging) continue;
        const hw = Math.max(14, tr.width * 0.45);
        const onSurf =
          (seg.kind === 'bottom' && tr.host === 'bottom') ||
          (hostSet && tr.host instanceof HTMLElement && hostSet.has(tr.host)) ||
          (Math.abs(tr.y - sp.surfaceY) < 34 &&
            tr.x >= sp.surfaceLeft - hw - 12 &&
            tr.x <= sp.surfaceRight + hw + 12);
        if (onSurf) {
          army.push({ kind: 'tree', ref: tr, halfW: hw });
        }
      }

      if (army.length > 0) {
        // Sort in travel direction: nearest to the blade first, front of the army last
        army.sort((a, b) =>
          sp.dir === 1
            ? a.ref.x - b.ref.x || a.ref.id - b.ref.id
            : b.ref.x - a.ref.x || a.ref.id - b.ref.id
        );

        const bladeFrontX = bladeWorldX + sp.dir * 6;
        const backCatchMargin = plowW * 0.85;
        let frontCursor = bladeFrontX;
        let pushedCount = 0;

        for (const member of army) {
          const obj = member.ref;
          const prevX = obj.x;
          let wasPushed = false;

          if (sp.dir === 1) {
            const minCenterX = frontCursor + member.halfW + 2;
            if (obj.x < minCenterX && obj.x >= prevBladeWorldX - backCatchMargin) {
              obj.x = minCenterX;
              wasPushed = true;
            }
          } else {
            const maxCenterX = frontCursor - member.halfW - 2;
            if (obj.x > maxCenterX && obj.x <= prevBladeWorldX + backCatchMargin) {
              obj.x = maxCenterX;
              wasPushed = true;
            }
          }

          if (wasPushed) {
            pushedCount++;
            frontCursor = obj.x + sp.dir * member.halfW;
            const movedDx = obj.x - prevX;

            if (member.kind === 'snowball') {
              const b = obj as Snowball;
              b.rotation += movedDx / Math.max(8, b.radius);
              b.lastRollX = b.x;
              b.vx = 0;
              b.vy = 0;
              b.y = sp.surfaceY - b.radius;
            } else if (member.kind === 'snowman') {
              const sm = obj as Snowman;
              sm.y = sp.surfaceY;
              sm.vy = 0;
              sm.rot = 0;
            } else {
              const tr = obj as ChristmasTree;
              tr.y = sp.surfaceY;
              tr.vy = 0;
              tr.rot = 0;
            }

            // Sync hostRelX while still on a ledge
            if (seg.kind === 'ledges' && obj.host instanceof HTMLElement) {
              const hostL = seg.ledges.find((l) => l.el === obj.host);
              if (hostL) obj.hostRelX = obj.x - hostL.docLeft;
            }

            // Once pushed past the far edge of the surface, launch smoothly off the map!
            const pastRight =
              sp.dir === 1 &&
              (seg.kind === 'bottom'
                ? obj.x + member.halfW >= this.docWidth - 2
                : obj.x > sp.surfaceRight + 4);
            const pastLeft =
              sp.dir === -1 &&
              (seg.kind === 'bottom'
                ? obj.x - member.halfW <= 2
                : obj.x < sp.surfaceLeft - 4);

            if (pastRight || pastLeft) {
              obj.pushedOff = true;
              obj.host = null;
              if (seg.kind === 'bottom') {
                // Keep marching horizontally straight off the edge of the screen!
                obj.vx = sp.dir * speed;
                obj.vy = 0;
              } else {
                // Tip off the card edge and tumble cleanly off the bottom/side of the map!
                obj.vx = sp.dir * Math.max(360, speed * 0.48);
                obj.vy = -105;
              }
            }
          }
        }

        if (pushedCount > 0) {
          sp.pileVolume = Math.min(1, Math.max(sp.pileVolume, 0.35 + pushedCount * 0.12));
        }
      }
    }

    const sweepDist = Math.abs(bladeWorldX - prevBladeWorldX);
    const steps = Math.max(1, Math.ceil(sweepDist / 8));
    let clearedAmount = 0;
    for (let s = 1; s <= steps; s++) {
      const wx = prevBladeWorldX + ((bladeWorldX - prevBladeWorldX) * s) / steps;
      if (seg.kind === 'bottom') {
        clearedAmount += this.scoopBottom(wx, 16, 999);
      } else {
        for (const l of seg.ledges) {
          const lx = seg.isFixed ? l.fixedLeft : l.docLeft;
          if (wx >= lx - 16 && wx <= lx + l.width + 16) {
            const docEquivX = l.docLeft + (wx - lx);
            clearedAmount += this.ledges.scoopFromLedge(l, docEquivX, 16, 999);
          }
        }
      }
    }

    if (clearedAmount > 0.05) {
      sp.pileVolume = Math.min(1, sp.pileVolume + clearedAmount * 0.00085);
    }
    sp.pushingSnow += (sp.pileVolume - sp.pushingSnow) * Math.min(1, dt * 8);

    if (
      clearedAmount > 0.5 &&
      this.shedParticles.length < 280 &&
      bladeWorldX >= sp.surfaceLeft &&
      bladeWorldX <= sp.surfaceRight
    ) {
      const partDocY = sp.isFixed ? scrollY + sp.surfaceY : sp.surfaceY;
      this.spawnPooledParticle(
        bladeWorldX - sp.dir * (6 + Math.random() * 12),
        partDocY - 18 - Math.random() * 10,
        -sp.dir * (25 + Math.random() * 55),
        -50 - Math.random() * 65,
        1.3 + Math.random() * 1.3,
        0.85,
        0.45 + Math.random() * 0.3,
        true,
        null
      );
    }

    // Once the entire snowplow has exited past the far edge of the surface (100% clipped/invisible),
    // guarantee zero residual crumbs on the plowed segment and teleport to the next surface!
    const exitedRight = sp.dir === 1 && nextLocalX > segW + 6;
    const exitedLeft = sp.dir === -1 && nextLocalX < -plowW - 6;
    if (exitedRight || exitedLeft) {
      if (seg.kind === 'bottom') {
        this.bottomCols.fill(0);
        this.bottomDirty = true;
      } else {
        for (const l of seg.ledges) {
          l.stored.cols.fill(0);
          l.stored.dirty = true;
        }
      }
      this.advanceToNextSegmentOrFinish();
    }
  }

  depositBottom(x: number, amount: number) {
    this.ensureBottomProfile();
    const center = Math.floor(x / COL_STEP);
    const spread = 3;
    const maxH = this.getBottomMaxH();
    const invBaseMax = 1 / Math.max(1, maxH);
    const jitter = 0.88 + Math.random() * 0.24;
    let changed = false;

    for (let o = -spread; o <= spread; o++) {
      const idx = center + o;
      if (idx < 0 || idx >= this.bottomCols.length) continue;
      const w = Math.exp(-(o * o) / 4.2);
      const cap = this.bottomMaxCols[idx] ?? maxH;
      const hillAffinity = 0.85 + 0.18 * (cap * invBaseMax);
      const next = Math.min(cap, this.bottomCols[idx] + amount * w * jitter * hillAffinity);
      if (next !== this.bottomCols[idx]) {
        this.bottomCols[idx] = next;
        changed = true;
      }
    }
    if (changed) {
      this.ledges.relaxColumnsLocal(this.bottomCols, center, 7, undefined, this.bottomMaxCols);
      this.bottomDirty = true;
    }
  }

  private getSurfaceSnowVolume(surface: SnowSurface): number {
    const cols = surface.kind === 'bottom' ? this.bottomCols : surface.ledge.stored.cols;
    const occ = surface.kind === 'bottom' ? undefined : surface.ledge.stored.occ;
    let sum = 0;
    for (let i = 0; i < cols.length; i++) {
      if (!(occ && occ[i])) sum += cols[i];
    }
    return sum * COL_STEP;
  }

  private measureFootprintSnow(
    x: number,
    surface: SnowSurface,
    halfWidth: number,
    minLayer = MIN_SNOW_LAYER
  ): { availableArea: number; localHeight: number; totalDriftVolume: number } {
    const cols = surface.kind === 'bottom' ? this.bottomCols : surface.ledge.stored.cols;
    const occ = surface.kind === 'bottom' ? undefined : surface.ledge.stored.occ;
    const originX = surface.kind === 'bottom' ? 0 : surface.ledge.docLeft;
    if (cols.length === 0 || !Number.isFinite(x) || !Number.isFinite(halfWidth) || halfWidth <= 0) {
      return { availableArea: 0, localHeight: 0, totalDriftVolume: 0 };
    }

    const center = Math.floor((x - originX) / COL_STEP);
    const spread = Math.max(1, Math.ceil(halfWidth / COL_STEP));
    let availHeightSum = 0;
    let weightedH = 0;
    let weightSum = 0;

    for (let o = -spread; o <= spread; o++) {
      const idx = center + o;
      if (idx < 0 || idx >= cols.length || (occ && occ[idx])) continue;
      const h = cols[idx];
      if (h < SNOW_EPSILON) continue;
      const removable = Math.max(0, h - minLayer);
      if (removable > 0) {
        availHeightSum += removable;
      }
      const t = o / (spread + 1);
      const w = 0.5 * (1 + Math.cos(Math.PI * t));
      weightedH += removable * w;
      weightSum += w;
    }

    const totalDriftVolume = this.debugEnabled ? this.getSurfaceSnowVolume(surface) : 0;
    return {
      availableArea: availHeightSum * COL_STEP,
      localHeight: weightSum > 0.001 ? weightedH / weightSum : 0,
      totalDriftVolume,
    };
  }

  /**
   * Single source of truth for removing snow from any drift (bottom floor or ledge).
   * Removes snow with a smooth bell-shaped kernel, per-column step caps, shallow-layer clean clear,
   * and SNOW_EPSILON residual zeroing, then runs volume-conserving relaxation.
   * Returns the EXACT removed snow area in px^2 (>= 0).
   */
  takeSnow(
    x: number,
    surface: SnowSurface,
    halfWidth: number,
    amount: number,
    options?: {
      minLayer?: number;
      maxColumnFraction?: number;
      allowShallowClear?: boolean;
      maxRoom?: number;
    }
  ): number {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(halfWidth) ||
      !Number.isFinite(amount) ||
      halfWidth <= 0 ||
      amount <= 0
    ) {
      return 0;
    }

    const isBottom = surface.kind === 'bottom';
    const cols = isBottom ? this.bottomCols : surface.ledge.stored.cols;
    const occ = isBottom ? undefined : surface.ledge.stored.occ;
    const originX = isBottom ? 0 : surface.ledge.docLeft;
    const colMaxH = isBottom ? this.bottomMaxCols : surface.ledge.stored.colMaxH;
    const colCeiling = isBottom ? undefined : surface.ledge.stored.colCeiling;
    if (cols.length === 0) return 0;

    const minLayer = Math.max(0, options?.minLayer ?? MIN_SNOW_LAYER);
    const maxColFrac = Math.max(
      0.01,
      Math.min(1, options?.maxColumnFraction ?? MAX_COLUMN_FRACTION_PER_STEP)
    );
    const allowShallowClear = Boolean(options?.allowShallowClear);
    const maxRoomArea = options?.maxRoom ?? Infinity;

    const center = Math.floor((x - originX) / COL_STEP);
    const spread = Math.max(1, Math.ceil(halfWidth / COL_STEP));
    let remainingHeightBudget = amount / COL_STEP;
    if (remainingHeightBudget <= 1e-4) return 0;

    // Collect footprint columns with smooth bell-shaped weights and per-column caps
    const idxs: number[] = [];
    const weights: number[] = [];
    const caps: number[] = [];
    const takenPerCol: number[] = [];

    for (let o = -spread; o <= spread; o++) {
      const idx = center + o;
      if (idx < 0 || idx >= cols.length || (occ && occ[idx])) continue;
      const h = cols[idx];
      if (h < SNOW_EPSILON) continue;
      const removable = Math.max(0, h - minLayer);
      if (removable <= 1e-4) continue;
      const colCap =
        allowShallowClear && h <= MIN_PICKUP_HEIGHT
          ? removable
          : Math.min(removable, h * maxColFrac);
      if (colCap <= 1e-4) continue;
      const t = o / (spread + 1);
      const w = 0.5 * (1 + Math.cos(Math.PI * t));
      if (w <= 1e-4) continue;
      idxs.push(idx);
      weights.push(w);
      caps.push(colCap);
      takenPerCol.push(0);
    }

    if (idxs.length === 0) return 0;

    // Two-pass weighted allocation respects per-column caps while smoothly meeting the budget
    let totalRemovedHeight = 0;
    for (let pass = 0; pass < 2 && remainingHeightBudget > 1e-4; pass++) {
      let activeWeightSum = 0;
      for (let k = 0; k < idxs.length; k++) {
        if (caps[k] - takenPerCol[k] > 1e-4) {
          activeWeightSum += weights[k];
        }
      }
      if (activeWeightSum <= 1e-5) break;

      const scale = remainingHeightBudget / activeWeightSum;
      let passTaken = 0;
      for (let k = 0; k < idxs.length; k++) {
        const room = caps[k] - takenPerCol[k];
        if (room <= 1e-4) continue;
        const delta = Math.min(room, weights[k] * scale);
        if (delta > 0) {
          takenPerCol[k] += delta;
          passTaken += delta;
        }
      }
      totalRemovedHeight += passTaken;
      remainingHeightBudget = Math.max(0, remainingHeightBudget - passTaken);
    }

    if (totalRemovedHeight <= 1e-4) return 0;

    let remainingRoomHeight = Number.isFinite(maxRoomArea)
      ? Math.max(0, maxRoomArea / COL_STEP - totalRemovedHeight)
      : Infinity;

    for (let k = 0; k < idxs.length; k++) {
      if (takenPerCol[k] > 0) {
        let nextH = Math.max(0, cols[idxs[k]] - takenPerCol[k]);
        // Zero out any sub-epsilon residual left in this column and credit it to the snowball if it has room
        if (nextH > 0 && nextH < SNOW_EPSILON && nextH <= remainingRoomHeight) {
          totalRemovedHeight += nextH;
          remainingRoomHeight -= nextH;
          nextH = 0;
        }
        cols[idxs[k]] = nextH;
      }
    }

    this.ledges.relaxColumnsLocal(cols, center, spread + 4, occ, colMaxH, colCeiling, true);
    if (isBottom) {
      this.bottomDirty = true;
    } else {
      surface.ledge.stored.dirty = true;
    }

    return totalRemovedHeight * COL_STEP;
  }

  scoopBottom(x: number, radiusPx: number, amount: number): number {
    const center = Math.floor(x / COL_STEP);
    const spread = Math.max(1, Math.ceil(radiusPx / COL_STEP));
    let scooped = 0;
    for (let o = -spread; o <= spread; o++) {
      const idx = center + o;
      if (idx < 0 || idx >= this.bottomCols.length) continue;
      const t = o / (spread + 1);
      const factor = 0.5 * (1 + Math.cos(Math.PI * t));
      const take = Math.min(this.bottomCols[idx], amount * factor);
      if (take > 0.05) {
        let nextH = Math.max(0, this.bottomCols[idx] - take);
        if (nextH < SNOW_EPSILON) nextH = 0;
        scooped += this.bottomCols[idx] - nextH;
        this.bottomCols[idx] = nextH;
      }
    }
    if (scooped > 0) {
      this.ledges.relaxColumnsLocal(
        this.bottomCols,
        center,
        spread + 5,
        undefined,
        this.bottomMaxCols,
        undefined,
        true
      );
      this.bottomDirty = true;
    }
    return scooped;
  }

  hitTestInteractive(docX: number, docY: number, clientX?: number, clientY?: number): DragTarget | null {
    for (let i = this.snowmen.length - 1; i >= 0; i--) {
      const sm = this.snowmen[i];
      const topY = this.getSnowmanTopY(sm) - 18;
      const maxR = Math.max(...sm.tiers) + 6;
      if (docX >= sm.x - maxR && docX <= sm.x + maxR && docY >= topY && docY <= sm.y + 6) {
        return {
          kind: 'snowman',
          id: sm.id,
          startX: docX,
          startY: docY,
          lastX: docX,
          lastY: docY,
          vx: 0,
          vy: 0,
        };
      }
    }

    for (let i = this.trees.length - 1; i >= 0; i--) {
      const tr = this.trees[i];
      if (
        docX >= tr.x - tr.width * 0.6 &&
        docX <= tr.x + tr.width * 0.6 &&
        docY >= tr.y - tr.height - 10 &&
        docY <= tr.y + 6
      ) {
        return {
          kind: 'tree',
          id: tr.id,
          startX: docX,
          startY: docY,
          lastX: docX,
          lastY: docY,
          vx: 0,
          vy: 0,
        };
      }
    }

    for (let i = this.snowballs.length - 1; i >= 0; i--) {
      const b = this.snowballs[i];
      if (Math.hypot(docX - b.x, docY - b.y) <= b.radius + 8) {
        return {
          kind: 'snowball',
          id: b.id,
          startX: docX,
          startY: docY,
          lastX: docX,
          lastY: docY,
          vx: 0,
          vy: 0,
        };
      }
    }

    if (this.getSettings().accumulation) {
      const bottomDocY = this.ledges.getBottomRow().docTop;
      if (this.getSettings().snowOnBottom && this.bottomCols.length > 0) {
        const bCol = Math.max(
          0,
          Math.min(this.bottomCols.length - 1, Math.floor(docX / COL_STEP))
        );
        const h = this.bottomCols[bCol];
        if (h >= 2.2 && docY >= bottomDocY - h - 14 && docY <= bottomDocY + 8) {
          return {
            kind: 'pending-drift',
            startX: docX,
            startY: docY,
            lastX: docX,
            lastY: docY,
            vx: 0,
            vy: 0,
            driftHost: 'bottom',
          };
        }
      }

      for (const ledge of this.ledges.getLedgesAtX(docX)) {
        if (ledge.isFixed) {
          if (clientX === undefined || clientY === undefined) continue;
          if (clientX < ledge.fixedLeft || clientX > ledge.fixedLeft + ledge.width) continue;
          const col = Math.floor((clientX - ledge.fixedLeft) / COL_STEP);
          if (col < 0 || col >= ledge.stored.cols.length || ledge.stored.occ[col]) continue;
          const h = ledge.stored.cols[col];
          if (h >= 2.0 && clientY >= ledge.fixedTop - h - 10 && clientY <= ledge.fixedTop + 4) {
            return {
              kind: 'pending-drift',
              startX: docX,
              startY: docY,
              lastX: docX,
              lastY: docY,
              vx: 0,
              vy: 0,
              driftHost: ledge.el,
              driftLedge: ledge,
            };
          }
          continue;
        }
        if (docX < ledge.docLeft || docX > ledge.docRight) continue;
        const col = Math.floor((docX - ledge.docLeft) / COL_STEP);
        if (col < 0 || col >= ledge.stored.cols.length || ledge.stored.occ[col]) continue;
        const h = ledge.stored.cols[col];
        if (h >= 2.0 && docY >= ledge.docTop - h - 12 && docY <= ledge.docTop + 8) {
          return {
            kind: 'pending-drift',
            startX: docX,
            startY: docY,
            lastX: docX,
            lastY: docY,
            vx: 0,
            vy: 0,
            driftHost: ledge.el,
            driftLedge: ledge,
          };
        }
      }
    }

    return null;
  }

  spawnSnowballFromDrag(drag: DragTarget): Snowball | null {
    const requestedVol = volumeOf(SNOWBALL_DRAG_BASE_RADIUS);
    const halfWidth = Math.min(SNOWBALL_DRAG_BASE_RADIUS * FOOTPRINT_K, MAX_FOOTPRINT_HALF_WIDTH);
    let taken = 0;
    if (drag.driftHost === 'bottom') {
      taken = this.takeSnow(drag.startX, { kind: 'bottom' }, halfWidth, requestedVol, {
        maxColumnFraction: 0.45,
      });
    } else if (drag.driftLedge) {
      taken = this.takeSnow(
        drag.startX,
        { kind: 'ledge', ledge: drag.driftLedge },
        halfWidth,
        requestedVol,
        { maxColumnFraction: 0.45 }
      );
    }

    if (taken < volumeOf(SNOWBALL_MIN_RADIUS) * 0.2) {
      return null;
    }

    const initRadius = Math.max(
      SNOWBALL_MIN_RADIUS,
      Math.min(SNOWBALL_DRAG_BASE_RADIUS, radiusOf(taken))
    );

    if (this.snowballs.length >= MAX_SNOWBALLS) {
      const evictIdx = this.snowballs.findIndex((b) => !b.riderActive && !b.dragging);
      if (evictIdx >= 0) {
        this.snowballs.splice(evictIdx, 1);
      } else {
        return null;
      }
    }

    const ball: Snowball = {
      id: ++this.seq,
      x: drag.lastX,
      y: drag.lastY - 6,
      vx: 0,
      vy: 0,
      radius: initRadius,
      rotation: 0,
      scale: 1,
      lastRollX: drag.lastX,
      host: null,
      hostRelX: 0,
      dragging: true,
      fromPet: false,
    };
    this.snowballs.push(ball);
    this.onStateChanged();
    return ball;
  }

  resetAll() {
    this.balanceInitialized = false;
    this.balanceUpdateTimer = 0;
    this.spreadExceedDuration = 0;
    this.debugLogTimer = 0;
    this.meanFill = 0;
    this.minFill = 0;
    this.maxFill = 0;
    this.fillSpread = 0;
    this.reachableLedgeCount = 0;
    this.bottomOffscreen.remove();
    this.bottomPlacedX = -99999;
    this.bottomPlacedY = -99999;
    this.blackHoles = [];
    this.hadBlackHoles = false;
    this.consumedSnowUnits = 0;
    this.consumedObjectRadii = [];
    this.flakes = [];
    this.shedParticles = [];
    this.shedPool = [];
    this.snowballs = [];
    this.snowmen = [];
    this.trees = [];
    this.bottomCols.fill(0);
    this.bottomDirty = true;
    this.snowplow.active = false;
    this.snowplow.suckedByHole = false;
    this.snowplow.catchUpDone = false;
    this.snowplow.routeQueue = [];
    this.snowplow.pushingSnow = 0;
    this.snowplow.pileVolume = 0;
  }
}
