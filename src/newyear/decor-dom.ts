import type { SnowplowState } from './types';

const GARLAND_COLORS = ['#ff4757', '#ffd32a', '#2ed573', '#1e90ff', '#ff6b9d'];
const STAGE_GROUND_Y = 76;

function buildGarlandSwagSvg(viewW: number, bulbCount: number, className: string): string {
  const padX = 14;
  const usableW = viewW - padX * 2;
  const step = usableW / Math.max(1, bulbCount - 1);

  const pts: { x: number; y: number; color: string }[] = [];
  for (let i = 0; i < bulbCount; i++) {
    const x = padX + i * step;
    const scallop = Math.sin(((i % 4) / 4) * Math.PI);
    const y = 3.5 + scallop * 8.5;
    pts.push({
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      color: GARLAND_COLORS[i % GARLAND_COLORS.length],
    });
  }

  let wireD = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const cx = ((prev.x + cur.x) * 0.5).toFixed(1);
    const cy = (Math.max(prev.y, cur.y) + 2.8).toFixed(1);
    wireD += ` Q ${cx} ${cy} ${cur.x} ${cur.y}`;
  }

  const bulbsMarkup = pts
    .map(
      (p) => `
      <g transform="translate(${p.x}, ${p.y})">
        <g class="ny-bulb-group">
          <circle cx="0" cy="7.5" r="10.5" fill="${p.color}" fill-opacity="0.28" />
          <rect x="-2" y="0" width="4" height="3" rx="0.8" fill="#3b2c25" />
          <ellipse cx="0" cy="7.4" rx="3.3" ry="4.7" fill="${p.color}" />
          <circle cx="-1" cy="5.7" r="1.15" fill="#ffffff" fill-opacity="0.82" />
        </g>
      </g>`
    )
    .join('');

  return `<svg class="${className}" viewBox="0 0 ${viewW} 34" preserveAspectRatio="xMidYMin meet" aria-hidden="true">
    <path d="${wireD}" fill="none" stroke="rgba(30, 22, 18, 0.76)" stroke-width="1.7" stroke-linecap="round" />
    ${bulbsMarkup}
  </svg>`;
}

export class NewYearDecorDOM {
  readonly viewportRoot: HTMLDivElement;
  readonly docRoot: HTMLDivElement;
  readonly canvas: HTMLCanvasElement;
  readonly driftHost: HTMLDivElement;
  readonly fixedDriftHost: HTMLDivElement;
  readonly objHost: HTMLDivElement;

  private garlandBar: HTMLDivElement;
  private garlandBulbs: SVGGElement[] = [];
  private bulbBrushTimers = new WeakMap<SVGGElement, number>();
  private plowStage: HTMLDivElement;
  private plowWrap: HTMLDivElement;
  private plowInner: HTMLDivElement;
  private plowMound: SVGPathElement | null = null;
  private plowWheels: SVGGElement[] = [];

  private lastGarlandsVisible: boolean | null = null;
  private lastPaused: boolean | null = null;
  private lastPlowActive: boolean | null = null;
  private lastPlowDir: 1 | -1 | null = null;
  private lastPlowVortex = false;
  private lastStageLeft = -99999;
  private lastStageTop = -99999;
  private lastStageWidth = -1;
  private lastGarlandBrushMs = 0;

