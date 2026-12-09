import type {
  ActiveLedge,
  BottomRowAnchor,
  NewYearOptions,
  NewYearSettings,
  ShedParticle,
  StoredLedge,
} from './types';

export const COL_STEP = 4;
/** Single shared threshold (px) for snow visibility, pickup, and smoothing cleanup */
export const SNOW_EPSILON = 0.75;
export const SPATIAL_BUCKET = 64;
export const MAX_ACTIVE_LEDGES = 96;

// Snow heightmap smoothing & natural angle-of-repose constants (tunable)
export const SNOW_MAX_SLOPE = 1.65; // Max height delta (px) per COL_STEP (4px) -> natural fluffy ~22 deg slope
export const SNOW_RELAX_PASSES = 3; // Angle-of-repose avalanche iterations
export const SNOW_SMOOTH_PASSES = 1; // Volume-preserving neighbor smoothing passes
export const SNOW_SPIKE_THRESHOLD = 0.75; // Removes isolated 1-column spikes and pits
const SNOW_PROFILE_FREQ_1 = 0.044; // Low-frequency gentle hill wave 1
const SNOW_PROFILE_FREQ_2 = 0.115; // Mid-frequency subtle natural drift wave 2
const SNOW_PROFILE_AMP = 0.21; // Subtle natural height variation (+/-21%, organic texture without sharp peaks)

const MEDIA_TAGS = new Set(['IMG', 'VIDEO']);
const DYNAMIC_CLASSES = new Set([
  'reveal-block',
  'is-visible',
  'page-transition',
  'page-enter-up',
  'page-enter-down',
  'page-exit-up',
  'page-exit-down',
  'active',
  'hovered',
  'open',
  'expanded',
]);

function buildStableLedgeBaseKey(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase();
  const idPart = el.id ? `#${el.id}` : '';
  const classes = Array.from(el.classList)
    .filter((c) => !DYNAMIC_CLASSES.has(c))
    .sort()
    .join('.');
  return `${tag}${idPart}${classes ? `.${classes}` : ''}`;
}

const CANDIDATE_SELECTOR =
  'section, article, button, input, dialog, img, video, [data-snow="on"], .archive-card, .stat-box, .btn-primary, .btn-secondary, .nav-pill, .nav-pills, .header-utility-group, .icon-btn, .ny-dock-inline, .invite-copy-chip, .hero-icon, .feature-pill-card, .role-card, .rule-item, .price-row-card, .donor-card, .stats-review-card, .stats-kpi-card, .art-card, .arsenal-bar, .partners-stage-wrap, .page-tag';
const BUILTIN_EXCLUDE_SELECTOR =
  '[data-snow="off"], .brand-btn, .ny-panel, .ny-viewport-layer, .ny-doc-decor-layer, .ny-doc-slot, .ny-chart-slot, .ny-chart-slot-clip, [data-row="bottom"], .site-footer, footer, .partner-orb, .mobile-bottom-nav, .mobile-nav-item, .hero-boost-pill, .archive-dot, .choco-swatch';

export interface LedgeDeltaInfo {
  dx: number;
  dy: number;
  ledge: ActiveLedge;
}

/**
 * Reads the CSS translate component (tx, ty) of an element's current computed transform
 * (supports `matrix(...)` and `matrix3d(...)`). Used to keep snow glued to buttons while
 * they lift / press on hover, and to store resting (untransformed) positions on scan.
 */
export function getCssTranslateOffset(el: HTMLElement): { tx: number; ty: number } {
  const t = window.getComputedStyle(el).transform;
  if (!t || t === 'none') return { tx: 0, ty: 0 };
  const open = t.indexOf('(');
  const close = t.lastIndexOf(')');
  if (open === -1 || close === -1) return { tx: 0, ty: 0 };
  const parts = t
    .slice(open + 1, close)
    .split(',')
    .map((s) => parseFloat(s.trim()));
  if (t.startsWith('matrix3d') && parts.length >= 14) {
    return { tx: parts[12] || 0, ty: parts[13] || 0 };
  }
  if (t.startsWith('matrix') && parts.length >= 6) {
    return { tx: parts[4] || 0, ty: parts[5] || 0 };
  }
  return { tx: 0, ty: 0 };
}

export interface ScanUpdateResult {
  ledgeDeltas: LedgeDeltaInfo[];
  bottomDeltaY: number;
  docHeightChanged: boolean;
}

/**
 * Determines mobile vs desktop mode strictly via `window.matchMedia` (`(pointer: coarse)` /
 * `(max-width: 820px)`) and window width - NEVER via `navigator.userAgent`.
 */
export function isMobileViewport(viewportW?: number): boolean {
  if (typeof window === 'undefined') return false;
  const w = viewportW ?? window.innerWidth;
  const hasMatchMedia = typeof window.matchMedia === 'function';
  const coarse = hasMatchMedia && window.matchMedia('(pointer: coarse)').matches;
  const narrowMedia = hasMatchMedia && window.matchMedia('(max-width: 820px)').matches;
  return narrowMedia || w <= 820 || (coarse && w <= 960);
}

/**
 * Computes an element's layout geometry directly in document coordinates (`offsetTop` / `offsetLeft`
 * chain), independent of `window.scrollY` and immune to CSS `transform` animations.
 */
export function getElementDocGeometry(el: HTMLElement): {
  docLeft: number;
  docTop: number;
  width: number;
  height: number;
} {
  let docLeft = 0;
  let docTop = 0;
  let cur: HTMLElement | null = el;

  while (cur && cur !== document.body && cur !== document.documentElement) {
    docLeft += cur.offsetLeft;
    docTop += cur.offsetTop;

    const offsetP = cur.offsetParent as HTMLElement | null;
    let p: HTMLElement | null = cur.parentElement;
    while (p && p !== offsetP && p !== document.body && p !== document.documentElement) {
      docLeft -= p.scrollLeft;
      docTop -= p.scrollTop;
      p = p.parentElement;
    }

    if (offsetP && offsetP !== document.body && offsetP !== document.documentElement) {
      docLeft += offsetP.clientLeft;
      docTop += offsetP.clientTop;
    }
    cur = offsetP;
  }

  return {
    docLeft,
    docTop,
    width: el.offsetWidth,
    height: el.offsetHeight,
  };
}

function getElementOffsetInContainer(
  el: HTMLElement,
  container: HTMLElement
): { left: number; top: number } {
  let left = 0;
  let top = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== container && cur !== document.body && cur !== document.documentElement) {
    left += cur.offsetLeft;
    top += cur.offsetTop;
    const offsetP = cur.offsetParent as HTMLElement | null;
    if (offsetP && offsetP !== container && offsetP !== document.body && offsetP !== document.documentElement) {
      left += offsetP.clientLeft;
      top += offsetP.clientTop;
    }
    cur = offsetP;
  }
  return { left, top };
}

export function buildOrganicMaxProfile(
  colCount: number,
  baseMaxH: number,
  seed: number,
  isBottom: boolean
): Float32Array {
  const out = new Float32Array(colCount);
  const p1 = (seed * 1.731) % (Math.PI * 2);
  const p2 = (seed * 3.197 + 1.13) % (Math.PI * 2);
  const f1 = SNOW_PROFILE_FREQ_1 + ((seed * 0.023) % 0.015);
  const f2 = SNOW_PROFILE_FREQ_2 + ((seed * 0.041) % 0.025);

  for (let i = 0; i < colCount; i++) {
    const wave = Math.sin(i * f1 + p1) * 0.65 + Math.sin(i * f2 + p2) * 0.35;
    let mult = 0.94 + wave * SNOW_PROFILE_AMP;
    if (!isBottom && colCount > 8) {
      const edgeDist = Math.min(i, colCount - 1 - i);
      if (edgeDist === 0) mult *= 0.35;
      else if (edgeDist === 1) mult *= 0.62;
      else if (edgeDist === 2) mult *= 0.84;
      else if (edgeDist === 3) mult *= 0.95;
    }
    out[i] = Math.max(3, baseMaxH * mult);
  }
  return out;
}

