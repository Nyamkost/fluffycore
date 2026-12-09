export type SnowPreset = 'gentle' | 'snowfall' | 'blizzard';
export type PowerSaveMode = 'auto' | 'on' | 'off';
export type LangCode = 'ru' | 'en';

export interface AutoSeasonRange {
  /** 'MM-DD', e.g. '12-01' */
  from: string;
  /** 'MM-DD', e.g. '01-14' */
  to: string;
}

export interface NewYearOptions {
  surfaceSelector?: string;
  excludeSelector?: string;
  auto?: AutoSeasonRange | false;
  lang?: LangCode;
  defaultEnabled?: boolean;
}

export interface NewYearSettings {
  preset: SnowPreset;
  density: number;
  accumulation: boolean;
  snowOnFixed: boolean;
  snowOnBottom: boolean;
  garlands: boolean;
  windStrength: number;
  flakeSize: number;
  maxDriftScale: number;
  powerSave: PowerSaveMode;
  excludedSelectors: string;
}

/** Screen-space black hole attractor reported by 2D or 3D Partners stage */
export interface BlackHoleAttractor {
  screenX: number;
  screenY: number;
  radius: number;
}

/** Mass consumed by active 2D/3D black holes since the previous frame */
export interface BlackHoleEatenResult {
  /** Number of eaten snow units (flakes + stripped snowdrift chunks) -> tiny ~0.1% growth */
  snowUnits: number;
  /** Effective radii of eaten snowballs, snowmen, trees, snowplow -> normal object growth */
  objectRadii: number[];
}

export interface StoredLedge {
  cols: Float32Array;
  colMaxH: Float32Array;
  colCeiling: Float32Array;
  profileSeed: number;
  profileMaxH: number;
  occ: Uint8Array;
  dirty: boolean;
  offscreen: HTMLCanvasElement;
  offCtx: CanvasRenderingContext2D | null;
  lastPlacedX: number;
  lastPlacedY: number;
  lastPlacedOpacity?: number;
  maxH: number;
  isLarge: boolean;
  /** Volume fill ratio 0..1 over un-occluded columns */
  fill: number;
  /** Mean per-column capacity (px) over open columns */
  unitCapacity: number;
  totalVolume: number;
  volumeCapacity: number;
  catchWeight: number;
  catchMultiplier: number;
  targetCatchMultiplier: number;
  caughtFlakes: number;
  reachable: boolean;
}

export interface ActiveLedge {
  el: HTMLElement;
  docLeft: number;
  rawDocLeft?: number;
  docRight: number;
  docTop: number;
  width: number;
  height: number;
  fixedLeft: number;
  fixedTop: number;
  isFixed: boolean;
  isLarge: boolean;
  catchProb: number;
  maxH: number;
  stored: StoredLedge;
  routeLedgeKey?: string;
  ownerRouteKey?: string;
  revealEl?: HTMLElement | null;
  pageTransitionEl?: HTMLElement | null;
  scrollHostEl?: HTMLElement | null;
  scrollSlotEl?: HTMLElement | null;
  localLeft?: number;
  localTop?: number;
  baseScrollLeft?: number;
  baseScrollTop?: number;
  scrollHostLeft?: number;
  scrollHostRight?: number;
}

export interface BottomRowAnchor {
  el: HTMLElement | null;
  docLeft: number;
  docTop: number;
  width: number;
  docHeight: number;
}

export interface PlowRouteSegment {
  kind: 'ledges' | 'bottom';
  isFixed: boolean;
  surfaceY: number;
  surfaceLeft: number;
  surfaceRight: number;
  ledges: ActiveLedge[];
}

export interface Flake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  layer: 0 | 1 | 2;
  alpha: number;
  phase: number;
  freq: number;
  minLandY: number;
  /** Set when a flake has settled on a ledge/floor and waits out its natural transit before respawning */
  caught?: boolean;
}

export interface ShedParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  life: number;
  maxLife: number;
  ignoreEl: HTMLElement | null;
  noDeposit?: boolean;
}

export interface Snowball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rotation: number;
  scale: number;
  lastRollX: number;
  host: HTMLElement | 'bottom' | null;
  hostRelX: number;
  dragging: boolean;
  pushedOff?: boolean;
  squash?: number;
  squashVel?: number;
  riderActive?: boolean;
  riderDriveVx?: number;
  riderTimer?: number;
  fromPet?: boolean;
  /** Y coordinate (doc space) where current downward free-fall started; null when grounded/dragging */
  fallStartY?: number | null;
  /** Brief visual red-outline feedback timer (s) when a snowman stack ratio is rejected */
  rejectFlashTimer?: number;
}