  constructor() {
    const viewportRoot = document.createElement('div');
    viewportRoot.className = 'ny-viewport-layer';
    viewportRoot.setAttribute('data-newyear-ui', 'true');
    viewportRoot.setAttribute('data-snow', 'off');
    viewportRoot.setAttribute('aria-hidden', 'true');
    this.viewportRoot = viewportRoot;

    const fixedDriftHost = document.createElement('div');
    fixedDriftHost.className = 'ny-drift-host';
    viewportRoot.appendChild(fixedDriftHost);
    this.fixedDriftHost = fixedDriftHost;

    const canvas = document.createElement('canvas');
    canvas.className = 'ny-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    viewportRoot.appendChild(canvas);
    this.canvas = canvas;

    const garlandBar = document.createElement('div');
    garlandBar.className = 'ny-garland-bar';
    garlandBar.innerHTML =
      buildGarlandSwagSvg(420, 13, 'ny-garland-swag ny-garland-swag-desktop') +
      buildGarlandSwagSvg(420, 13, 'ny-garland-swag ny-garland-swag-desktop') +
      buildGarlandSwagSvg(390, 13, 'ny-garland-swag-mobile');
    viewportRoot.appendChild(garlandBar);
    this.garlandBar = garlandBar;
    this.garlandBulbs = Array.from(garlandBar.querySelectorAll<SVGGElement>('.ny-bulb-group'));

    const docRoot = document.createElement('div');
    docRoot.className = 'ny-doc-decor-layer';
    docRoot.setAttribute('data-newyear-ui', 'true');
    docRoot.setAttribute('data-snow', 'off');
    docRoot.setAttribute('aria-hidden', 'true');
    this.docRoot = docRoot;

    const driftHost = document.createElement('div');
    driftHost.className = 'ny-drift-host';
    docRoot.appendChild(driftHost);
    this.driftHost = driftHost;

    const objHost = document.createElement('div');
    objHost.className = 'ny-obj-host';
    docRoot.appendChild(objHost);
    this.objHost = objHost;

    const plowStage = document.createElement('div');
    plowStage.className = 'ny-plow-stage is-hidden';

    const plowWrap = document.createElement('div');
    plowWrap.className = 'ny-plow-wrap';
    const plowInner = document.createElement('div');
    plowInner.className = 'ny-plow-inner';
    plowInner.innerHTML = `
      <svg class="ny-plow-svg" viewBox="0 0 86 44" aria-hidden="true">
        <defs>
          <linearGradient id="nyPlowBodyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffd60a" />
            <stop offset="55%" stop-color="#ffbe0b" />
            <stop offset="100%" stop-color="#f59e0b" />
          </linearGradient>
          <linearGradient id="nyPlowWinGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#35567e" />
            <stop offset="100%" stop-color="#243e5e" />
          </linearGradient>
          <linearGradient id="nyPlowBladeGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffa21a" />
            <stop offset="100%" stop-color="#f97316" />
          </linearGradient>
          <linearGradient id="nyPlowSnowGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ffffff" />
            <stop offset="65%" stop-color="#eef6ff" />
            <stop offset="100%" stop-color="#cfe4fa" />
          </linearGradient>
        </defs>

        <path
          data-ny-mound="1"
          d="M 46.5 43 Q 46.5 24 48 16 Q 53 4 57 7 Q 66 20 74 31 Q 81 39 85 43 Z"
          fill="url(#nyPlowSnowGrad)"
          stroke="rgba(165, 200, 232, 0.55)"
          stroke-width="1"
          style="transform-box: view-box; transform-origin: 46.5px 43px; transform: scale(0, 0); opacity: 0;"
        />

        <ellipse cx="22" cy="42.2" rx="21" ry="1.8" fill="rgba(12, 18, 28, 0.26)" />

        <g class="ny-plow-beacon">
          <circle cx="18.5" cy="14" r="9" fill="#ffd43b" fill-opacity="0.32" />
          <rect x="13" y="11.5" width="11" height="6" rx="2.5" fill="#d9a52e" stroke="rgba(20,25,32,0.28)" stroke-width="0.85" />
        </g>

        <rect x="3" y="16.5" width="36" height="20" rx="7" fill="url(#nyPlowBodyGrad)" stroke="#d97706" stroke-width="1.1" />
        <rect x="7" y="17.8" width="27" height="2.1" rx="1" fill="rgba(255,255,255,0.3)" />

        <rect x="22" y="21.5" width="11" height="8.5" rx="2.5" fill="url(#nyPlowWinGrad)" stroke="#1f2937" stroke-width="1.3" />
        <rect x="23.4" y="22.8" width="4.5" height="1.4" rx="0.7" fill="rgba(255,255,255,0.3)" />

        <g transform="translate(12, 36.2)">
          <g data-ny-wheel="1">
            <circle cx="0" cy="0" r="6.5" fill="#d8dde4" stroke="rgba(24,30,38,0.34)" stroke-width="0.85" />
            <circle cx="0" cy="0" r="4.5" fill="#26292e" />
            <circle cx="2.1" cy="0" r="1.05" fill="rgba(255,255,255,0.22)" />
          </g>
        </g>
        <g transform="translate(31, 36.2)">
          <g data-ny-wheel="1">
            <circle cx="0" cy="0" r="6.5" fill="#d8dde4" stroke="rgba(24,30,38,0.34)" stroke-width="0.85" />
            <circle cx="0" cy="0" r="4.5" fill="#26292e" />
            <circle cx="2.1" cy="0" r="1.05" fill="rgba(255,255,255,0.22)" />
          </g>
        </g>

        <rect x="40" y="16" width="9" height="23" rx="4.5" fill="url(#nyPlowBladeGrad)" stroke="#ffffff" stroke-width="2" />
      </svg>
    `;
    plowWrap.appendChild(plowInner);
    plowStage.appendChild(plowWrap);
    docRoot.appendChild(plowStage);

    this.plowStage = plowStage;
    this.plowWrap = plowWrap;
    this.plowInner = plowInner;
    this.plowMound = plowInner.querySelector<SVGPathElement>('[data-ny-mound]');
    this.plowWheels = Array.from(plowInner.querySelectorAll<SVGGElement>('[data-ny-wheel]'));
  }