function parseCssAlpha(color: string): number {
  if (!color) return 0;
  const trimmed = color.trim().toLowerCase();
  if (trimmed === 'transparent' || trimmed === 'none') return 0;

  const slashIdx = trimmed.indexOf('/');
  if (slashIdx !== -1) {
    const after = trimmed.slice(slashIdx + 1).replace(')', '').trim();
    if (after.endsWith('%')) {
      const pct = parseFloat(after);
      return Number.isFinite(pct) ? Math.max(0, Math.min(1, pct / 100)) : 0;
    }
    const val = parseFloat(after);
    return Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
  }

  if (trimmed.startsWith('rgba(') || trimmed.startsWith('hsla(')) {
    const inner = trimmed.slice(trimmed.indexOf('(') + 1, trimmed.lastIndexOf(')'));
    const parts = inner.split(',');
    if (parts.length >= 4) {
      const raw = parts[3].trim();
      const val = raw.endsWith('%') ? parseFloat(raw) / 100 : parseFloat(raw);
      return Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
    }
  }

  if (trimmed.startsWith('#')) {
    if (trimmed.length === 9) {
      return parseInt(trimmed.slice(7, 9), 16) / 255;
    }
    if (trimmed.length === 5) {
      const ch = trimmed.slice(4, 5);
      return parseInt(ch + ch, 16) / 255;
    }
  }

  return 1;
}

function hasVisibleBoxShadow(shadow: string): boolean {
  if (!shadow || shadow === 'none') return false;
  const rgbaMatches = shadow.match(/rgba?\([^)]+\)/gi);
  if (!rgbaMatches || rgbaMatches.length === 0) return true;
  for (const m of rgbaMatches) {
    if (parseCssAlpha(m) > 0.04) return true;
  }
  return false;
}

/**
 * Unified row & ledge manager for BOTH PC and Mobile!
 * - Scans cards, panels, buttons, nav tabs, header icons, green dock, and chips in document/fixed coordinates.
 * - Measures real page height from `#root` / `[data-row="bottom"]` (never `document.scrollHeight`)
 *   so `.ny-doc-decor-layer` never stretches the page below `.site-footer`.
 * - Recalculates ONLY on resize, content mutation, and image `load` - NEVER per scroll frame!
 */
type RouteSnapshotMap = Map<
  string,
  Map<string, { cols: Float32Array; profileSeed: number; profileMaxH: number }>
>;

/** Module-level so saved per-page snow survives toggling New Year Mode off/on. */
const PERSISTED_ROUTE_SNAPSHOTS: RouteSnapshotMap = new Map();

function readActiveDomRouteKey(fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  return document.querySelector('.app-shell')?.getAttribute('data-page') || fallback;
}

/**
 * Recomputes volume-based fill metrics of a stored ledge over its un-occluded columns.
 * fill = snow volume / capacity volume (0..1).
 */
export function recomputeStoredLedgeMetrics(st: StoredLedge): {
  openCols: number;
  totalCols: number;
} {
  let snowSum = 0;
  let capSum = 0;
  let openCols = 0;
  const len = st.cols.length;
  for (let c = 0; c < len; c++) {
    if (st.occ[c]) continue;
    const cap = Math.min(st.colMaxH[c] ?? st.maxH, st.colCeiling[c] ?? Infinity);
    if (!(cap > SNOW_EPSILON)) continue;
    openCols += 1;
    capSum += cap;
    snowSum += Math.min(cap, Math.max(0, st.cols[c]));
  }
  st.totalVolume = snowSum * COL_STEP;
  st.volumeCapacity = capSum * COL_STEP;
  st.unitCapacity = openCols > 0 ? capSum / openCols : 0;
  st.fill = capSum > SNOW_EPSILON ? Math.max(0, Math.min(1, snowSum / capSum)) : 1;
  return { openCols, totalCols: len };
}

function saveSnapshotWithLimit(
  snapshots: RouteSnapshotMap,
  routeKey: string,
  ledgeKey: string,
  entry: { cols: Float32Array; profileSeed: number; profileMaxH: number }
) {
  let map = snapshots.get(routeKey);
  if (!map) {
    if (snapshots.size >= 16) {
      const oldestKey = snapshots.keys().next().value;
      if (oldestKey !== undefined) snapshots.delete(oldestKey);
    }
    map = new Map();
    snapshots.set(routeKey, map);
  }
  if (!map.has(ledgeKey) && map.size >= 128) {
    const oldestLedgeKey = map.keys().next().value;
    if (oldestLedgeKey !== undefined) map.delete(oldestLedgeKey);
  }
  map.set(ledgeKey, entry);
}

export class LedgeManager {
  private store = new WeakMap<HTMLElement, StoredLedge>();
  private currentRouteKey = 'home';
  private routeSnapshots: RouteSnapshotMap = PERSISTED_ROUTE_SNAPSHOTS;

  static clearAllSnapshots() {
    PERSISTED_ROUTE_SNAPSHOTS.clear();
  }
  private active: ActiveLedge[] = [];
  private activeSet = new Set<HTMLElement>();
  private prevActiveElements = new Map<
    HTMLElement,
    { docLeft: number; docTop: number; width: number }
  >();
  private spatialBuckets = new Map<number, ActiveLedge[]>();
  private hoveredEls = new Set<HTMLElement>();
  private settlingEls = new Map<HTMLElement, number>();
  private hoverListenersAttached = false;