export interface Snowman {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  rotVel?: number;
  scale: number;
  tiers: number[];
  hatStyle: 'tophat' | 'beanie';
  scarfColor: string;
  noseDir: 1 | -1;
  squash: number;
  squashVel: number;
  crushed?: number;
  crushedByBallId?: number | null;
  crushedTimer?: number;
  hatTilt?: number;
  waveTimer?: number;
  sweatTimer?: number;
  host: HTMLElement | 'bottom' | null;
  hostRelX: number;
  dragging: boolean;
  pushedOff?: boolean;
  /** Y coordinate (doc space) where current downward free-fall started; null when grounded/dragging */
  fallStartY?: number | null;
}

export interface ChristmasTree {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  rotVel?: number;
  scale: number;
  height: number;
  width: number;
  phase: number;
  squash: number;
  squashVel: number;
  crushed?: number;
  crushedByBallId?: number | null;
  crushedTimer?: number;
  crushedDir?: 1 | -1;
  sparkleTimer?: number;
  host: HTMLElement | 'bottom' | null;
  hostRelX: number;
  dragging: boolean;
  pushedOff?: boolean;
}

export interface WinterSnowballSnapshot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rotation: number;
  scale: number;
  dragging: boolean;
  pushedOff: boolean;
  onSurface: boolean;
  surfaceLeft: number;
  surfaceRight: number;
  surfaceY: number;
  rideable: boolean;
  fromPet: boolean;
}

export interface WinterSnowmanSnapshot {
  id: number;
  x: number;
  y: number;
  topY: number;
  maxR: number;
  dragging: boolean;
  pushedOff: boolean;
  crushed: number;
  crushedByBallId: number | null;
}

export interface WinterTreeSnapshot {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  dragging: boolean;
  pushedOff: boolean;
  crushed: number;
}

export interface WinterSceneSnapshot {
  enabled: boolean;
  paused: boolean;
  snowballs: WinterSnowballSnapshot[];
  snowmen: WinterSnowmanSnapshot[];
  trees: WinterTreeSnapshot[];
  hasSnowAtPoint: (docX: number, docY: number) => boolean;
  getSnowAmountAt: (docX: number, docY: number) => number;
}

export interface SnowplowState {
  active: boolean;
  isFixed: boolean;
  surfaceLeft: number;
  surfaceRight: number;
  surfaceY: number;
  localX: number;
  prevLocalX: number;
  dir: 1 | -1;
  nextStartDir: 1 | -1;
  speed: number;
  wheelAngle: number;
  jumpOffset: number;
  pushingSnow: number;
  pileVolume: number;
  routeQueue: PlowRouteSegment[];
  routeIndex: number;
  catchUpDone: boolean;
  /** Black-hole vortex capture state when a 2D/3D black hole sucks in a running snowplow */
  suckedByHole: boolean;
  vortexScreenX: number;
  vortexScreenY: number;
  vortexVx: number;
  vortexVy: number;
  vortexRot: number;
  vortexScale: number;
}

export interface PersistedFlake {
  rx: number;
  ry: number;
  vy: number;
  radius: number;
  layer: 0 | 1 | 2;
  alpha: number;
  phase: number;
  freq: number;
  minLandRY: number;
}

export interface PersistedObjectPos {
  rx: number;
  radius?: number;
  tiers?: number[];
  hatStyle?: 'tophat' | 'beanie';
  scarfColor?: string;
  noseDir?: 1 | -1;
  height?: number;
  width?: number;
  phase?: number;
}

export interface NewYearPersistedState {
  version: 5;
  enabled: boolean;
  paused: boolean;
  settings: NewYearSettings;
  plowNextStartDir: 1 | -1;
  flakes: PersistedFlake[];
  bottomBins: number[];
  snowballs: PersistedObjectPos[];
  snowmen: PersistedObjectPos[];
  trees: PersistedObjectPos[];
}

export type NewYearStatus = 'running' | 'paused' | 'stopped';

export interface NewYearPublicState {
  enabled: boolean;
  paused: boolean;
  status: NewYearStatus;
  settings: NewYearSettings;
  snowplowActive: boolean;
  treeCount: number;
  snowmanCount: number;
  snowballCount: number;
}
