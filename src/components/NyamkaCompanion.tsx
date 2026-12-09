import React, { useEffect, useRef } from 'react';
import { isMobileViewport } from '../newyear/ledges';
import { NewYearMode } from '../newyear/newyear-mode';
import { FALL_BREAK_HEIGHT } from '../newyear/physics';
import type { WinterSceneSnapshot, WinterSnowballSnapshot } from '../newyear/types';
import './NyamkaCompanion.css';

/** Nyamka autonomous snowball crafting limits & tuning */
const MAX_NYAMKA_SNOWBALLS = 1;
/** true = count all snowballs on the map (craft at most 1 only when no snowballs exist on map) */
const COUNT_ALL_SNOWBALLS_FOR_LIMIT = true;
const NYAMKA_SNOWBALL_COOLDOWN_MIN = 30;
const NYAMKA_SNOWBALL_COOLDOWN_MAX = 46;
const NYAMKA_SNOWBALL_CHANCE = 0.09;
const NYAMKA_MIN_SNOW_TO_CRAFT = 2.0;

/** Nyamka autonomous snowman-building series quota, spacing & retry limits */
const MAX_NYAMKA_SNOWMEN = 3; // Base cap for a single building series
const MIN_NYAMKA_SNOWMEN = 1; // Always build at least 1 snowman per series regardless of map count
const NYAMKA_SNOWMAN_SERIES_COOLDOWN = 95; // Real-time seconds before a new series can start
const NYAMKA_SNOWMAN_BETWEEN_COOLDOWN = 26; // Real-time seconds between snowmen within one series (leaves room for other emotes)
const NYAMKA_SNOWMAN_INITIAL_COOLDOWN = 24; // Initial real-time warmup before first series
const MAX_BUILD_ATTEMPTS = 3; // Max failed attempts per snowman slot before skipping it
const NYAMKA_SNOWMAN_BUILD_CHANCE = 0.13; // Chance to start a new series when eligible
const NYAMKA_SNOWMAN_CONTINUE_CHANCE = 0.35; // Chance to build the next snowman in an active series (so other emotes mix in)
/** Min 2D distance (px) from any existing snowman (~3.5x large snowman width: ~45px -> 160px) */
const MIN_SNOWMAN_DISTANCE = 160;
const NYAMKA_SNOWMAN_EDGE_MARGIN = 26; // Min clearance from ledge edges when placing a snowman
const NYAMKA_SNOWMAN_STAND_OFFSET = 28; // Horizontal offset between Nyamka and the snowman she builds

/** Nyamka snowball-riding obstacle avoidance & stall recovery constants */
const BALL_RIDE_OBSTACLE_MARGIN = 18; // Extra px buffer in front of a snowman/tree
const BALL_RIDE_BLOCKED_TIME = 0.32; // Seconds of near-zero ball speed before treating path as blocked
const BALL_RIDE_TURN_COOLDOWN = 0.55; // Min seconds between obstacle turnarounds (prevents jitter)
const BALL_RIDE_STALL_SPEED = 14; // px/s below which a driven snowball is considered stalled
const MAX_ACTIVE_TREATS = 8;

interface NyamkaCompanionProps {
  enabled: boolean;
  dark: boolean;
  pageKey: string;
  treatSignal: number;
}

type PetStateName =
  | 'idle'
  | 'walk'
  | 'peek'
  | 'jump_prep'
  | 'jump'
  | 'fall'
  | 'sit'
  | 'hum'
  | 'campfire'
  | 'cocoa'
  | 'book'
  | 'laptop'
  | 'groom'
  | 'stretch'
  | 'wave'
  | 'dance'
  | 'firefly'
  | 'sleep'
  | 'splat'
  | 'squished'
  | 'dazed'
  | 'chase'
  | 'eat'
  | 'petted'
  | 'grabbed'
  | 'scold'
  | 'admire_winter'
  | 'ball_ride'
  | 'make_snowball'
  | 'build_snowman'
  | 'shake_snow'
  | 'bh_flee'
  | 'bh_sucked'
  | 'bh_eaten'
  | 'glitch';

type RenderPose =
  | 'idle'
  | 'walk'
  | 'peek'
  | 'crouch'
  | 'jump'
  | 'fall'
  | 'sit'
  | 'sleep'
  | 'splat'
  | 'dazed'
  | 'grabbed'
  | 'petted'
  | 'eat'
  | 'scold'
  | 'groom'
  | 'stretch_bow'
  | 'stretch_tall'
  | 'wave'
  | 'dance'
  | 'type'
  | 'balance'
  | 'make_snowball'
  | 'shake_snow'
  | 'crawl'
  | 'glitch';

type TreatType = 'strawberry' | 'choco' | 'oreo';
type PropKind = 'campfire' | 'cocoa' | 'book' | 'laptop' | 'strawberry' | 'choco' | 'oreo';
type IconKind =
  | 'note'
  | 'heart'
  | 'zzz'
  | 'bang'
  | 'question'
  | 'star'
  | 'angry'
  | 'sparkle'
  | 'dream_berry'
  | 'glitch';

interface Ledge {
  id: string;
  el: HTMLElement | null;
  left: number;
  right: number;
  y: number;
  isFloor: boolean;
  isHeader?: boolean;
  tier: number;
}

interface Treat {
  id: number;
  type: TreatType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
  ledgeId: string | null;
  hostEl: HTMLElement | null;
  hostRelX: number;
  bites: number;
  unreachableTries?: number;
}

interface Particle {
  kind: 'icon' | 'dot';
  icon?: IconKind;
  color?: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  wobblePhase: number;
  gravity?: number;
}

interface RenderState {
  facing: 1 | -1;
  pose: RenderPose;
  animTime: number;
  walkCycle: number;
  wagPhase: number;
  blink: boolean;
  eyeDx: number;
  eyeDy: number;
  velX: number;
  newYearHat: boolean;
  balanceWobble?: boolean;
  scared?: boolean;
  wideEyes?: boolean;
}

const SCALE = 4; // Fixed 4x pixel scale

const PAL = {
  body: '#B86637',
  bodyShade: '#9B5129',
  caramel: '#DC9F75',
  glaze: '#6B361F',
  paws: '#582B19',
  eye: '#1E0E08',
  strawberry: '#E03E4B',
  strawberryDark: '#C42B37',
  leaf: '#5EC269',
  cream: '#FFF3E6',
  cookie: '#3A2118',
  note: '#B8C0D4',
  steam: '#8DB8D0',
  codeCyan: '#6FE3FF',
  laptopBody: '#687387',
  laptopDark: '#394150',
  bookCover: '#8E442D',
  fire1: '#FF9A3C',
  fire2: '#FFD65A',
  fire3: '#E0483E',
  wood: '#7A4A2E',
  glitchA: '#FF3B5C',
  glitchB: '#49E6FF',
} as const;

const STATIONARY_STATES = new Set<PetStateName>([
  'idle',
  'peek',
  'jump_prep',
  'sit',
  'hum',
  'campfire',
  'cocoa',
  'book',
  'laptop',
  'groom',
  'stretch',
  'wave',
  'dance',
  'firefly',
  'sleep',
  'splat',
  'squished',
  'dazed',
  'petted',
  'eat',
  'scold',
  'admire_winter',
  'make_snowball',
  'build_snowman',
  'shake_snow',
  'glitch',
]);

// Header controls where the user can place Nyamka (sound/music/theme, Discord, New Year controls, nav tabs, brand)
const HEADER_LEDGE_SELECTOR =
  '.os-header .header-utility-group, .os-header .header-discord-btn, .os-header .ny-dock-inline, .os-header .ny-toggle-btn, .os-header .nav-pills, .os-header .brand-btn';

// Exact same surface selectors where FluffyCore snow can settle (from src/newyear/ledges.ts)
const LEDGE_SELECTOR =
  'section, article, button, input, dialog, img, video, [data-snow="on"], .archive-card, .stat-box, .btn-primary, .btn-secondary, .nav-pill, .nav-pills, .header-utility-group, .icon-btn, .ny-dock-inline, .invite-copy-chip, .hero-icon, .feature-pill-card, .role-card, .rule-item, .price-row-card, .donor-card, .stats-review-card, .stats-kpi-card, .art-card, .arsenal-bar, .partners-stage-wrap, .page-tag';

const LEDGE_EXCLUDE_SELECTOR =
  '[data-snow="off"], .brand-btn, .ny-panel, .ny-viewport-layer, .ny-doc-decor-layer, .ny-doc-slot, .ny-chart-slot, .ny-chart-slot-clip, .nyamka-pet-host, [data-row="bottom"], .site-footer, footer, .partner-orb, .mobile-bottom-nav, .mobile-nav-item, .hero-boost-pill, .archive-dot, .choco-swatch, .lightbox-backdrop, .boot-overlay, .partner-tooltip, .nyamka-pet-hitbox';

const MEDIA_TAGS = new Set(['IMG', 'VIDEO']);
const ELEMENT_UID_MAP = new WeakMap<HTMLElement, string>();
let nextElementUid = 1;

function getElementUid(el: HTMLElement): string {
  let uid = ELEMENT_UID_MAP.get(el);
  if (!uid) {
    uid = `nyamka-el-${nextElementUid++}`;
    ELEMENT_UID_MAP.set(el, uid);
  }
  return uid;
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
    if (trimmed.length === 9) return parseInt(trimmed.slice(7, 9), 16) / 255;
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

function hasVisibleEdge(el: HTMLElement, cs: CSSStyleDeclaration): boolean {
  if (MEDIA_TAGS.has(el.tagName) || el.getAttribute('data-snow') === 'on') return true;
  const bgAlpha = parseCssAlpha(cs.backgroundColor);
  const borderTopW = parseFloat(cs.borderTopWidth) || 0;
  const borderTopAlpha =
    borderTopW >= 0.5 && cs.borderTopStyle !== 'none' ? parseCssAlpha(cs.borderTopColor) : 0;
  return bgAlpha > 0.04 || borderTopAlpha > 0.04 || hasVisibleBoxShadow(cs.boxShadow);
}

function isElementAndAncestorsVisible(el: HTMLElement): boolean {
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const cs = window.getComputedStyle(cur);
    const isPageFade = cur.classList.contains('page-transition');
    if (
      cs.display === 'none' ||
      cs.visibility === 'hidden' ||
      (!isPageFade && parseFloat(cs.opacity) <= 0.05)
    ) {
      return false;
    }
    cur = cur.parentElement;
  }
  return true;
}

function drawPixelRect(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  px: number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) {
  ctx.fillStyle = color;
  ctx.fillRect(
    Math.round(ox + x * px),
    Math.round(oy + y * px),
    Math.round(w * px),
    Math.round(h * px)
  );
}

function drawNyamka(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  px: number,
  state: RenderState
) {
  const {
    facing,
    pose,
    animTime,
    walkCycle,
    wagPhase,
    blink,
    eyeDx,
    eyeDy,
    velX,
    newYearHat,
    balanceWobble,
    scared,
    wideEyes,
  } = state;

  const P = (x: number, y: number, w: number, h: number, color: string) => {
    const rx = facing === 1 ? x : 18 - x - w;
    drawPixelRect(ctx, ox, oy, px, rx, y, w, h, color);
  };

  const isSleeping = pose === 'sleep';
  const isSplat = pose === 'splat';
  const isCrawling = pose === 'crawl';
  const isCrouch = pose === 'crouch' || pose === 'make_snowball';
  const isStretch = pose === 'stretch_bow' || pose === 'stretch_tall';
  const isSitting =
    pose === 'sit' || pose === 'eat' || pose === 'petted' || pose === 'groom' || pose === 'type';
  const isWalking = pose === 'walk';
  const isBalance = pose === 'balance';
  const isShakeSnow = pose === 'shake_snow';
  const isGlitch = pose === 'glitch';

  // Smooth 6-phase distance-locked gait cycle
  const walkStep = ((Math.floor(walkCycle * 6) % 6) + 6) % 6;
  const breath = isSleeping && Math.sin(animTime * 2.0) > 0.25 ? 1 : 0;

  let bodyY = 6;
  let bodyH = 7;
  let bodyX = 4;
  let bodyW = 10;

  if (isSplat) {
    bodyY = 11;
    bodyH = 4;
    bodyX = 3;
    bodyW = 12;
  } else if (isCrawling) {
    bodyY = 10;
    bodyH = 4;
    bodyX = 3;
    bodyW = 11;
  } else if (isSitting) {
    bodyY = 7;
    bodyH = 7;
  } else if (isCrouch) {
    bodyY = 7;
    bodyH = 6;
  } else if (isSleeping) {
    bodyY = 8 + breath;
    bodyH = 7 - breath;
    bodyX = 3;
    bodyW = 11;
  }

  const gx = isGlitch
    ? (Math.floor(animTime * 42) % 3) - 1
    : isShakeSnow
      ? Math.floor(animTime * 28) % 2 === 0
        ? -1
        : 1
      : 0;

  // ---------------------------------------------------------------------------
  // A. ANCHORED FLUFFY CHOCOLATE-DIPPED TAIL (Root fixed at x=3, y=bodyY+4..5)
  // ---------------------------------------------------------------------------
  const wagWave = Math.sin(wagPhase);
  let wagStage = 0; // -2..+2 seamless phase-accumulated wag
  if (pose === 'fall') {
    wagStage = 2;
  } else if (pose === 'jump') {
    wagStage = -2;
  } else if (wagWave > 0.65) {
    wagStage = 2;
  } else if (wagWave > 0.2) {
    wagStage = 1;
  } else if (wagWave < -0.65) {
    wagStage = -2;
  } else if (wagWave < -0.2) {
    wagStage = -1;
  }

  const rootY = bodyY + 4;
  if (isSplat || isCrawling) {
    const wiggle = isCrawling && walkStep % 2 === 1 ? -1 : 0;
    P(0, 12 + wiggle, 3, 2, PAL.body);
    P(0, 11 + wiggle, 3, 1, PAL.glaze);
  } else if (isSleeping) {
    P(1, 11, 2, 3, PAL.body);
    P(1, 11, 2, 1, PAL.glaze);
    P(2, 13, 2, 1, PAL.bodyShade);
  } else {
    // Fixed root segment glued to lower-back edge (never detaches!)
    P(3, rootY - 1, 1, 1, PAL.glaze);
    P(3, rootY, 1, 2, PAL.body);

    if (wagStage <= -2) {
      P(1, rootY, 2, 2, PAL.body);
      P(1, rootY - 1, 2, 1, PAL.glaze);
      P(2, rootY + 2, 1, 1, PAL.bodyShade);
      P(0, rootY + 1, 1, 1, PAL.body);
      P(0, rootY, 1, 1, PAL.glaze);
    } else if (wagStage === -1) {
      P(1, rootY, 2, 2, PAL.body);
      P(1, rootY - 1, 2, 1, PAL.glaze);
      P(0, rootY, 1, 1, PAL.glaze);
      P(0, rootY + 1, 1, 1, PAL.body);
    } else if (wagStage === 0) {
      P(1, rootY - 1, 2, 3, PAL.body);
      P(1, rootY - 2, 2, 1, PAL.glaze);
      P(0, rootY - 1, 1, 1, PAL.glaze);
      P(0, rootY, 1, 1, PAL.body);
    } else if (wagStage === 1) {
      P(1, rootY - 2, 2, 3, PAL.body);
      P(1, rootY - 2, 2, 1, PAL.glaze);
      P(0, rootY - 1, 1, 1, PAL.glaze);
      P(0, rootY, 1, 1, PAL.body);
    } else {
      P(2, rootY - 2, 1, 3, PAL.body);
      P(1, rootY - 2, 1, 2, PAL.body);
      P(1, rootY - 3, 2, 1, PAL.glaze);
      P(0, rootY - 2, 1, 1, PAL.glaze);
      P(0, rootY - 1, 1, 1, PAL.body);
    }
  }

  // ---------------------------------------------------------------------------
  // B. 4 TINY DARK-CHOCOLATE LEGS
  // ---------------------------------------------------------------------------
  if (!isSleeping && !isSplat) {
    const legY = bodyY + bodyH;
    const legCol = PAL.paws;

    if (isCrawling) {
      // Cute low tummy-crawl scrambling paws!
      const cStep = walkStep % 2;
      P(4 + cStep, legY, 1, 1, legCol);
      P(7 - cStep, legY, 1, 1, legCol);
      P(10 + cStep, legY, 1, 1, legCol);
      P(12 - cStep, legY, 1, 1, legCol);
    } else if (isSitting) {
      P(5, legY, 1, 1, legCol);
      P(7, legY, 1, 1, legCol);
      P(10, legY, 1, 1, legCol);
      P(12, legY, 1, 1, legCol);
    } else if (pose === 'dance') {
      // Happy alternating tippy-taps!
      const tap = Math.floor(animTime * 11) % 2;
      P(5, legY, 1, tap === 0 ? 2 : 1, legCol);
      P(7, legY, 1, tap === 1 ? 2 : 1, legCol);
      P(10, legY, 1, tap === 0 ? 2 : 1, legCol);
      P(12, legY, 1, tap === 1 ? 2 : 1, legCol);
    } else if (pose === 'grabbed') {
      // Legs always attached to legY, kicking cleanly down to 3px (like Photo 2!)
      const kick = Math.floor(animTime * 14) % 2;
      P(5, legY, 1, kick === 0 ? 3 : 1, legCol);
      P(7, legY, 1, kick === 1 ? 3 : 1, legCol);
      P(10, legY, 1, kick === 1 ? 3 : 1, legCol);
      P(12, legY, 1, kick === 0 ? 3 : 1, legCol);
    } else if (pose === 'jump') {
      P(5, legY, 1, 2, legCol);
      P(7, legY, 1, 1, legCol);
      P(10, legY, 1, 1, legCol);
      P(12, legY, 1, 2, legCol);
    } else if (pose === 'fall') {
      P(4, legY, 1, 2, legCol);
      P(7, legY, 1, 2, legCol);
      P(10, legY, 1, 2, legCol);
      P(13, legY, 1, 2, legCol);
    } else if (isBalance) {
      // Brisk circus paw-treading on top of a rolling snowball!
      const tread = ((Math.floor(walkCycle * 8) % 4) + 4) % 4;
      P(5, legY, 1, tread === 0 || tread === 3 ? 2 : 1, legCol);
      P(7, legY, 1, tread === 1 || tread === 2 ? 2 : 1, legCol);
      P(10, legY, 1, tread === 1 || tread === 2 ? 2 : 1, legCol);
      P(12, legY, 1, tread === 0 || tread === 3 ? 2 : 1, legCol);
    } else if (isWalking) {
      if (walkStep === 0) {
        P(5, legY, 1, 2, legCol);
        P(7, legY, 1, 2, legCol);
        P(10, legY, 1, 2, legCol);
        P(12, legY, 1, 2, legCol);
      } else if (walkStep === 1) {
        P(4, legY, 1, 2, legCol);
        P(7, legY, 1, 1, legCol);
        P(10, legY, 1, 1, legCol);
        P(13, legY, 1, 2, legCol);
      } else if (walkStep === 2) {
        P(4, legY, 1, 1, legCol);
        P(7, legY, 1, 2, legCol);
        P(10, legY, 1, 2, legCol);
        P(13, legY, 1, 1, legCol);
      } else if (walkStep === 3) {
        P(5, legY, 1, 2, legCol);
        P(7, legY, 1, 2, legCol);
        P(10, legY, 1, 2, legCol);
        P(12, legY, 1, 2, legCol);
      } else if (walkStep === 4) {
        P(5, legY, 1, 1, legCol);
        P(8, legY, 1, 2, legCol);
        P(9, legY, 1, 2, legCol);
        P(12, legY, 1, 1, legCol);
      } else {
        P(5, legY, 1, 2, legCol);
        P(8, legY, 1, 1, legCol);
        P(9, legY, 1, 1, legCol);
        P(12, legY, 1, 2, legCol);
      }
    } else {
      P(5, legY, 1, 2, legCol);
      P(7, legY, 1, 2, legCol);
      P(10, legY, 1, 2, legCol);
      P(12, legY, 1, 2, legCol);
    }
  }

  // ---------------------------------------------------------------------------
  // C. MAIN BOXY BODY (Zero hair, warm milk chocolate + minimalist cocoa glaze)
  // ---------------------------------------------------------------------------
  P(bodyX + gx, bodyY, bodyW, bodyH, PAL.body);
  P(bodyX + gx, bodyY + bodyH - 1, bodyW, 1, PAL.bodyShade);

  // Chocolate glaze drip on back/shoulder (locked ON)
  P(bodyX + 1 + gx, bodyY, 2, isSplat ? 1 : 2, PAL.glaze);
  if (!isSplat) P(bodyX + 2 + gx, bodyY + 2, 1, 1, PAL.glaze);
  P(bodyX + 3 + gx, bodyY, 1, 1, PAL.glaze);

  const headTopY = bodyY;

  // ---------------------------------------------------------------------------
  // C2. CUTE ROUND FRONT PAW / ARM (Always anchored at headTopY + 3!)
  // ---------------------------------------------------------------------------
  {
    let armX = bodyX + bodyW + gx;
    let armY = headTopY + 3;
    if (isSplat) {
      armY = 13;
    } else if (isCrawling) {
      armX = bodyX + bodyW + gx + (walkStep % 2 === 0 ? 0 : -1);
      armY = 12;
    } else if (isSleeping) {
      armY = bodyY + 3;
    } else if (pose === 'groom') {
      const gPhase = Math.sin(animTime * 8.5);
      armX -= gPhase > 0.3 ? 1 : 0;
      armY = headTopY + (gPhase > 0 ? 1 : 3);
    } else if (pose === 'wave') {
      armY = headTopY + (Math.sin(animTime * 11) > 0 ? 1 : 3);
    } else if (pose === 'type') {
      armY = headTopY + (Math.floor(animTime * 15) % 2 === 0 ? 2 : 3);
    } else if (pose === 'dance') {
      armY = headTopY + (Math.floor(animTime * 11) % 2 === 0 ? 2 : 3);
    } else if (pose === 'balance') {
      armY =
        headTopY +
        (balanceWobble
          ? Math.floor(animTime * 18) % 2 === 0
            ? 0
            : 2
          : Math.sin(animTime * 9.5) > 0
            ? 1
            : 2);
    } else if (pose === 'make_snowball') {
      armY = headTopY + (Math.floor(animTime * 12) % 2 === 0 ? 3 : 4);
    } else if (scared) {
      armY = headTopY + (Math.floor(animTime * 22) % 2 === 0 ? 0 : 2);
    } else if (pose === 'scold') {
      armY = headTopY + (Math.floor(animTime * 14) % 2 === 0 ? 2 : 3);
    }

    P(armX, armY, 2, 2, PAL.body);
    P(armX + 1, armY + 1, 1, 1, PAL.bodyShade);
  }

  // ---------------------------------------------------------------------------
  // D. ASYMMETRIC EARS (NO HAIR between them!)
  // ---------------------------------------------------------------------------
  const earTwitch =
    (pose === 'idle' || isSleeping) && Math.sin(animTime * 1.9) > 0.968 ? -1 : 0;
  const floppyLift =
    pose === 'fall' ||
    pose === 'grabbed' ||
    pose === 'jump' ||
    pose === 'dance' ||
    isShakeSnow ||
    Boolean(scared) ||
    (isBalance && balanceWobble)
      ? -1
      : 0;

  if (isSplat || isCrawling) {
    P(bodyX + 1, bodyY - 1, 2, 1, PAL.body);
    P(bodyX + 2, bodyY - 1, 1, 1, PAL.strawberry);
    P(bodyX + bodyW - 2, bodyY - 1, 2, 1, PAL.glaze);
    P(bodyX + bodyW, bodyY, 1, 1, PAL.glaze);
  } else if (isSleeping) {
    P(bodyX + 1, bodyY - 1 + earTwitch, 2, 1, PAL.body);
    P(bodyX + 1, bodyY - 2 + earTwitch, 1, 1, PAL.body);
    P(bodyX + 2, bodyY - 1 + earTwitch, 1, 1, PAL.strawberry);
    P(bodyX + bodyW - 2, bodyY - 1, 2, 1, PAL.glaze);
    P(bodyX + bodyW, bodyY, 1, 1, PAL.glaze);
  } else {
    P(bodyX + gx, bodyY - 2 + earTwitch, 1, 1, PAL.body);
    P(bodyX + gx, bodyY - 1 + earTwitch, 1, 1, PAL.body);
    P(bodyX + 1 + gx, bodyY - 1 + earTwitch, 1, 1, PAL.strawberry);
    P(bodyX + 2 + gx, bodyY - 1 + earTwitch, 1, 1, PAL.body);

    const feX = bodyX + bodyW - 2 + gx;
    P(feX, headTopY - 1 + floppyLift, 2, 1, PAL.body);
    P(feX + 1, headTopY - 1 + floppyLift, 1, 1, PAL.glaze);
    P(feX + 2, headTopY + floppyLift, 1, 2, PAL.glaze);
  }

  // ---------------------------------------------------------------------------
  // D2. NEW YEAR SANTA HAT (Only worn when NewYearMode is enabled!)
  // ---------------------------------------------------------------------------
  if (newYearHat) {
    const pomSway = Math.max(-1, Math.min(1, Math.round(-velX * 0.006)));
    const hy = headTopY;

    if (isSleeping || isSplat) {
      P(bodyX + 3, hy - 1, 6, 1, PAL.cream);
      P(bodyX + 4, hy - 2, 4, 1, PAL.strawberry);
      P(bodyX + 3, hy - 3, 2, 1, PAL.strawberry);
      P(bodyX + 2, hy - 2, 1, 1, PAL.cream);
    } else {
      P(bodyX + 2 + gx, hy - 1, 6, 1, PAL.cream);
      P(bodyX + 3 + gx, hy - 2, 4, 1, PAL.strawberry);
      P(bodyX + 3 + gx, hy - 3, 3, 1, PAL.strawberry);
      P(bodyX + 2 + gx, hy - 4, 2, 1, PAL.strawberryDark);
      P(bodyX + 1 + gx + pomSway, hy - 3, 1, 1, PAL.cream);
    }
  }

  // ---------------------------------------------------------------------------
  // G. EXPRESSIVE MINIMALIST PIXEL EYES (Strictly dark PAL.eye, no cheeks/nose!)
  // ---------------------------------------------------------------------------
  const clampedDx = isSleeping || isSplat ? 0 : Math.max(-1, Math.min(0, eyeDx));
  const ex1 = bodyX + 4 + gx + clampedDx;
  const ex2 = bodyX + 8 + gx + clampedDx;
  const ey = headTopY + 2 + (isSleeping ? 1 : Math.max(-1, Math.min(1, eyeDy)));

  const happySquint =
    pose === 'petted' ||
    pose === 'groom' ||
    pose === 'dance' ||
    isShakeSnow ||
    (isBalance && !balanceWobble && Math.sin(animTime * 2.3) > 0.25) ||
    isStretch ||
    (pose === 'wave' && Math.sin(animTime * 6) > 0.1) ||
    (pose === 'eat' && Math.floor(animTime * 6) % 2 === 0);

  if (isSplat || isCrawling) {
    if (blink) {
      P(bodyX + 4, bodyY + 2, 2, 1, PAL.eye);
      P(bodyX + 9, bodyY + 2, 2, 1, PAL.eye);
    } else {
      P(bodyX + 5, bodyY + 1, 1, isCrawling ? 2 : 1, PAL.eye);
      P(bodyX + 9, bodyY + 1, 1, isCrawling ? 2 : 1, PAL.eye);
    }
  } else if (isSleeping) {
    P(bodyX + 4, bodyY + 3, 2, 1, PAL.eye);
    P(bodyX + 8, bodyY + 3, 2, 1, PAL.eye);
  } else if (happySquint) {
    // Crisp >< happy eyes (no cheeks, no red nose!)
    const peY = headTopY + 2;
    P(bodyX + 2 + gx, peY, 1, 1, PAL.eye);
    P(bodyX + 3 + gx, peY + 1, 1, 1, PAL.eye);
    P(bodyX + 2 + gx, peY + 2, 1, 1, PAL.eye);

    P(bodyX + 8 + gx, peY, 1, 1, PAL.eye);
    P(bodyX + 7 + gx, peY + 1, 1, 1, PAL.eye);
    P(bodyX + 8 + gx, peY + 2, 1, 1, PAL.eye);
  } else if (pose === 'grabbed' || (pose === 'fall' && Boolean(wideEyes)) || (isBalance && balanceWobble) || scared) {
    // Solid dark 2x2 wide-open surprised/scared eyes (no white pixel!)
    const gy = headTopY + 2;
    P(bodyX + 2 + gx, gy, 2, 2, PAL.eye);
    P(bodyX + 7 + gx, gy, 2, 2, PAL.eye);
  } else if (pose === 'scold') {
    const sy = headTopY + 2;
    P(bodyX + 3 + gx, sy, 1, 1, PAL.eye);
    P(bodyX + 4 + gx, sy + 1, 1, 1, PAL.eye);
    P(bodyX + 8 + gx, sy, 1, 1, PAL.eye);
    P(bodyX + 7 + gx, sy + 1, 1, 1, PAL.eye);
  } else if (pose === 'dazed') {
    // Spinning @ @ dizzy eyes (strictly dark PAL.eye pixels, no light/gray tint!)
    const spin = Math.floor(animTime * 11) % 4;
    const dy = headTopY + 2;
    const lx = bodyX + 2 + gx;
    const rx = bodyX + 7 + gx;

    const drawSwirl = (sx: number, sy: number) => {
      if (spin === 0) {
        P(sx, sy, 2, 1, PAL.eye);
        P(sx, sy + 1, 1, 1, PAL.eye);
        P(sx + 2, sy + 1, 1, 1, PAL.eye);
      } else if (spin === 1) {
        P(sx + 1, sy, 1, 2, PAL.eye);
        P(sx, sy, 1, 1, PAL.eye);
        P(sx, sy + 2, 1, 1, PAL.eye);
      } else if (spin === 2) {
        P(sx, sy + 1, 2, 1, PAL.eye);
        P(sx + 1, sy, 1, 1, PAL.eye);
        P(sx - 1, sy, 1, 1, PAL.eye);
      } else {
        P(sx, sy, 1, 2, PAL.eye);
        P(sx + 1, sy + 1, 1, 1, PAL.eye);
        P(sx + 1, sy - 1, 1, 1, PAL.eye);
      }
    };

    drawSwirl(lx, dy);
    drawSwirl(rx, dy);
  } else if (isGlitch) {
    P(ex1, ey, 1, 2, PAL.glitchA);
    P(ex2, ey, 1, 2, PAL.glitchB);
    P(bodyX + 2, bodyY + 1, 2, 1, PAL.glitchB);
    P(bodyX + 7, bodyY + 4, 2, 1, PAL.glitchA);
  } else if (blink) {
    P(ex1, ey + 1, 1, 1, PAL.eye);
    P(ex2, ey + 1, 1, 1, PAL.eye);
  } else {
    P(ex1, ey, 1, 2, PAL.eye);
    P(ex2, ey, 1, 2, PAL.eye);
  }
}