  mount() {
    const docSlot = document.getElementById('ny-doc-slot') || document.body;
    if (this.docRoot.parentElement !== docSlot) {
      docSlot.appendChild(this.docRoot);
    }
    if (!this.viewportRoot.parentElement) {
      document.body.appendChild(this.viewportRoot);
    }
  }

  unmount() {
    for (const bulb of this.garlandBulbs) {
      const t = this.bulbBrushTimers.get(bulb);
      if (t) window.clearTimeout(t);
    }
    this.plowStage.remove();
    this.docRoot.remove();
    this.viewportRoot.remove();
  }

  static getPlowWidthPx(viewportW: number): number {
    return Math.max(48, Math.min(68, viewportW * 0.11));
  }

  static getPlowHeightPx(viewportW: number): number {
    return NewYearDecorDOM.getPlowWidthPx(viewportW) * (44 / 86);
  }

  brushGarlandAt(clientX: number, clientY: number, vx: number) {
    if (!this.lastGarlandsVisible || clientY > 48 || this.garlandBulbs.length === 0) return;
    const kickDeg = Math.max(-22, Math.min(22, vx * 1.45));
    if (Math.abs(kickDeg) < 2) return;
    const now = performance.now();
    if (now - this.lastGarlandBrushMs < 16) return;
    this.lastGarlandBrushMs = now;

    // Separate geometry reads from style writes so zero layout thrashing happens
    const hits: { bulb: SVGGElement; deg: number }[] = [];
    for (let i = 0; i < this.garlandBulbs.length; i++) {
      const bulb = this.garlandBulbs[i];
      const rect = bulb.getBoundingClientRect();
      if (rect.width <= 0) continue;
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dist = Math.hypot(clientX - cx, clientY - cy);
      if (dist < 38) {
        const strength = 1 - dist / 38;
        hits.push({ bulb, deg: kickDeg * (0.55 + strength * 0.75) });
      }
    }

    for (let i = 0; i < hits.length; i++) {
      const { bulb, deg } = hits[i];
      bulb.style.transition = 'transform 0.14s ease-out, filter 0.14s ease-out';
      bulb.style.transform = `rotate(${deg.toFixed(1)}deg) scale(1.12)`;
      bulb.style.filter = 'brightness(1.38)';
      const prev = this.bulbBrushTimers.get(bulb);
      if (prev) window.clearTimeout(prev);
      const timer = window.setTimeout(() => {
        bulb.style.transition = 'transform 0.52s cubic-bezier(0.34, 1.56, 0.64, 1), filter 0.36s ease';
        bulb.style.transform = '';
        bulb.style.filter = '';
      }, 160);
      this.bulbBrushTimers.set(bulb, timer);
    }
  }

  syncDocHeight(docHeight: number) {
    if (this.docRoot.parentElement === document.body) {
      this.docRoot.style.height = `${Math.max(320, Math.ceil(docHeight))}px`;
    } else if (this.docRoot.style.height) {
      this.docRoot.style.height = '';
    }
  }

  syncStaticFlags(garlandsEnabled: boolean, paused: boolean) {
    if (this.lastGarlandsVisible !== garlandsEnabled) {
      this.garlandBar.classList.toggle('is-hidden', !garlandsEnabled);
      this.lastGarlandsVisible = garlandsEnabled;
    }
    if (this.lastPaused !== paused) {
      this.viewportRoot.classList.toggle('is-paused', paused);
      this.docRoot.classList.toggle('is-paused', paused);
      this.lastPaused = paused;
    }
  }