  private findActiveAncestors(start: EventTarget | null): HTMLElement[] {
    const out: HTMLElement[] = [];
    let cur: HTMLElement | null = start instanceof HTMLElement ? start : null;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (this.activeSet.has(cur)) out.push(cur);
      cur = cur.parentElement;
    }
    return out;
  }

  private onHoverOverBound = (e: PointerEvent) => {
    for (const el of this.findActiveAncestors(e.target)) {
      this.hoveredEls.add(el);
      this.settlingEls.delete(el);
    }
  };

  private onHoverOutBound = (e: PointerEvent) => {
    const related = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    for (const el of this.findActiveAncestors(e.target)) {
      if (related && el.contains(related)) continue;
      if (this.hoveredEls.delete(el)) {
        this.settlingEls.set(el, performance.now() + 380);
      }
    }
  };

  /**
   * Live CSS translate offset (hover lift / press) for a ledge - non-zero only while the element is
   * hovered or still settling, so idle frames never touch `getComputedStyle`.
   */
  getVisualOffset(ledge: ActiveLedge, nowMs: number): { tx: number; ty: number } {
    const { tx, ty } = this.getVisualState(ledge, nowMs);
    return { tx, ty };
  }

  /**
   * Combined live visual offset & opacity synced with `.reveal-block`, `.page-transition`, and hover.
   */
  getVisualState(
    ledge: ActiveLedge,
    nowMs: number
  ): { tx: number; ty: number; opacity: number } {
    const isRouteAnimating =
      !ledge.isFixed && Boolean(ledge.pageTransitionEl) && nowMs < this.routeTransitionUntilMs;

    const revealEl = ledge.revealEl || null;
    if (revealEl && !revealEl.classList.contains('is-visible')) {
      this.revealHiddenSet.add(revealEl);
      return { tx: 0, ty: 0, opacity: 0 };
    }

    if (revealEl && this.revealHiddenSet.delete(revealEl)) {
      const delay = parseFloat(revealEl.style.transitionDelay) || 0;
      this.revealAnimatingUntil.set(revealEl, nowMs + delay + 640);
    }

    const revealUntil = revealEl ? this.revealAnimatingUntil.get(revealEl) : undefined;
    let isRevealAnimating = false;
    if (revealUntil !== undefined) {
      if (nowMs <= revealUntil) {
        isRevealAnimating = true;
      } else if (revealEl) {
        this.revealAnimatingUntil.delete(revealEl);
      }
    }

    const isHovered = this.hoveredEls.has(ledge.el);
    let isSettling = false;
    if (!isHovered) {
      const until = this.settlingEls.get(ledge.el);
      if (until !== undefined) {
        if (nowMs <= until) {
          isSettling = true;
        } else {
          this.settlingEls.delete(ledge.el);
        }
      }
    }

    // Compositor-anchored ledges inside `.ny-chart-slot` scroll natively with `.org-chart-canvas`
    // and inherit `.page-transition` animation automatically - only local hover/selected lift applies.
    if (ledge.scrollSlotEl) {
      if (isHovered || isSettling || ledge.el.classList.contains('is-selected')) {
        const { tx, ty } = getCssTranslateOffset(ledge.el);
        return { tx, ty, opacity: 1 };
      }
      return { tx: 0, ty: 0, opacity: 1 };
    }

    const scrollHost = ledge.scrollHostEl || null;
    const scrollDx = scrollHost ? (ledge.baseScrollLeft ?? 0) - scrollHost.scrollLeft : 0;
    const scrollDy = scrollHost ? (ledge.baseScrollTop ?? 0) - scrollHost.scrollTop : 0;
    if (
      scrollHost &&
      ledge.scrollHostLeft !== undefined &&
      ledge.scrollHostRight !== undefined
    ) {
      const liveLeft = ledge.docLeft + scrollDx;
      const liveRight = ledge.docRight + scrollDx;
      if (liveRight < ledge.scrollHostLeft + 10 || liveLeft > ledge.scrollHostRight - 10) {
        return { tx: scrollDx, ty: scrollDy, opacity: 0 };
      }
    }

    if (
      !isRouteAnimating &&
      !isRevealAnimating &&
      !isHovered &&
      !isSettling &&
      scrollDx === 0 &&
      scrollDy === 0
    ) {
      return { tx: 0, ty: 0, opacity: 1 };
    }

    let opacity = 1;
    if (isRouteAnimating && ledge.pageTransitionEl) {
      const raw = parseFloat(window.getComputedStyle(ledge.pageTransitionEl).opacity);
      if (Number.isFinite(raw)) opacity *= Math.max(0, Math.min(1, raw));
    }
    if (isRevealAnimating && revealEl) {
      const raw = parseFloat(window.getComputedStyle(revealEl).opacity);
      if (Number.isFinite(raw)) opacity *= Math.max(0, Math.min(1, raw));
    }

    if (!ledge.isFixed && (isRouteAnimating || isRevealAnimating)) {
      const r = ledge.el.getBoundingClientRect();
      return {
        tx: r.left + (window.scrollX || 0) - (ledge.rawDocLeft ?? ledge.docLeft),
        ty: r.top + (window.scrollY || 0) - ledge.docTop,
        opacity,
      };
    }

    const { tx, ty } = isHovered || isSettling ? getCssTranslateOffset(ledge.el) : { tx: 0, ty: 0 };
    return { tx: tx + scrollDx, ty: ty + scrollDy, opacity };
  }

  private bottomRow: BottomRowAnchor = {
    el: null,
    docLeft: 0,
    docTop: 720,
    width: 1280,
    docHeight: 720,
  };

  private resizeObserver: ResizeObserver | null = null;
  private observedResizeEls = new Set<Element>();
  private mutationObserver: MutationObserver | null = null;
  private mediaLoadAttached = false;
  private onMediaLoadBound = () => {
    this.needsFullScan = true;
  };
  private needsFullScan = true;
  private lastFullScanAt = 0;
  private lastChartScrollLeft = -1;
  private lastChartScrollTop = -1;
  private silentUntilMs = 0;
  private silentFramesRemaining = 0;
  private cachedSafeTopY = 64;
  private routeTransitionUntilMs = 0;
  private revealHiddenSet = new WeakSet<HTMLElement>();
  private revealAnimatingUntil = new WeakMap<HTMLElement, number>();

  private options: NewYearOptions;
  private getSettings: () => NewYearSettings;
  private onShed: (particles: ShedParticle[]) => void;

  constructor(
    options: NewYearOptions,
    getSettings: () => NewYearSettings,
    onShed: (particles: ShedParticle[]) => void
  ) {
    this.options = options;
    this.getSettings = getSettings;
    this.onShed = onShed;
  }

  start() {
    this.needsFullScan = true;
    this.routeTransitionUntilMs = performance.now() + 620;
    this.ensureObservers();
  }

  private observeResizeEl(el: Element | null) {
    if (!el || !this.resizeObserver || this.observedResizeEls.has(el)) return;
    this.observedResizeEls.add(el);
    this.resizeObserver.observe(el);
  }

  private ensureObservers() {
    if (!this.resizeObserver && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.needsFullScan = true;
      });
      const rootEl = document.getElementById('root') || document.body;
      this.observeResizeEl(rootEl);
    }

    if (!this.mutationObserver && typeof MutationObserver !== 'undefined' && document.body) {
      this.mutationObserver = new MutationObserver((records) => {
        for (const rec of records) {
          if (
            rec.target instanceof Element &&
            (rec.target.closest('[data-newyear-ui]') ||
              rec.target.closest('.ny-viewport-layer') ||
              rec.target.closest('.ny-doc-decor-layer') ||
              rec.target.closest('.ny-panel'))
          ) {
            continue;
          }
          this.needsFullScan = true;
          break;
        }
      });
      this.mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'hidden', 'data-snow', 'data-row'],
      });
    }

    if (!this.mediaLoadAttached && typeof window !== 'undefined') {
      window.addEventListener('load', this.onMediaLoadBound, true);
      this.mediaLoadAttached = true;
    }

    if (!this.hoverListenersAttached && typeof document !== 'undefined') {
      document.addEventListener('pointerover', this.onHoverOverBound, { passive: true });
      document.addEventListener('pointerout', this.onHoverOutBound, { passive: true });
      this.hoverListenersAttached = true;
    }
  }

  stop() {
    this.saveCurrentRouteSnapshot();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.observedResizeEls.clear();
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;
    if (this.mediaLoadAttached && typeof window !== 'undefined') {
      window.removeEventListener('load', this.onMediaLoadBound, true);
      this.mediaLoadAttached = false;
    }
    if (this.hoverListenersAttached && typeof document !== 'undefined') {
      document.removeEventListener('pointerover', this.onHoverOverBound);
      document.removeEventListener('pointerout', this.onHoverOutBound);
      this.hoverListenersAttached = false;
    }
    this.hoveredEls.clear();
    this.settlingEls.clear();
    for (const ledge of this.active) {
      ledge.stored.offscreen.remove();
    }
    this.active = [];
    this.activeSet.clear();
    this.prevActiveElements.clear();
    this.spatialBuckets.clear();
    this.silentUntilMs = 0;
    this.silentFramesRemaining = 0;
    this.cachedSafeTopY = 64;
  }

  requestScan() {
    this.ensureObservers();
    this.needsFullScan = true;
  }

  getSafeTopY(): number {
    return this.cachedSafeTopY;
  }

  getBottomRow(): BottomRowAnchor {
    return this.bottomRow;
  }

  setRouteKey(routeKey: string) {
    if (routeKey) {
      this.currentRouteKey = routeKey;
    }
  }

  clearRouteSnapshots() {
    this.routeSnapshots.clear();
  }

  private saveCurrentRouteSnapshot() {
    for (const ledge of this.active) {
      if (ledge.isFixed || !ledge.routeLedgeKey) continue;
      const ownerKey = ledge.ownerRouteKey || this.currentRouteKey;
      if (!ownerKey) continue;
      saveSnapshotWithLimit(this.routeSnapshots, ownerKey, ledge.routeLedgeKey, {
        cols: new Float32Array(ledge.stored.cols),
        profileSeed: ledge.stored.profileSeed,
        profileMaxH: ledge.stored.profileMaxH,
      });
    }
  }

  resetForRouteChange(nextRouteKey?: string) {
    this.saveCurrentRouteSnapshot();
    if (nextRouteKey) {
      this.currentRouteKey = nextRouteKey;
    }
    for (const ledge of this.active) {
      if (!ledge.isFixed) {
        ledge.stored.offscreen.remove();
        ledge.stored.lastPlacedOpacity = 1;
        ledge.stored.offscreen.style.opacity = '';
      }
    }
    // Keep snow caps settled on the persistent fixed header across SPA page switches!
    this.active = this.active.filter((l) => l.isFixed);
    this.activeSet = new Set(this.active.map((l) => l.el));
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.observedResizeEls.clear();
      const rootEl = document.getElementById('root') || document.body;
      this.observeResizeEl(rootEl);
      for (const p of this.active) {
        this.observeResizeEl(p.el);
      }
    }
    this.prevActiveElements.clear();
    for (const p of this.active) {
      this.prevActiveElements.set(p.el, {
        docLeft: p.docLeft,
        docTop: p.docTop,
        width: p.width,
      });
    }
    this.rebuildSpatialIndex();
    this.needsFullScan = true;
    this.lastFullScanAt = 0;
    this.silentUntilMs = performance.now() + 360;
    this.silentFramesRemaining = Math.max(this.silentFramesRemaining, 4);
    this.routeTransitionUntilMs = performance.now() + 620;
  }

  beginSilentTransition(durationMs = 450) {
    const now = performance.now();
    this.silentUntilMs = Math.max(this.silentUntilMs, now + durationMs);
    this.silentFramesRemaining = Math.max(this.silentFramesRemaining, 5);
    this.needsFullScan = true;
    this.lastFullScanAt = 0;
  }

  getActiveLedges(): ActiveLedge[] {
    return this.active;
  }

  getLedgesAtX(docX: number): ActiveLedge[] {
    if (this.active.length === 0) return [];
    const bucket = Math.floor(docX / SPATIAL_BUCKET);
    return this.spatialBuckets.get(bucket) || [];
  }

  update(nowMs: number, viewportW: number, viewportH: number): ScanUpdateResult {
    const chartScroll = document.querySelector<HTMLElement>('.org-chart-scroll');
    const isSilent = nowMs < this.silentUntilMs || this.silentFramesRemaining > 0;
    const minScanGap = isSilent ? 70 : 200;

    let ledgeDeltas: LedgeDeltaInfo[] = [];
    let bottomDeltaY = 0;
    let docHeightChanged = false;

    if (this.needsFullScan && nowMs - this.lastFullScanAt >= minScanGap) {
      const res = this.fullScan(viewportW, viewportH, this.getSettings(), isSilent);
      ledgeDeltas = res.ledgeDeltas;
      bottomDeltaY = res.bottomDeltaY;
      docHeightChanged = res.docHeightChanged;
      this.lastFullScanAt = nowMs;
      this.needsFullScan = false;
      if (chartScroll) {
        this.lastChartScrollLeft = chartScroll.scrollLeft;
        this.lastChartScrollTop = chartScroll.scrollTop;
      } else {
        this.lastChartScrollLeft = -1;
        this.lastChartScrollTop = -1;
      }
    } else if (chartScroll) {
      const sl = chartScroll.scrollLeft;
      const st = chartScroll.scrollTop;
      if (
        (this.lastChartScrollLeft !== -1 && Math.abs(sl - this.lastChartScrollLeft) > 0.25) ||
        (this.lastChartScrollTop !== -1 && Math.abs(st - this.lastChartScrollTop) > 0.25)
      ) {
        // Zero-DOM-write O(N) doc-space sync for falling flakes & hosted physics objects;
        // settled snowdrifts already sit inside `.ny-chart-slot` and move natively on the GPU compositor!
        const dxScroll = this.lastChartScrollLeft - sl;
        const dyScroll = this.lastChartScrollTop - st;
        let movedAny = false;
        for (let i = 0; i < this.active.length; i++) {
          const l = this.active[i];
          if (l.scrollHostEl === chartScroll) {
            l.docLeft += dxScroll;
            l.docRight += dxScroll;
            if (l.rawDocLeft !== undefined) l.rawDocLeft += dxScroll;
            l.docTop += dyScroll;
            l.baseScrollLeft = sl;
            l.baseScrollTop = st;
            const prev = this.prevActiveElements.get(l.el);
            if (prev) {
              prev.docLeft = l.docLeft;
              prev.docTop = l.docTop;
            }
            ledgeDeltas.push({ dx: dxScroll, dy: dyScroll, ledge: l });
            movedAny = true;
          }
        }
        if (movedAny) {
          this.rebuildSpatialIndex();
        }
      }
      this.lastChartScrollLeft = sl;
      this.lastChartScrollTop = st;
    } else {
      this.lastChartScrollLeft = -1;
      this.lastChartScrollTop = -1;
    }

    if (this.silentFramesRemaining > 0) {
      this.silentFramesRemaining--;
    }

    return { ledgeDeltas, bottomDeltaY, docHeightChanged };
  }

  /**
   * Measures bottom row anchor (`[data-row="bottom"]` / `.site-footer`) and real content height
   * strictly from `#root` / `anchorEl` (never `document.scrollHeight`, preventing infinite scroll!).
   */
  syncBottomRowImmediate(viewportW: number, viewportH: number): {
    bottomDeltaY: number;
    docHeightChanged: boolean;
  } {
    const prevTop = this.bottomRow.docTop;
    const prevDocH = this.bottomRow.docHeight;

    const docW = Math.max(1, document.documentElement?.clientWidth || 0, viewportW);
    const rootEl = document.getElementById('root');
    const rootH = rootEl && rootEl.offsetHeight > 0 ? rootEl.offsetHeight : viewportH;

    const anchorEl = document.querySelector<HTMLElement>(
      '[data-row="bottom"], .site-footer, footer'
    );

    let anchorTop = rootH;
    let totalDocH = rootH;

    if (anchorEl && anchorEl.isConnected) {
      const geo = getElementDocGeometry(anchorEl);
      if (geo.height > 0 || geo.docTop > 0) {
        anchorTop = Math.max(120, geo.docTop);
        totalDocH = Math.max(geo.docTop + geo.height, rootEl ? rootEl.offsetHeight : 0);
      }
      this.observeResizeEl(anchorEl);
    }

    this.bottomRow = {
      el: anchorEl,
      docLeft: 0,
      docTop: anchorTop,
      width: docW,
      docHeight: totalDocH,
    };

    const bottomDeltaY = prevTop > 0 ? anchorTop - prevTop : 0;
    const docHeightChanged = Math.abs(totalDocH - prevDocH) >= 2;
    return { bottomDeltaY, docHeightChanged };
  }

  private fullScan(
    viewportW: number,
    viewportH: number,
    settings: NewYearSettings,
    isSilent: boolean
  ): ScanUpdateResult {
    const { bottomDeltaY, docHeightChanged } = this.syncBottomRowImmediate(viewportW, viewportH);
    const mobile = isMobileViewport(viewportW);

    // Route key is read straight from the DOM so a scan racing React's page switch never
    // restores/saves snow under the wrong page.
    const scanRouteKey = readActiveDomRouteKey(this.currentRouteKey);
    if (
      this.active.some(
        (l) => !l.isFixed && l.ownerRouteKey && l.ownerRouteKey !== scanRouteKey
      )
    ) {
      this.saveCurrentRouteSnapshot();
    }
    this.currentRouteKey = scanRouteKey;

    let safeTop = 8;
    const header = document.querySelector<HTMLElement>('.os-header');
    if (header && header.isConnected) {
      const h = header.offsetHeight;
      if (h > 10) safeTop = Math.max(8, h);
    }
    this.cachedSafeTopY = safeTop;

    const combinedSelector = this.options.surfaceSelector
      ? `${CANDIDATE_SELECTOR}, ${this.options.surfaceSelector}`
      : CANDIDATE_SELECTOR;

    let excludeCombined = BUILTIN_EXCLUDE_SELECTOR;
    if (this.options.excludeSelector) excludeCombined += `, ${this.options.excludeSelector}`;
    if (settings.excludedSelectors.trim()) {
      excludeCombined += `, ${settings.excludedSelectors.trim()}`;
    }
    try {
      document.documentElement.matches(excludeCombined);
    } catch {
      excludeCombined = BUILTIN_EXCLUDE_SELECTOR;
      if (this.options.excludeSelector) {
        const withOpt = `${BUILTIN_EXCLUDE_SELECTOR}, ${this.options.excludeSelector}`;
        try {
          document.documentElement.matches(withOpt);
          excludeCombined = withOpt;
        } catch {}
      }
    }

    let candidates: NodeListOf<HTMLElement>;
    try {
      candidates = document.querySelectorAll<HTMLElement>(combinedSelector);
    } catch {
      candidates = document.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR);
    }
    const scored: {
      el: HTMLElement;
      docLeft: number;
      docTop: number;
      width: number;
      height: number;
      fixedLeft: number;
      fixedTop: number;
      cs: CSSStyleDeclaration;
      isFixed: boolean;
      score: number;
      forced: boolean;
      routeLedgeKey: string;
      scrollHostEl: HTMLElement | null;
      scrollSlotEl: HTMLElement | null;
      localLeft: number;
      localTop: number;
    }[] = [];
    const seen = new Set<HTMLElement>();
    const domKeyCounts = new Map<string, number>();

    for (const el of candidates) {
      if (seen.has(el)) continue;
      seen.add(el);

      if (el.getAttribute('aria-hidden') === 'true') continue;
      if (el.classList.contains('os-header')) continue;
      if (el.classList.contains('hero-banner-img')) continue;
      if (el.classList.contains('brand-avatar')) continue; // .brand-btn covers the logo block cleanly
      if (el.classList.contains('ny-dock-btn')) continue; // .ny-dock-inline covers the green bar cleanly
      if (el.classList.contains('nav-pill')) continue; // .nav-pills tray covers the tabs cleanly
      if (el.classList.contains('icon-btn') && el.closest('.header-utility-group')) continue; // group covers them
      if (
        MEDIA_TAGS.has(el.tagName) &&
        (el.closest('.partners-stage-wrap') || el.closest('.art-card'))
      ) {
        continue;
      }

      try {
        if (el.closest(excludeCombined)) continue;
      } catch {
        if (el.closest(BUILTIN_EXCLUDE_SELECTOR)) continue;
      }

      const cs = window.getComputedStyle(el);
      const isRevealSelf = el.classList.contains('reveal-block');
      if (
        cs.display === 'none' ||
        cs.visibility === 'hidden' ||
        (!isRevealSelf && parseFloat(cs.opacity) <= 0.05) ||
        cs.pointerEvents === 'none'
      ) {
        continue;
      }

      const anc = this.inspectAncestors(el, cs);
      if (!anc.visible) continue;

      const isFixed = anc.isFixed;
      if (isFixed && !settings.snowOnFixed) continue;

      let docLeft = 0;
      let docTop = 0;
      let width = 0;
      let height = 0;
      let fixedLeft = 0;
      let fixedTop = 0;
      let scrollHostEl: HTMLElement | null = null;
      let scrollSlotEl: HTMLElement | null = null;
      let localLeft = 0;
      let localTop = 0;

      if (isFixed) {
        const r = el.getBoundingClientRect();
        const { tx, ty } = getCssTranslateOffset(el);
        width = r.width;
        height = r.height;
        if (width < 26 || height < 18) continue;
        if (r.top < 3 || r.right < 0 || r.left > viewportW) continue;
        fixedLeft = r.left - tx;
        fixedTop = r.top - ty;
        docLeft = fixedLeft;
        docTop = fixedTop;
      } else {
        const geo = getElementDocGeometry(el);
        width = geo.width;
        height = geo.height;
        if (width < 26 || height < 18) continue;
        docLeft = geo.docLeft;
        docTop = geo.docTop;

        const rawScrollHost = el.closest<HTMLElement>('.org-chart-scroll');
        if (rawScrollHost && rawScrollHost !== el) {
          scrollHostEl = rawScrollHost;
          const chartCanvas = el.closest<HTMLElement>('.org-chart-canvas');
          const slot =
            chartCanvas && chartCanvas !== el
              ? chartCanvas.querySelector<HTMLElement>('.ny-chart-slot')
              : null;
          if (slot && chartCanvas) {
            // Keep full unclipped node width & static local coords inside `.ny-chart-slot`!
            scrollSlotEl = slot;
            const localPos = getElementOffsetInContainer(el, chartCanvas);
            localLeft = localPos.left;
            localTop = localPos.top;
          } else {
            const hostGeo = getElementDocGeometry(rawScrollHost);
            const clipLeft = hostGeo.docLeft;
            const clipRight = hostGeo.docLeft + rawScrollHost.clientWidth;
            const nextLeft = Math.max(docLeft, clipLeft);
            const nextRight = Math.min(docLeft + width, clipRight);
            if (nextRight - nextLeft < 20) continue;
            docLeft = nextLeft;
            width = nextRight - nextLeft;
          }
        }

        if (!scrollSlotEl && (docLeft + width < 0 || docLeft > this.bottomRow.width)) continue;
        if (docTop < 8 || docTop >= this.bottomRow.docTop - 6) continue;
      }

      const forced =
        el.getAttribute('data-snow') === 'on' ||
        el.classList.contains('ny-dock-inline');
      if (!forced && !this.hasVisibleEdge(el, cs)) continue;

      // Prioritize header controls, interactive buttons/tabs/chips, and primary cards
      const headerBonus = isFixed ? 4000 : 0;
      const score = headerBonus + width * 1.6 + Math.min(360, height) + (forced ? 5000 : 0);
      const baseKey = buildStableLedgeBaseKey(el);
      const occIdx = domKeyCounts.get(baseKey) || 0;
      domKeyCounts.set(baseKey, occIdx + 1);
      const routeLedgeKey = `${baseKey}@${occIdx}`;
      scored.push({
        el,
        docLeft,
        docTop,
        width,
        height,
        fixedLeft,
        fixedTop,
        cs,
        isFixed,
        score,
        forced,
        routeLedgeKey,
        scrollHostEl,
        scrollSlotEl,
        localLeft,
        localTop,
      });
    }

    scored.sort((a, b) => b.score - a.score);

    const picked: ActiveLedge[] = [];
    const pickedDocBounds: { left: number; right: number; docTop: number; isFixed: boolean }[] = [];
    const nextActiveSet = new Set<HTMLElement>();
    const maxScale = settings.maxDriftScale / 100;
    const ledgeDeltas: LedgeDeltaInfo[] = [];

    for (const item of scored) {
      if (picked.length >= MAX_ACTIVE_LEDGES) break;

      let redundant = false;
      for (const existing of pickedDocBounds) {
        if (
          existing.isFixed === item.isFixed &&
          Math.abs(existing.docTop - item.docTop) < 7 &&
          item.docLeft >= existing.left - 5 &&
          item.docLeft + item.width <= existing.right + 5
        ) {
          redundant = true;
          break;
        }
      }
      if (redundant && !item.forced) continue;

      const isLarge = item.width >= 160 && item.height >= 42;
      const isCompactControl = item.height <= 54 || item.width <= 120;
      const isWideMobileCard = mobile && !item.isFixed && item.width > viewportW * 0.78;
      const baseMaxH = isCompactControl
        ? 8.5
        : item.isFixed
          ? 15
          : isLarge
            ? mobile
              ? 24
              : 34
            : 15;
      const effScale = isCompactControl ? Math.min(maxScale, 1.25) : maxScale;
      const maxH = Math.max(6, baseMaxH * effScale);
      const catchProb = item.isFixed ? 0.28 : isWideMobileCard ? 0.2 : 0.34;

      const maxRad = item.width < 52 ? 7 : 16;
      const brL = Math.min(maxRad, parseFloat(item.cs.borderTopLeftRadius) || 0);
      const brR = Math.min(maxRad, parseFloat(item.cs.borderTopRightRadius) || 0);
      const insetL = Math.max(3, Math.round(brL * 0.72));
      const insetR = Math.max(3, Math.round(brR * 0.72));
      const usableDocLeft = item.docLeft + insetL;
      const usableDocRight = item.docLeft + item.width - insetR;
      const usableWidth = Math.max(16, usableDocRight - usableDocLeft);

      let stored = this.store.get(item.el);
      const colCount = Math.max(4, Math.ceil(usableWidth / COL_STEP));
      if (!stored) {
        const offscreen = document.createElement('canvas');
        offscreen.className = 'ny-drift-canvas';
        offscreen.setAttribute('aria-hidden', 'true');
        const offCtx = offscreen.getContext('2d');
        const saved = !item.isFixed
          ? this.routeSnapshots.get(this.currentRouteKey)?.get(item.routeLedgeKey)
          : undefined;
        const profileSeed = saved ? saved.profileSeed : Math.random() * 1000;
        const colMaxH = buildOrganicMaxProfile(colCount, maxH, profileSeed, false);
        const cols = new Float32Array(colCount);
        if (saved && saved.cols.length > 0) {
          if (saved.cols.length === colCount) {
            for (let i = 0; i < colCount; i++) {
              cols[i] = Math.min(colMaxH[i], saved.cols[i]);
            }
          } else {
            const srcMax = Math.max(1, saved.cols.length - 1);
            const dstMax = Math.max(1, colCount - 1);
            for (let i = 0; i < colCount; i++) {
              const pos = (i / dstMax) * srcMax;
              const lo = Math.floor(pos);
              const hi = Math.min(saved.cols.length - 1, lo + 1);
              const frac = pos - lo;
              const val = saved.cols[lo] * (1 - frac) + saved.cols[hi] * frac;
              cols[i] = Math.min(colMaxH[i], val);
            }
          }
        }
        stored = {
          cols,
          colMaxH,
          colCeiling: new Float32Array(colCount).fill(Infinity),
          profileSeed,
          profileMaxH: maxH,
          occ: new Uint8Array(colCount),
          dirty: true,
          offscreen,
          offCtx,
          lastPlacedX: -99999,
          lastPlacedY: -99999,
          maxH,
          isLarge,
          fill: 0,
          unitCapacity: maxH,
          totalVolume: 0,
          volumeCapacity: 0,
          catchWeight: 1,
          catchMultiplier: 1,
          targetCatchMultiplier: 1,
          caughtFlakes: 0,
          reachable: true,
        };
        this.store.set(item.el, stored);
        this.observeResizeEl(item.el);
      } else {
        stored.maxH = maxH;
        stored.isLarge = isLarge;
        if (stored.cols.length !== colCount) {
          const nextCols = new Float32Array(colCount);
          const nextOcc = new Uint8Array(colCount);
          const nextCeiling = new Float32Array(colCount).fill(Infinity);
          const nextMaxH = buildOrganicMaxProfile(colCount, maxH, stored.profileSeed, false);
          const copyLen = Math.min(stored.cols.length, colCount);
          for (let i = 0; i < copyLen; i++) {
            nextCols[i] = Math.min(nextMaxH[i], stored.cols[i]);
            nextOcc[i] = stored.occ[i];
          }
          stored.cols = nextCols;
          stored.occ = nextOcc;
          stored.colCeiling = nextCeiling;
          stored.colMaxH = nextMaxH;
          stored.profileMaxH = maxH;
          stored.dirty = true;
        } else if (
          stored.colMaxH.length !== stored.cols.length ||
          Math.abs(stored.profileMaxH - maxH) > 0.25
        ) {
          stored.colMaxH = buildOrganicMaxProfile(
            stored.cols.length,
            maxH,
            stored.profileSeed,
            false
          );
          stored.profileMaxH = maxH;
          for (let c = 0; c < stored.cols.length; c++) {
            const cap = Math.min(stored.colMaxH[c], stored.colCeiling[c] ?? Infinity);
            if (stored.cols[c] > cap) stored.cols[c] = cap;
          }
          stored.dirty = true;
        }
      }

      const revealEl = item.isFixed ? null : item.el.closest<HTMLElement>('.reveal-block');
      const pageTransitionEl = item.isFixed
        ? null
        : item.el.closest<HTMLElement>('.page-transition');
      const scrollHostEl = item.isFixed ? null : item.scrollHostEl;
      const scrollSlotEl = item.isFixed ? null : item.scrollSlotEl;
      const scrollHostGeo = scrollHostEl ? getElementDocGeometry(scrollHostEl) : null;
      if (revealEl && !revealEl.classList.contains('is-visible')) {
        this.revealHiddenSet.add(revealEl);
      }

      const ledgeObj: ActiveLedge = {
        el: item.el,
        docLeft: usableDocLeft,
        rawDocLeft: item.docLeft,
        docRight: usableDocRight,
        docTop: item.docTop,
        width: usableWidth,
        height: item.height,
        fixedLeft: item.fixedLeft + insetL,
        fixedTop: item.fixedTop,
        isFixed: item.isFixed,
        isLarge,
        catchProb,
        maxH,
        stored,
        routeLedgeKey: item.routeLedgeKey,
        ownerRouteKey: item.isFixed ? undefined : scanRouteKey,
        revealEl,
        pageTransitionEl,
        scrollHostEl,
        scrollSlotEl,
        localLeft: scrollSlotEl ? item.localLeft + insetL : undefined,
        localTop: scrollSlotEl ? item.localTop : undefined,
        baseScrollLeft: scrollHostEl ? scrollHostEl.scrollLeft : 0,
        baseScrollTop: scrollHostEl ? scrollHostEl.scrollTop : 0,
        scrollHostLeft: scrollHostGeo ? scrollHostGeo.docLeft : undefined,
        scrollHostRight:
          scrollHostGeo && scrollHostEl
            ? scrollHostGeo.docLeft + scrollHostEl.clientWidth
            : undefined,
      };

      const prevGeo = this.prevActiveElements.get(item.el);
      if (prevGeo) {
        const dx = usableDocLeft - prevGeo.docLeft;
        const dy = item.docTop - prevGeo.docTop;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          ledgeDeltas.push({ dx, dy, ledge: ledgeObj });
        }
      }

      nextActiveSet.add(item.el);
      pickedDocBounds.push({
        left: item.docLeft,
        right: item.docLeft + item.width,
        docTop: item.docTop,
        isFixed: item.isFixed,
      });
      picked.push(ledgeObj);
    }

    const shedOut: ShedParticle[] = [];
    for (const [prevEl, prevGeo] of this.prevActiveElements.entries()) {
      if (!nextActiveSet.has(prevEl)) {
        const st = this.store.get(prevEl);
        if (st) {
          st.offscreen.remove();
          st.lastPlacedX = -99999;
          st.lastPlacedY = -99999;
          st.lastPlacedOpacity = 1;
          st.offscreen.style.opacity = '';
          if (!prevEl.isConnected || this.isHiddenNow(prevEl)) {
            if (isSilent) {
              st.cols.fill(0);
              st.dirty = true;
            } else {
              this.shedAllFromStored(st, prevGeo.docLeft, prevGeo.docTop, 0, 0, null, shedOut);
            }
          }
        }
      }
    }
    if (shedOut.length > 0) this.onShed(shedOut);

    this.prevActiveElements.clear();
    for (const p of picked) {
      this.prevActiveElements.set(p.el, {
        docLeft: p.docLeft,
        docTop: p.docTop,
        width: p.width,
      });
    }
    this.active = picked;
    this.activeSet = nextActiveSet;
    this.rebuildSpatialIndex();
    this.updateCeilings();
    for (const l of this.active) {
      recomputeStoredLedgeMetrics(l.stored);
    }

    return { ledgeDeltas, bottomDeltaY, docHeightChanged };
  }

  private inspectAncestors(
    el: HTMLElement,
    cs: CSSStyleDeclaration
  ): { visible: boolean; isFixed: boolean } {
    let isFixed = cs.position === 'fixed' || cs.position === 'sticky';
    let cur: HTMLElement | null = el.parentElement;

    while (cur && cur !== document.body && cur !== document.documentElement) {
      const pcs = window.getComputedStyle(cur);
      const isRevealOrTransition =
        cur.classList.contains('reveal-block') ||
        (cur.classList.contains('page-transition') &&
          !cur.classList.contains('page-exit-up') &&
          !cur.classList.contains('page-exit-down'));
      if (
        pcs.display === 'none' ||
        pcs.visibility === 'hidden' ||
        (!isRevealOrTransition && parseFloat(pcs.opacity) <= 0.05)
      ) {
        return { visible: false, isFixed };
      }
      if (pcs.position === 'fixed' || pcs.position === 'sticky') {
        isFixed = true;
      }
      cur = cur.parentElement;
    }

    return { visible: true, isFixed };
  }

  private hasVisibleEdge(el: HTMLElement, cs: CSSStyleDeclaration): boolean {
    if (MEDIA_TAGS.has(el.tagName)) return true;
    const bgAlpha = parseCssAlpha(cs.backgroundColor);
    const borderTopW = parseFloat(cs.borderTopWidth) || 0;
    const borderTopAlpha =
      borderTopW >= 0.5 && cs.borderTopStyle !== 'none' ? parseCssAlpha(cs.borderTopColor) : 0;
    const shadowVisible = hasVisibleBoxShadow(cs.boxShadow);
    return bgAlpha > 0.04 || borderTopAlpha > 0.04 || shadowVisible;
  }

  private isHiddenNow(el: HTMLElement): boolean {
    let cur: HTMLElement | null = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const cs = window.getComputedStyle(cur);
      const isRevealOrTransition =
        cur.classList.contains('reveal-block') ||
        (cur.classList.contains('page-transition') &&
          !cur.classList.contains('page-exit-up') &&
          !cur.classList.contains('page-exit-down'));
      if (
        cs.display === 'none' ||
        cs.visibility === 'hidden' ||
        (!isRevealOrTransition && parseFloat(cs.opacity) <= 0.05)
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  isElementHidden(el: HTMLElement): boolean {
    if (!el.isConnected) return true;
    return this.isHiddenNow(el);
  }

  private rebuildSpatialIndex() {
    this.spatialBuckets.clear();
    for (const ledge of this.active) {
      const bStart = Math.floor((ledge.docLeft - 12) / SPATIAL_BUCKET);
      const bEnd = Math.floor((ledge.docRight + 12) / SPATIAL_BUCKET);
      for (let b = bStart; b <= bEnd; b++) {
        let arr = this.spatialBuckets.get(b);
        if (!arr) {
          arr = [];
          this.spatialBuckets.set(b, arr);
        }
        arr.push(ledge);
      }
    }
    for (const arr of this.spatialBuckets.values()) {
      arr.sort((a, b) => a.docTop - b.docTop);
    }
  }

  private updateCeilings() {
    for (let i = 0; i < this.active.length; i++) {
      const ledge = this.active[i];
      const st = ledge.stored;
      const cols = st.cols;
      const occ = st.occ;
      const ceiling = st.colCeiling;

      let occChanged = false;
      for (let c = 0; c < cols.length; c++) {
        let minClearance = Infinity;
        const colWorldX = ledge.docLeft + (c + 0.5) * COL_STEP;

        for (let j = 0; j < this.active.length; j++) {
          if (i === j) continue;
          const upper = this.active[j];
          if (upper.isFixed !== ledge.isFixed) continue;
          if (Boolean(upper.scrollSlotEl) !== Boolean(ledge.scrollSlotEl)) continue;
          if (upper.el.contains(ledge.el) || ledge.el.contains(upper.el)) continue;
          const upperBottom = upper.docTop + upper.height;
          if (
            colWorldX >= upper.docLeft - 3 &&
            colWorldX <= upper.docRight + 3 &&
            upper.docTop < ledge.docTop - 2 &&
            upperBottom <= ledge.docTop + 14
          ) {
            const gap = ledge.docTop - upperBottom - 3;
            if (gap < minClearance) minClearance = gap;
          }
        }

        const nextOcc = minClearance < 3 ? 1 : 0;
        const nextCeil = nextOcc ? 0 : Math.max(3, minClearance);

        if (occ[c] !== nextOcc) {
          occ[c] = nextOcc;
          if (nextOcc && cols[c] > 0) cols[c] = 0;
          occChanged = true;
        }
        if (Math.abs(ceiling[c] - nextCeil) > 0.5) {
          ceiling[c] = nextCeil;
          if (cols[c] > nextCeil) {
            cols[c] = nextCeil;
            occChanged = true;
          }
        }
      }
      if (occChanged) st.dirty = true;
    }
  }

  depositOnLedge(ledge: ActiveLedge, worldDocX: number, amount: number): number {
    const st = ledge.stored;
    const relX = worldDocX - ledge.docLeft;
    const centerCol = Math.floor(relX / COL_STEP);
    if (centerCol < 0 || centerCol >= st.cols.length) return 0;
    if (st.occ[centerCol]) return 0;

    const spread = 3;
    const jitter = 0.88 + Math.random() * 0.24;
    const invBaseMax = 1 / Math.max(1, st.maxH);
    let changed = false;
    let addedCols = 0;

    for (let offset = -spread; offset <= spread; offset++) {
      const idx = centerCol + offset;
      if (idx < 0 || idx >= st.cols.length) continue;
      if (st.occ[idx]) continue;
      const weight = Math.exp(-(offset * offset) / 4.2);
      const baseCap = st.colMaxH[idx] ?? st.maxH;
      const cap = Math.min(baseCap, st.colCeiling[idx] ?? Infinity);
      const hillAffinity = 0.85 + 0.18 * (baseCap * invBaseMax);
      const next = Math.min(cap, st.cols[idx] + amount * weight * jitter * hillAffinity);
      if (next !== st.cols[idx]) {
        if (next > st.cols[idx]) addedCols += next - st.cols[idx];
        st.cols[idx] = next;
        changed = true;
      }
    }

    if (changed) {
      this.relaxColumnsLocal(st.cols, centerCol, 7, st.occ, st.colMaxH, st.colCeiling);
      st.dirty = true;
      const addedVol = addedCols * COL_STEP;
      st.totalVolume = Math.min(st.volumeCapacity, st.totalVolume + addedVol);
      st.fill =
        st.volumeCapacity > SNOW_EPSILON * COL_STEP
          ? Math.min(1, st.totalVolume / st.volumeCapacity)
          : 1;
      return addedVol;
    }
    return 0;
  }

  scoopFromLedge(ledge: ActiveLedge, worldDocX: number, radiusPx: number, amount: number): number {
    const st = ledge.stored;
    const centerCol = Math.floor((worldDocX - ledge.docLeft) / COL_STEP);
    const colRadius = Math.max(1, Math.ceil(radiusPx / COL_STEP));
    let totalScooped = 0;

    for (let offset = -colRadius; offset <= colRadius; offset++) {
      const idx = centerCol + offset;
      if (idx < 0 || idx >= st.cols.length || st.occ[idx]) continue;
      const t = offset / (colRadius + 1);
      const distFactor = 0.5 * (1 + Math.cos(Math.PI * t));
      const take = Math.min(st.cols[idx], amount * distFactor);
      if (take > 0.05) {
        let nextH = Math.max(0, st.cols[idx] - take);
        if (nextH < SNOW_EPSILON) nextH = 0;
        totalScooped += st.cols[idx] - nextH;
        st.cols[idx] = nextH;
      }
    }

    if (totalScooped > 0) {
      this.relaxColumnsLocal(
        st.cols,
        centerCol,
        colRadius + 5,
        st.occ,
        st.colMaxH,
        st.colCeiling,
        true
      );
      st.dirty = true;
      recomputeStoredLedgeMetrics(st);
    }
    return totalScooped;
  }

  relaxColumnsLocal(
    cols: Float32Array,
    center: number,
    radius: number,
    occ?: Uint8Array,
    colMaxH?: Float32Array,
    colCeiling?: Float32Array,
    preserveClearedZero = false
  ) {
    const len = cols.length;
    if (len < 3) return;
    const start = Math.max(0, center - radius);
    const end = Math.min(len - 2, center + radius);
    const winEnd = Math.min(len - 1, end + 1);

    // 1) Eliminate isolated 1-column spikes & pits while strictly conserving local volume
    for (let i = Math.max(1, start); i < winEnd; i++) {
      if (occ && (occ[i] || occ[i - 1] || occ[i + 1])) continue;
      const left = cols[i - 1];
      const right = cols[i + 1];
      const avg = (left + right) * 0.5;
      const hi = Math.max(left, right);
      const lo = Math.min(left, right);
      if (cols[i] > hi + SNOW_SPIKE_THRESHOLD) {
        const excess = (cols[i] - avg) * 0.65;
        const capL = Math.min(colMaxH ? colMaxH[i - 1] : Infinity, colCeiling ? colCeiling[i - 1] : Infinity);
        const capR = Math.min(colMaxH ? colMaxH[i + 1] : Infinity, colCeiling ? colCeiling[i + 1] : Infinity);
        const allowL = !preserveClearedZero || left >= SNOW_EPSILON;
        const allowR = !preserveClearedZero || right >= SNOW_EPSILON;
        const giveL = allowL ? Math.min(Math.max(0, capL - left), excess * 0.5) : 0;
        const giveR = allowR ? Math.min(Math.max(0, capR - right), excess * 0.5) : 0;
        cols[i] -= giveL + giveR;
        cols[i - 1] += giveL;
        cols[i + 1] += giveR;
      } else if (
        (!preserveClearedZero || cols[i] >= SNOW_EPSILON) &&
        cols[i] < lo - SNOW_SPIKE_THRESHOLD &&
        avg > SNOW_EPSILON
      ) {
        const capC = Math.min(colMaxH ? colMaxH[i] : Infinity, colCeiling ? colCeiling[i] : Infinity);
        const deficit = Math.min(Math.max(0, capC - cols[i]), (avg - cols[i]) * 0.65);
        const takeL = Math.min(left * 0.35, deficit * 0.5);
        const takeR = Math.min(right * 0.35, deficit * 0.5);
        cols[i - 1] -= takeL;
        cols[i + 1] -= takeR;
        cols[i] += takeL + takeR;
      }
    }

    // 2) Angle-of-repose relaxation (strictly limits slope between adjacent columns, 100% volume-conserving)
    for (let pass = 0; pass < SNOW_RELAX_PASSES; pass++) {
      for (let i = start; i <= end; i++) {
        if (occ && (occ[i] || occ[i + 1])) continue;
        const diff = cols[i] - cols[i + 1];
        if (diff > SNOW_MAX_SLOPE && (!preserveClearedZero || cols[i + 1] >= SNOW_EPSILON)) {
          const capNext = Math.min(
            colMaxH ? colMaxH[i + 1] : Infinity,
            colCeiling ? colCeiling[i + 1] : Infinity
          );
          const move = Math.min((diff - SNOW_MAX_SLOPE) * 0.48, Math.max(0, capNext - cols[i + 1]));
          cols[i] -= move;
          cols[i + 1] += move;
        } else if (diff < -SNOW_MAX_SLOPE && (!preserveClearedZero || cols[i] >= SNOW_EPSILON)) {
          const capCur = Math.min(
            colMaxH ? colMaxH[i] : Infinity,
            colCeiling ? colCeiling[i] : Infinity
          );
          const move = Math.min((-diff - SNOW_MAX_SLOPE) * 0.48, Math.max(0, capCur - cols[i]));
          cols[i] += move;
          cols[i + 1] -= move;
        }
      }
    }

    // 3) Volume-preserving neighbor smoothing (when preserveClearedZero is true, never lift bare
    //    < SNOW_EPSILON columns back into a thin white film)
    const winLen = winEnd - start + 1;
    if (winLen >= 3) {
      let origSum = 0;
      for (let i = start; i <= winEnd; i++) {
        if ((occ && occ[i]) || (preserveClearedZero && cols[i] < SNOW_EPSILON)) continue;
        origSum += cols[i];
      }
      if (origSum > SNOW_EPSILON) {
        const scratch = new Float32Array(winLen);
        for (let pass = 0; pass < SNOW_SMOOTH_PASSES; pass++) {
          for (let i = start; i <= winEnd; i++) {
            const k = i - start;
            if ((occ && occ[i]) || (preserveClearedZero && cols[i] < SNOW_EPSILON)) {
              scratch[k] = 0;
              continue;
            }
            const cur = cols[i];
            const hasL =
              i > start &&
              !(occ && occ[i - 1]) &&
              (!preserveClearedZero || cols[i - 1] >= SNOW_EPSILON);
            const hasR =
              i < winEnd &&
              !(occ && occ[i + 1]) &&
              (!preserveClearedZero || cols[i + 1] >= SNOW_EPSILON);
            const lVal = hasL ? cols[i - 1] : cur;
            const rVal = hasR ? cols[i + 1] : cur;
            scratch[k] = cur * 0.6 + (lVal + rVal) * 0.2;
          }
          for (let i = start; i <= winEnd; i++) {
            if ((occ && occ[i]) || (preserveClearedZero && cols[i] < SNOW_EPSILON)) continue;
            const cap = Math.min(
              colMaxH ? colMaxH[i] : Infinity,
              colCeiling ? colCeiling[i] : Infinity
            );
            cols[i] = Math.max(0, Math.min(cap, scratch[i - start]));
          }
        }
        // Preserve total snow volume over active smoothed columns
        let nextSum = 0;
        for (let i = start; i <= winEnd; i++) {
          if ((occ && occ[i]) || (preserveClearedZero && cols[i] < SNOW_EPSILON)) continue;
          nextSum += cols[i];
        }
        if (nextSum > SNOW_EPSILON) {
          const scale = Math.max(0.92, Math.min(1.08, origSum / nextSum));
          for (let i = start; i <= winEnd; i++) {
            if ((occ && occ[i]) || (preserveClearedZero && cols[i] < SNOW_EPSILON)) continue;
            const cap = Math.min(
              colMaxH ? colMaxH[i] : Infinity,
              colCeiling ? colCeiling[i] : Infinity
            );
            cols[i] = Math.max(0, Math.min(cap, cols[i] * scale));
          }
        }
      }
    }

    // 4) After snow removal, zero out any sub-epsilon residual so cleared ground stays completely clean
    if (preserveClearedZero) {
      for (let i = start; i <= winEnd; i++) {
        if (!(occ && occ[i]) && cols[i] > 0 && cols[i] < SNOW_EPSILON) {
          cols[i] = 0;
        }
      }
    }
  }

  private shedAllFromStored(
    st: StoredLedge,
    docLeft: number,
    docTop: number,
    baseVx: number,
    baseVy: number,
    ignoreEl: HTMLElement | null,
    out: ShedParticle[]
  ) {
    let any = false;
    for (let i = 0; i < st.cols.length; i += 2) {
      const h = st.cols[i];
      if (h > 1.2 && out.length < 360) {
        const count = Math.min(3, Math.ceil(h / 7));
        for (let k = 0; k < count; k++) {
          out.push({
            x: docLeft + i * COL_STEP + Math.random() * COL_STEP * 2,
            y: docTop - Math.random() * Math.min(h, 16),
            vx: baseVx * 0.3 + (Math.random() - 0.5) * 45,
            vy: Math.max(-60, baseVy * 0.2 - Math.random() * 25),
            radius: 1.6 + Math.random() * 1.8,
            alpha: 0.9,
            life: 0,
            maxLife: 2.2 + Math.random() * 1.2,
            ignoreEl,
          });
        }
        any = true;
      }
      st.cols[i] = 0;
      if (i + 1 < st.cols.length) st.cols[i + 1] = 0;
    }
    if (any) st.dirty = true;
  }
}