function drawPixelProp(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  px: number,
  kind: PropKind,
  t: number,
  facing: 1 | -1 = 1
) {
  const P = (x: number, y: number, w: number, h: number, c: string) =>
    drawPixelRect(ctx, ox, oy, px, x, y, w, h, c);

  if (kind === 'campfire') {
    const cx = ox + 3.5 * px;
    const cy = oy + 2 * px;
    const pulse = 0.28 + Math.sin(t * 7.5) * 0.06;
    const grad = ctx.createRadialGradient(cx, cy, px * 0.5, cx, cy, px * 9.5);
    grad.addColorStop(0, `rgba(255, 196, 86, ${pulse.toFixed(2)})`);
    grad.addColorStop(0.55, 'rgba(255, 138, 52, 0.11)');
    grad.addColorStop(1, 'rgba(255, 138, 52, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, px * 9.5, 0, Math.PI * 2);
    ctx.fill();

    P(1, 4, 5, 1, PAL.wood);
    P(0, 5, 7, 1, '#4C2D1B');
    const f = Math.floor(t * 7) % 3;
    P(2, 2, 3, 2, PAL.fire1);
    P(3, 1 + (f === 1 ? 1 : 0), 1, 2, PAL.fire2);
    P(2 + (f === 2 ? 2 : 0), 1, 1, 1, PAL.fire3);
    P(3, 3, 1, 1, '#FFF5B8');
  } else if (kind === 'cocoa') {
    P(1, 2, 4, 4, PAL.cream);
    P(5, 3, 1, 2, '#D8C7B4');
    P(1, 5, 4, 1, '#CBB7A2');
    P(2, 2, 2, 1, PAL.glaze);
    const step = Math.floor(t * 3.2) % 3;
    P(2, -(step === 0 ? 0 : 1), 1, 1, PAL.steam);
    P(3, -1 - (step === 1 ? 1 : 0), 1, 1, PAL.steam);
    P(4, -2 - (step === 2 ? 1 : 0), 1, 1, PAL.cream);
  } else if (kind === 'book') {
    // Cozy open pixel book on the ledge
    P(0, 5, 7, 1, PAL.bookCover);
    P(1, 3, 5, 2, PAL.cream);
    P(3, 3, 1, 2, '#D6C3AE'); // spine crease
    // Subtle page-flip animation
    if (Math.sin(t * 2.6) > 0.86) {
      P(2, 2, 2, 1, PAL.cream);
    }
  } else if (kind === 'laptop') {
    // Mini Obsidian-Prism style pixel terminal/laptop (screen faces Nyamka!)
    const screenCx = ox + (facing === 1 ? 4.5 : 1.5) * px;
    const screenCy = oy + 2.5 * px;
    const grad = ctx.createRadialGradient(screenCx, screenCy, px * 0.4, screenCx, screenCy, px * 6.5);
    grad.addColorStop(0, 'rgba(111, 227, 255, 0.22)');
    grad.addColorStop(1, 'rgba(111, 227, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(screenCx, screenCy, px * 6.5, 0, Math.PI * 2);
    ctx.fill();

    if (facing === 1) {
      // Keyboard on left, angled screen on right facing Nyamka
      P(0, 5, 5, 1, PAL.laptopBody);
      P(4, 1, 2, 4, PAL.laptopDark);
      P(4, 2, 1, 2, PAL.codeCyan);
    } else {
      P(1, 5, 5, 1, PAL.laptopBody);
      P(0, 1, 2, 4, PAL.laptopDark);
      P(1, 2, 1, 2, PAL.codeCyan);
    }
    // Floating pixel code sparkles rising diagonally (exact Photo 1 homage!)
    const cStep = Math.floor(t * 4.5) % 3;
    const dir = facing === 1 ? 1 : -1;
    P(3 + dir * cStep, -cStep, 1, 1, cStep === 2 ? PAL.cream : PAL.codeCyan);
  } else if (kind === 'strawberry') {
    P(2, 1, 2, 1, PAL.leaf);
    P(1, 2, 4, 2, PAL.strawberry);
    P(2, 4, 2, 1, PAL.strawberry);
    P(2, 2, 1, 1, '#FF8E97');
    P(4, 3, 1, 1, '#FFE3B0');
  } else if (kind === 'choco') {
    P(1, 1, 4, 4, PAL.glaze);
    P(2, 2, 1, 1, PAL.body);
    P(4, 2, 1, 1, PAL.body);
    P(2, 4, 1, 1, PAL.body);
    P(1, 1, 4, 1, '#85462A');
  } else if (kind === 'oreo') {
    P(1, 2, 4, 1, PAL.cookie);
    P(1, 3, 4, 1, PAL.cream);
    P(1, 4, 4, 1, PAL.cookie);
    P(2, 2, 2, 1, '#573427');
  }
}

function drawPixelIcon(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  px: number,
  icon: IconKind,
  alpha: number
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const P = (x: number, y: number, w: number, h: number, c: string) =>
    drawPixelRect(ctx, ox, oy, px, x, y, w, h, c);

  if (icon === 'note') {
    P(2, 0, 1, 4, PAL.note);
    P(3, 1, 1, 1, PAL.note);
    P(0, 3, 2, 2, PAL.note);
  } else if (icon === 'heart') {
    P(0, 0, 2, 2, PAL.strawberry);
    P(3, 0, 2, 2, PAL.strawberry);
    P(1, 1, 3, 2, PAL.strawberry);
    P(2, 3, 1, 1, PAL.strawberry);
  } else if (icon === 'zzz') {
    P(0, 0, 3, 1, PAL.note);
    P(1, 1, 1, 1, PAL.note);
    P(0, 2, 3, 1, PAL.note);
  } else if (icon === 'bang') {
    P(1, 0, 1, 3, PAL.strawberry);
    P(1, 4, 1, 1, PAL.strawberry);
  } else if (icon === 'question') {
    P(0, 0, 3, 1, PAL.caramel);
    P(2, 1, 1, 1, PAL.caramel);
    P(1, 2, 1, 1, PAL.caramel);
    P(1, 4, 1, 1, PAL.caramel);
  } else if (icon === 'star') {
    P(1, 0, 1, 3, '#FFD65A');
    P(0, 1, 3, 1, '#FFD65A');
  } else if (icon === 'sparkle') {
    P(1, 0, 1, 1, PAL.cream);
    P(0, 1, 3, 1, '#FFD65A');
    P(1, 2, 1, 1, PAL.cream);
  } else if (icon === 'dream_berry') {
    // Cute tiny dream cloud with a strawberry inside!
    P(0, 1, 5, 3, 'rgba(255, 243, 230, 0.85)');
    P(1, 0, 3, 1, 'rgba(255, 243, 230, 0.85)');
    P(2, 1, 2, 2, PAL.strawberry);
    P(2, 0, 1, 1, PAL.leaf);
  } else if (icon === 'angry') {
    P(0, 0, 1, 1, PAL.strawberry);
    P(2, 0, 1, 1, PAL.strawberry);
    P(1, 1, 1, 1, PAL.strawberry);
    P(0, 2, 1, 1, PAL.strawberry);
    P(2, 2, 1, 1, PAL.strawberry);
  } else if (icon === 'glitch') {
    P(0, 0, 2, 1, PAL.glitchA);
    P(2, 1, 2, 1, PAL.glitchB);
    P(1, 2, 2, 1, PAL.cream);
  }
  ctx.restore();
}

export const NyamkaCompanion: React.FC<NyamkaCompanionProps> = ({
  enabled,
  dark,
  pageKey,
  treatSignal,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const petHostRef = useRef<HTMLDivElement | null>(null);
  const darkRef = useRef(dark);
  darkRef.current = dark;

  const dropTreatRef = useRef<(() => void) | null>(null);
  const rescanRef = useRef<((onRouteChange?: boolean) => void) | null>(null);
  const lastTreatSignalRef = useRef(treatSignal);
  const firstPageRef = useRef(true);

  useEffect(() => {
    if (!enabled) return;

    const canvas = canvasRef.current;
    const petHost = petHostRef.current;
    if (!canvas || !petHost) return;

    // Create sprite canvas & hitbox imperatively so reparenting into `.ny-chart-slot` is 100% React-safe
    const spriteCanvas = document.createElement('canvas');
    spriteCanvas.className = 'nyamka-sprite-canvas';
    spriteCanvas.setAttribute('aria-hidden', 'true');
    petHost.appendChild(spriteCanvas);

    const hitbox = document.createElement('div');
    hitbox.className = 'nyamka-pet-hitbox';
    hitbox.setAttribute('data-newyear-ui', 'true');
    hitbox.setAttribute('data-snow', 'off');
    hitbox.setAttribute('role', 'button');
    hitbox.tabIndex = 0;
    hitbox.setAttribute('aria-label', 'Пиксельная Нямка - погладь, кликни или перетащи');
    petHost.appendChild(hitbox);

    const ctx = canvas.getContext('2d');
    const sctx = spriteCanvas.getContext('2d');
    if (!ctx || !sctx) {
      spriteCanvas.remove();
      hitbox.remove();
      return;
    }

    const SPRITE_CW = 240;
    const SPRITE_CH = 156;
    const SPRITE_ANCHOR_X = 120;
    const SPRITE_ANCHOR_Y = 148;
    let lastSpriteDpr = 0;

    const syncSpriteCanvasBuffer = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (dpr !== lastSpriteDpr) {
        lastSpriteDpr = dpr;
        spriteCanvas.width = Math.round(SPRITE_CW * dpr);
        spriteCanvas.height = Math.round(SPRITE_CH * dpr);
      }
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.imageSmoothingEnabled = false;
    };

    const getElementDocPos = (el: HTMLElement) => {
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
      return { docLeft, docTop, width: el.offsetWidth, height: el.offsetHeight };
    };

    const getChartDockInfo = (
      el: HTMLElement | null
    ): {
      slot: HTMLElement;
      canvas: HTMLElement;
      scrollHost: HTMLElement | null;
      localCleanLeft: number;
      localCleanRight: number;
      localTop: number;
      insetL: number;
      insetR: number;
    } | null => {
      if (!el || !el.isConnected) return null;
      const chartCanvas = el.closest<HTMLElement>('.org-chart-canvas');
      if (!chartCanvas || chartCanvas === el) return null;
      const slot = chartCanvas.querySelector<HTMLElement>('.ny-chart-slot');
      if (!slot) return null;
      let localLeft = 0;
      let localTop = 0;
      let cur: HTMLElement | null = el;
      while (cur && cur !== chartCanvas && cur !== document.body && cur !== document.documentElement) {
        localLeft += cur.offsetLeft;
        localTop += cur.offsetTop;
        const op = cur.offsetParent as HTMLElement | null;
        if (op && op !== chartCanvas && op !== document.body && op !== document.documentElement) {
          localLeft += op.clientLeft;
          localTop += op.clientTop;
        }
        cur = op;
      }
      const width = el.offsetWidth;
      const cs = window.getComputedStyle(el);
      const maxRad = width < 52 ? 6 : 14;
      const brL = Math.min(maxRad, parseFloat(cs.borderTopLeftRadius) || 0);
      const brR = Math.min(maxRad, parseFloat(cs.borderTopRightRadius) || 0);
      const insetL = Math.max(3, Math.round(brL * 0.65));
      const insetR = Math.max(3, Math.round(brR * 0.65));
      return {
        slot,
        canvas: chartCanvas,
        scrollHost: chartCanvas.closest<HTMLElement>('.org-chart-scroll'),
        localCleanLeft: localLeft + insetL,
        localCleanRight: localLeft + width - insetR,
        localTop,
        insetL,
        insetR,
      };
    };

    let ledges: Ledge[] = [];
    const particles: Particle[] = [];
    const treats: Treat[] = [];
    let climbStepTimer = 0;
    const clearClimbStepTimer = () => {
      if (climbStepTimer) {
        window.clearTimeout(climbStepTimer);
        climbStepTimer = 0;
      }
    };

    const pointer = {
      x: window.innerWidth * 0.5,
      y: window.innerHeight * 0.5,
    };

    const getHeaderBottomY = () => {
      const headerEl = document.querySelector<HTMLElement>('.os-header');
      if (!headerEl) return 64;
      const r = headerEl.getBoundingClientRect();
      return r.height > 0 ? Math.max(0, r.bottom) : 64;
    };

    const getHeaderFloorY = () => {
      const inner = document.querySelector<HTMLElement>('.os-header-inner');
      if (inner) {
        const r = inner.getBoundingClientRect();
        if (r.height > 0) return Math.max(24, r.bottom - 2);
      }
      return Math.max(24, getHeaderBottomY() - 10);
    };

    const getMobileNavTopY = () => {
      const mobileNav = document.querySelector<HTMLElement>('.mobile-bottom-nav');
      if (mobileNav && window.getComputedStyle(mobileNav).display !== 'none') {
        const r = mobileNav.getBoundingClientRect();
        if (r.height > 0) return r.top;
      }
      return window.innerHeight;
    };

    const getDocWidth = () => document.documentElement?.clientWidth || window.innerWidth;

    const getFloorY = () => {
      const footer = document.querySelector<HTMLElement>('.site-footer, [data-row="bottom"]');
      if (footer && footer.isConnected) {
        const geo = getElementDocPos(footer);
        if (geo.height > 0 || geo.docTop > 0) {
          return Math.max(180, geo.docTop);
        }
      }
      return Math.max((document.documentElement?.scrollHeight || 0) - 10, window.innerHeight - 10);
    };

    const getLiveLedgeBounds = (
      el: HTMLElement | null,
      isFloor: boolean,
      isHeader = false,
      allowOffscreenChart = false
    ): { left: number; right: number; y: number; visLeft?: number; visRight?: number } | null => {
      const docW = getDocWidth();
      const floorY = getFloorY();
      if (isFloor && isHeader) {
        return {
          left: 14,
          right: docW - 14,
          y: (window.scrollY || 0) + getHeaderFloorY(),
        };
      }
      if (isFloor || !el) {
        return { left: 16, right: docW - 16, y: floorY };
      }
      if (!el.isConnected || !isElementAndAncestorsVisible(el)) return null;
      if (isHeader) {
        if (!el.closest('.os-header')) return null;
      } else if (el.closest('.page-exit-up, .page-exit-down, .os-header, .mobile-bottom-nav')) {
        return null;
      }

      if (!isHeader) {
        const chartInfo = getChartDockInfo(el);
        if (chartInfo) {
          const geo = getElementDocPos(el);
          if (geo.width < 20 || geo.height < 10) return null;
          if (geo.docTop < 44 || geo.docTop > floorY - 12) return null;
          const cleanLeft = geo.docLeft + chartInfo.insetL;
          const cleanRight = geo.docLeft + geo.width - chartInfo.insetR;
          if (cleanRight - cleanLeft < 16) return null;
          let visLeft = Math.max(6, cleanLeft);
          let visRight = Math.min(docW - 6, cleanRight);
          if (chartInfo.scrollHost) {
            const hostGeo = getElementDocPos(chartInfo.scrollHost);
            visLeft = Math.max(visLeft, hostGeo.docLeft);
            visRight = Math.min(visRight, hostGeo.docLeft + chartInfo.scrollHost.clientWidth);
          }
          if (!allowOffscreenChart && visRight - visLeft < 28) return null;
          return { left: cleanLeft, right: cleanRight, y: geo.docTop, visLeft, visRight };
        }
      }

      let left = 0;
      let right = 0;
      let docTop = 0;
      let headerViewTop = 0;

      if (isHeader) {
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 10) return null;
        const scrollX = window.scrollX || 0;
        const scrollY = window.scrollY || 0;
        left = r.left + scrollX;
        right = r.right + scrollX;
        docTop = r.top + scrollY;
        headerViewTop = r.top;
      } else {
        const geo = getElementDocPos(el);
        if (geo.width < 20 || geo.height < 10) return null;
        left = geo.docLeft;
        right = geo.docLeft + geo.width;
        docTop = geo.docTop;
      }

      const width = right - left;
      if (isHeader) {
        if (width < 20 || headerViewTop < 2 || right <= 6 || left >= docW - 6) return null;
      } else if (
        width < 28 ||
        docTop < 44 ||
        docTop > floorY - 12 ||
        right <= 16 ||
        left >= docW - 16
      ) {
        return null;
      }

      const cs = window.getComputedStyle(el);
      const maxRad = width < 52 ? 6 : 14;
      const brL = Math.min(maxRad, parseFloat(cs.borderTopLeftRadius) || 0);
      const brR = Math.min(maxRad, parseFloat(cs.borderTopRightRadius) || 0);
      const insetL = Math.max(3, Math.round(brL * 0.65));
      const insetR = Math.max(3, Math.round(brR * 0.65));
      const cleanLeft = Math.max(6, left + insetL);
      const cleanRight = Math.min(docW - 6, right - insetR);
      if (cleanRight - cleanLeft < 16) return null;

      return { left: cleanLeft, right: cleanRight, y: docTop };
    };

    const scanLedges = (onRouteChange = false) => {
      const scrollX = window.scrollX || 0;
      const scrollY = window.scrollY || 0;
      const docW = getDocWidth();
      const floorY = getFloorY();

      const list: Ledge[] = [];
      const seen = new Set<HTMLElement>();
      const els = document.querySelectorAll<HTMLElement>(LEDGE_SELECTOR);
      els.forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        if (el.getAttribute('aria-hidden') === 'true') return;
        if (el.classList.contains('os-header')) return;
        if (el.classList.contains('hero-banner-img')) return;
        if (el.classList.contains('brand-avatar')) return;
        if (el.classList.contains('ny-dock-btn')) return;
        if (el.classList.contains('nav-pill')) return;
        if (el.classList.contains('icon-btn') && el.closest('.header-utility-group')) return;
        if (
          MEDIA_TAGS.has(el.tagName) &&
          (el.closest('.partners-stage-wrap') || el.closest('.art-card'))
        ) {
          return;
        }
        if (el.closest(LEDGE_EXCLUDE_SELECTOR)) return;

        const cs = window.getComputedStyle(el);
        if (cs.pointerEvents === 'none') return;
        // Skip fixed/sticky elements (like header) so Nyamka lives on real document content and scrolls naturally
        if (cs.position === 'fixed' || cs.position === 'sticky') return;
        if (el.closest('.os-header, .mobile-bottom-nav')) return;
        if (!isElementAndAncestorsVisible(el)) return;
        if (!hasVisibleEdge(el, cs)) return;

        const live = getLiveLedgeBounds(el, false, false);
        if (live && live.right - live.left >= 36 && live.y <= floorY - 18) {
          list.push({
            id: getElementUid(el),
            el,
            left: live.left,
            right: live.right,
            y: live.y,
            isFloor: false,
            isHeader: false,
            tier: 0,
          });
        }
      });

      // Also scan interactive header controls (sound/music/theme, Discord, New Year dock, snowflake, nav)
      const headerSeen = new Set<HTMLElement>();
      const headerEls = document.querySelectorAll<HTMLElement>(HEADER_LEDGE_SELECTOR);
      headerEls.forEach((el) => {
        if (headerSeen.has(el)) return;
        headerSeen.add(el);
        const live = getLiveLedgeBounds(el, false, true);
        if (live && live.right - live.left >= 18) {
          list.push({
            id: getElementUid(el),
            el,
            left: live.left,
            right: live.right,
            y: live.y,
            isFloor: false,
            isHeader: true,
            tier: 0,
          });
        }
      });

      // Also add full-width floor of the upper header layer (so Nyamka can walk across the entire header!)
      list.push({
        id: 'header-floor',
        el: null,
        left: 14,
        right: docW - 14,
        y: scrollY + getHeaderFloorY(),
        isFloor: true,
        isHeader: true,
        tier: 0,
      });

      list.push({
        id: 'floor',
        el: null,
        left: 16,
        right: docW - 16,
        y: floorY,
        isFloor: true,
        isHeader: false,
        tier: 0,
      });

      list.sort((a, b) => a.y - b.y);
      let tier = 0;
      let anchorY = list.length ? list[0].y : 0;
      for (let i = 0; i < list.length; i++) {
        if (i > 0 && list[i].y - anchorY > 95) {
          tier += 1;
          anchorY = list[i].y;
        }
        list[i].tier = tier;
      }

      ledges = list;

      if (onRouteChange) {
        if (spriteCanvas.parentElement !== petHost) {
          petHost.appendChild(spriteCanvas);
        }
        if (hitbox.parentElement !== petHost) {
          petHost.appendChild(hitbox);
        }
        clearClimbStepTimer();
        treats.length = 0;
        pet.targetTreat = null;
        pet.pendingJump = null;
        pet.climbGoal = null;
        clearBallRide(true);
        pet.pendingBallMountId = null;
        pet.targetBallId = null;
        pet.pendingSnowballKickId = null;
        pet.pendingCraftSnowball = null;
        pet.pendingBuildSnowman = null;
        pet.pendingWinterInteract = null;
        pet.snowmanSeriesActive = false;
        pet.snowmanSeriesDone = false;
        pet.snowmanSeriesReserved = false;
        pet.snowmanSeriesAttempts = 0;
        pet.squishedByBallId = null;
        pet.squishPinTime = 0;
        pet.squishWasPinned = false;
        pet.tumbleLanding = false;
        pet.bhPanicTime = 0;
        pet.bhScale = 1;
        pet.bhSpin = 0;
        hitbox.style.pointerEvents = 'auto';
        // If Nyamka was eaten/sucked or scrolled far down on the previous page, bring her to top of new page
        if (
          pet.state === 'bh_eaten' ||
          pet.state === 'bh_sucked' ||
          pet.state === 'bh_flee' ||
          (pet.layer === 'page' && pet.y > window.innerHeight - 20)
        ) {
          pet.layer = 'page';
          pet.x = Math.max(120, Math.min(docW - 120, pet.x));
          pet.y = 130;
          pet.vx = 0;
          pet.vy = 0;
          pet.grounded = false;
          pet.currentLedge = null;
          pet.fallStartY = pet.y;
          setPetState('fall', 2.5);
        } else if (pet.grounded && pet.currentLedge && !pet.currentLedge.isFloor) {
          const stillThere = ledges.find(
            (l) =>
              l.id === pet.currentLedge?.id &&
              pet.x >= l.left - 8 &&
              pet.x <= l.right + 8
          );
          if (!stillThere) {
            pet.grounded = false;
            pet.currentLedge = null;
            pet.vy = 0;
            pet.fallStartY = pet.y;
            setPetState('fall', 2.5);
          }
        }
      }
    };

    rescanRef.current = scanLedges;

    const spawnIcon = (x: number, y: number, icon: IconKind, vx = 0, vy = -26, life = 1.45) => {
      particles.push({
        kind: 'icon',
        icon,
        x,
        y,
        vx: vx + (Math.random() - 0.5) * 12,
        vy,
        life,
        maxLife: life,
        wobblePhase: Math.random() * Math.PI * 2,
      });
    };

    const spawnCrumb = (x: number, y: number, color: string) => {
      particles.push({
        kind: 'dot',
        color,
        x,
        y,
        vx: (Math.random() - 0.5) * 84,
        vy: -38 - Math.random() * 62,
        life: 0.48 + Math.random() * 0.35,
        maxLife: 0.85,
        wobblePhase: 0,
        gravity: 250,
      });
    };

    const spawnFootPuffs = (x: number, y: number, count = 3) => {
      const puffCol = pet.newYearHat ? '#FFFFFF' : 'rgba(220, 159, 117, 0.72)';
      for (let i = 0; i < count; i++) {
        particles.push({
          kind: 'dot',
          color: puffCol,
          x: x + (Math.random() - 0.5) * 16,
          y: y - 3,
          vx: (Math.random() - 0.5) * 52,
          vy: -14 - Math.random() * 24,
          life: 0.28 + Math.random() * 0.2,
          maxLife: 0.5,
          wobblePhase: 0,
          gravity: 80,
        });
      }
    };

    let lastTreatScanAt = 0;

    const dropRandomTreat = () => {
      const now = performance.now();
      if (now - lastTreatScanAt > 400) {
        lastTreatScanAt = now;
        scanLedges(false);
      }
      while (treats.length >= MAX_ACTIVE_TREATS) {
        const dropIdx = treats.findIndex((t) => t !== pet.targetTreat);
        const idxToRemove = dropIdx >= 0 ? dropIdx : 0;
        const [removed] = treats.splice(idxToRemove, 1);
        if (removed && pet.targetTreat === removed) {
          pet.targetTreat = null;
        }
      }
      const vw = getDocWidth();
      const scrollY = window.scrollY || 0;
      const headerBot = getHeaderBottomY();
      const navTop = getMobileNavTopY();
      const roll = Math.random();
      const type: TreatType = roll < 0.43 ? 'strawberry' : roll < 0.86 ? 'choco' : 'oreo';
      const allSnowLedges = ledges.filter(
        (l) => !l.isFloor && !l.isHeader && l.right - l.left >= 44
      );
      const visibleSnowLedges = allSnowLedges.filter(
        (l) =>
          l.y >= scrollY + headerBot + 24 &&
          l.y <= scrollY + navTop - 16 &&
          !(scrollY <= 4 && l.y - (scrollY + headerBot) < 68)
      );
      const fallbackNonCeiling = allSnowLedges.filter(
        (l) => !(scrollY <= 4 && l.y - (scrollY + headerBot) < 68)
      );
      const pool =
        visibleSnowLedges.length > 0
          ? visibleSnowLedges
          : fallbackNonCeiling.length > 0
            ? fallbackNonCeiling
            : allSnowLedges;
      let spawnX = 110 + Math.random() * Math.max(80, vw - 220);
      let spawnY = scrollY + headerBot + 16;
      if (pool.length > 0) {
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        const margin = Math.min(18, (chosen.right - chosen.left) * 0.22);
        spawnX =
          chosen.left +
          margin +
          Math.random() * Math.max(4, chosen.right - chosen.left - margin * 2);
        spawnY = Math.max(scrollY + headerBot + 14, chosen.y - (78 + Math.random() * 62));
      }
      treats.push({
        id: Date.now() + Math.random(),
        type,
        x: spawnX,
        y: spawnY,
        vx: (Math.random() - 0.5) * 24,
        vy: -20,
        grounded: false,
        ledgeId: null,
        hostEl: null,
        hostRelX: 0,
        bites: 3,
      });
    };

    dropTreatRef.current = dropRandomTreat;

    const pet = {
      x: Math.max(140, window.innerWidth * 0.32),
      y: getFloorY(),
      vx: 0,
      vy: 0,
      facing: 1 as 1 | -1,
      grounded: true,
      currentLedge: null as Ledge | null,
      hostRelX: 0,
      crawling: false,
      layer: 'page' as 'page' | 'header',
      jumpingFromHeader: false,
      userThrown: false,
      lastScrollY: window.scrollY || 0,

      state: 'idle' as PetStateName,
      stateTimer: 1.8,
      stateDuration: 1.8,
      animTime: 0,
      walkCycle: 0,
      wagPhase: 0,
      prop: null as PropKind | null,

      scaleX: 1,
      scaleY: 1,
      scaleVx: 0,
      scaleVy: 0,
      tilt: 0,
      tiltV: 0,
      bobOffsetY: 0,

      blinkTimer: 2.2,
      blinkDur: 0,
      emoteTimer: 0,
      eyeDx: 0,
      eyeDy: 0,

      targetX: null as number | null,
      targetLedgeId: null as string | null,
      pendingJump: null as { x: number; y: number; ledgeId: string | null } | null,
      climbGoal: null as { x: number; y: number; ledgeId: string } | null,
      fallPeakVy: 0,
      fallStartY: null as number | null,
      targetTreat: null as Treat | null,
      lastEatenType: 'strawberry' as TreatType,
      treatsCombo: 0,
      plowEncounter: null as {
        dir: 1 | -1;
        dodged: boolean;
        scolded: boolean;
      } | null,
      snowballCooldown: 0,
      offscreenTimer: 0,
      fireflyPos: { x: 0, y: 0, active: false },
      newYearHat: false,

      ridingBallId: null as number | null,
      ballRideDir: 1 as 1 | -1,
      ballRideSpeed: 76,
      ballRideBalance: 0,
      ballRideBalanceVel: 0,
      ballRideWobbleTimer: 2.0,
      ballRideSlipWarn: 0,
      ballRideTurnTimer: 2.8,
      ballRideBlockedTime: 0,
      ballRideTurnCooldown: 0,
      ballRidePingPongCount: 0,
      ballRideFreeTime: 0,
      ballRideCooldown: 10,
      pendingBallMountId: null as number | null,
      targetBallId: null as number | null,
      pendingSnowballKickId: null as number | null,
      pendingCraftSnowball: null as { ledgeId: string; x: number } | null,
      pendingBuildSnowman: null as {
        ledgeId: string;
        standX: number;
        buildX: number;
        facing: 1 | -1;
      } | null,
      pendingWinterInteract: null as { kind: 'snowman' | 'tree'; id: number } | null,
      squishedByBallId: null as number | null,
      squishPinTime: 0,
      squishWasPinned: false,
      tumbleLanding: false,
      makeSnowballCooldown: 12,
      snowballCrafted: false,
      buildSnowmanCooldown: NYAMKA_SNOWMAN_INITIAL_COOLDOWN,
      snowmanSeriesCooldown: NYAMKA_SNOWMAN_INITIAL_COOLDOWN,
      snowmanSeriesActive: false,
      snowmanSeriesDone: false,
      snowmanSeriesQuota: 0,
      snowmanSeriesBuilt: 0,
      snowmanSeriesReserved: false,
      snowmanSeriesAttempts: 0,
      snowmanBuildX: 0,
      snowmanCrafted: false,
      snowmanMidSparkled: false,
      campfireSweatTimer: 0,
      bhPanicTime: 0,
      bhScale: 1,
      bhSpin: 0,
      bhHopCooldown: 0,

      pokeStreak: 0,
      lastPokeAt: 0,
      petEnergy: 0,

      dragging: false,
      dragOffsetX: 0,
      dragOffsetY: 0,
      throwVx: 0,
      throwVy: 0,
      lastPointerT: 0,
    };

    const triggerSquash = (sx: number, sy: number) => {
      pet.scaleX = sx;
      pet.scaleY = sy;
    };

    const clearBallRide = (notify = true) => {
      if (pet.ridingBallId !== null) {
        if (notify) {
          NewYearMode.driveSnowball(pet.ridingBallId, 0, false);
        }
        pet.ridingBallId = null;
      }
      pet.ballRideSlipWarn = 0;
      pet.ballRideBalance = 0;
      pet.ballRideBalanceVel = 0;
      pet.ballRideBlockedTime = 0;
      pet.ballRideTurnCooldown = 0;
      pet.ballRidePingPongCount = 0;
      pet.ballRideFreeTime = 0;
    };

    const mountSnowball = (b: WinterSnowballSnapshot) => {
      pet.ridingBallId = b.id;
      pet.targetBallId = null;
      pet.pendingBallMountId = null;
      pet.pendingSnowballKickId = null;
      pet.pendingCraftSnowball = null;
      pet.pendingJump = null;
      pet.climbGoal = null;
      pet.squishedByBallId = null;
      pet.squishPinTime = 0;
      pet.squishWasPinned = false;
      pet.tumbleLanding = false;
      pet.grounded = true;
      pet.currentLedge = null;
      pet.targetLedgeId = null;
      pet.fallPeakVy = 0;
      pet.fallStartY = null;
      pet.x = b.x;
      pet.y = b.y - b.radius + 2;
      pet.vx = b.vx;
      pet.vy = 0;
      pet.ballRideDir =
        Math.abs(b.vx) > 25 ? (b.vx >= 0 ? 1 : -1) : Math.random() < 0.5 ? 1 : -1;
      pet.ballRideSpeed = 62 + Math.random() * 46;
      pet.ballRideBalance = (Math.random() - 0.5) * 0.22;
      pet.ballRideBalanceVel = 0;
      pet.ballRideWobbleTimer = 1.5 + Math.random() * 1.3;
      pet.ballRideSlipWarn = 0;
      pet.ballRideTurnTimer = 2.0 + Math.random() * 2.2;
      pet.ballRideBlockedTime = 0;
      pet.ballRideTurnCooldown = 0;
      pet.ballRidePingPongCount = 0;
      pet.ballRideFreeTime = 0;
      pet.emoteTimer = 0.7;
      setFacing(pet.ballRideDir);
      setPetState('ball_ride', 6.5 + Math.random() * 4.5);
      triggerSquash(1.18, 0.84);
      NewYearMode.kickSnowball(b.id, pet.ballRideDir * 24, 0);
      spawnIcon(pet.x, pet.y - 16 * SCALE, 'sparkle', 0, -28, 1.15);
    };

    const enterSquished = (ball: WinterSnowballSnapshot, pinned: boolean) => {
      clearBallRide(true);
      clearClimbStepTimer();
      pet.climbGoal = null;
      pet.pendingJump = null;
      pet.pendingBallMountId = null;
      pet.targetBallId = null;
      pet.pendingSnowballKickId = null;
      pet.pendingCraftSnowball = null;
      pet.pendingWinterInteract = null;
      pet.targetTreat = null;
      pet.tumbleLanding = false;
      pet.squishedByBallId = ball.id;
      pet.squishPinTime = 0;
      pet.squishWasPinned = pinned;
      pet.emoteTimer = 0.55;
      pet.vx = 0;
      pet.vy = 0;
      setPetState('squished', pinned ? 1.2 : 0.95);
      triggerSquash(1.48, 0.42);
      spawnIcon(pet.x, pet.y - 11 * SCALE, 'bang', (Math.random() - 0.5) * 24, -36, 1.0);
      NewYearMode.spawnSnowBurst(pet.x, pet.y - 6, 10, 145);
      for (let i = 0; i < 4; i++) {
        spawnCrumb(pet.x + (Math.random() - 0.5) * 22, pet.y - 4, PAL.glaze);
      }
    };

    const jumpOntoSnowball = (b: WinterSnowballSnapshot, instant = false) => {
      const destX = b.x;
      const destY = b.y - b.radius + 2;
      pet.pendingSnowballKickId = null;
      pet.pendingCraftSnowball = null;
      pet.climbGoal = null;
      if (instant) {
        pet.targetBallId = b.id;
        pet.pendingBallMountId = null;
        launchJumpImmediate(destX, destY, null);
      } else {
        setFacing(destX >= pet.x ? 1 : -1);
        pet.pendingBallMountId = b.id;
        pet.pendingJump = { x: destX, y: destY, ledgeId: null };
        setPetState('jump_prep', 0.18);
        triggerSquash(1.16, 0.82);
      }
    };

    const setFacing = (dir: 1 | -1) => {
      if (pet.facing !== dir) {
        pet.facing = dir;
        // Subtle 3D-feel turn compression
        pet.scaleX = Math.min(pet.scaleX, 0.88);
      }
    };

    const setPetState = (next: PetStateName, duration = 3.0) => {
      pet.state = next;
      pet.stateTimer = duration;
      pet.stateDuration = duration;
      pet.fireflyPos.active = next === 'firefly';

      if (
        next !== 'campfire' &&
        next !== 'cocoa' &&
        next !== 'book' &&
        next !== 'laptop' &&
        next !== 'eat'
      ) {
        pet.prop = null;
      }
      if (STATIONARY_STATES.has(next)) {
        pet.vx = 0;
      }
      if (next === 'campfire') {
        pet.prop = 'campfire';
      } else if (next === 'cocoa') {
        pet.prop = 'cocoa';
      } else if (next === 'book') {
        pet.prop = 'book';
      } else if (next === 'laptop') {
        pet.prop = 'laptop';
      } else if (next === 'glitch') {
        spawnIcon(pet.x, pet.y - 16 * SCALE, 'glitch', 0, -24, 0.9);
      }
    };

    const getPetCurrentTier = (): number => {
      if (pet.currentLedge) return pet.currentLedge.tier;
      let best = ledges[ledges.length - 1];
      let bestD = Infinity;
      for (const l of ledges) {
        const d = Math.abs(l.y - pet.y);
        if (d < bestD) {
          bestD = d;
          best = l;
        }
      }
      return best ? best.tier : 0;
    };

    const findNextStepUpLedge = (currentTier: number, goalX: number): Ledge | null => {
      const oneUp = ledges.filter((l) => l.tier === currentTier - 1);
      if (!oneUp.length) return null;
      let best = oneUp[0];
      let bestDist = Infinity;
      for (const l of oneUp) {
        const cx = Math.max(l.left + 16, Math.min(l.right - 16, goalX));
        const d = Math.abs(cx - pet.x) + Math.abs(cx - goalX) * 0.4;
        if (d < bestDist) {
          bestDist = d;
          best = l;
        }
      }
      return best;
    };

    const launchJumpImmediate = (
      destX: number,
      destY: number,
      destLedgeId: string | null = null
    ) => {
      const g = 960;
      const apexY = Math.min(pet.y, destY) - (58 + Math.min(92, Math.abs(destX - pet.x) * 0.14));
      const upH = Math.max(24, pet.y - apexY);
      const downH = Math.max(12, destY - apexY);
      const tUp = Math.sqrt((2 * upH) / g);
      const tDown = Math.sqrt((2 * downH) / g);
      const totalT = Math.max(0.3, tUp + tDown);

      spawnFootPuffs(pet.x, pet.y, 3);
      pet.vy = -Math.sqrt(2 * g * upH);
      pet.vx = Math.max(-420, Math.min(420, (destX - pet.x) / totalT));
      setFacing(pet.vx >= 0 ? 1 : -1);
      const wasHeader = pet.layer === 'header' || Boolean(pet.currentLedge?.isHeader);
      if (destLedgeId) {
        const destL = ledges.find((l) => l.id === destLedgeId);
        if (destL) {
          pet.layer = destL.isHeader ? 'header' : 'page';
          pet.jumpingFromHeader = wasHeader && !destL.isHeader;
        }
      } else if (wasHeader && pet.layer === 'page') {
        pet.jumpingFromHeader = true;
      }
      pet.userThrown = false;
      pet.grounded = false;
      pet.currentLedge = null;
      pet.targetLedgeId = destLedgeId;
      setPetState('jump', 2.0);
      triggerSquash(0.84, 1.18);
    };

    const launchJumpWithPrep = (
      destX: number,
      destY: number,
      destLedgeId: string | null = null
    ) => {
      setFacing(destX >= pet.x ? 1 : -1);
      pet.pendingJump = { x: destX, y: destY, ledgeId: destLedgeId };
      setPetState('jump_prep', 0.17);
      triggerSquash(1.15, 0.83);
    };

    const jumpTowardLedge = (
      destX: number,
      destLedge: Ledge | undefined,
      instant = false
    ): boolean => {
      if (!destLedge) return false;
      const curTier = getPetCurrentTier();
      if (destLedge.tier < curTier - 1) {
        const stepLedge = findNextStepUpLedge(curTier, destX);
        if (stepLedge) {
          pet.climbGoal = { x: destX, y: destLedge.y, ledgeId: destLedge.id };
          const stepX = Math.max(stepLedge.left + 20, Math.min(stepLedge.right - 20, destX));
          if (instant) launchJumpImmediate(stepX, stepLedge.y, stepLedge.id);
          else launchJumpWithPrep(stepX, stepLedge.y, stepLedge.id);
          return true;
        } else {
          pet.climbGoal = null;
          setFacing(destX >= pet.x ? 1 : -1);
          pet.vy = -210;
          pet.vx = pet.facing * 40;
          pet.grounded = false;
          pet.currentLedge = null;
          setPetState('jump', 0.9);
          triggerSquash(0.88, 1.14);
          spawnIcon(pet.x, pet.y - 16 * SCALE, 'question', 0, -24, 1.0);
          return false;
        }
      }
      pet.climbGoal = null;
      if (instant) launchJumpImmediate(destX, destLedge.y, destLedge.id);
      else launchJumpWithPrep(destX, destLedge.y, destLedge.id);
      return true;
    };

    const pickLedgeJump = (preferDifferent = true): boolean => {
      if (!ledges.length) return false;
      const curTier = getPetCurrentTier();
      const onHeader = pet.layer === 'header';
      const scrollYNow = window.scrollY || 0;
      const headerBot = scrollYNow + getHeaderBottomY();
      const navTop = scrollYNow + getMobileNavTopY();

      if (onHeader) {
        // ~24% chance to jump down from the upper header back onto a visible page card!
        if (Math.random() < 0.24) {
          const pageTargets = ledges.filter(
            (l) => !l.isHeader && !l.isFloor && l.y >= headerBot + 16 && l.y <= navTop - 20
          );
          if (pageTargets.length > 0) {
            const dest = pageTargets[Math.floor(Math.random() * pageTargets.length)];
            const span = Math.max(4, dest.right - dest.left);
            const margin = Math.min(18, span * 0.28);
            const destX = dest.left + margin + Math.random() * Math.max(2, span - margin * 2);
            launchJumpWithPrep(destX, dest.y, dest.id);
            return true;
          }
        }
      }

      const nearHeaderFromPage = !onHeader && pet.y - headerBot < 260;
      let candidates = ledges.filter((l) => {
        if (preferDifferent && pet.currentLedge && l.id === pet.currentLedge.id) return false;
        if (onHeader) {
          if (!l.isHeader) return false;
        } else {
          if (l.isHeader) {
            if (!nearHeaderFromPage || l.isFloor) return false;
          } else if (l.tier < curTier - 1) {
            return false;
          }
        }
        const clampedX = Math.max(l.left + 8, Math.min(l.right - 8, pet.x));
        const dist = Math.hypot(clampedX - pet.x, l.y - pet.y);
        return dist < (onHeader ? 2400 : 560);
      });
      if (onHeader) {
        const buttonTargets = candidates.filter((l) => !l.isFloor);
        if (buttonTargets.length > 0 && (pet.currentLedge?.isFloor || Math.random() < 0.78)) {
          candidates = buttonTargets;
        }
      }
      if (!candidates.length) return false;
      const dest = candidates[Math.floor(Math.random() * candidates.length)];
      const span = Math.max(4, dest.right - dest.left);
      const margin = Math.min(18, span * 0.28);
      const destX = dest.left + margin + Math.random() * Math.max(2, span - margin * 2);
      launchJumpWithPrep(destX, dest.y, dest.id);
      return true;
    };

    const countSnowballsForLimit = (scene: WinterSceneSnapshot): number => {
      let count = 0;
      for (const b of scene.snowballs) {
        if (b.pushedOff) continue;
        if (COUNT_ALL_SNOWBALLS_FOR_LIMIT || b.fromPet) {
          count += 1;
        }
      }
      return count;
    };

    const startMakeSnowball = () => {
      pet.pendingCraftSnowball = null;
      pet.makeSnowballCooldown =
        NYAMKA_SNOWBALL_COOLDOWN_MIN +
        Math.random() * (NYAMKA_SNOWBALL_COOLDOWN_MAX - NYAMKA_SNOWBALL_COOLDOWN_MIN);
      pet.snowballCrafted = false;
      pet.emoteTimer = 0.25;
      setPetState('make_snowball', 1.45);
    };

    const isSnowmanDebug = (): boolean => {
      try {
        return new URLSearchParams(window.location.search).get('debug') === '1';
      } catch {
        return false;
      }
    };

    const getActiveMapSnowmen = (scene: WinterSceneSnapshot) =>
      scene.snowmen.filter((sm) => !sm.dragging && !sm.pushedOff);

    const logSnowmanSeries = (
      event: string,
      scene: WinterSceneSnapshot | null,
      extra?: string
    ) => {
      if (!isSnowmanDebug()) return;
      const onMap = scene ? getActiveMapSnowmen(scene).length : 0;
      const nextIn = pet.snowmanSeriesActive ? 0 : Math.ceil(Math.max(0, pet.snowmanSeriesCooldown));
      console.log(
        `[Nyamka Snowman Series] ${event} | onMap=${onMap} | quota=${pet.snowmanSeriesQuota} | built=${pet.snowmanSeriesBuilt}/${pet.snowmanSeriesQuota} | attempts=${pet.snowmanSeriesAttempts}/${MAX_BUILD_ATTEMPTS} | nextSeriesIn=${nextIn}s${extra ? ` | ${extra}` : ''}`
      );
    };

    const isSnowmanSpotClear = (scene: WinterSceneSnapshot, x: number, y: number): boolean => {
      const existing = getActiveMapSnowmen(scene);
      for (const sm of existing) {
        if (Math.hypot(x - sm.x, y - sm.y) < MIN_SNOWMAN_DISTANCE) {
          return false;
        }
      }
      for (const tr of scene.trees) {
        if (tr.dragging || tr.pushedOff) continue;
        if (Math.hypot(x - tr.x, y - tr.y) < tr.width * 0.6 + 36) {
          return false;
        }
      }
      return true;
    };

    const pickSnowmanBuildSpot = (
      scene: WinterSceneSnapshot
    ): { ledge: Ledge; standX: number; buildX: number; facing: 1 | -1 } | null => {
      const scrollYNow = window.scrollY || 0;
      const headerBot = scrollYNow + getHeaderBottomY();
      const mobileNow = isMobileViewport(window.innerWidth);
      const existing = getActiveMapSnowmen(scene);

      const candidates: {
        ledge: Ledge;
        standX: number;
        buildX: number;
        facing: 1 | -1;
        weight: number;
      }[] = [];

      for (const l of ledges) {
        if (l.isHeader) continue;
        const span = l.right - l.left;
        if (span < NYAMKA_SNOWMAN_EDGE_MARGIN * 2 + 24) continue;
        if (!mobileNow && !l.isFloor && l.y <= headerBot + 66) continue;
        if (Math.abs(l.y - pet.y) > 760) continue;

        const minBx = l.left + NYAMKA_SNOWMAN_EDGE_MARGIN;
        const maxBx = l.right - NYAMKA_SNOWMAN_EDGE_MARGIN;
        const usable = Math.max(1, maxBx - minBx);
        const samples = Math.max(3, Math.min(12, Math.floor(usable / 64) + 1));

        for (let i = 0; i < samples; i++) {
          const frac = samples === 1 ? 0.5 : i / (samples - 1);
          const jitter = samples > 1 ? (Math.random() - 0.5) * Math.min(22, (usable / samples) * 0.45) : 0;
          const buildX = Math.max(minBx, Math.min(maxBx, minBx + usable * frac + jitter));

          if (!scene.hasSnowAtPoint(buildX, l.y)) continue;

          // Strictly enforce MIN_SNOWMAN_DISTANCE to ALL existing snowmen (both Nyamka's and player's)
          let minDist = Infinity;
          for (const sm of existing) {
            const d = Math.hypot(buildX - sm.x, l.y - sm.y);
            if (d < minDist) minDist = d;
          }
          if (minDist < MIN_SNOWMAN_DISTANCE) continue;

          // Pick a valid standing side for Nyamka inside the same ledge
          const rightStand = buildX - NYAMKA_SNOWMAN_STAND_OFFSET;
          const leftStand = buildX + NYAMKA_SNOWMAN_STAND_OFFSET;
          const canStandLeft = rightStand >= l.left + 14 && rightStand <= l.right - 14;
          const canStandRight = leftStand >= l.left + 14 && leftStand <= l.right - 14;
          if (!canStandLeft && !canStandRight) continue;

          let facing: 1 | -1;
          let standX: number;
          if (canStandLeft && canStandRight) {
            if (Math.abs(pet.x - rightStand) <= Math.abs(pet.x - leftStand)) {
              facing = 1;
              standX = rightStand;
            } else {
              facing = -1;
              standX = leftStand;
            }
          } else if (canStandLeft) {
            facing = 1;
            standX = rightStand;
          } else {
            facing = -1;
            standX = leftStand;
          }

          // Prefer spots farther from existing snowmen and encourage different levels/platforms
          const distFactor =
            existing.length > 0
              ? Math.pow(Math.min(640, minDist) / MIN_SNOWMAN_DISTANCE, 1.8)
              : 1.0;
          const levelBonus = pet.currentLedge && l.id !== pet.currentLedge.id ? 1.4 : 1.0;
          const spreadFromPet = Math.abs(buildX - pet.x) > 80 ? 1.15 : 0.9;
          candidates.push({
            ledge: l,
            standX,
            buildX,
            facing,
            weight: Math.max(0.1, distFactor * levelBonus * spreadFromPet),
          });
        }
      }

      if (candidates.length === 0) return null;

      let totalW = 0;
      for (const c of candidates) totalW += c.weight;
      let pick = Math.random() * totalW;
      for (const c of candidates) {
        pick -= c.weight;
        if (pick <= 0) {
          return { ledge: c.ledge, standX: c.standX, buildX: c.buildX, facing: c.facing };
        }
      }
      const last = candidates[candidates.length - 1];
      return { ledge: last.ledge, standX: last.standX, buildX: last.buildX, facing: last.facing };
    };

    const startBuildSnowman = (buildX: number, facing: 1 | -1) => {
      pet.pendingBuildSnowman = null;
      pet.snowmanSeriesReserved = true;
      pet.snowmanBuildX = buildX;
      setFacing(facing);
      pet.snowmanCrafted = false;
      pet.snowmanMidSparkled = false;
      pet.emoteTimer = 0.22;
      setPetState('build_snowman', 2.4);
    };

    const finishSnowmanSeries = (reason: string, scene: WinterSceneSnapshot | null) => {
      pet.snowmanSeriesActive = false;
      pet.snowmanSeriesReserved = false;
      pet.snowmanSeriesAttempts = 0;
      pet.pendingBuildSnowman = null;
      if (reason === 'quota_reached' || (pet.snowmanSeriesBuilt > 0 && pet.snowmanSeriesBuilt >= pet.snowmanSeriesQuota)) {
        pet.snowmanSeriesDone = true;
      }
      pet.snowmanSeriesCooldown = NYAMKA_SNOWMAN_SERIES_COOLDOWN;
      pet.buildSnowmanCooldown = NYAMKA_SNOWMAN_BETWEEN_COOLDOWN;
      logSnowmanSeries(`END (${reason})`, scene);
    };

    const handleSnowmanBuildFailure = (reason: string, scene: WinterSceneSnapshot | null) => {
      pet.snowmanSeriesReserved = false;
      pet.pendingBuildSnowman = null;
      if (!pet.snowmanSeriesActive) return;

      pet.snowmanSeriesAttempts += 1;
      if (pet.snowmanSeriesAttempts >= MAX_BUILD_ATTEMPTS) {
        logSnowmanSeries(`SKIP_SLOT (reason=${reason}, max_attempts)`, scene);
        pet.snowmanSeriesAttempts = 0;
        // Skip this snowman slot without counting it as built
        pet.snowmanSeriesQuota = Math.max(pet.snowmanSeriesBuilt, pet.snowmanSeriesQuota - 1);
        if (pet.snowmanSeriesBuilt >= pet.snowmanSeriesQuota) {
          finishSnowmanSeries('max_attempts_exhausted', scene);
        } else {
          pet.buildSnowmanCooldown = NYAMKA_SNOWMAN_BETWEEN_COOLDOWN;
        }
      } else {
        logSnowmanSeries(`RETRY (reason=${reason})`, scene);
        pet.buildSnowmanCooldown = 3.5;
      }
    };

    const chooseNextAutonomousBehavior = () => {
      if (treats.length > 0) {
        pet.targetTreat = treats[0];
        if (pet.layer === 'header') {
          pet.layer = 'page';
        }
        spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -30, 0.85);
        setPetState('chase', 8.0);
        return;
      }

      if (pet.layer === 'header') {
        const rh = Math.random();
        if (rh < 0.44 && pickLedgeJump(true)) {
          return;
        }
        if (rh < 0.74 && pet.currentLedge) {
          const margin = Math.min(16, (pet.currentLedge.right - pet.currentLedge.left) * 0.25);
          const span = Math.max(6, pet.currentLedge.right - pet.currentLedge.left - margin * 2);
          pet.targetX = pet.currentLedge.left + margin + Math.random() * span;
          setFacing(pet.targetX >= pet.x ? 1 : -1);
          setPetState('walk', 2.0 + Math.random() * 2.0);
          return;
        }
        if (rh < 0.88) {
          setPetState('sit', 2.4 + Math.random() * 1.8);
        } else {
          setPetState('hum', 3.4 + Math.random() * 2.0);
          pet.emoteTimer = 0.35;
        }
        return;
      }

      // If Nyamka is currently scrolled horizontally out of sight on an org-chart node, stay calmly on that card
      if (pet.grounded && pet.currentLedge && !pet.currentLedge.isFloor && !pet.currentLedge.isHeader) {
        const dock = getChartDockInfo(pet.currentLedge.el);
        if (dock && dock.scrollHost) {
          const hostGeo = getElementDocPos(dock.scrollHost);
          if (pet.x < hostGeo.docLeft + 8 || pet.x > hostGeo.docLeft + dock.scrollHost.clientWidth - 8) {
            setPetState(Math.random() < 0.5 ? 'sit' : 'idle', 2.5 + Math.random() * 2.0);
            return;
          }
        }
      }

      // Rich autonomous New Year interactions (ride big snowballs, kick small snowballs,
      // visit/pat snowmen, shake Christmas trees, or craft & roll her own mini-snowball!)
      const winterScene = NewYearMode.getWinterSceneSnapshot();
      if (winterScene && !winterScene.paused) {
        // 1) Notice a nearby rideable snowball and jump onto it as a new animation!
        if (pet.ballRideCooldown <= 0) {
          let bestBall: WinterSnowballSnapshot | null = null;
          let bestBallDist = Infinity;
          for (const b of winterScene.snowballs) {
            if (!b.rideable || !b.onSurface || b.dragging || b.pushedOff) continue;
            if (Math.abs(b.vx) > 150) continue;
            const dx = Math.abs(b.x - pet.x);
            const dy = Math.abs(b.surfaceY - pet.y);
            if (dx < 340 && dy < 175 && dx + dy < bestBallDist) {
              bestBallDist = dx + dy;
              bestBall = b;
            }
          }
          if (bestBall && Math.random() < 0.18) {
            const dx = Math.abs(bestBall.x - pet.x);
            const sameRow = Math.abs(bestBall.surfaceY - pet.y) < 34;
            if (sameRow && dx > 148 && pet.currentLedge) {
              const approachX = bestBall.x + (pet.x < bestBall.x ? -78 : 78);
              pet.targetX = Math.max(
                pet.currentLedge.left + 16,
                Math.min(pet.currentLedge.right - 16, approachX)
              );
              pet.pendingBallMountId = bestBall.id;
              setFacing(bestBall.x >= pet.x ? 1 : -1);
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'sparkle', 0, -26, 0.9);
              setPetState('walk', 2.6);
              return;
            }
            spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -28, 0.8);
            jumpOntoSnowball(bestBall, false);
            return;
          }
        }

        // 2) Playfully kick/roll a small resting snowball on the same surface!
        let kickBall: WinterSnowballSnapshot | null = null;
        let kickDist = Infinity;
        for (const b of winterScene.snowballs) {
          if (b.rideable || !b.onSurface || b.dragging || b.pushedOff) continue;
          if (Math.abs(b.vx) > 25) continue;
          const dx = Math.abs(b.x - pet.x);
          const dy = Math.abs(b.surfaceY - pet.y);
          if (dy < 28 && dx < 185 && dx < kickDist) {
            kickDist = dx;
            kickBall = b;
          }
        }
        if (kickBall && Math.random() < 0.34) {
          const dir: 1 | -1 = kickBall.x >= pet.x ? 1 : -1;
          if (kickDist > 42 && pet.currentLedge) {
            pet.targetX = Math.max(
              pet.currentLedge.left + 14,
              Math.min(pet.currentLedge.right - 14, kickBall.x - dir * 24)
            );
            pet.pendingSnowballKickId = kickBall.id;
            setFacing(dir);
            setPetState('walk', 2.4);
            return;
          }
          setFacing(dir);
          NewYearMode.kickSnowball(kickBall.id, dir * (220 + Math.random() * 140), -55);
          triggerSquash(1.16, 0.86);
          spawnIcon(pet.x, pet.y - 16 * SCALE, 'note', dir * 10, -28, 1.1);
          setPetState('idle', 1.4);
          return;
        }

        // 3) React to nearby snowmen (help/surprise if squished, or pat & wave!) and Christmas trees (shake sparkles!)
        let bestObj:
          | { kind: 'snowman'; id: number; x: number; crushed: number; dist: number }
          | { kind: 'tree'; id: number; x: number; crushed: number; dist: number }
          | null = null;

        for (const sm of winterScene.snowmen) {
          if (sm.dragging || sm.pushedOff) continue;
          if (Math.abs(sm.y - pet.y) < 34) {
            const d = Math.abs(sm.x - pet.x);
            if (d < 165 && (!bestObj || d < bestObj.dist)) {
              bestObj = { kind: 'snowman', id: sm.id, x: sm.x, crushed: sm.crushed, dist: d };
            }
          }
        }
        for (const tr of winterScene.trees) {
          if (tr.dragging || tr.pushedOff) continue;
          if (Math.abs(tr.y - pet.y) < 34) {
            const d = Math.abs(tr.x - pet.x);
            if (d < 165 && (!bestObj || d < bestObj.dist)) {
              bestObj = { kind: 'tree', id: tr.id, x: tr.x, crushed: tr.crushed, dist: d };
            }
          }
        }

        if (bestObj && Math.random() < 0.22) {
          if (bestObj.dist > 50 && pet.currentLedge) {
            pet.pendingWinterInteract = { kind: bestObj.kind, id: bestObj.id };
            const approachX = bestObj.x + (pet.x < bestObj.x ? -36 : 36);
            pet.targetX = Math.max(
              pet.currentLedge.left + 16,
              Math.min(pet.currentLedge.right - 16, approachX)
            );
            setFacing(pet.targetX >= pet.x ? 1 : -1);
            setPetState('walk', 2.4);
            return;
          }
          const dir: 1 | -1 = bestObj.x >= pet.x ? 1 : -1;
          setFacing(dir);
          if (bestObj.kind === 'snowman') {
            NewYearMode.nudgeSnowman(bestObj.id, dir, 'pat');
            if (bestObj.crushed > 0.35) {
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'question', 0, -28, 1.25);
              setPetState('wave', 2.0);
            } else {
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'heart', 0, -26, 1.3);
              setPetState('wave', 2.4);
            }
          } else {
            NewYearMode.shakeTree(bestObj.id, dir, 0.85);
            setPetState('admire_winter', 3.6);
            pet.emoteTimer = 0.3;
          }
          return;
        }

        // 4) Build snowmen up to a strict per-map quota (0->3, 1->2, 2+->1) in different spots, then stop
        const activeMapSnowmenCount = getActiveMapSnowmen(winterScene).length;
        if (pet.snowmanSeriesDone && activeMapSnowmenCount === 0 && pet.snowmanSeriesCooldown <= 0) {
          pet.snowmanSeriesDone = false;
        }
        if (
          !pet.snowmanSeriesDone &&
          pet.buildSnowmanCooldown <= 0 &&
          !pet.snowmanSeriesReserved &&
          ((pet.snowmanSeriesActive && Math.random() < NYAMKA_SNOWMAN_CONTINUE_CHANCE) ||
            (!pet.snowmanSeriesActive &&
              pet.snowmanSeriesCooldown <= 0 &&
              Math.random() < NYAMKA_SNOWMAN_BUILD_CHANCE))
        ) {
          const mapCount = activeMapSnowmenCount;

          if (!pet.snowmanSeriesActive) {
            const quota = Math.max(MIN_NYAMKA_SNOWMEN, MAX_NYAMKA_SNOWMEN - mapCount);
            pet.snowmanSeriesActive = true;
            pet.snowmanSeriesQuota = quota;
            pet.snowmanSeriesBuilt = 0;
            pet.snowmanSeriesAttempts = 0;
            logSnowmanSeries('START', winterScene);
          }

          if (pet.snowmanSeriesBuilt >= pet.snowmanSeriesQuota) {
            finishSnowmanSeries('quota_reached', winterScene);
          } else {
            const chosenSpot = pickSnowmanBuildSpot(winterScene);
            if (!chosenSpot) {
              finishSnowmanSeries('no_space', winterScene);
            } else {
              pet.snowmanSeriesReserved = true;
              if (pet.currentLedge && chosenSpot.ledge.id === pet.currentLedge.id) {
                if (Math.abs(chosenSpot.standX - pet.x) <= 32) {
                  startBuildSnowman(chosenSpot.buildX, chosenSpot.facing);
                  return;
                }
                pet.pendingBuildSnowman = {
                  ledgeId: chosenSpot.ledge.id,
                  standX: chosenSpot.standX,
                  buildX: chosenSpot.buildX,
                  facing: chosenSpot.facing,
                };
                pet.targetX = chosenSpot.standX;
                setFacing(chosenSpot.standX >= pet.x ? 1 : -1);
                setPetState('walk', 3.2);
                return;
              }
              pet.pendingBuildSnowman = {
                ledgeId: chosenSpot.ledge.id,
                standX: chosenSpot.standX,
                buildX: chosenSpot.buildX,
                facing: chosenSpot.facing,
              };
              jumpTowardLedge(chosenSpot.standX, chosenSpot.ledge);
              return;
            }
          }
        }

        // 5) Craft & roll her own mini-snowball on ANY snowy platform (cards, shelves, or floor),
        //    strictly capped at MAX_NYAMKA_SNOWBALLS!
        const activeSnowballCount = countSnowballsForLimit(winterScene);
        if (
          pet.makeSnowballCooldown <= 0 &&
          activeSnowballCount < MAX_NYAMKA_SNOWBALLS &&
          Math.random() < NYAMKA_SNOWBALL_CHANCE
        ) {
          const scrollYNow = window.scrollY || 0;
          const headerBot = scrollYNow + getHeaderBottomY();
          const mobileNow = isMobileViewport(window.innerWidth);
          const curTier = getPetCurrentTier();

          const snowySpots: { ledge: Ledge; x: number; snow: number; weight: number }[] = [];
          for (const l of ledges) {
            if (l.isHeader) continue;
            const span = l.right - l.left;
            if (span < 48) continue;
            if (!mobileNow && !l.isFloor && l.y <= headerBot + 66) continue;
            if (Math.abs(l.y - pet.y) > 540) continue;

            // Sample 3 horizontal positions along the ledge to locate the snowiest spot
            const pad = Math.min(24, span * 0.22);
            const sampleFracs = [0.24, 0.5, 0.76];
            let bestSpotX = l.left + span * 0.5;
            let bestSnow = 0;
            for (const f of sampleFracs) {
              const sx = Math.max(l.left + pad, Math.min(l.right - pad, l.left + span * f));
              const amt = winterScene.getSnowAmountAt(sx, l.y);
              if (amt > bestSnow) {
                bestSnow = amt;
                bestSpotX = sx;
              }
            }
            if (bestSnow < NYAMKA_MIN_SNOW_TO_CRAFT) continue;

            // Ensure the chosen platform is reachable from Nyamka's current tier
            if (
              (!pet.currentLedge || l.id !== pet.currentLedge.id) &&
              l.tier < curTier - 1 &&
              !findNextStepUpLedge(curTier, bestSpotX)
            ) {
              continue;
            }

            // Favor upper snowy platforms naturally alongside the bottom floor
            const levelBias = l.isFloor ? 0.85 : 1.45;
            snowySpots.push({
              ledge: l,
              x: bestSpotX,
              snow: bestSnow,
              weight: Math.max(0.5, bestSnow) * levelBias,
            });
          }

          if (snowySpots.length > 0) {
            let totalW = 0;
            for (const s of snowySpots) totalW += s.weight;
            let pick = Math.random() * totalW;
            let chosen = snowySpots[snowySpots.length - 1];
            for (const s of snowySpots) {
              pick -= s.weight;
              if (pick <= 0) {
                chosen = s;
                break;
              }
            }

            if (pet.currentLedge && chosen.ledge.id === pet.currentLedge.id) {
              if (Math.abs(chosen.x - pet.x) <= 36) {
                startMakeSnowball();
                return;
              }
              pet.pendingCraftSnowball = { ledgeId: chosen.ledge.id, x: chosen.x };
              pet.targetX = chosen.x;
              setFacing(chosen.x >= pet.x ? 1 : -1);
              setPetState('walk', 2.8);
              return;
            }

            pet.pendingCraftSnowball = { ledgeId: chosen.ledge.id, x: chosen.x };
            jumpTowardLedge(chosen.x, chosen.ledge);
            return;
          }
        }
      }

      // Confirm enough horizontal room beside Nyamka before placing a ground prop
      const hasPropRoom = pet.currentLedge
        ? pet.facing === 1
          ? pet.currentLedge.right - pet.x >= 56
          : pet.x - pet.currentLedge.left >= 56
        : true;

      const r = Math.random();
      if (r < 0.27) {
        if (pet.currentLedge) {
          const margin = 20;
          const span = Math.max(16, pet.currentLedge.right - pet.currentLedge.left - margin * 2);
          pet.targetX = pet.currentLedge.left + margin + Math.random() * span;
          setFacing(pet.targetX >= pet.x ? 1 : -1);
        }
        setPetState('walk', 2.4 + Math.random() * 2.6);
      } else if (r < 0.39 && ledges.length > 1) {
        if (!pickLedgeJump(true)) {
          setPetState('idle', 2.0);
        }
      } else if (r < 0.48) {
        setPetState('hum', 4.4 + Math.random() * 2.6);
        pet.emoteTimer = 0.35;
      } else if (r < 0.56) {
        setPetState('groom', 3.0 + Math.random() * 1.4);
        pet.emoteTimer = 0.8;
      } else if (r < 0.64 && hasPropRoom) {
        setPetState('campfire', 5.8 + Math.random() * 3.0);
      } else if (r < 0.72 && hasPropRoom) {
        setPetState('cocoa', 5.0 + Math.random() * 2.6);
      } else if (r < 0.79 && hasPropRoom) {
        setPetState('book', 5.2 + Math.random() * 2.5);
        pet.emoteTimer = 1.2;
      } else if (r < 0.86 && hasPropRoom) {
        setPetState('laptop', 5.2 + Math.random() * 2.6);
        pet.emoteTimer = 0.9;
      } else if (r < 0.92) {
        setPetState('firefly', 4.2 + Math.random() * 1.6);
        pet.emoteTimer = 0.5;
      } else if (r < 0.97) {
        setPetState('sleep', 6.5 + Math.random() * 4.0);
        pet.emoteTimer = 0.6;
      } else if (r < 0.99) {
        setPetState('dance', 2.4);
        pet.emoteTimer = 0.25;
      } else {
        setPetState('glitch', 0.95);
      }
    };

    let downAt = 0;
    let downPos = { x: 0, y: 0 };
    let lastHoverX = 0;
    let activePointerId: number | null = null;

    const syncDraggedPetToPointer = () => {
      if (!pet.dragging) return;
      const scrollXNow = window.scrollX || 0;
      const scrollYNow = window.scrollY || 0;
      const vw = Math.max(1, getDocWidth());
      const halfW = 9 * SCALE;
      const minX = halfW + 6;
      const maxX = Math.max(minX, vw - halfW - 6);
      const minY = scrollYNow + 12 * SCALE;
      const maxY = Math.max(minY, getFloorY());
      const rawNx = pointer.x + scrollXNow - pet.dragOffsetX;
      const rawNy = pointer.y + scrollYNow - pet.dragOffsetY;
      pet.x = Math.max(minX, Math.min(maxX, rawNx));
      pet.y = Math.max(minY, Math.min(maxY, rawNy));
    };

    const finishPointerDrag = (e?: PointerEvent, isCancel = false) => {
      if (!pet.dragging) return;
      if (e && activePointerId !== null && e.pointerId !== activePointerId && !isCancel) return;
      if (activePointerId !== null) {
        try {
          if (hitbox.hasPointerCapture(activePointerId)) {
            hitbox.releasePointerCapture(activePointerId);
          }
        } catch {
          // ignore
        }
        activePointerId = null;
      }

      if (!isCancel && e && e.type === 'pointerup') {
        const elapsed = performance.now() - downAt;
        const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
        if (elapsed < 220 && moved < 9) {
          pet.dragging = false;
          pet.userThrown = false;
          hitbox.classList.remove('grabbing');
          const now = performance.now();
          pet.pokeStreak = now - pet.lastPokeAt < 650 ? pet.pokeStreak + 1 : 1;
          pet.lastPokeAt = now;

          if (pet.pokeStreak >= 4) {
            pet.pokeStreak = 0;
            pet.vx = 0;
            pet.vy = -180;
            setPetState('glitch', 1.15);
            triggerSquash(1.2, 0.82);
          } else {
            pet.vx = (Math.random() - 0.5) * 85;
            pet.vy = -255;
            setPetState('jump', 1.0);
            triggerSquash(0.84, 1.2);
            spawnIcon(
              pet.x,
              pet.y - 16 * SCALE,
              Math.random() < 0.6 ? 'heart' : 'note',
              0,
              -32,
              1.25
            );
          }
          return;
        }
      }

      pet.dragging = false;
      hitbox.classList.remove('grabbing');
      if (isCancel) {
        pet.throwVx = 0;
        pet.throwVy = 0;
      }
      const throwSpeed = Math.hypot(pet.throwVx, pet.throwVy);
      const scrollYDrop = window.scrollY || 0;
      const headerBottomDrop = scrollYDrop + getHeaderBottomY();
      const droppedInHeaderLayer = pet.y <= headerBottomDrop + 8;

      // Carrying Nyamka into the upper .os-header layer switches her to 'header' layer!
      if (droppedInHeaderLayer) {
        pet.layer = 'header';
        pet.crawling = false;
        if (!isCancel && throwSpeed < 640) {
          // If dropped directly over a navigation tab (Главная, Персонал, Правила, ...), activate that tab!
          const viewX = pet.x - (window.scrollX || 0);
          const viewY = pet.y - scrollYDrop;
          const navBtns = document.querySelectorAll<HTMLButtonElement>('.os-header .nav-pill');
          for (const btn of navBtns) {
            const br = btn.getBoundingClientRect();
            if (
              viewX >= br.left - 4 &&
              viewX <= br.right + 4 &&
              viewY >= br.top - 22 &&
              viewY <= br.bottom + 20
            ) {
              btn.click();
              break;
            }
          }

          scanLedges(false);
          const headerLedges = ledges.filter((l) => l.isHeader && !l.isFloor);
          let bestHeader: Ledge | null = null;
          let bestHeaderDist = Infinity;
          for (const hl of headerLedges) {
            const live = getLiveLedgeBounds(hl.el, false, true);
            if (!live) continue;
            hl.left = live.left;
            hl.right = live.right;
            hl.y = live.y;
            if (
              pet.x >= live.left - 16 &&
              pet.x <= live.right + 16 &&
              pet.y >= live.y - 44 &&
              pet.y <= live.y + 42
            ) {
              const d = Math.abs(pet.y - live.y);
              if (d < bestHeaderDist) {
                bestHeaderDist = d;
                bestHeader = hl;
              }
            }
          }
          if (bestHeader) {
            pet.x = Math.max(bestHeader.left + 6, Math.min(bestHeader.right - 6, pet.x));
            pet.y = bestHeader.y;
            pet.vx = 0;
            pet.vy = 0;
            pet.grounded = true;
            pet.currentLedge = bestHeader;
            pet.hostRelX = pet.x - bestHeader.left;
            pet.targetLedgeId = null;
            pet.pendingJump = null;
            pet.climbGoal = null;
            pet.fallPeakVy = 0;
            pet.fallStartY = null;
            pet.userThrown = false;
            pet.jumpingFromHeader = false;
            setPetState('idle', 2.4);
            triggerSquash(1.16, 0.85);
            spawnIcon(pet.x, pet.y - 14 * SCALE, 'sparkle', 0, -24, 1.0);
            return;
          }
        }
      } else {
        pet.layer = 'page';
      }

      // Check if user gently placed Nyamka onto a big snowball, snowman, or Christmas tree!
      const winterScene = NewYearMode.getWinterSceneSnapshot();
      if (!isCancel && winterScene && !winterScene.paused && throwSpeed < 640) {
        for (const b of winterScene.snowballs) {
          if (!b.rideable || !b.onSurface || b.dragging || b.pushedOff) continue;
          if (
            Math.abs(pet.x - b.x) <= b.radius * 0.95 + 16 &&
            pet.y >= b.y - b.radius - 42 &&
            pet.y <= b.y + b.radius * 0.55
          ) {
            mountSnowball(b);
            return;
          }
        }
        for (const sm of winterScene.snowmen) {
          if (sm.dragging || sm.pushedOff || sm.crushed > 0.35) continue;
          if (
            Math.abs(pet.x - sm.x) <= sm.maxR + 18 &&
            pet.y >= sm.topY - 26 &&
            pet.y <= sm.y + 8
          ) {
            NewYearMode.nudgeSnowman(sm.id, pet.x >= sm.x ? -1 : 1, 'pat');
            pet.vx = (pet.x >= sm.x ? 1 : -1) * 95;
            pet.vy = -250;
            pet.grounded = false;
            pet.currentLedge = null;
            pet.fallPeakVy = 0;
            pet.fallStartY = null;
            setPetState('jump', 1.1);
            triggerSquash(0.84, 1.2);
            spawnIcon(pet.x, pet.y - 16 * SCALE, 'heart', 0, -30, 1.25);
            return;
          }
        }
        for (const tr of winterScene.trees) {
          if (tr.dragging || tr.pushedOff) continue;
          if (
            Math.abs(pet.x - tr.x) <= tr.width * 0.55 + 14 &&
            pet.y >= tr.y - tr.height - 22 &&
            pet.y <= tr.y + 8
          ) {
            const bounceDir: 1 | -1 = pet.x >= tr.x ? 1 : -1;
            NewYearMode.shakeTree(tr.id, -bounceDir as 1 | -1, 1.1);
            pet.vx = bounceDir * 110;
            pet.vy = -225;
            pet.grounded = false;
            pet.currentLedge = null;
            pet.fallPeakVy = 0;
            pet.fallStartY = null;
            setPetState('jump', 1.1);
            triggerSquash(0.85, 1.18);
            spawnIcon(pet.x, pet.y - 16 * SCALE, 'sparkle', 0, -28, 1.15);
            return;
          }
        }
      }

      pet.vx = Math.max(-760, Math.min(760, pet.throwVx * 0.72));
      pet.vy = Math.max(-660, Math.min(660, pet.throwVy * 0.72));
      pet.grounded = false;
      pet.currentLedge = null;
      pet.targetLedgeId = null;
      pet.pendingJump = null;
      pet.pendingBallMountId = null;
      pet.targetBallId = null;
      pet.pendingSnowballKickId = null;
      pet.pendingCraftSnowball = null;
      pet.pendingWinterInteract = null;
      pet.climbGoal = null;
      pet.fallPeakVy = 0;
      const floorY = getFloorY();
      if (pet.y >= floorY) {
        pet.y = floorY;
        pet.vy = -260;
        pet.vx *= 0.4;
      }
      pet.fallStartY = pet.vy >= 0 ? pet.y : null;
      pet.userThrown = !isCancel;
      pet.jumpingFromHeader = false;
      setPetState('fall', 3.0);
      triggerSquash(0.88, 1.16);
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      if (pet.dragging) {
        if (activePointerId !== null && e.pointerId !== activePointerId) return;
        if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
          finishPointerDrag(e, false);
          return;
        }
      }
      const prevClientX = pointer.x;
      const prevClientY = pointer.y;
      pointer.x = e.clientX;
      pointer.y = e.clientY;

      if (pet.dragging) {
        const now = performance.now();
        const dt = Math.max(0.008, (now - pet.lastPointerT) / 1000);
        syncDraggedPetToPointer();
        // Compute throw velocity from viewport pointer motion only so page scrolling never injects fake velocity
        const instVx = (e.clientX - prevClientX) / dt;
        const instVy = (e.clientY - prevClientY) / dt;
        pet.throwVx = pet.throwVx * 0.55 + instVx * 0.45;
        pet.throwVy = pet.throwVy * 0.55 + instVy * 0.45;
        if (Math.abs(pet.throwVx) > 25) {
          pet.facing = pet.throwVx > 0 ? 1 : -1;
        }
        pet.tiltV += Math.max(-11, Math.min(11, -pet.throwVx * 0.0042));
        if (Math.hypot(pet.throwVx, pet.throwVy) > 780 && Math.random() < 0.14) {
          spawnCrumb(pet.x + (Math.random() - 0.5) * 14, pet.y - 8, PAL.glaze);
        }
        pet.lastPointerT = now;
      }
    };

    const onWindowPointerUp = (e: PointerEvent) => finishPointerDrag(e, false);
    const onWindowPointerCancel = (e: PointerEvent) => finishPointerDrag(e, true);
    const onHitboxLostCapture = () => {
      if (pet.dragging) finishPointerDrag(undefined, true);
    };
    const onWindowBlur = () => {
      if (pet.dragging) finishPointerDrag(undefined, true);
    };

    const onHitboxPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (pet.state === 'bh_eaten' || pet.state === 'bh_sucked') return;
      e.preventDefault();
      e.stopPropagation();
      if (pet.grounded && pet.currentLedge && !pet.currentLedge.isFloor && !pet.currentLedge.isHeader) {
        const live = getLiveLedgeBounds(pet.currentLedge.el, false, false, true);
        if (live) {
          pet.x = Math.max(live.left, Math.min(live.right, live.left + pet.hostRelX));
          pet.y = live.y;
        }
      }
      // Move back to petHost BEFORE setPointerCapture so reparenting never fires lostpointercapture
      if (spriteCanvas.parentElement !== petHost) {
        petHost.appendChild(spriteCanvas);
      }
      if (hitbox.parentElement !== petHost) {
        petHost.appendChild(hitbox);
      }
      activePointerId = e.pointerId;
      try {
        hitbox.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      downAt = performance.now();
      downPos = { x: e.clientX, y: e.clientY };
      pointer.x = e.clientX;
      pointer.y = e.clientY;

      clearBallRide(true);
      clearClimbStepTimer();
      pet.dragging = true;
      pet.grounded = false;
      pet.currentLedge = null;
      pet.targetTreat = null;
      pet.pendingJump = null;
      pet.pendingBallMountId = null;
      pet.targetBallId = null;
      pet.pendingSnowballKickId = null;
      pet.pendingCraftSnowball = null;
      pet.pendingWinterInteract = null;
      if (pet.snowmanSeriesReserved || pet.pendingBuildSnowman) {
        handleSnowmanBuildFailure('grabbed_by_user', NewYearMode.getWinterSceneSnapshot());
      }
      pet.squishedByBallId = null;
      pet.squishPinTime = 0;
      pet.squishWasPinned = false;
      pet.tumbleLanding = false;
      pet.climbGoal = null;
      pet.fallPeakVy = 0;
      pet.fallStartY = null;
      pet.dragOffsetX = e.clientX + (window.scrollX || 0) - pet.x;
      pet.dragOffsetY = e.clientY + (window.scrollY || 0) - pet.y;
      pet.throwVx = 0;
      pet.throwVy = 0;
      pet.lastPointerT = performance.now();
      hitbox.classList.add('grabbing');
      setPetState('grabbed', 99);
      triggerSquash(0.9, 1.12);
    };

    const onHitboxPointerMove = (e: PointerEvent) => {
      if (pet.dragging) {
        pet.fallPeakVy = 0;
        pet.fallStartY = null;
        return;
      }
      const dx = Math.abs(e.clientX - lastHoverX);
      lastHoverX = e.clientX;
      if (dx > 1.5 && dx < 80) {
        pet.petEnergy += dx;
        if (pet.petEnergy > 24) {
          pet.petEnergy = 0;
          if (
            pet.state !== 'petted' &&
            pet.grounded &&
            pet.state !== 'splat' &&
            pet.state !== 'squished' &&
            pet.state !== 'dazed' &&
            pet.state !== 'ball_ride'
          ) {
            setPetState('petted', 1.35);
          } else if (pet.state === 'petted') {
            pet.stateTimer = Math.max(pet.stateTimer, 1.15);
          }
          triggerSquash(1.07, 0.93);
          spawnIcon(
            pet.x + (Math.random() - 0.5) * 18,
            pet.y - 15 * SCALE,
            'heart',
            (Math.random() - 0.5) * 18,
            -28,
            1.3
          );
        }
      }
    };

    let lastCanvasCssW = 0;
    let lastCanvasCssH = 0;
    let lastCanvasDpr = 0;

    const syncCanvasBuffer = () => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, Math.round(rect.width || window.innerWidth));
      const cssH = Math.max(1, Math.round(rect.height || window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (cssW !== lastCanvasCssW || cssH !== lastCanvasCssH || dpr !== lastCanvasDpr) {
        lastCanvasCssW = cssW;
        lastCanvasCssH = cssH;
        lastCanvasDpr = dpr;
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      return { cssW, cssH, offsetLeft: rect.left, offsetTop: rect.top };
    };

    const resizeCanvas = () => {
      syncCanvasBuffer();
      scanLedges();
    };

    const updateTreats = (dt: number) => {
      const vw = getDocWidth();
      const floorY = getFloorY();
      const scrollX = window.scrollX || 0;
      const scrollY = window.scrollY || 0;
      const activeHoles = NewYearMode.getActiveBlackHoles();

      for (let ti = treats.length - 1; ti >= 0; ti--) {
        const tr = treats[ti];
        if (activeHoles.length > 0) {
          let bestHole = activeHoles[0];
          let bestDist = Infinity;
          for (const h of activeHoles) {
            const d = Math.hypot(h.screenX + scrollX - tr.x, h.screenY + scrollY - tr.y);
            if (d < bestDist) {
              bestDist = d;
              bestHole = h;
            }
          }
          const hx = bestHole.screenX + scrollX;
          const hy = bestHole.screenY + scrollY;
          const dx = hx - tr.x;
          const dy = hy - tr.y;
          const dist = Math.hypot(dx, dy) || 1;
          tr.grounded = false;
          tr.hostEl = null;
          tr.ledgeId = null;
          const pullSpd = 280 + bestHole.radius * 3.5;
          tr.vx += ((dx / dist) * pullSpd - tr.vx) * Math.min(1, dt * 8);
          tr.vy += ((dy / dist) * pullSpd - tr.vy) * Math.min(1, dt * 8);
          tr.x += tr.vx * dt;
          tr.y += tr.vy * dt;
          if (dist < Math.max(18, bestHole.radius * 0.6)) {
            for (let c = 0; c < 4; c++) spawnCrumb(hx, hy, PAL.strawberry);
            treats.splice(ti, 1);
          }
          continue;
        }
        if (tr.grounded) {
          const isFloor = tr.ledgeId === 'floor' || !tr.hostEl;
          const live = getLiveLedgeBounds(tr.hostEl, isFloor);
          if (live && live.right - live.left >= 18) {
            tr.y = live.y;
            tr.x = Math.max(live.left + 8, Math.min(live.right - 8, live.left + tr.hostRelX));
            tr.hostRelX = tr.x - live.left;
          } else {
            tr.grounded = false;
            tr.ledgeId = null;
            tr.hostEl = null;
          }
          continue;
        }
        const prevY = tr.y;
        tr.vy += 880 * dt;
        tr.x += tr.vx * dt;
        tr.y += tr.vy * dt;
        tr.vx *= Math.pow(0.4, dt);

        if (tr.x < 20) {
          tr.x = 20;
          tr.vx = Math.abs(tr.vx) * 0.5;
        }
        if (tr.x > vw - 20) {
          tr.x = vw - 20;
          tr.vx = -Math.abs(tr.vx) * 0.5;
        }

        if (tr.vy >= 0) {
          for (const l of ledges) {
            if (l.isHeader) continue;
            const live = getLiveLedgeBounds(l.el, l.isFloor, false);
            if (!live) continue;
            l.left = live.left;
            l.right = live.right;
            l.y = live.y;
            const treatLeft = live.visLeft ?? live.left;
            const treatRight = live.visRight ?? live.right;
            if (tr.x >= treatLeft && tr.x <= treatRight && prevY <= live.y + 6 && tr.y >= live.y) {
              tr.y = live.y;
              if (Math.abs(tr.vy) > 160) {
                tr.vy = -tr.vy * 0.28;
                tr.vx = 0;
              } else {
                tr.vy = 0;
                tr.vx = 0;
                tr.grounded = true;
                tr.ledgeId = l.id;
                tr.hostEl = l.el;
                tr.hostRelX = tr.x - live.left;
              }
              break;
            }
          }
        }

        if (tr.y > floorY) {
          tr.y = floorY;
          tr.vy = 0;
          tr.vx = 0;
          tr.grounded = true;
          tr.ledgeId = 'floor';
          tr.hostEl = null;
          tr.hostRelX = Math.max(8, tr.x - 16);
        }
      }
    };

    const updateParticles = (dt: number) => {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        if (p.gravity) p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === 'icon') {
          p.x += Math.sin(p.life * 5.2 + p.wobblePhase) * 12 * dt;
        }
      }
    };

    const updatePet = (dt: number) => {
      const vw = getDocWidth();
      const floorY = getFloorY();
      pet.animTime += dt;
      if (pet.snowballCooldown > 0) pet.snowballCooldown -= dt;
      if (pet.ballRideCooldown > 0) pet.ballRideCooldown -= dt;
      if (pet.makeSnowballCooldown > 0) pet.makeSnowballCooldown -= dt;
      if (pet.buildSnowmanCooldown > 0) pet.buildSnowmanCooldown -= dt;
      if (!pet.snowmanSeriesActive && pet.snowmanSeriesCooldown > 0) {
        pet.snowmanSeriesCooldown = Math.max(0, pet.snowmanSeriesCooldown - dt);
      }
      if (
        pet.snowmanSeriesReserved &&
        pet.state !== 'build_snowman' &&
        !pet.pendingBuildSnowman
      ) {
        handleSnowmanBuildFailure('interrupted', NewYearMode.getWinterSceneSnapshot());
      }

      // Seamless phase-accumulated tail wag (zero teleporting when wag speed changes!)
      const wagFreq =
        pet.state === 'petted' ||
        pet.state === 'eat' ||
        pet.state === 'chase' ||
        pet.state === 'dance' ||
        pet.state === 'ball_ride' ||
        pet.state === 'wave'
          ? 10.5
          : pet.state === 'sit' ||
              pet.state === 'hum' ||
              pet.state === 'campfire' ||
              pet.state === 'cocoa' ||
              pet.state === 'book' ||
              pet.state === 'laptop'
            ? 3.8
            : 5.2;
      pet.wagPhase += dt * wagFreq;

      // Blinking
      pet.blinkTimer -= dt;
      if (pet.blinkTimer <= 0) {
        pet.blinkDur = 0.13;
        pet.blinkTimer = 2.4 + Math.random() * 3.8;
      }
      if (pet.blinkDur > 0) pet.blinkDur -= dt;

      // Silky elastic squash & stretch + organic breathing
      const breathPhase = pet.state === 'sleep' ? pet.animTime * 2.1 : pet.animTime * 3.2;
      const breathAmp =
        pet.grounded &&
        !pet.dragging &&
        pet.state !== 'splat' &&
        pet.state !== 'squished' &&
        pet.state !== 'ball_ride' &&
        pet.state !== 'walk' &&
        pet.state !== 'chase' &&
        pet.state !== 'jump_prep' &&
        pet.state !== 'stretch'
          ? pet.state === 'sleep'
            ? 0.032
            : 0.022
          : 0;

      let baseTargetSx = 1 - Math.sin(breathPhase) * breathAmp * 0.65;
      let baseTargetSy = 1 + Math.sin(breathPhase) * breathAmp;
      if (pet.state === 'squished') {
        const struggle =
          pet.squishPinTime > 2.6 ? Math.sin(pet.animTime * 28) * 0.08 : Math.sin(pet.animTime * 10) * 0.03;
        baseTargetSx = 1.44 + struggle;
        baseTargetSy = 0.46 - struggle * 0.35;
      } else if (pet.state === 'splat') {
        baseTargetSx = 1.12;
        baseTargetSy = 0.88;
      } else if (pet.state === 'jump_prep' || pet.state === 'make_snowball' || pet.state === 'build_snowman') {
        baseTargetSx = 1.15;
        baseTargetSy = 0.83;
      } else if (pet.state === 'stretch') {
        // Gentle symmetric wake-up stretch without warping proportions!
        baseTargetSx = 1.03;
        baseTargetSy = 0.97;
      }

      const k = 155;
      const damp = 12;
      pet.scaleVx += ((baseTargetSx - pet.scaleX) * k - pet.scaleVx * damp) * dt;
      pet.scaleVy += ((baseTargetSy - pet.scaleY) * k - pet.scaleVy * damp) * dt;
      pet.scaleX += pet.scaleVx * dt;
      pet.scaleY += pet.scaleVy * dt;

      // Smooth dynamic tilt
      let targetTilt = 0;
      if (!pet.dragging) {
        if (pet.state === 'ball_ride') {
          targetTilt = Math.max(-0.38, Math.min(0.38, pet.ballRideBalance * 0.34));
        } else if (!pet.grounded) {
          targetTilt = Math.max(-0.24, Math.min(0.24, (pet.vy / 720) * pet.facing * 0.22));
        } else if (pet.state === 'dazed') {
          targetTilt = Math.sin(pet.animTime * 8.5) * 0.065;
        } else if (pet.state === 'shake_snow') {
          targetTilt = Math.sin(pet.animTime * 34) * 0.14;
        } else if (pet.state === 'groom') {
          targetTilt = pet.facing * 0.048;
        } else if (pet.state === 'peek') {
          targetTilt = pet.facing * 0.075;
        } else if (pet.state === 'dance') {
          targetTilt = Math.sin(pet.animTime * 11) * 0.07;
        } else if ((pet.state === 'walk' || pet.state === 'chase') && Math.abs(pet.vx) > 8) {
          targetTilt = pet.facing * 0.032 * Math.sin(pet.walkCycle * Math.PI * 2);
        }
      }
      pet.tiltV += ((targetTilt - pet.tilt) * 90 - pet.tiltV * 9.5) * dt;
      pet.tilt += pet.tiltV * dt;

      // Distance-locked walk cycle + joyful dance bounce + snowball balancing tread
      const movingOnGround = pet.grounded && pet.state !== 'ball_ride' && Math.abs(pet.vx) > 4;
      if (pet.state === 'bh_flee') {
        pet.walkCycle += Math.max(170, Math.abs(pet.vx) * 1.45) * dt * 0.028;
      } else if (movingOnGround) {
        pet.walkCycle += Math.abs(pet.vx) * dt * 0.024;
      } else if (pet.state === 'ball_ride') {
        pet.walkCycle += (Math.max(12, Math.abs(pet.vx)) + (pet.ballRideSlipWarn > 0 ? 90 : 0)) * dt * 0.026;
      }
      let targetBob = 0;
      if (movingOnGround) {
        targetBob = -Math.abs(Math.sin(pet.walkCycle * Math.PI * 2)) * 2.4;
      } else if (pet.state === 'ball_ride') {
        targetBob = -Math.abs(Math.sin(pet.walkCycle * Math.PI * 2)) * (pet.ballRideSlipWarn > 0 ? 3.8 : 2.1);
      } else if (pet.state === 'dance' && pet.grounded) {
        targetBob = -Math.abs(Math.sin(pet.animTime * 11)) * 5.2;
      }
      pet.bobOffsetY += (targetBob - pet.bobOffsetY) * (1 - Math.exp(-18 * dt));

      // Firefly / falling snowflake tracking position
      if (pet.state === 'firefly') {
        const elapsed = pet.stateDuration - pet.stateTimer;
        pet.fireflyPos.active = true;
        pet.fireflyPos.x =
          pet.x + pet.facing * (26 + Math.sin(elapsed * 2.7) * 20);
        pet.fireflyPos.y =
          pet.y - (13 + Math.sin(elapsed * 4.2) * 3.5) * SCALE;
      }

      // Eye glance toward firefly, book, treat, peek edge, or cursor!
      if (pet.state === 'firefly' && pet.fireflyPos.active) {
        const dx = pet.fireflyPos.x - pet.x;
        pet.eyeDx = dx * pet.facing > 12 ? 0 : -1;
        pet.eyeDy = -1;
      } else if (pet.state === 'book') {
        pet.eyeDx = Math.sin(pet.animTime * 2.2) > 0 ? 0 : -1;
        pet.eyeDy = 1;
      } else if (pet.state === 'laptop') {
        pet.eyeDx = 0;
        pet.eyeDy = 0;
      } else if (pet.state === 'peek') {
        pet.eyeDx = 0;
        pet.eyeDy = 1;
      } else if (pet.state === 'admire_winter') {
        pet.eyeDx = 0;
        pet.eyeDy = -1;
      } else if (pet.state === 'chase' && pet.targetTreat) {
        const dx = pet.targetTreat.x - pet.x;
        pet.eyeDx = Math.abs(dx) > 20 ? (dx * pet.facing > 0 ? 1 : -1) : 0;
        pet.eyeDy = 0;
      } else {
        pet.eyeDx = 0;
        pet.eyeDy = 0;
      }

      const activeBlackHoles = NewYearMode.getActiveBlackHoles();
      const scrollXNow = window.scrollX || 0;
      const scrollYNow = window.scrollY || 0;
      const scrollDeltaY = scrollYNow - pet.lastScrollY;
      pet.lastScrollY = scrollYNow;
      if (pet.layer === 'header' && !pet.grounded && !pet.dragging && scrollDeltaY !== 0) {
        pet.y += scrollDeltaY;
      }

      // 0a) Already eaten by a Black Hole: stay in the void until all Black Holes vanish, then respawn!
      if (pet.state === 'bh_eaten') {
        if (activeBlackHoles.length > 0) return;
        pet.bhScale = 1;
        pet.bhSpin = 0;
        pet.bhPanicTime = 0;
        pet.x = Math.max(90, Math.min(vw - 90, vw * 0.45 + (Math.random() - 0.5) * 140));
        pet.y = scrollYNow + getHeaderBottomY() + 34;
        pet.vx = (Math.random() - 0.5) * 90;
        pet.vy = 20;
        pet.grounded = false;
        pet.currentLedge = null;
        pet.tumbleLanding = true;
        pet.userThrown = true;
        pet.fallStartY = pet.y;
        setPetState('fall', 2.6);
        spawnIcon(pet.x, pet.y - 14 * SCALE, 'sparkle', 0, -28, 1.2);
        return;
      }

      // 0b) Active Black Hole detected! First panic & try to run away, then get sucked in & eaten!
      if (activeBlackHoles.length > 0) {
        let targetHole = activeBlackHoles[0];
        let bestHoleScore = Infinity;
        for (const h of activeBlackHoles) {
          const hx = h.screenX + scrollXNow;
          const hy = h.screenY + scrollYNow;
          const d = Math.hypot(hx - pet.x, hy - (pet.y - 24)) - h.radius * 1.4;
          if (d < bestHoleScore) {
            bestHoleScore = d;
            targetHole = h;
          }
        }
        const bhX = targetHole.screenX + scrollXNow;
        const bhY = targetHole.screenY + scrollYNow;
        const dxBh = bhX - pet.x;
        const dyBh = bhY - (pet.y - 24);
        const distBh = Math.hypot(dxBh, dyBh) || 1;

        if (pet.state !== 'bh_flee' && pet.state !== 'bh_sucked') {
          clearBallRide(true);
          clearClimbStepTimer();
          pet.dragging = false;
          activePointerId = null;
          hitbox.classList.remove('grabbing');
          pet.pendingJump = null;
          pet.pendingBallMountId = null;
          pet.targetBallId = null;
          pet.pendingSnowballKickId = null;
          pet.pendingCraftSnowball = null;
          pet.pendingWinterInteract = null;
          pet.squishedByBallId = null;
          pet.squishPinTime = 0;
          pet.squishWasPinned = false;
          pet.targetTreat = null;
          pet.climbGoal = null;
          pet.bhPanicTime = 0;
          pet.bhScale = 1;
          pet.bhSpin = 0;
          pet.bhHopCooldown = 0.45;
          pet.emoteTimer = 0.05;
          setFacing(dxBh >= 0 ? -1 : 1);
          setPetState('bh_flee', 99);
          triggerSquash(0.84, 1.2);
          spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -38, 0.95);
        }

        pet.bhPanicTime += dt;

        if (pet.state === 'bh_sucked') {
          pet.grounded = false;
          pet.currentLedge = null;
          const nx = dxBh / distBh;
          const ny = dyBh / distBh;
          const spiralAmt = Math.min(0.55, distBh / 270);
          const pullSpeed = 240 + targetHole.radius * 3.6 + pet.bhPanicTime * 195;
          const goalVx = (nx - ny * spiralAmt) * pullSpeed;
          const goalVy = (ny + nx * spiralAmt) * pullSpeed;
          const blend = Math.min(1, dt * 6.5);
          pet.vx += (goalVx - pet.vx) * blend;
          pet.vy += (goalVy - pet.vy) * blend;
          pet.x += pet.vx * dt;
          pet.y += pet.vy * dt;

          const closeness = 1 - Math.min(1, distBh / 320);
          pet.bhSpin += dt * (8.5 + closeness * 16);
          const shrinkStart = Math.max(145, targetHole.radius * 2.5);
          if (distBh < shrinkStart) {
            const targetScale = Math.max(0.06, distBh / shrinkStart);
            pet.bhScale = Math.min(pet.bhScale, targetScale);
          }

          pet.emoteTimer -= dt;
          if (pet.emoteTimer <= 0) {
            pet.emoteTimer = 0.34;
            spawnIcon(
              pet.x + (Math.random() - 0.5) * 18,
              pet.y - 14 * SCALE,
              'bang',
              (Math.random() - 0.5) * 20,
              -34,
              0.75
            );
            spawnCrumb(pet.x, pet.y - 16, Math.random() < 0.5 ? PAL.glaze : PAL.strawberry);
          }

          if (distBh < Math.max(24, targetHole.radius * 0.65) || pet.bhScale <= 0.09) {
            NewYearMode.reportExternalEaten(28);
            for (let c = 0; c < 12; c++) {
              spawnCrumb(
                bhX + (Math.random() - 0.5) * 18,
                bhY + (Math.random() - 0.5) * 18,
                c % 3 === 0 ? PAL.strawberry : c % 3 === 1 ? PAL.body : PAL.glaze
              );
            }
            spawnIcon(bhX, bhY - 12, 'bang', 0, -40, 1.0);
            spawnIcon(bhX + 10, bhY - 16, 'sparkle', 10, -32, 1.1);
            pet.bhScale = 0;
            pet.vx = 0;
            pet.vy = 0;
            setPetState('bh_eaten', 999);
          }
          return;
        }

        // State === 'bh_flee': sprint frantically AWAY from the black hole before gravity overwhelms her!
        const fleeDir: 1 | -1 = dxBh >= 0 ? -1 : 1;
        setFacing(fleeDir);
        pet.bhHopCooldown -= dt;
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 0.38;
          spawnIcon(
            pet.x + (Math.random() - 0.5) * 14,
            pet.y - 16 * SCALE,
            Math.random() < 0.72 ? 'bang' : 'question',
            fleeDir * 12,
            -36,
            0.8
          );
          if (pet.grounded) {
            spawnFootPuffs(pet.x - fleeDir * 10, pet.y, 2);
          }
        }

        // Desperate sprint speed fighting increasing gravitational drag toward the black hole
        const sprintVx = fleeDir * 205;
        const dragStrength = (120 + targetHole.radius * 3.8) * Math.min(1.65, 0.35 + pet.bhPanicTime * 0.65);
        const dragDirX = dxBh / distBh;
        const desiredVx = sprintVx + dragDirX * dragStrength;
        pet.vx += (desiredVx - pet.vx) * Math.min(1, dt * 10);

        if (pet.grounded && pet.bhHopCooldown <= 0) {
          const nearWall =
            (fleeDir === -1 && pet.x < 56) || (fleeDir === 1 && pet.x > vw - 56);
          const nearEdge =
            pet.currentLedge &&
            !pet.currentLedge.isFloor &&
            ((fleeDir === -1 && pet.x <= pet.currentLedge.left + 18) ||
              (fleeDir === 1 && pet.x >= pet.currentLedge.right - 18));
          if (nearWall || nearEdge || Math.random() < 0.04) {
            pet.bhHopCooldown = 0.65;
            pet.grounded = false;
            pet.currentLedge = null;
            pet.vy = -255;
            triggerSquash(0.84, 1.18);
            spawnFootPuffs(pet.x, pet.y, 3);
          }
        }

        // Gravity inevitably overpowers her sprint -> yanked off her feet into the vortex!
        if (
          pet.bhPanicTime >= 2.0 ||
          distBh < targetHole.radius + 95 ||
          targetHole.radius >= 90
        ) {
          pet.layer = 'page';
          pet.grounded = false;
          pet.currentLedge = null;
          pet.vy = Math.min(pet.vy, -155);
          pet.emoteTimer = 0.08;
          setPetState('bh_sucked', 99);
          triggerSquash(0.8, 1.24);
          spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -42, 1.0);
          return;
        }
      } else if (pet.state === 'bh_flee' || pet.state === 'bh_sucked') {
        // Black hole vanished before swallowing her -> catch breath!
        pet.bhScale = 1;
        pet.bhSpin = 0;
        pet.bhPanicTime = 0;
        if (pet.grounded) {
          setPetState('dazed', 1.8);
        } else {
          setPetState('fall', 2.4);
        }
      }

      if (pet.dragging) {
        syncDraggedPetToPointer();
        if (performance.now() - pet.lastPointerT > 45) {
          const decay = Math.pow(0.06, dt);
          pet.throwVx *= decay;
          pet.throwVy *= decay;
        }
        pet.fallPeakVy = 0;
        pet.fallStartY = null;
        return;
      }

      // Sync grounded position LIVE to current DOM element every frame (zero drift on mobile/scroll/resize!)
      if (pet.grounded && pet.state !== 'ball_ride' && pet.currentLedge) {
        const cur = pet.currentLedge;
        const live = getLiveLedgeBounds(cur.el, cur.isFloor, Boolean(cur.isHeader), true);
        if (live) {
          const prevLeft = cur.left;
          cur.left = live.left;
          cur.right = live.right;
          cur.y = live.y;
          pet.y = cur.isHeader ? live.y : Math.min(live.y, floorY);
          if (!cur.isFloor) {
            const shiftX = live.left - prevLeft;
            if (Math.abs(shiftX) > 0.01) {
              pet.x += shiftX;
              if (pet.targetX !== null) pet.targetX += shiftX;
            }
            if (STATIONARY_STATES.has(pet.state) || Math.abs(pet.vx) < 0.5) {
              pet.x = Math.max(live.left + 8, Math.min(live.right - 8, live.left + pet.hostRelX));
            }
            pet.hostRelX = Math.max(0, Math.min(live.right - live.left, pet.x - live.left));
            if (pet.x < live.left - 12 || pet.x > live.right + 12) {
              pet.grounded = false;
              pet.currentLedge = null;
              pet.pendingJump = null;
              pet.fallStartY = pet.y;
              setPetState('fall', 2.5);
            }
          }
        } else {
          // Underlying card disappeared (page switch / layout shift / hidden) -> fall immediately!
          pet.grounded = false;
          pet.currentLedge = null;
          pet.pendingJump = null;
          pet.fallStartY = pet.y;
          setPetState('fall', 2.5);
        }
      } else if (pet.grounded && pet.state !== 'ball_ride' && pet.y > floorY) {
        pet.y = floorY;
      }

      // Detect tight ceiling clearance on desktop only:
      // - inside the top .os-header gap (above nav pills / header controls), OR
      // - right under .os-header on top page elements ONLY when the page is scrolled all the way to the top.
      // Scrolling the page beneath the fixed header never squishes or forces crawling.
      const mobileView = isMobileViewport(vw);
      const isAtPageTop = scrollYNow <= 4;
      const headerBottomDocY = scrollYNow + getHeaderBottomY();
      const headerTopDocY = scrollYNow + 4;
      const isOnHeaderLedge = Boolean(pet.currentLedge?.isHeader);
      const allowTightCeiling = isOnHeaderLedge || isAtPageTop;
      const ceilingClearance = pet.y - (isOnHeaderLedge ? headerTopDocY : headerBottomDocY);
      pet.crawling =
        !mobileView &&
        allowTightCeiling &&
        pet.grounded &&
        (!isOnHeaderLedge || !pet.currentLedge?.isFloor) &&
        pet.state !== 'ball_ride' &&
        pet.state !== 'splat' &&
        pet.state !== 'squished' &&
        pet.state !== 'dazed' &&
        pet.state !== 'bh_flee' &&
        pet.state !== 'eat' &&
        pet.state !== 'chase' &&
        ceilingClearance >= 4 &&
        ceilingClearance <= (pet.crawling ? (isOnHeaderLedge ? 66 : 72) : isOnHeaderLedge ? 56 : 62);
      if (pet.crawling) {
        pet.prop = null;
        pet.pendingJump = null;
        pet.climbGoal = null;
        pet.pendingCraftSnowball = null;
        if (pet.state !== 'walk') {
          if (pet.currentLedge && !pet.currentLedge.isFloor) {
            const distLeft = Math.abs(pet.x - pet.currentLedge.left);
            const distRight = Math.abs(pet.currentLedge.right - pet.x);
            setFacing(distLeft <= distRight ? -1 : 1);
          }
          pet.targetX = null;
          setPetState('walk', 4.0);
        }
      }

      const winterScene = NewYearMode.getWinterSceneSnapshot();

      // Active snowball riding state (`ball_ride`)!
      if (pet.state === 'ball_ride') {
        pet.stateTimer -= dt;
        const b =
          winterScene && !winterScene.paused
            ? winterScene.snowballs.find((x) => x.id === pet.ridingBallId)
            : undefined;

        if (!b || !b.rideable || b.pushedOff) {
          clearBallRide(false);
          pet.grounded = false;
          pet.currentLedge = null;
          pet.vy = -190;
          pet.vx = pet.facing * 65;
          pet.fallStartY = pet.y;
          setPetState('fall', 2.4);
          return;
        }

        if (b.dragging) {
          // User grabbed the snowball right from under Nyamka's paws!
          clearBallRide(false);
          pet.grounded = false;
          pet.currentLedge = null;
          pet.userThrown = true;
          pet.vy = -220;
          pet.vx = (Math.random() - 0.5) * 95;
          pet.ballRideCooldown = 14.0;
          pet.fallStartY = pet.y;
          setPetState('fall', 2.4);
          triggerSquash(0.84, 1.2);
          spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -34, 0.9);
          return;
        }

        if (!b.onSurface && b.vy > 130) {
          // Ball rolled off a card edge into freefall!
          clearBallRide(true);
          pet.grounded = false;
          pet.currentLedge = null;
          pet.vy = -165;
          pet.vx = b.vx * 0.55;
          pet.tumbleLanding = true;
          pet.ballRideCooldown = 18.0;
          pet.fallStartY = pet.y;
          setPetState('fall', 2.6);
          spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -30, 0.9);
          return;
        }

        // If a treat drops while riding, eagerly hop off the snowball to chase it!
        if (treats.length > 0 && pet.ballRideSlipWarn <= 0) {
          const hopDir = pet.ballRideDir;
          clearBallRide(true);
          pet.grounded = false;
          pet.currentLedge = null;
          pet.vx = hopDir * 85;
          pet.vy = -215;
          pet.ballRideCooldown = 12.0;
          setPetState('jump', 1.0);
          spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -32, 0.85);
          return;
        }

        // If the snowplow suddenly pushes the ball fast, hop off cleanly in surprise!
        if (Math.abs(b.x - pet.x) > b.radius + 36) {
          clearBallRide(true);
          pet.grounded = false;
          pet.currentLedge = null;
          pet.vx = (pet.x >= b.x ? 1 : -1) * 90;
          pet.vy = -240;
          pet.ballRideCooldown = 14.0;
          setPetState('jump', 1.0);
          spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -34, 0.9);
          return;
        }

        // Steer cleanly away from ledge/wall edges AND snowmen/trees ahead!
        const edgeMargin = Math.min(b.radius + 22, (b.surfaceRight - b.surfaceLeft) * 0.32);
        const narrowSurface = b.surfaceRight - b.surfaceLeft < b.radius * 2 + 28;
        if (pet.ballRideTurnCooldown > 0) {
          pet.ballRideTurnCooldown = Math.max(0, pet.ballRideTurnCooldown - dt);
        }

        const isDirectionBlocked = (dir: 1 | -1): boolean => {
          if (dir === -1 && b.x <= b.surfaceLeft + edgeMargin) return true;
          if (dir === 1 && b.x >= b.surfaceRight - edgeMargin) return true;
          if (winterScene) {
            for (const sm of winterScene.snowmen) {
              if (sm.dragging || sm.pushedOff) continue;
              if (b.y + b.radius <= sm.topY - 4 || b.y - b.radius >= sm.y + 8) continue;
              const signedDx = (sm.x - b.x) * dir;
              if (signedDx > 0 && signedDx <= b.radius + sm.maxR + BALL_RIDE_OBSTACLE_MARGIN) {
                return true;
              }
            }
            for (const tr of winterScene.trees) {
              if (tr.dragging || tr.pushedOff) continue;
              if (b.y + b.radius <= tr.y - tr.height - 4 || b.y - b.radius >= tr.y + 8) continue;
              const signedDx = (tr.x - b.x) * dir;
              if (signedDx > 0 && signedDx <= b.radius + tr.width * 0.45 + BALL_RIDE_OBSTACLE_MARGIN) {
                return true;
              }
            }
            for (const ob of winterScene.snowballs) {
              if (ob.id === b.id || ob.dragging || ob.pushedOff) continue;
              if (Math.abs(ob.y - b.y) > b.radius + ob.radius + 10) continue;
              const signedDx = (ob.x - b.x) * dir;
              if (signedDx > 0 && signedDx <= b.radius + ob.radius + BALL_RIDE_OBSTACLE_MARGIN) {
                return true;
              }
            }
          }
          return false;
        };

        const aheadBlocked = isDirectionBlocked(pet.ballRideDir);
        const reverseDir: 1 | -1 = (pet.ballRideDir * -1) as 1 | -1;
        const reverseBlocked = isDirectionBlocked(reverseDir);

        if (Math.abs(b.vx) < BALL_RIDE_STALL_SPEED) {
          pet.ballRideBlockedTime += dt;
        } else {
          pet.ballRideBlockedTime = Math.max(0, pet.ballRideBlockedTime - dt * 1.5);
        }
        const isStalled = pet.ballRideBlockedTime >= BALL_RIDE_BLOCKED_TIME;

        if (!aheadBlocked && !isStalled) {
          pet.ballRideFreeTime += dt;
          if (pet.ballRideFreeTime >= 2.2) {
            pet.ballRidePingPongCount = 0;
          }
        } else {
          pet.ballRideFreeTime = 0;
        }

        if (aheadBlocked || isStalled) {
          // Blocked on BOTH sides, stalled right after turning, or ping-ponging between 2 obstacles -> hop off!
          const trappedBetweenObstacles =
            (aheadBlocked && reverseBlocked) ||
            (isStalled && (reverseBlocked || pet.ballRideTurnCooldown > 0)) ||
            pet.ballRidePingPongCount >= 2;
          if (trappedBetweenObstacles) {
            const hopDir: 1 | -1 = !reverseBlocked ? reverseDir : pet.ballRideDir;
            clearBallRide(true);
            pet.grounded = false;
            pet.currentLedge = null;
            pet.vx = hopDir * 145;
            pet.vy = -275;
            pet.ballRideCooldown = 18.0;
            pet.fallStartY = null;
            setFacing(hopDir);
            setPetState('jump', 1.1);
            triggerSquash(0.84, 1.2);
            spawnIcon(pet.x, pet.y - 16 * SCALE, 'question', 0, -30, 1.0);
            return;
          }
          // Opposite side is free and turnaround cooldown elapsed -> turn around smoothly!
          if (!reverseBlocked && pet.ballRideTurnCooldown <= 0) {
            pet.ballRideDir = reverseDir;
            pet.ballRideTurnCooldown = BALL_RIDE_TURN_COOLDOWN;
            pet.ballRideBlockedTime = 0;
            pet.ballRidePingPongCount += 1;
            pet.ballRideTurnTimer = 2.0 + Math.random() * 2.2;
            pet.ballRideBalanceVel += reverseDir * 2.0;
            setFacing(reverseDir);
          }
        }

        pet.ballRideTurnTimer -= dt;
        if (pet.ballRideTurnTimer <= 0) {
          pet.ballRideTurnTimer = 2.0 + Math.random() * 2.4;
          const nextReverse: 1 | -1 = (pet.ballRideDir * -1) as 1 | -1;
          if (
            !narrowSurface &&
            pet.ballRideTurnCooldown <= 0 &&
            !isDirectionBlocked(nextReverse) &&
            Math.random() < 0.45
          ) {
            pet.ballRideDir = nextReverse;
            pet.ballRideTurnCooldown = BALL_RIDE_TURN_COOLDOWN;
            pet.ballRideBalanceVel += pet.ballRideDir * 2.2;
          }
          pet.ballRideSpeed = narrowSurface ? 32 : 58 + Math.random() * 54;
        }

        // Detect sudden external collisions (wall bounce or bumping another snowball!)
        const expectedVx = pet.ballRideDir * (narrowSurface ? 32 : pet.ballRideSpeed);
        if (Math.abs(b.vx - pet.vx) > 95) {
          pet.ballRideBalanceVel += (b.vx > pet.vx ? -1 : 1) * 4.5;
          if (pet.ballRideSlipWarn <= 0 && Math.random() < 0.55) {
            pet.ballRideSlipWarn = 0.52;
            spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -30, 0.75);
          }
        }

        setFacing(pet.ballRideDir);
        NewYearMode.driveSnowball(b.id, expectedVx, true);

        // Balance & random slip-fall mechanics!
        if (pet.ballRideSlipWarn > 0) {
          pet.ballRideSlipWarn -= dt;
          pet.ballRideBalance = Math.sin(pet.animTime * 22) * 0.92;
          if (pet.ballRideSlipWarn <= 0) {
            // ~65% chance she actually falls off after losing balance, ~35% dramatic save!
            if (Math.random() < 0.65) {
              const fallSide: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
              clearBallRide(true);
              NewYearMode.kickSnowball(b.id, -fallSide * (145 + Math.random() * 85), -24);
              pet.grounded = false;
              pet.currentLedge = null;
              pet.vx = fallSide * (135 + Math.random() * 65);
              pet.vy = -195 - Math.random() * 50;
              pet.tumbleLanding = true;
              pet.ballRideCooldown = 20.0;
              pet.fallStartY = pet.y;
              setPetState('fall', 2.6);
              triggerSquash(0.84, 1.2);
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', fallSide * 14, -36, 0.95);
              return;
            } else {
              pet.ballRideBalance = 0;
              pet.ballRideBalanceVel = 0;
              pet.ballRideWobbleTimer = 1.8 + Math.random() * 1.4;
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'sparkle', 0, -28, 1.0);
            }
          }
        } else {
          // Gentle continuous balance sway
          const swayTarget = Math.sin(pet.animTime * 4.2) * 0.24;
          const acc = (swayTarget - pet.ballRideBalance) * 28 - pet.ballRideBalanceVel * 4.6;
          pet.ballRideBalanceVel += acc * dt;
          pet.ballRideBalance = Math.max(-1, Math.min(1, pet.ballRideBalance + pet.ballRideBalanceVel * dt));

          pet.ballRideWobbleTimer -= dt;
          if (pet.ballRideWobbleTimer <= 0) {
            pet.ballRideWobbleTimer = 1.65 + Math.random() * 1.35;
            // Slightly higher chance to slip on smaller/faster snowballs!
            const sizeRisk = b.radius < 34 ? 0.44 : 0.34;
            const speedRisk = Math.abs(b.vx) > 90 ? 0.08 : 0;
            if (Math.random() < sizeRisk + speedRisk) {
              pet.ballRideSlipWarn = 0.55;
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'question', 0, -28, 0.75);
            }
          }

          pet.emoteTimer -= dt;
          if (pet.emoteTimer <= 0) {
            pet.emoteTimer = 1.35 + Math.random() * 0.8;
            spawnIcon(
              pet.x,
              pet.y - 16 * SCALE,
              Math.random() < 0.55 ? 'note' : 'sparkle',
              pet.ballRideDir * 8,
              -26,
              1.15
            );
          }
        }

        // Lock Nyamka smoothly onto the curved crown of the rolling snowball
        const arcOffset = pet.ballRideBalance * Math.min(11, b.radius * 0.26);
        const arcDrop = (arcOffset * arcOffset) / Math.max(16, 2 * b.radius);
        pet.x = b.x + arcOffset;
        pet.y = b.y - b.radius + 2 + arcDrop;
        pet.vx = b.vx;
        pet.vy = 0;

        // Graceful hop off once ride duration finishes (hard-cap even if slip-warn keeps re-triggering)
        if ((pet.stateTimer <= 0 && pet.ballRideSlipWarn <= 0) || pet.stateTimer <= -1.2) {
          const hopDir = pet.ballRideDir;
          clearBallRide(true);
          NewYearMode.kickSnowball(b.id, -hopDir * 55, 0);
          pet.grounded = false;
          pet.currentLedge = null;
          pet.vx = hopDir * 135;
          pet.vy = -260;
          pet.ballRideCooldown = 24.0;
          pet.fallStartY = null;
          setPetState('jump', 1.2);
          triggerSquash(0.84, 1.2);
          spawnIcon(pet.x, pet.y - 16 * SCALE, 'star', hopDir * 10, -32, 1.2);
        }
        return;
      }

      // Active squished-by-snowball state (`squished`)!
      if (pet.state === 'squished') {
        pet.vx = 0;
        let pinBall: WinterSnowballSnapshot | undefined;
        if (winterScene && !winterScene.paused) {
          pinBall =
            winterScene.snowballs.find(
              (b) =>
                !b.pushedOff &&
                b.radius >= 16 &&
                Math.abs(b.x - pet.x) < b.radius + 18 &&
                b.y + b.radius >= pet.y - 26 &&
                b.y - b.radius <= pet.y + 10
            ) || undefined;
        }

        if (pinBall) {
          pet.squishedByBallId = pinBall.id;
          pet.squishWasPinned = true;
          pet.squishPinTime += dt;
          pet.emoteTimer -= dt;
          if (pet.emoteTimer <= 0) {
            pet.emoteTimer = 1.05;
            spawnIcon(
              pet.x + (Math.random() - 0.5) * 24,
              pet.y - 10 * SCALE,
              Math.random() < 0.65 ? 'angry' : 'bang',
              (Math.random() - 0.5) * 18,
              -30,
              0.95
            );
          }

          // If ball is sitting still (not actively held down by cursor), Nyamka eventually wriggles free!
          if (!pinBall.dragging && pet.squishPinTime >= 3.8) {
            const popDir: 1 | -1 = pet.x >= pinBall.x ? 1 : -1;
            NewYearMode.kickSnowball(pinBall.id, -popDir * 125, -40);
            pet.squishedByBallId = null;
            pet.squishPinTime = 0;
            pet.squishWasPinned = false;
            pet.grounded = false;
            pet.currentLedge = null;
            pet.vx = popDir * 145;
            pet.vy = -215;
            pet.snowballCooldown = 1.6;
            pet.fallStartY = null;
            setFacing(popDir);
            setPetState('jump', 0.9);
            triggerSquash(0.78, 1.28);
            spawnIcon(pet.x, pet.y - 15 * SCALE, 'angry', popDir * 12, -34, 1.1);
            return;
          }
          return;
        }

        // Ball was lifted off or rolled past!
        pet.squishedByBallId = null;
        if (pet.squishWasPinned) {
          pet.squishWasPinned = false;
          pet.stateTimer = Math.min(pet.stateTimer, 0.22);
        }
        pet.stateTimer -= dt;
        if (pet.stateTimer <= 0) {
          pet.squishPinTime = 0;
          pet.snowballCooldown = 1.2;
          triggerSquash(0.76, 1.32);
          setPetState('dazed', 1.9);
        }
        return;
      }

      // If Nyamka stays outside the user's viewport for a while (~4.2s), hop toward where the user is!
      if (pet.layer === 'page') {
        const scrollY = window.scrollY || 0;
        const headerEl = document.querySelector<HTMLElement>('.os-header');
        const headerH = headerEl ? Math.max(64, headerEl.getBoundingClientRect().bottom + 8) : 64;
        const mobileNav = document.querySelector<HTMLElement>('.mobile-bottom-nav');
        let navTop = window.innerHeight - 14;
        if (mobileNav && window.getComputedStyle(mobileNav).display !== 'none') {
          navTop = Math.min(navTop, mobileNav.getBoundingClientRect().top - 12);
        }
        const viewTop = scrollY + headerH;
        const viewBottom = scrollY + navTop;
        const isOffscreen = pet.y < viewTop || pet.y > viewBottom;

        if (!isOffscreen) {
          pet.offscreenTimer = 0;
        } else if (treats.length === 0) {
          pet.offscreenTimer += dt;
          if (
            pet.offscreenTimer >= 4.2 &&
            pet.grounded &&
            pet.state !== 'splat' &&
            pet.state !== 'dazed' &&
            pet.state !== 'jump_prep'
          ) {
            pet.offscreenTimer = 3.65; // brief ~0.55s pause between hops if multi-step
            const viewCenterY = (viewTop + viewBottom) * 0.5;
            const visibleCards = ledges.filter(
              (l) => !l.isFloor && l.y >= viewTop + 16 && l.y <= viewBottom - 16
            );
            const fallbackVisible = ledges.filter(
              (l) => l.y >= viewTop + 16 && l.y <= viewBottom - 16
            );
            const pool = visibleCards.length > 0 ? visibleCards : fallbackVisible;
            let destLedge: Ledge | undefined;
            if (pool.length > 0) {
              destLedge = pool.reduce((best, l) =>
                Math.abs(l.y - viewCenterY) < Math.abs(best.y - viewCenterY) ? l : best
              );
            } else if (ledges.length > 0) {
              // No ledge directly inside viewport -> pick the ledge closest to viewCenterY
              destLedge = ledges.reduce((best, l) =>
                Math.abs(l.y - viewCenterY) < Math.abs(best.y - viewCenterY) ? l : best
              );
            }
            if (destLedge) {
              const destX = Math.max(
                destLedge.left + 16,
                Math.min(
                  destLedge.right - 16,
                  destLedge.left + (destLedge.right - destLedge.left) * (0.3 + Math.random() * 0.4)
                )
              );
              jumpTowardLedge(destX, destLedge, true);
              return;
            }
          }
        }
      }

      // Snowball interactions when Nyamka is grounded:
      // 1) Heavy / dragged / falling / giant steamrolling snowball -> SQUISHES Nyamka flat!
      // 2) Medium rideable rolling snowball -> acrobatic hop ON TOP to ride, or leap over!
      // 3) Small fast snowball -> playful hop over OR cute snow-bonk shake!
      if (pet.grounded && winterScene && !winterScene.paused) {
        const canReact = pet.state !== 'splat' && pet.state !== 'dazed';
        for (const b of winterScene.snowballs) {
          if (b.pushedOff) continue;
          const dx = b.x - pet.x;
          const absDx = Math.abs(dx);
          const speed = Math.hypot(b.vx, b.vy);

          // A) User drags a snowball directly down onto Nyamka -> instant squishy pancake!
          if (
            b.dragging &&
            b.radius >= 16 &&
            absDx < b.radius + 14 &&
            b.y + b.radius >= pet.y - 24 &&
            b.y - b.radius <= pet.y + 6
          ) {
            enterSquished(b, true);
            return;
          }

          if (b.dragging) continue;

          // B) Snowball falling from above onto Nyamka -> SQUISH!
          if (
            b.radius >= 16 &&
            b.vy > 75 &&
            absDx < b.radius + 16 &&
            b.y + b.radius >= pet.y - 34 &&
            b.y < pet.y - 2
          ) {
            NewYearMode.kickSnowball(b.id, 0, -b.vy * 0.62);
            enterSquished(b, true);
            return;
          }

          // C) Giant fast-rolling snowball steamrolls Nyamka flat!
          const sameRow = Math.abs(b.y + b.radius - pet.y) < 30;
          if (
            sameRow &&
            b.radius >= 30 &&
            Math.abs(b.vx) > 155 &&
            absDx < b.radius + 12 &&
            (b.vx > 0 ? b.x <= pet.x + b.radius * 0.45 : b.x >= pet.x - b.radius * 0.45)
          ) {
            NewYearMode.kickSnowball(b.id, -b.vx * 0.22, 0);
            enterSquished(b, false);
            return;
          }

          // D) Incoming rolling snowball: ride it, hop over it, or get snow-bonked!
          if (canReact && pet.snowballCooldown <= 0 && sameRow && speed > 82 && absDx < b.radius + 44) {
            const approaching = (b.vx > 0 && b.x < pet.x) || (b.vx < 0 && b.x > pet.x);
            if (!approaching && absDx > b.radius + 14) continue;

            if (b.rideable && Math.abs(b.vx) <= 175 && pet.ballRideCooldown <= 0 && Math.random() < 0.18) {
              pet.snowballCooldown = 1.6;
              jumpOntoSnowball(b, true);
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'sparkle', 0, -30, 0.85);
              return;
            }

            if (!b.rideable && absDx < b.radius + 18 && Math.random() < 0.35) {
              // Cute light snow-bonk: snowball bounces away, Nyamka shakes snow off her fur!
              const away: 1 | -1 = b.x >= pet.x ? 1 : -1;
              NewYearMode.kickSnowball(b.id, away * (Math.abs(b.vx) * 1.4 + 90), -85);
              pet.snowballCooldown = 2.0;
              setFacing(away);
              setPetState('shake_snow', 0.85);
              pet.emoteTimer = 0.1;
              triggerSquash(1.16, 0.86);
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'question', 0, -28, 0.95);
              NewYearMode.spawnSnowBurst(pet.x, pet.y - 18, 7, 110);
              return;
            }

            // Classic playful hop over the snowball!
            pet.snowballCooldown = 2.0;
            pet.grounded = false;
            pet.currentLedge = null;
            pet.vy = -295;
            pet.vx = (pet.x >= b.x ? 1 : -1) * 45;
            setFacing(b.x >= pet.x ? 1 : -1);
            setPetState('jump', 1.0);
            triggerSquash(0.84, 1.18);
            spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -30, 0.85);
            return;
          }
        }

        // Also allow pressing a snowman onto Nyamka to squish her!
        for (const sm of winterScene.snowmen) {
          if (sm.pushedOff || !sm.dragging) continue;
          if (
            Math.abs(sm.x - pet.x) < sm.maxR + 14 &&
            sm.y >= pet.y - 18 &&
            sm.topY <= pet.y + 6 &&
            pet.state !== 'splat'
          ) {
            pet.pendingJump = null;
            pet.vx = 0;
            pet.vy = 0;
            setPetState('splat', 1.1);
            triggerSquash(1.44, 0.44);
            spawnIcon(pet.x, pet.y - 11 * SCALE, 'bang', 0, -34, 0.95);
            NewYearMode.spawnSnowBurst(pet.x, pet.y - 6, 8, 130);
            return;
          }
        }
      }

      // Smart Snowplow reaction (turn early -> startled dodge -> scold after passing!)
      if (!pet.dragging && pet.state !== 'splat') {
        const plowStage = document.querySelector<HTMLElement>('.ny-plow-stage');
        const plowActive = Boolean(plowStage && !plowStage.classList.contains('is-hidden'));
        if (plowActive && plowStage) {
          const plowWrap = plowStage.querySelector<HTMLElement>('.ny-plow-wrap');
          const plowInner = plowStage.querySelector<HTMLElement>('.ny-plow-inner');
          if (plowWrap) {
            const sr = plowStage.getBoundingClientRect();
            const pr = plowWrap.getBoundingClientRect();
            if (pr.width > 10 && pr.height > 10) {
              const sx = window.scrollX || 0;
              const sy = window.scrollY || 0;
              const plowY = sr.top + sy + 76;
              const plowCx = pr.left + sx + pr.width * 0.5;
              const innerTf = plowInner?.style.transform || '';
              const plowDir: 1 | -1 = innerTf.includes('-1') ? -1 : 1;
              const sameRow = Math.abs(plowY - pet.y) < 36;
              const approachingRow = Math.abs(plowY - pet.y) < 210;
              const headingTowardPet =
                (plowDir === 1 && plowCx < pet.x + 28) ||
                (plowDir === -1 && plowCx > pet.x - 28);

              if (
                pet.grounded &&
                approachingRow &&
                headingTowardPet &&
                (!pet.plowEncounter || !pet.plowEncounter.dodged) &&
                pet.state !== 'scold'
              ) {
                setFacing(plowCx >= pet.x ? 1 : -1);
              }

              if (
                pet.grounded &&
                sameRow &&
                headingTowardPet &&
                Math.abs(plowCx - pet.x) < 135 &&
                (!pet.plowEncounter || !pet.plowEncounter.dodged)
              ) {
                pet.plowEncounter = {
                  dir: plowDir,
                  dodged: true,
                  scolded: false,
                };
                pet.pendingJump = null;
                pet.grounded = false;
                pet.currentLedge = null;
                pet.vy = -330;
                const awayDir = pet.x >= plowCx ? 1 : -1;
                pet.vx = awayDir * 72;
                setFacing(plowCx >= pet.x ? 1 : -1);
                setPetState('jump', 1.1);
                triggerSquash(0.82, 1.22);
                spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -34, 0.9);
              }

              if (pet.plowEncounter && pet.plowEncounter.dodged && !pet.plowEncounter.scolded) {
                const hasPassed =
                  !sameRow ||
                  (pet.plowEncounter.dir === 1 && plowCx > pet.x + 56) ||
                  (pet.plowEncounter.dir === -1 && plowCx < pet.x - 56);
                if (hasPassed && pet.grounded) {
                  pet.plowEncounter.scolded = true;
                  setFacing(plowCx >= pet.x ? 1 : -1);
                  setPetState('scold', 2.3);
                  pet.emoteTimer = 0.05;
                  triggerSquash(1.08, 0.92);
                }
              }
            }
          }
        } else if (pet.plowEncounter) {
          if (pet.plowEncounter.dodged && !pet.plowEncounter.scolded && pet.grounded) {
            pet.plowEncounter.scolded = true;
            setPetState('scold', 2.2);
            pet.emoteTimer = 0.05;
            triggerSquash(1.08, 0.92);
          } else if (pet.state !== 'scold') {
            pet.plowEncounter = null;
          }
        }
      }

      // React to dropped treats
      if (
        treats.length > 0 &&
        pet.grounded &&
        !pet.crawling &&
        pet.state !== 'bh_flee' &&
        pet.state !== 'chase' &&
        pet.state !== 'eat' &&
        pet.state !== 'splat' &&
        pet.state !== 'dazed' &&
        pet.state !== 'petted'
      ) {
        const tr = treats[0];
        pet.pendingJump = null;
        pet.pendingCraftSnowball = null;
        pet.targetTreat = tr;
        spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -34, 0.85);
        if (pet.layer === 'header' || pet.currentLedge?.isHeader) {
          const trLedge = ledges.find((l) => l.id === tr.ledgeId && !l.isHeader);
          pet.layer = 'page';
          pet.jumpingFromHeader = true;
          launchJumpImmediate(tr.x, trLedge ? trLedge.y : tr.y, trLedge ? trLedge.id : null);
          return;
        }
        setPetState('chase', 10.0);
      }

      pet.stateTimer -= dt;
      const smoothAccel = 1 - Math.exp(-11 * dt);

      if (pet.state === 'jump_prep') {
        pet.vx = 0;
        if (pet.stateTimer <= 0 && pet.pendingJump) {
          const pj = pet.pendingJump;
          pet.pendingJump = null;
          if (pet.pendingBallMountId !== null && winterScene) {
            const liveB = winterScene.snowballs.find(
              (x) => x.id === pet.pendingBallMountId && x.rideable && !x.dragging && !x.pushedOff
            );
            pet.pendingBallMountId = null;
            if (liveB) {
              pet.targetBallId = liveB.id;
              launchJumpImmediate(liveB.x, liveB.y - liveB.radius + 2, null);
              return;
            }
          }
          launchJumpImmediate(pj.x, pj.y, pj.ledgeId);
          return;
        }
      } else if (pet.state === 'walk') {
        const targetSpeed = pet.crawling ? 92 : 80;
        if (pet.targetX !== null) {
          const diff = pet.targetX - pet.x;
          if (Math.abs(diff) < 8) {
            pet.vx = 0;
            pet.targetX = null;
            if (pet.pendingBallMountId !== null && winterScene) {
              const liveB = winterScene.snowballs.find(
                (x) => x.id === pet.pendingBallMountId && x.rideable && x.onSurface && !x.dragging && !x.pushedOff
              );
              pet.pendingBallMountId = null;
              if (liveB && Math.abs(liveB.x - pet.x) < 190) {
                jumpOntoSnowball(liveB, false);
                return;
              }
            }
            if (pet.pendingSnowballKickId !== null && winterScene) {
              const kickB = winterScene.snowballs.find(
                (x) => x.id === pet.pendingSnowballKickId && !x.dragging && !x.pushedOff
              );
              pet.pendingSnowballKickId = null;
              if (kickB && Math.abs(kickB.x - pet.x) < 70) {
                const dir: 1 | -1 = kickB.x >= pet.x ? 1 : -1;
                setFacing(dir);
                NewYearMode.kickSnowball(kickB.id, dir * (225 + Math.random() * 145), -55);
                triggerSquash(1.16, 0.86);
                spawnIcon(pet.x, pet.y - 16 * SCALE, 'note', dir * 10, -28, 1.1);
                setPetState('idle', 1.4);
                return;
              }
            }
            if (pet.pendingWinterInteract && winterScene && !winterScene.paused) {
              const interactTarget = pet.pendingWinterInteract;
              pet.pendingWinterInteract = null;
              if (interactTarget.kind === 'snowman') {
                const sm = winterScene.snowmen.find(
                  (x) =>
                    x.id === interactTarget.id &&
                    !x.dragging &&
                    !x.pushedOff &&
                    Math.abs(x.x - pet.x) < 75 &&
                    Math.abs(x.y - pet.y) < 38
                );
                if (sm) {
                  const dir: 1 | -1 = sm.x >= pet.x ? 1 : -1;
                  setFacing(dir);
                  NewYearMode.nudgeSnowman(sm.id, dir, 'pat');
                  spawnIcon(
                    pet.x,
                    pet.y - 16 * SCALE,
                    sm.crushed > 0.35 ? 'question' : 'heart',
                    0,
                    sm.crushed > 0.35 ? -28 : -26,
                    sm.crushed > 0.35 ? 1.25 : 1.3
                  );
                  setPetState('wave', sm.crushed > 0.35 ? 2.0 : 2.4);
                  return;
                }
              } else {
                const tr = winterScene.trees.find(
                  (x) =>
                    x.id === interactTarget.id &&
                    !x.dragging &&
                    !x.pushedOff &&
                    Math.abs(x.x - pet.x) < 75 &&
                    Math.abs(x.y - pet.y) < 38
                );
                if (tr) {
                  const dir: 1 | -1 = tr.x >= pet.x ? 1 : -1;
                  setFacing(dir);
                  NewYearMode.shakeTree(tr.id, dir, 0.85);
                  setPetState('admire_winter', 3.6);
                  pet.emoteTimer = 0.3;
                  return;
                }
              }
            }
            pet.pendingWinterInteract = null;
            if (pet.pendingBuildSnowman) {
              const target = pet.pendingBuildSnowman;
              pet.pendingBuildSnowman = null;
              if (
                winterScene &&
                !winterScene.paused &&
                pet.currentLedge &&
                pet.currentLedge.id === target.ledgeId &&
                winterScene.hasSnowAtPoint(target.buildX, pet.y) &&
                isSnowmanSpotClear(winterScene, target.buildX, pet.y)
              ) {
                startBuildSnowman(target.buildX, target.facing);
                return;
              }
              handleSnowmanBuildFailure('spot_invalidated_on_walk', winterScene);
            }
            if (pet.pendingCraftSnowball) {
              pet.pendingCraftSnowball = null;
              if (
                winterScene &&
                !winterScene.paused &&
                countSnowballsForLimit(winterScene) < MAX_NYAMKA_SNOWBALLS &&
                winterScene.getSnowAmountAt(pet.x, pet.y) >= NYAMKA_MIN_SNOW_TO_CRAFT
              ) {
                startMakeSnowball();
                return;
              }
            }
            setPetState('idle', 1.8 + Math.random() * 1.6);
          } else {
            setFacing(diff > 0 ? 1 : -1);
            const desiredVx = pet.facing * Math.min(targetSpeed, Math.max(26, Math.abs(diff) * 2.4));
            pet.vx += (desiredVx - pet.vx) * smoothAccel;
          }
        } else {
          pet.vx += (pet.facing * targetSpeed - pet.vx) * smoothAccel;
        }

        if (pet.currentLedge) {
          const nearLeft = pet.x <= pet.currentLedge.left + 10 && pet.facing === -1;
          const nearRight = pet.x >= pet.currentLedge.right - 10 && pet.facing === 1;
          if (nearLeft || nearRight) {
            pet.vx = 0;
            pet.targetX = null;
            pet.pendingCraftSnowball = null;
            if (pet.pendingBuildSnowman) {
              handleSnowmanBuildFailure('edge_blocked', winterScene);
            }
            if (pet.crawling) {
              const cur = pet.currentLedge;
              const edgeDir: 1 | -1 = nearLeft ? -1 : 1;
              const safePageMinY = headerBottomDocY + 68;
              const safeHeaderMinY = scrollYNow + 62;
              const candidates = cur.isHeader
                ? ledges.filter(
                    (l) =>
                      l.id !== cur.id &&
                      (l.isHeader ? l.y >= safeHeaderMinY : l.isFloor || l.y >= safePageMinY)
                  )
                : ledges.filter(
                    (l) => !l.isHeader && l.id !== cur.id && (l.isFloor || l.y >= safePageMinY)
                  );
              let bestDest = candidates.find((l) => !l.isFloor && l.y > cur.y + 12) || null;
              let bestScore = Infinity;
              for (const l of candidates) {
                if (l.isFloor) continue;
                const clampedX = Math.max(l.left + 16, Math.min(l.right - 16, pet.x + edgeDir * 28));
                const sideBonus = (clampedX - pet.x) * edgeDir >= -10 ? 0 : 120;
                const score = Math.hypot(clampedX - pet.x, l.y - cur.y) + sideBonus;
                if (score < bestScore) {
                  bestScore = score;
                  bestDest = l;
                }
              }
              if (!bestDest) {
                bestDest = cur.isHeader
                  ? ledges.find((l) => l.id === 'header-floor') ||
                    ledges.find((l) => l.id === 'floor') ||
                    ledges[ledges.length - 1]
                  : ledges.find((l) => l.id === 'floor') || ledges[ledges.length - 1];
              }
              let destX = pet.x + edgeDir * 44;
              if (bestDest) {
                if (bestDest.isFloor) {
                  const outsideX = edgeDir === -1 ? cur.left - 34 : cur.right + 34;
                  destX =
                    outsideX >= 24 && outsideX <= vw - 24
                      ? outsideX
                      : Math.max(bestDest.left + 20, Math.min(bestDest.right - 20, pet.x + edgeDir * 48));
                } else {
                  const span = Math.max(6, bestDest.right - bestDest.left - 32);
                  destX = Math.max(
                    bestDest.left + 16,
                    Math.min(bestDest.right - 16, pet.x + edgeDir * Math.min(56, span * 0.45))
                  );
                }
              }
              const destY = bestDest ? bestDest.y : floorY;
              const ceilRef = cur.isHeader ? scrollYNow + 4 : headerBottomDocY;
              const lowVy = pet.y - 46 > ceilRef ? -95 : 15;
              const dropH = Math.max(18, destY - pet.y);
              const tFlight = Math.max(
                0.22,
                (-lowVy + Math.sqrt(lowVy * lowVy + 2 * 960 * dropH)) / 960
              );
              pet.vx = Math.max(-360, Math.min(360, (destX - pet.x) / tFlight));
              pet.vy = lowVy;
              setFacing(pet.vx >= 0 ? 1 : -1);
              pet.layer = bestDest?.isHeader ? 'header' : 'page';
              pet.jumpingFromHeader = Boolean(cur.isHeader && bestDest && !bestDest.isHeader);
              pet.targetLedgeId = bestDest ? bestDest.id : null;
              pet.grounded = false;
              pet.currentLedge = null;
              pet.crawling = false;
              pet.userThrown = false;
              pet.fallStartY = pet.y;
              setPetState('jump', 2.0);
              triggerSquash(1.1, 0.9);
            } else if (!pet.currentLedge.isFloor && Math.random() < 0.58) {
              setPetState('peek', 1.45);
              spawnIcon(pet.x + pet.facing * 12, pet.y - 15 * SCALE, 'question', 0, -20, 0.95);
            } else {
              setFacing((pet.facing * -1) as 1 | -1);
              setPetState('idle', 1.2);
            }
          }
        }
      } else if (pet.state === 'peek') {
        pet.vx = 0;
        if (pet.stateTimer <= 0) {
          if (Math.random() < 0.55 && pickLedgeJump(true)) {
            return;
          }
          setFacing((pet.facing * -1) as 1 | -1);
          setPetState('walk', 2.2);
        }
      } else if (pet.state === 'chase') {
        const tr = treats.find((t) => t === pet.targetTreat) || treats[0];
        if (!tr || pet.stateTimer <= 0) {
          if (tr) {
            const ti = treats.indexOf(tr);
            if (ti >= 0) treats.splice(ti, 1);
          }
          pet.targetTreat = null;
          setPetState('idle', 1.6);
        } else {
          pet.targetTreat = tr;
          const dx = tr.x - pet.x;
          const dy = tr.y - pet.y;
          setFacing(dx >= 0 ? 1 : -1);

          const markUnreachableOrDrop = () => {
            tr.unreachableTries = (tr.unreachableTries || 0) + 1;
            if (tr.unreachableTries >= 2) {
              const ti = treats.indexOf(tr);
              if (ti >= 0) treats.splice(ti, 1);
              pet.targetTreat = null;
              setPetState('idle', 1.6);
            }
          };

          if (tr.grounded && Math.abs(dx) < 26 && Math.abs(dy) < 14) {
            pet.vx = 0;
            setPetState('eat', 2.4);
            pet.emoteTimer = 0.25;
          } else if (pet.grounded && tr.grounded && Math.abs(dy) > 20) {
            const trLedge = ledges.find((l) => l.id === tr.ledgeId) || ledges[ledges.length - 1];
            if (!jumpTowardLedge(tr.x, trLedge, true)) {
              markUnreachableOrDrop();
            }
          } else if (pet.grounded) {
            pet.vx += (pet.facing * 138 - pet.vx) * smoothAccel;
            if (
              pet.currentLedge &&
              ((pet.x <= pet.currentLedge.left + 8 && dx < -12) ||
                (pet.x >= pet.currentLedge.right - 8 && dx > 12))
            ) {
              const trLedge = ledges.find((l) => l.id === tr.ledgeId) || ledges[ledges.length - 1];
              if (!jumpTowardLedge(tr.x, trLedge, true)) {
                markUnreachableOrDrop();
              }
            }
          }
        }
      } else if (pet.state === 'eat') {
        pet.vx = 0;
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 0.45;
          const tr = pet.targetTreat;
          if (tr) {
            const crumbCol =
              tr.type === 'strawberry'
                ? PAL.strawberry
                : tr.type === 'oreo'
                  ? PAL.cookie
                  : PAL.glaze;
            for (let i = 0; i < 3; i++) spawnCrumb(tr.x, tr.y - 6, crumbCol);
            triggerSquash(1.07, 0.93);
            tr.bites -= 1;
            if (tr.bites <= 0) {
              pet.lastEatenType = tr.type;
              pet.treatsCombo += 1;
              const idx = treats.indexOf(tr);
              if (idx >= 0) treats.splice(idx, 1);
              pet.targetTreat = null;
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'heart', 0, -34, 1.4);
              spawnIcon(pet.x + 12, pet.y - 18 * SCALE, 'note', 8, -28, 1.3);
              if (pet.lastEatenType === 'oreo' || pet.treatsCombo % 3 === 0) {
                setPetState('dance', 2.2);
                pet.emoteTimer = 0.3;
              } else {
                setPetState('sit', 2.2);
              }
            }
          } else {
            setPetState('idle', 1.8);
          }
        }
      } else if (pet.state === 'hum') {
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 1.15 + Math.random() * 0.7;
          spawnIcon(pet.x + (Math.random() - 0.5) * 14, pet.y - 16 * SCALE, 'note', 6, -24, 1.5);
        }
      } else if (pet.state === 'groom') {
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 1.25;
          spawnIcon(
            pet.x + pet.facing * 10,
            pet.y - 15 * SCALE,
            'sparkle',
            pet.facing * 6,
            -20,
            1.1
          );
        }
      } else if (pet.state === 'dance') {
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 0.55;
          setFacing((pet.facing * -1) as 1 | -1);
          spawnIcon(
            pet.x + (Math.random() - 0.5) * 18,
            pet.y - 16 * SCALE,
            Math.random() < 0.5 ? 'note' : 'heart',
            (Math.random() - 0.5) * 16,
            -30,
            1.2
          );
        }
      } else if (pet.state === 'admire_winter') {
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 1.2;
          spawnIcon(
            pet.x + (Math.random() - 0.5) * 14,
            pet.y - 16 * SCALE,
            Math.random() < 0.6 ? 'sparkle' : 'note',
            0,
            -24,
            1.3
          );
        }
      } else if (pet.state === 'firefly') {
        // Near the end of watching the firefly/snowflake, do a cute little boop hop!
        if (pet.stateTimer < 0.22 && pet.grounded) {
          pet.fireflyPos.active = false;
          spawnIcon(pet.fireflyPos.x, pet.fireflyPos.y, 'sparkle', 0, -22, 1.0);
          pet.vy = -195;
          pet.vx = pet.facing * 24;
          pet.grounded = false;
          pet.currentLedge = null;
          setPetState('jump', 0.8);
          triggerSquash(0.86, 1.16);
          return;
        }
      } else if (pet.state === 'sleep') {
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 1.5;
          const isDream = Math.random() < 0.22;
          spawnIcon(
            pet.x + pet.facing * 12,
            pet.y - 12 * SCALE,
            isDream ? 'dream_berry' : 'zzz',
            pet.facing * 8,
            -18,
            isDream ? 2.1 : 1.7
          );
        }
      } else if (pet.state === 'scold') {
        pet.vx = 0;
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 0.55;
          spawnIcon(
            pet.x + pet.facing * 8,
            pet.y - 16 * SCALE,
            Math.random() < 0.65 ? 'angry' : 'bang',
            pet.facing * 12,
            -28,
            0.95
          );
          triggerSquash(1.06, 0.94);
        }
      } else if (pet.state === 'make_snowball') {
        pet.vx = 0;
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0 && !pet.snowballCrafted) {
          pet.emoteTimer = 0.24;
          spawnFootPuffs(pet.x + pet.facing * 16, pet.y, 2);
          triggerSquash(1.08, 0.92);
        }
        if (!pet.snowballCrafted && pet.stateTimer <= 0.32) {
          pet.snowballCrafted = true;
          const canCraftNow =
            winterScene &&
            !winterScene.paused &&
            countSnowballsForLimit(winterScene) < MAX_NYAMKA_SNOWBALLS;
          if (canCraftNow) {
            let launchDir: 1 | -1 = pet.facing;
            const curL = pet.currentLedge;
            if (curL && !curL.isFloor) {
              const roomRight = curL.right - pet.x;
              const roomLeft = pet.x - curL.left;
              if (launchDir === 1 && roomRight < 44 && roomLeft > roomRight) {
                launchDir = -1;
                setFacing(-1);
              } else if (launchDir === -1 && roomLeft < 44 && roomRight > roomLeft) {
                launchDir = 1;
                setFacing(1);
              }
            }
            const rawSpawnX = pet.x + launchDir * 20;
            const spawnX = curL
              ? Math.max(curL.left + 14, Math.min(curL.right - 14, rawSpawnX))
              : rawSpawnX;
            // Roll gently along the platform so upper-ledge snowballs stay seated on their card
            const rollSpeed =
              curL && !curL.isFloor
                ? 56 + Math.random() * 48
                : 95 + Math.random() * 75;
            const createdId = NewYearMode.spawnMiniSnowball(
              spawnX,
              pet.y,
              launchDir * rollSpeed,
              0,
              9.0 + Math.random() * 2.2,
              true
            );
            if (createdId !== null) {
              triggerSquash(0.86, 1.18);
              spawnIcon(pet.x, pet.y - 16 * SCALE, 'sparkle', launchDir * 10, -30, 1.15);
            }
          }
        }
      } else if (pet.state === 'build_snowman') {
        pet.vx = 0;
        pet.emoteTimer -= dt;
        const buildX = pet.snowmanBuildX || pet.x + pet.facing * NYAMKA_SNOWMAN_STAND_OFFSET;
        if (pet.emoteTimer <= 0 && !pet.snowmanCrafted) {
          pet.emoteTimer = 0.25;
          spawnFootPuffs(buildX, pet.y - (pet.stateTimer < 1.25 ? 14 : 2), 3);
          triggerSquash(1.1, 0.9);
        }
        if (!pet.snowmanMidSparkled && pet.stateTimer <= 1.25) {
          pet.snowmanMidSparkled = true;
          spawnIcon(buildX, pet.y - 14 * SCALE, 'note', pet.facing * 6, -24, 0.95);
          NewYearMode.spawnSnowBurst(buildX, pet.y - 10, 5, 85);
        }
        if (!pet.snowmanCrafted && pet.stateTimer <= 0.35) {
          pet.snowmanCrafted = true;
          const canSpawnNow =
            winterScene &&
            !winterScene.paused &&
            isSnowmanSpotClear(winterScene, buildX, pet.y);
          const smId = canSpawnNow ? NewYearMode.spawnPetSnowman(buildX, pet.y) : null;
          if (smId !== null) {
            pet.snowmanSeriesBuilt += 1;
            pet.snowmanSeriesReserved = false;
            pet.snowmanSeriesAttempts = 0;
            pet.buildSnowmanCooldown = NYAMKA_SNOWMAN_BETWEEN_COOLDOWN;
            triggerSquash(0.84, 1.2);
            spawnIcon(pet.x, pet.y - 16 * SCALE, 'heart', pet.facing * 8, -32, 1.3);
            spawnIcon(buildX, pet.y - 20 * SCALE, 'sparkle', 0, -28, 1.2);
            const updatedScene = NewYearMode.getWinterSceneSnapshot();
            logSnowmanSeries('BUILT', updatedScene, `snowmanId=${smId}`);
            if (pet.snowmanSeriesActive && pet.snowmanSeriesBuilt >= pet.snowmanSeriesQuota) {
              finishSnowmanSeries('quota_reached', updatedScene);
            }
          } else {
            handleSnowmanBuildFailure(
              canSpawnNow ? 'spawn_rejected' : 'spot_crowded_or_paused',
              winterScene
            );
          }
        }
      } else if (pet.state === 'shake_snow') {
        pet.vx = 0;
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 0.14;
          spawnFootPuffs(pet.x, pet.y - 20, 3);
        }
      } else if (pet.state === 'campfire') {
        pet.emoteTimer -= dt;
        if (pet.emoteTimer <= 0) {
          pet.emoteTimer = 0.7 + Math.random() * 0.5;
          const fireX = pet.x + pet.facing * 10 * SCALE;
          spawnCrumb(fireX, pet.y - 6, Math.random() < 0.5 ? PAL.fire2 : PAL.fire1);
        }
        // Funny bonus: if Nyamka lights a campfire right next to a snowman, the snowman nervously sweats!
        pet.campfireSweatTimer -= dt;
        if (pet.campfireSweatTimer <= 0 && winterScene && !winterScene.paused) {
          pet.campfireSweatTimer = 1.1;
          for (const sm of winterScene.snowmen) {
            if (!sm.dragging && !sm.pushedOff && sm.crushed < 0.3 && Math.abs(sm.y - pet.y) < 34 && Math.abs(sm.x - pet.x) < 105) {
              NewYearMode.nudgeSnowman(sm.id, sm.x >= pet.x ? 1 : -1, 'sweat');
            }
          }
        }
      }

      // Physics integration
      const prevY = pet.y;
      if (pet.grounded && STATIONARY_STATES.has(pet.state)) {
        pet.vx = 0;
      }
      if (!pet.grounded) {
        pet.vy += 960 * dt;
        if (pet.vy > 0 && pet.fallStartY === null) {
          pet.fallStartY = pet.y;
        }
        if (pet.vy > pet.fallPeakVy) pet.fallPeakVy = pet.vy;
      }
      pet.x += pet.vx * dt;
      pet.y += pet.vy * dt;

      // Solid ceiling collision against the bottom border of .os-header only when page is at the very top
      if (!pet.grounded && pet.jumpingFromHeader && pet.y > headerBottomDocY + 28) {
        pet.jumpingFromHeader = false;
      }
      if (
        !mobileView &&
        isAtPageTop &&
        !pet.grounded &&
        pet.layer === 'page' &&
        !pet.jumpingFromHeader &&
        pet.vy < 0
      ) {
        if (prevY - 46 >= headerBottomDocY && pet.y - 46 < headerBottomDocY) {
          pet.y = headerBottomDocY + 46;
          pet.vy = Math.max(20, -pet.vy * 0.25);
          triggerSquash(1.16, 0.84);
        }
      }

      if (pet.grounded && pet.currentLedge && !pet.currentLedge.isFloor) {
        pet.hostRelX = Math.max(
          0,
          Math.min(pet.currentLedge.right - pet.currentLedge.left, pet.x - pet.currentLedge.left)
        );
      }

      // Wall bounds
      const halfW = 9 * SCALE;
      if (pet.x < halfW + 6) {
        pet.x = halfW + 6;
        pet.vx = Math.abs(pet.vx) * 0.55;
        pet.facing = 1;
        if (!pet.grounded) triggerSquash(0.84, 1.15);
      } else if (pet.x > vw - halfW - 6) {
        pet.x = vw - halfW - 6;
        pet.vx = -Math.abs(pet.vx) * 0.55;
        pet.facing = -1;
        if (!pet.grounded) triggerSquash(0.84, 1.15);
      }

      // Airborne landing detection
      if (!pet.grounded) {
        if (pet.vy > 0 && pet.state === 'jump') {
          pet.state = 'fall';
        }
        if (pet.vy >= 0) {
          // 1) Check landing squarely on top of a rideable snowball!
          if (winterScene && !winterScene.paused) {
            for (const b of winterScene.snowballs) {
              if (!b.rideable || !b.onSurface || b.dragging || b.pushedOff) continue;
              const aimed = pet.targetBallId === b.id;
              if (!aimed && pet.ballRideCooldown > 0) continue;
              const crownY = b.y - b.radius + 2;
              const xTolerance = aimed ? b.radius + 14 : b.radius * 0.85 + 8;
              if (
                Math.abs(pet.x - b.x) <= xTolerance &&
                prevY <= crownY + 14 &&
                pet.y >= crownY - 4
              ) {
                const fallDist = pet.fallStartY !== null ? crownY - pet.fallStartY : 0;
                const peakFall = Math.max(pet.vy, pet.fallPeakVy);
                if (!aimed && fallDist >= 235 && peakFall >= 520) {
                  // Fell from way too high -> comical bounce off the snowball!
                  const bounceDir: 1 | -1 = pet.x >= b.x ? 1 : -1;
                  NewYearMode.kickSnowball(b.id, -bounceDir * 155, -25);
                  pet.vx = bounceDir * 145;
                  pet.vy = -210;
                  pet.tumbleLanding = true;
                  pet.fallStartY = pet.y;
                  pet.targetBallId = null;
                  triggerSquash(1.22, 0.78);
                  spawnIcon(pet.x, pet.y - 16 * SCALE, 'bang', 0, -32, 0.9);
                } else {
                  mountSnowball(b);
                }
                return;
              }
            }
          }

          const layerLedges = ledges.filter((l) =>
            pet.layer === 'header' ? Boolean(l.isHeader) : !l.isHeader
          );
          for (const l of layerLedges) {
            const live = getLiveLedgeBounds(l.el, l.isFloor, Boolean(l.isHeader));
            if (!live) continue;
            l.left = live.left;
            l.right = live.right;
            l.y = live.y;
            if (pet.targetLedgeId && l.id !== pet.targetLedgeId && !l.isFloor && pet.y < live.y + 8) {
              const targetL = ledges.find((x) => x.id === pet.targetLedgeId);
              if (targetL && targetL.y > live.y + 10) continue;
            }
            const landLeft = live.visLeft ?? live.left;
            const landRight = live.visRight ?? live.right;
            if (pet.x >= landLeft && pet.x <= landRight && prevY <= live.y + 6 && pet.y >= live.y) {
              const impactVy = pet.vy;
              const peakFall = Math.max(impactVy, pet.fallPeakVy);
              const fallDist = pet.fallStartY !== null ? pet.y - pet.fallStartY : 0;
              const wasTumble = pet.tumbleLanding;
              pet.y = live.y;
              pet.grounded = true;
              pet.currentLedge = l;
              pet.hostRelX = Math.max(0, Math.min(live.right - live.left, pet.x - live.left));
              pet.targetLedgeId = null;
              pet.targetBallId = null;
              pet.tumbleLanding = false;
              pet.userThrown = false;
              pet.jumpingFromHeader = false;
              pet.fallPeakVy = 0;
              pet.fallStartY = null;
              pet.vy = 0;
              pet.vx = 0;

              if (pet.state === 'bh_flee' || (pet.state === 'glitch' && pet.stateTimer > 0)) {
                // Keep sprinting in panic right after a hop, or finish glitch emote!
                if (impactVy > 220) spawnFootPuffs(pet.x, pet.y, 3);
                triggerSquash(1.14, 0.86);
              } else if ((wasTumble || (fallDist >= FALL_BREAK_HEIGHT && peakFall >= 520)) && !pet.climbGoal) {
                triggerSquash(1.34, 0.58);
                for (let i = 0; i < 4; i++) spawnCrumb(pet.x, pet.y - 2, PAL.glaze);
                if (wasTumble) spawnFootPuffs(pet.x, pet.y, 6);
                setPetState('splat', wasTumble ? 0.72 : 0.85 + Math.random() * 0.2);
              } else {
                if (impactVy > 220) spawnFootPuffs(pet.x, pet.y, 3);
                triggerSquash(1.16, 0.85);
                if (pet.layer === 'header') {
        const rh = Math.random();
        if (rh < 0.44 && pickLedgeJump(true)) {
          return;
        }
        if (rh < 0.74 && pet.currentLedge) {
          const margin = Math.min(16, (pet.currentLedge.right - pet.currentLedge.left) * 0.25);
          const span = Math.max(6, pet.currentLedge.right - pet.currentLedge.left - margin * 2);
          pet.targetX = pet.currentLedge.left + margin + Math.random() * span;
          setFacing(pet.targetX >= pet.x ? 1 : -1);
          setPetState('walk', 2.0 + Math.random() * 2.0);
          return;
        }
        if (rh < 0.88) {
          setPetState('sit', 2.4 + Math.random() * 1.8);
        } else {
          setPetState('hum', 3.4 + Math.random() * 2.0);
          pet.emoteTimer = 0.35;
        }
        return;
      }

      if (treats.length > 0) {
                  setPetState('chase', 8.0);
                } else if (pet.climbGoal) {
                  const goalLedge = ledges.find((x) => x.id === pet.climbGoal?.ledgeId);
                  if (goalLedge && pet.currentLedge && pet.currentLedge.id !== goalLedge.id) {
                    const gx = pet.climbGoal.x;
                    pet.climbGoal = null;
                    clearClimbStepTimer();
                    climbStepTimer = window.setTimeout(() => {
                      climbStepTimer = 0;
                      if (
                        pet.grounded &&
                        !pet.dragging &&
                        pet.state === 'idle' &&
                        (!goalLedge.el || goalLedge.el.isConnected)
                      ) {
                        jumpTowardLedge(gx, goalLedge);
                      }
                    }, 220);
                    setPetState('idle', 0.4);
                  } else {
                    pet.climbGoal = null;
                    if (
                      pet.pendingBuildSnowman &&
                      pet.currentLedge &&
                      pet.pendingBuildSnowman.ledgeId === pet.currentLedge.id
                    ) {
                      const target = pet.pendingBuildSnowman;
                      const targetStandX = Math.max(
                        pet.currentLedge.left + 14,
                        Math.min(pet.currentLedge.right - 14, target.standX)
                      );
                      if (Math.abs(targetStandX - pet.x) <= 36) {
                        pet.pendingBuildSnowman = null;
                        if (
                          winterScene &&
                          !winterScene.paused &&
                          winterScene.hasSnowAtPoint(target.buildX, pet.y) &&
                          isSnowmanSpotClear(winterScene, target.buildX, pet.y)
                        ) {
                          startBuildSnowman(target.buildX, target.facing);
                        } else {
                          handleSnowmanBuildFailure('spot_invalidated_on_climb', winterScene);
                          setPetState('idle', 1.4);
                        }
                      } else {
                        pet.targetX = targetStandX;
                        setFacing(targetStandX >= pet.x ? 1 : -1);
                        setPetState('walk', 3.0);
                      }
                    } else if (
                      pet.pendingCraftSnowball &&
                      pet.currentLedge &&
                      pet.pendingCraftSnowball.ledgeId === pet.currentLedge.id
                    ) {
                      const targetCraftX = Math.max(
                        pet.currentLedge.left + 16,
                        Math.min(pet.currentLedge.right - 16, pet.pendingCraftSnowball.x)
                      );
                      if (Math.abs(targetCraftX - pet.x) <= 36) {
                        pet.pendingCraftSnowball = null;
                        if (
                          winterScene &&
                          !winterScene.paused &&
                          countSnowballsForLimit(winterScene) < MAX_NYAMKA_SNOWBALLS &&
                          winterScene.getSnowAmountAt(pet.x, pet.y) >= NYAMKA_MIN_SNOW_TO_CRAFT
                        ) {
                          startMakeSnowball();
                        } else {
                          setPetState('idle', 1.6 + Math.random() * 1.4);
                        }
                      } else {
                        pet.targetX = targetCraftX;
                        setFacing(targetCraftX >= pet.x ? 1 : -1);
                        setPetState('walk', 2.6);
                      }
                    } else {
                      pet.pendingCraftSnowball = null;
                      setPetState('idle', 1.6 + Math.random() * 1.4);
                    }
                  }
                } else if (pet.pendingBuildSnowman) {
                  const target = pet.pendingBuildSnowman;
                  if (pet.currentLedge && target.ledgeId === pet.currentLedge.id) {
                    const targetStandX = Math.max(
                      pet.currentLedge.left + 14,
                      Math.min(pet.currentLedge.right - 14, target.standX)
                    );
                    if (Math.abs(targetStandX - pet.x) <= 36) {
                      pet.pendingBuildSnowman = null;
                      if (
                        winterScene &&
                        !winterScene.paused &&
                        winterScene.hasSnowAtPoint(target.buildX, pet.y) &&
                        isSnowmanSpotClear(winterScene, target.buildX, pet.y)
                      ) {
                        startBuildSnowman(target.buildX, target.facing);
                      } else {
                        handleSnowmanBuildFailure('spot_invalidated_on_land', winterScene);
                        setPetState('idle', 1.4);
                      }
                    } else {
                      pet.targetX = targetStandX;
                      setFacing(targetStandX >= pet.x ? 1 : -1);
                      setPetState('walk', 3.0);
                    }
                  } else {
                    handleSnowmanBuildFailure('missed_target_ledge', winterScene);
                    setPetState('idle', 1.4);
                  }
                } else if (pet.pendingCraftSnowball) {
                  if (pet.currentLedge && pet.pendingCraftSnowball.ledgeId === pet.currentLedge.id) {
                    const targetCraftX = Math.max(
                      pet.currentLedge.left + 16,
                      Math.min(pet.currentLedge.right - 16, pet.pendingCraftSnowball.x)
                    );
                    if (Math.abs(targetCraftX - pet.x) <= 36) {
                      pet.pendingCraftSnowball = null;
                      if (
                        winterScene &&
                        !winterScene.paused &&
                        countSnowballsForLimit(winterScene) < MAX_NYAMKA_SNOWBALLS &&
                        winterScene.getSnowAmountAt(pet.x, pet.y) >= NYAMKA_MIN_SNOW_TO_CRAFT
                      ) {
                        startMakeSnowball();
                      } else {
                        setPetState('idle', 1.6 + Math.random() * 1.4);
                      }
                    } else {
                      pet.targetX = targetCraftX;
                      setFacing(targetCraftX >= pet.x ? 1 : -1);
                      setPetState('walk', 2.6);
                    }
                  } else {
                    pet.pendingCraftSnowball = null;
                    setPetState('idle', 1.6 + Math.random() * 1.4);
                  }
                } else if (pet.state !== 'glitch' || pet.stateTimer <= 0) {
                  setPetState('idle', 1.6 + Math.random() * 1.4);
                }
              }
              break;
            }
          }
        }

        const activeFloorY =
          pet.layer === 'header' ? scrollYNow + getHeaderFloorY() : floorY;
        if (!pet.grounded && pet.y >= activeFloorY) {
          const floorL =
            pet.layer === 'header'
              ? ledges.find((l) => l.id === 'header-floor')
              : ledges.find((l) => l.id === 'floor') || ledges[ledges.length - 1];
          const peakFall = Math.max(pet.vy, pet.fallPeakVy);
          const fallDist = pet.fallStartY !== null ? activeFloorY - pet.fallStartY : 0;
          const wasTumble = pet.tumbleLanding;
          pet.fallPeakVy = 0;
          pet.fallStartY = null;
          pet.tumbleLanding = false;
          pet.userThrown = false;
          pet.jumpingFromHeader = false;
          pet.targetBallId = null;
          pet.y = activeFloorY;
          pet.vy = 0;
          pet.vx = 0;
          pet.grounded = true;
          pet.currentLedge = floorL || null;
          pet.targetLedgeId = null;
          if (pet.state === 'bh_flee' || (pet.state === 'glitch' && pet.stateTimer > 0)) {
            spawnFootPuffs(pet.x, pet.y, 3);
            triggerSquash(1.14, 0.86);
          } else if (wasTumble || (fallDist >= FALL_BREAK_HEIGHT && peakFall >= 520)) {
            triggerSquash(1.34, 0.58);
            for (let i = 0; i < 4; i++) spawnCrumb(pet.x, pet.y - 2, PAL.glaze);
            if (wasTumble) spawnFootPuffs(pet.x, pet.y, 6);
            setPetState('splat', wasTumble ? 0.72 : 0.85 + Math.random() * 0.2);
          } else {
            spawnFootPuffs(pet.x, pet.y, 3);
            triggerSquash(1.18, 0.84);
            if (pet.pendingBuildSnowman && floorL && pet.pendingBuildSnowman.ledgeId === floorL.id) {
              const target = pet.pendingBuildSnowman;
              const targetStandX = Math.max(
                floorL.left + 14,
                Math.min(floorL.right - 14, target.standX)
              );
              if (Math.abs(targetStandX - pet.x) <= 36) {
                pet.pendingBuildSnowman = null;
                if (
                  winterScene &&
                  !winterScene.paused &&
                  winterScene.hasSnowAtPoint(target.buildX, pet.y) &&
                  isSnowmanSpotClear(winterScene, target.buildX, pet.y)
                ) {
                  startBuildSnowman(target.buildX, target.facing);
                } else {
                  handleSnowmanBuildFailure('spot_invalidated_on_floor', winterScene);
                  setPetState('idle', 1.4);
                }
              } else {
                pet.targetX = targetStandX;
                setFacing(targetStandX >= pet.x ? 1 : -1);
                setPetState('walk', 3.0);
              }
            } else if (pet.pendingCraftSnowball && floorL && pet.pendingCraftSnowball.ledgeId === floorL.id) {
              const targetCraftX = Math.max(
                floorL.left + 16,
                Math.min(floorL.right - 16, pet.pendingCraftSnowball.x)
              );
              if (Math.abs(targetCraftX - pet.x) <= 36) {
                pet.pendingCraftSnowball = null;
                if (
                  winterScene &&
                  !winterScene.paused &&
                  countSnowballsForLimit(winterScene) < MAX_NYAMKA_SNOWBALLS &&
                  winterScene.getSnowAmountAt(pet.x, pet.y) >= NYAMKA_MIN_SNOW_TO_CRAFT
                ) {
                  startMakeSnowball();
                } else {
                  setPetState('idle', 1.6);
                }
              } else {
                pet.targetX = targetCraftX;
                setFacing(targetCraftX >= pet.x ? 1 : -1);
                setPetState('walk', 2.6);
              }
            } else {
              pet.pendingCraftSnowball = null;
              if (pet.pendingBuildSnowman) {
                handleSnowmanBuildFailure('landed_off_target_ledge', winterScene);
              }
              if (pet.state !== 'glitch' || pet.stateTimer <= 0) {
                setPetState('idle', 1.6);
              }
            }
          }
        }
      }

      if (pet.grounded && pet.stateTimer <= 0 && pet.state !== 'eat' && pet.state !== 'jump_prep') {
        if (pet.state === 'splat') {
          // Pop back up from splat and stand with @ @ spinning dark eyes for ~2 seconds!
          triggerSquash(0.84, 1.2);
          setPetState('dazed', 2.0);
          return;
        }
        if (pet.state === 'scold') {
          pet.plowEncounter = null;
        }

        // After waking from sleep -> cute cat/fox stretch -> long calm idle cooldown!
        if (pet.state === 'sleep') {
          setPetState('stretch', 1.65);
        } else if (pet.state === 'stretch') {
          setPetState('idle', 4.5 + Math.random() * 2.5);
        } else if (pet.state !== 'idle') {
          setPetState('idle', 2.6 + Math.random() * 1.8);
        } else {
          chooseNextAutonomousBehavior();
        }
      }
    };

    const mapPose = (): RenderPose => {
      if (
        pet.crawling &&
        pet.state !== 'splat' &&
        pet.state !== 'squished' &&
        pet.state !== 'dazed' &&
        pet.state !== 'bh_flee' &&
        pet.state !== 'bh_sucked' &&
        pet.state !== 'bh_eaten'
      ) {
        return 'crawl';
      }
      switch (pet.state) {
        case 'walk':
        case 'chase':
          return Math.abs(pet.vx) > 2 ? 'walk' : 'idle';
        case 'peek':
          return 'peek';
        case 'jump_prep':
          return 'crouch';
        case 'jump':
          return 'jump';
        case 'fall':
          return 'fall';
        case 'sit':
        case 'hum':
        case 'campfire':
        case 'cocoa':
        case 'book':
        case 'admire_winter':
          return 'sit';
        case 'laptop':
          return 'type';
        case 'groom':
          return 'groom';
        case 'stretch': {
          const elapsed = pet.stateDuration - pet.stateTimer;
          return elapsed < 0.95 ? 'stretch_bow' : 'stretch_tall';
        }
        case 'wave':
          return 'wave';
        case 'dance':
          return 'dance';
        case 'eat':
          return 'eat';
        case 'sleep':
          return 'sleep';
        case 'splat':
        case 'squished':
          return 'splat';
        case 'dazed':
          return 'dazed';
        case 'ball_ride':
          return 'balance';
        case 'make_snowball':
        case 'build_snowman':
          return 'make_snowball';
        case 'shake_snow':
          return 'shake_snow';
        case 'bh_flee':
          return 'walk';
        case 'bh_sucked':
          return 'grabbed';
        case 'bh_eaten':
          return 'fall';
        case 'grabbed':
          return 'grabbed';
        case 'petted':
          return 'petted';
        case 'scold':
          return 'scold';
        case 'glitch':
          return 'glitch';
        default:
          return pet.grounded && Math.abs(pet.vx) > 5 ? 'walk' : 'idle';
      }
    };

    const renderAll = () => {
      const { cssW: vw, cssH: vh, offsetLeft, offsetTop } = syncCanvasBuffer();
      const scrollX = (window.scrollX || 0) + offsetLeft;
      const scrollY = (window.scrollY || 0) + offsetTop;
      const px = SCALE;
      const isDark = darkRef.current;

      ctx.clearRect(0, 0, vw, vh);
      ctx.imageSmoothingEnabled = false;

      const clipTop = getHeaderBottomY();
      const clipBottom = getMobileNavTopY();
      const onHeader = pet.layer === 'header' || Boolean(pet.currentLedge?.isHeader);
      const bypassClip =
        pet.dragging || pet.state === 'bh_sucked' || onHeader || pet.jumpingFromHeader;
      canvas.style.zIndex = bypassClip ? '84' : '54';
      hitbox.style.zIndex = pet.dragging || onHeader ? '86' : '56';

      // 1. Treats (always clipped strictly below fixed header and above mobile bottom nav!)
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, clipTop, vw, Math.max(0, clipBottom - clipTop));
      ctx.clip();
      for (const tr of treats) {
        drawPixelProp(
          ctx,
          tr.x - scrollX - 3 * px,
          tr.y - scrollY - 5 * px,
          px,
          tr.type,
          pet.animTime
        );
      }
      ctx.restore();

      // Clip non-header/non-dragged Nyamka, props, and particles strictly between header and mobile bottom nav
      ctx.save();
      if (!bypassClip) {
        ctx.beginPath();
        ctx.rect(0, clipTop, vw, Math.max(0, clipBottom - clipTop));
        ctx.clip();
      }

      // 2. Cozy ground prop & Nyamka on dedicated sprite canvas (anchored natively inside `.ny-chart-slot` on org-chart!)
      syncSpriteCanvasBuffer();
      sctx.clearRect(0, 0, SPRITE_CW, SPRITE_CH);

      const screenX = pet.x - scrollX;
      const screenY = pet.y - scrollY;
      const spriteW = 18 * px;
      const spriteH = 15 * px;
      const pose = mapPose();

      const chartDock =
        !bypassClip &&
        pet.grounded &&
        pet.state !== 'ball_ride' &&
        pet.currentLedge &&
        !pet.currentLedge.isFloor &&
        !pet.currentLedge.isHeader
          ? getChartDockInfo(pet.currentLedge.el)
          : null;

      const targetMount = chartDock ? chartDock.slot : petHost;
      if (spriteCanvas.parentElement !== targetMount) {
        targetMount.appendChild(spriteCanvas);
      }
      if (hitbox.parentElement !== targetMount) {
        targetMount.appendChild(hitbox);
      }

      const basePosX = bypassClip
        ? screenX
        : chartDock
          ? chartDock.localCleanLeft + pet.hostRelX
          : pet.x;
      const basePosY = bypassClip ? screenY : chartDock ? chartDock.localTop : pet.y;
      const canvasLeft = Math.round(basePosX - SPRITE_ANCHOR_X);
      const canvasTop = Math.round(basePosY - SPRITE_ANCHOR_Y);
      const localX = SPRITE_ANCHOR_X + (basePosX - (canvasLeft + SPRITE_ANCHOR_X));
      const localY = SPRITE_ANCHOR_Y + (basePosY - (canvasTop + SPRITE_ANCHOR_Y));

      spriteCanvas.style.position = bypassClip ? 'fixed' : 'absolute';
      spriteCanvas.style.zIndex = bypassClip ? '84' : chartDock ? '20' : '54';
      spriteCanvas.style.left = `${canvasLeft}px`;
      spriteCanvas.style.top = `${canvasTop}px`;

      sctx.save();
      if (!bypassClip) {
        const spriteDocTop = chartDock ? Math.round(pet.y - SPRITE_ANCHOR_Y) : canvasTop;
        const localClipTop = Math.max(0, clipTop + scrollY - spriteDocTop);
        const localClipBottom = Math.min(SPRITE_CH, clipBottom + scrollY - spriteDocTop);
        sctx.beginPath();
        sctx.rect(0, localClipTop, SPRITE_CW, Math.max(0, localClipBottom - localClipTop));
        sctx.clip();
      }

      if (pet.grounded && pet.prop) {
        const propX = localX + (pet.facing === 1 ? 8 * px : -14 * px);
        const propY = localY - 6 * px;
        drawPixelProp(sctx, propX, propY, px, pet.prop, pet.animTime, pet.facing);
      }

      if (pet.state !== 'bh_eaten') {
        sctx.save();
        sctx.translate(localX, localY);

        if (pet.grounded) {
          sctx.fillStyle = isDark ? 'rgba(0, 0, 0, 0.34)' : 'rgba(56, 28, 17, 0.16)';
          const sw =
            (pose === 'balance'
              ? 7
              : pose === 'sleep' || pose === 'splat' || pose === 'stretch_bow'
                ? 12
                : 10) * px;
          sctx.fillRect(Math.round(-sw / 2), -1, sw, Math.max(2, Math.round(px * 0.55)));
        }

        sctx.translate(0, pet.bobOffsetY);
        if (pet.state === 'bh_sucked') {
          sctx.translate(0, -spriteH * 0.5);
          sctx.rotate(pet.bhSpin);
          sctx.scale(pet.scaleX * pet.bhScale, pet.scaleY * pet.bhScale);
          sctx.translate(0, spriteH * 0.5);
        } else {
          if (Math.abs(pet.tilt) > 0.002) {
            sctx.rotate(Math.max(-0.45, Math.min(0.45, pet.tilt)));
          }
          sctx.scale(pet.scaleX, pet.scaleY);
        }

        drawNyamka(sctx, -spriteW / 2, -spriteH, px, {
          facing: pet.facing,
          pose,
          animTime: pet.animTime,
          walkCycle: pet.walkCycle,
          wagPhase: pet.wagPhase,
          blink: pet.blinkDur > 0,
          eyeDx: pet.eyeDx,
          eyeDy: pet.eyeDy,
          velX: pet.vx,
          newYearHat: pet.newYearHat,
          balanceWobble: pet.state === 'ball_ride' && pet.ballRideSlipWarn > 0,
          scared: pet.state === 'bh_flee' || pet.state === 'bh_sucked',
          wideEyes: pet.userThrown,
        });
        sctx.restore();
      }
      sctx.restore();

      // 3a. When Nyamka is squished underneath a snowball, draw that snowball cleanly ON TOP of her
      //     (clipped below fixed header) and let clicks pass through to the snowball so user can lift it off!
      let activePinBall: WinterSnowballSnapshot | null = null;
      if (pet.state === 'squished' && pet.squishedByBallId !== null) {
        const scene = NewYearMode.getWinterSceneSnapshot();
        const found = scene?.snowballs.find((b) => b.id === pet.squishedByBallId);
        if (
          found &&
          !found.pushedOff &&
          Math.abs(found.x - pet.x) < found.radius + 18 &&
          found.y + found.radius >= pet.y - 26 &&
          found.y - found.radius <= pet.y + 10
        ) {
          activePinBall = found;
          const bx = found.x - scrollX;
          const by = found.y - scrollY;
          const r = Math.max(1, found.radius || 1);
          const headerEl = document.querySelector<HTMLElement>('.os-header');
          const clipTop = headerEl ? Math.max(0, headerEl.getBoundingClientRect().bottom) : 0;

          ctx.save();
          ctx.beginPath();
          ctx.rect(0, clipTop, vw, Math.max(0, vh - clipTop));
          ctx.clip();
          ctx.imageSmoothingEnabled = true;
          ctx.translate(bx, by);
          ctx.shadowColor = 'rgba(18, 30, 48, 0.34)';
          ctx.shadowBlur = 7;
          ctx.shadowOffsetY = 3;
          const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.32, r * 0.12, 0, 0, r);
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.65, '#f0f7ff');
          grad.addColorStop(1, '#c6dcf4');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(150, 185, 218, 0.55)';
          ctx.stroke();
          ctx.rotate(found.rotation);
          ctx.fillStyle = 'rgba(195, 218, 240, 0.48)';
          ctx.beginPath();
          ctx.arc(r * 0.38, 0, Math.max(1.2, r * 0.12), 0, Math.PI * 2);
          ctx.fill();
          if (r >= 22) {
            ctx.fillStyle = 'rgba(182, 210, 236, 0.38)';
            ctx.beginPath();
            ctx.arc(-r * 0.32, r * 0.28, Math.max(1.4, r * 0.09), 0, Math.PI * 2);
            ctx.arc(-r * 0.16, -r * 0.44, Math.max(1.2, r * 0.075), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
          ctx.imageSmoothingEnabled = false;
        }
      }

      // 3b. Fluttering firefly / drifting snowflake during 'firefly' watch behavior
      if (pet.state === 'firefly' && pet.fireflyPos.active) {
        const fx = Math.round(pet.fireflyPos.x - scrollX);
        const fy = Math.round(pet.fireflyPos.y - scrollY);
        if (pet.newYearHat) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(fx, fy - px, px, px * 3);
          ctx.fillRect(fx - px, fy, px * 3, px);
        } else {
          const glow = ctx.createRadialGradient(fx + 2, fy + 2, 1, fx + 2, fy + 2, px * 3.5);
          glow.addColorStop(0, 'rgba(255, 224, 102, 0.55)');
          glow.addColorStop(1, 'rgba(255, 224, 102, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(fx + 2, fy + 2, px * 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#FFE066';
          ctx.fillRect(fx, fy, px, px);
        }
      }

      // 4. Particles with smooth eased alpha
      for (const p of particles) {
        const tNorm = Math.max(0, Math.min(1, p.life / (p.maxLife * 0.4)));
        const alpha = tNorm * tNorm * (3 - 2 * tNorm);
        const pxScreen = p.x - scrollX;
        const pyScreen = p.y - scrollY;
        if (p.kind === 'icon' && p.icon) {
          drawPixelIcon(ctx, pxScreen - 1.5 * px, pyScreen - 2 * px, px, p.icon, alpha);
        } else if (p.color) {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(Math.round(pxScreen), Math.round(pyScreen), px, px);
          ctx.restore();
        }
      }

      ctx.restore();

      // 5. Sync interactive hitbox (disabled while scrolled underneath fixed header/mobile nav or sucked/eaten!)
      const hbW = 16 * px;
      const hbH = pet.crawling ? 8 * px : 15 * px;
      const hiddenBehindBars =
        !bypassClip && (screenY < clipTop + 6 || screenY - hbH > clipBottom - 6);
      const bhLocked = pet.state === 'bh_eaten' || pet.state === 'bh_sucked';
      hitbox.style.pointerEvents = activePinBall || hiddenBehindBars || bhLocked ? 'none' : 'auto';
      hitbox.style.position = bypassClip ? 'fixed' : 'absolute';
      hitbox.style.zIndex = pet.dragging || onHeader ? '86' : chartDock ? '22' : '56';
      hitbox.style.width = `${hbW}px`;
      hitbox.style.height = `${hbH}px`;
      hitbox.style.left = `${Math.round(basePosX - hbW / 2)}px`;
      hitbox.style.top = `${Math.round(basePosY - hbH + 4)}px`;
    };

    resizeCanvas();
    const pickInitialCard = () => {
      const scrollYNow = window.scrollY || 0;
      const safeMinY = scrollYNow + getHeaderBottomY() + 80;
      const safeMaxY = scrollYNow + getMobileNavTopY() - 28;
      return (
        ledges.find(
          (l) =>
            !l.isFloor &&
            !l.isHeader &&
            l.y >= safeMinY &&
            l.y <= safeMaxY &&
            l.right - l.left >= 70
        ) || ledges.find((l) => !l.isFloor && !l.isHeader && l.y >= safeMinY)
      );
    };

    const resetPetToInitial = (): boolean => {
      clearBallRide(false);
      treats.length = 0;
      particles.length = 0;
      pet.layer = 'page';
      pet.jumpingFromHeader = false;
      pet.userThrown = false;
      pet.crawling = false;
      pet.dragging = false;
      pet.vx = 0;
      pet.vy = 0;
      pet.targetX = null;
      pet.targetLedgeId = null;
      pet.pendingJump = null;
      pet.climbGoal = null;
      pet.fallPeakVy = 0;
      pet.fallStartY = null;
      pet.targetTreat = null;
      pet.treatsCombo = 0;
      pet.plowEncounter = null;
      pet.pendingBallMountId = null;
      pet.targetBallId = null;
      pet.pendingSnowballKickId = null;
      clearClimbStepTimer();
      pet.pendingCraftSnowball = null;
      pet.pendingBuildSnowman = null;
      pet.pendingWinterInteract = null;
      pet.squishedByBallId = null;
      pet.squishPinTime = 0;
      pet.squishWasPinned = false;
      pet.tumbleLanding = false;
      pet.makeSnowballCooldown = 12;
      pet.buildSnowmanCooldown = NYAMKA_SNOWMAN_INITIAL_COOLDOWN;
      pet.snowmanSeriesCooldown = NYAMKA_SNOWMAN_INITIAL_COOLDOWN;
      pet.snowmanSeriesActive = false;
      pet.snowmanSeriesDone = false;
      pet.snowmanSeriesQuota = 0;
      pet.snowmanSeriesBuilt = 0;
      pet.snowmanSeriesReserved = false;
      pet.snowmanSeriesAttempts = 0;
      pet.snowmanBuildX = 0;
      pet.ballRideCooldown = 10;
      pet.bhPanicTime = 0;
      pet.bhScale = 1;
      pet.bhSpin = 0;
      hitbox.classList.remove('grabbing');
      hitbox.style.pointerEvents = 'auto';

      scanLedges(false);
      const card = pickInitialCard();
      if (card) {
        pet.x = card.left + (card.right - card.left) * 0.42;
        pet.y = card.y;
        pet.grounded = true;
        pet.currentLedge = card;
        pet.hostRelX = pet.x - card.left;
        setPetState('hum', 4.0);
        pet.emoteTimer = 0.45;
        return false;
      }
      if (ledges.length >= 1) {
        pet.x = getDocWidth() * 0.35;
        pet.y = ledges[ledges.length - 1].y;
        pet.grounded = true;
        pet.currentLedge = ledges[ledges.length - 1];
        pet.hostRelX = pet.x - ledges[ledges.length - 1].left;
        setPetState('idle', 2.4);
        return true;
      }
      return true;
    };

    const needsInitialSnap = resetPetToInitial();

    const onPageShowBfcache = (e: PageTransitionEvent) => {
      if (e.persisted) {
        resetPetToInitial();
      }
    };

    // If DOM cards weren't ready on first frame, snap to the first visible card once layout settles
    const snapTimer = needsInitialSnap
      ? window.setTimeout(() => {
          scanLedges(false);
          const card = pickInitialCard();
          if (card && pet.currentLedge?.isFloor) {
            pet.x = card.left + (card.right - card.left) * 0.42;
            pet.y = card.y;
            pet.vx = 0;
            pet.vy = 0;
            pet.grounded = true;
            pet.currentLedge = card;
            pet.hostRelX = pet.x - card.left;
            setPetState('hum', 4.0);
            pet.emoteTimer = 0.45;
          }
        }, 180)
      : 0;

    const onScroll = (e?: Event) => {
      if (pet.dragging) {
        syncDraggedPetToPointer();
      }
      const isChartScroll =
        e?.target instanceof HTMLElement && e.target.classList.contains('org-chart-scroll');
      const curScrollY = window.scrollY || 0;
      const onHeader = pet.layer === 'header' || Boolean(pet.currentLedge?.isHeader);
      const nearClipEdge =
        !onHeader &&
        (pet.y - curScrollY < getHeaderBottomY() + SPRITE_ANCHOR_Y + 12 ||
          pet.y - curScrollY > getMobileNavTopY() - 16);
      const dockedInChartSlot = spriteCanvas.parentElement?.classList.contains('ny-chart-slot') ?? false;
      const needsLiveRender =
        (isChartScroll && !dockedInChartSlot) ||
        pet.dragging ||
        pet.layer === 'header' ||
        pet.jumpingFromHeader ||
        pet.state === 'bh_sucked' ||
        pet.state === 'squished' ||
        pet.state === 'firefly' ||
        nearClipEdge ||
        treats.length > 0 ||
        particles.length > 0;
      if (pet.grounded && pet.currentLedge && !pet.currentLedge.isFloor && !pet.currentLedge.isHeader) {
        const live = getLiveLedgeBounds(pet.currentLedge.el, false, false, true);
        if (live) {
          const shiftX = live.left - pet.currentLedge.left;
          pet.currentLedge.left = live.left;
          pet.currentLedge.right = live.right;
          pet.currentLedge.y = live.y;
          pet.y = live.y;
          if (Math.abs(shiftX) > 0.01) {
            pet.x += shiftX;
            if (pet.targetX !== null) pet.targetX += shiftX;
          }
          if (STATIONARY_STATES.has(pet.state) || Math.abs(pet.vx) < 0.5) {
            pet.x = Math.max(live.left + 8, Math.min(live.right - 8, live.left + pet.hostRelX));
          }
          pet.hostRelX = Math.max(0, Math.min(live.right - live.left, pet.x - live.left));
        }
      }
      if (needsLiveRender) renderAll();
    };
    const onVisibilityChange = () => {
      if (!document.hidden) {
        lastT = performance.now();
      }
    };
    const unsubNewYear = NewYearMode.subscribe((st) => {
      const on = Boolean(st.enabled);
      pet.newYearHat = on;
      if (!on) {
        clearBallRide(false);
        clearClimbStepTimer();
        pet.climbGoal = null;
        pet.pendingBallMountId = null;
        pet.targetBallId = null;
        pet.pendingSnowballKickId = null;
        pet.pendingCraftSnowball = null;
        pet.pendingBuildSnowman = null;
        pet.pendingWinterInteract = null;
        pet.snowmanSeriesActive = false;
        pet.snowmanSeriesDone = false;
        pet.snowmanSeriesReserved = false;
        pet.snowmanSeriesAttempts = 0;
        if (
          pet.state === 'make_snowball' ||
          pet.state === 'build_snowman' ||
          pet.state === 'admire_winter' ||
          pet.state === 'ball_ride' ||
          pet.state === 'squished'
        ) {
          pet.squishedByBallId = null;
          hitbox.style.pointerEvents = 'auto';
          setPetState('idle', 1.4);
        }
      }
    });
    window.addEventListener('resize', resizeCanvas);
    window.visualViewport?.addEventListener('resize', resizeCanvas);
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('pageshow', onPageShowBfcache);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerCancel);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    hitbox.addEventListener('pointerdown', onHitboxPointerDown);
    hitbox.addEventListener('lostpointercapture', onHitboxLostCapture);
    hitbox.addEventListener('pointermove', onHitboxPointerMove);

    let rafId = 0;
    let lastT = performance.now();
    let rescanAcc = 0;

    const tick = (now: number) => {
      if (document.hidden) {
        lastT = now;
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      const rawDt = (now - lastT) / 1000;
      const dt = Number.isFinite(rawDt) ? Math.max(0, Math.min(0.05, rawDt)) : 0.016;
      lastT = now;

      try {
        rescanAcc += dt;
        if (rescanAcc >= 0.8) {
          rescanAcc = 0;
          scanLedges();
        }

        updateTreats(dt);
        updatePet(dt);
        updateParticles(dt);
        renderAll();
      } catch (err) {
        console.error('[NyamkaCompanion] tick recovery:', err);
        clearBallRide(false);
        clearClimbStepTimer();
        pet.dragging = false;
        activePointerId = null;
        hitbox.classList.remove('grabbing');
        pet.x = Math.max(120, Math.min(getDocWidth() - 120, pet.x || 160));
        pet.y = getFloorY();
        pet.vx = 0;
        pet.vy = 0;
        pet.grounded = true;
        setPetState('idle', 2.0);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (snapTimer) window.clearTimeout(snapTimer);
      clearClimbStepTimer();
      clearBallRide(true);
      dropTreatRef.current = null;
      rescanRef.current = null;
      window.cancelAnimationFrame(rafId);
      unsubNewYear();
      window.removeEventListener('resize', resizeCanvas);
      window.visualViewport?.removeEventListener('resize', resizeCanvas);
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('pageshow', onPageShowBfcache);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      hitbox.removeEventListener('pointerdown', onHitboxPointerDown);
      hitbox.removeEventListener('lostpointercapture', onHitboxLostCapture);
      hitbox.removeEventListener('pointermove', onHitboxPointerMove);
      spriteCanvas.remove();
      hitbox.remove();
    };
  }, [enabled]);

  useEffect(() => {
    if (treatSignal !== lastTreatSignalRef.current) {
      lastTreatSignalRef.current = treatSignal;
      if (enabled) {
        dropTreatRef.current?.();
      }
    }
  }, [treatSignal, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const isRouteSwitch = !firstPageRef.current;
    firstPageRef.current = false;
    rescanRef.current?.(isRouteSwitch);
    const raf = window.requestAnimationFrame(() => rescanRef.current?.(false));
    const t1 = window.setTimeout(() => rescanRef.current?.(false), 120);
    const t2 = window.setTimeout(() => rescanRef.current?.(false), 320);
    const t3 = window.setTimeout(() => rescanRef.current?.(false), 560);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [pageKey, enabled]);

  if (!enabled) return null;

  return (
    <>
      <div
        ref={petHostRef}
        className="nyamka-pet-host"
        data-newyear-ui="true"
        data-snow="off"
      />
      <canvas ref={canvasRef} className="nyamka-pet-canvas" aria-hidden="true" />
    </>
  );
};