  syncPlow(sp: SnowplowState, viewportW: number, viewportH = 900) {
    if (this.lastPlowActive !== sp.active) {
      this.plowStage.classList.toggle('is-hidden', !sp.active);
      this.lastPlowActive = sp.active;
      if (!sp.active) {
        this.lastStageLeft = -99999;
        this.lastStageTop = -99999;
        this.lastStageWidth = -1;
        if (this.lastPlowVortex) {
          this.plowStage.style.height = '';
          this.plowStage.style.overflow = '';
          this.lastPlowVortex = false;
        }
      }
    }
    if (!sp.active) return;

    const plowW = NewYearDecorDOM.getPlowWidthPx(viewportW);
    const plowH = NewYearDecorDOM.getPlowHeightPx(viewportW);

    // Black-hole vortex mode: snowplow lifts off its row and spirals into the black hole!
    if (sp.suckedByHole) {
      if (this.plowStage.parentElement !== this.viewportRoot) {
        this.viewportRoot.appendChild(this.plowStage);
      }
      if (!this.lastPlowVortex) {
        this.lastPlowVortex = true;
        this.plowStage.style.transform = 'translate3d(0px, 0px, 0)';
        this.plowStage.style.overflow = 'visible';
        this.lastStageLeft = -99999;
        this.lastStageTop = -99999;
        this.lastStageWidth = -1;
      }
      this.plowStage.style.width = `${viewportW}px`;
      this.plowStage.style.height = `${viewportH}px`;

      const vx = sp.vortexScreenX - plowW * 0.5;
      const vy = sp.vortexScreenY - plowH * 0.5;
      this.plowWrap.style.transform = `translate3d(${vx.toFixed(1)}px, ${vy.toFixed(1)}px, 0)`;
      this.plowInner.style.transform = `rotate(${sp.vortexRot.toFixed(1)}deg) scale(${(
        sp.dir * sp.vortexScale
      ).toFixed(3)}, ${sp.vortexScale.toFixed(3)})`;
      this.lastPlowDir = null;
      return;
    }

    if (this.lastPlowVortex) {
      this.lastPlowVortex = false;
      this.plowStage.style.height = '';
      this.plowStage.style.overflow = '';
    }

    const targetHost = sp.isFixed ? this.viewportRoot : this.docRoot;
    if (this.plowStage.parentElement !== targetHost) {
      targetHost.appendChild(this.plowStage);
    }

    const stageLeft = sp.surfaceLeft;
    const stageTop = sp.surfaceY - STAGE_GROUND_Y;
    const stageWidth = Math.max(1, sp.surfaceRight - sp.surfaceLeft);

    if (
      Math.abs(stageLeft - this.lastStageLeft) > 0.2 ||
      Math.abs(stageTop - this.lastStageTop) > 0.2
    ) {
      this.lastStageLeft = stageLeft;
      this.lastStageTop = stageTop;
      this.plowStage.style.transform = `translate3d(${stageLeft.toFixed(1)}px, ${stageTop.toFixed(1)}px, 0)`;
    }
    if (Math.abs(stageWidth - this.lastStageWidth) > 0.2) {
      this.lastStageWidth = stageWidth;
      this.plowStage.style.width = `${stageWidth.toFixed(1)}px`;
    }

    const tireContactH = plowH * (42.7 / 44);
    const localY = STAGE_GROUND_Y - tireContactH - Math.max(0, sp.jumpOffset);

    this.plowWrap.style.transform = `translate3d(${sp.localX.toFixed(1)}px, ${localY.toFixed(1)}px, 0)`;

    if (this.lastPlowDir !== sp.dir) {
      this.plowInner.style.transform = `scaleX(${sp.dir})`;
      this.lastPlowDir = sp.dir;
    }

    const deg = ((sp.wheelAngle * 180) / Math.PI) % 360;
    for (const w of this.plowWheels) {
      w.setAttribute('transform', `rotate(${deg.toFixed(1)})`);
    }

    if (this.plowMound) {
      const s = Math.max(0, Math.min(1, sp.pushingSnow));
      if (s > 0.02) {
        const sx = 0.28 + s * 0.72;
        const sy = 0.2 + s * 0.8;
        this.plowMound.style.opacity = '1';
        this.plowMound.style.transform = `scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      } else {
        this.plowMound.style.opacity = '0';
      }
    }
  }
}
