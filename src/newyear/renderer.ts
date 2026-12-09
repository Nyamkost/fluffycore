import type {
  ActiveLedge,
  ChristmasTree,
  NewYearSettings,
  Snowball,
  Snowman,
} from './types';
import { NewYearDecorDOM } from './decor-dom';
import { COL_STEP, LedgeManager, SNOW_EPSILON } from './ledges';
import { NewYearPhysics } from './physics';

const CAP_PAD_X = 6;
const CAP_PAD_TOP = 10;
const CAP_PAD_BOTTOM = 10;

// Snowman scarf proportions (all derived from head radius so every snowman size looks balanced)
const SCARF_BAND_HEIGHT_RATIO = 0.26; // Band thickness as fraction of head radius
const SCARF_BAND_MIN_PX = 2.6; // Minimum thickness on tiny snowmen
const SCARF_CURVE_SAG_RATIO = 0.16; // Natural downward neck curve
const SCARF_TAIL_WIDTH_RATIO = 0.27; // Hanging tail width relative to head radius
const SCARF_TAIL_MIN_WIDTH_PX = 2.6;
const SCARF_TAIL_LENGTH_RATIO = 0.92; // Hanging tail length relative to head radius
const SCARF_STRIPE_COLOR = 'rgba(255, 245, 232, 0.85)';

// Snowdrift smooth edge taper length (in heightmap columns)
const DRIFT_EDGE_TAPER_COLS = 4;

/** Cross-browser rounded-rectangle path helper (avoids ctx.roundRect crash in Safari < 15.4 / old Firefox). */
function drawRoundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  const r = Math.max(0, Math.min(radius, Math.abs(w) * 0.5, Math.abs(h) * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

interface ObjCanvasEntry {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  lastX: number;
  lastY: number;
  lastRot: number;
  lastScale: number;
  lastW: number;
  lastH: number;
  lastKey: string;
}

/**
 * Dual-space renderer:
 * 1) Fixed `.ny-canvas` draws falling snowflakes (`flakes`) & airborne `shedParticles`.
 * 2) Document-space `.ny-drift-canvas` & `.ny-obj-canvas` inside `.ny-doc-decor-layer` hold
 *    settled row snowdrifts and interactive snowmen/trees/snowballs directly in document
 *    coordinates (`element.offsetTop`), so fast scrolling moves them natively on the GPU
 *    compositor with zero scroll-lag or bounce.
 */
export class NewYearRenderer {
  private objNodes = new Map<number, ObjCanvasEntry>();
  private lastDpr = 0;

  dispose() {
    for (const entry of this.objNodes.values()) {
      entry.canvas.remove();
    }
    this.objNodes.clear();
  }

  render(
    ctx: CanvasRenderingContext2D,
    decor: NewYearDecorDOM,
    physics: NewYearPhysics,
    ledges: LedgeManager,
    settings: NewYearSettings,
    scrollY: number,
    dpr: number
  ) {
    const w = physics.viewportW;
    const h = physics.viewportH;

    if (this.lastDpr !== dpr) {
      this.lastDpr = dpr;
      physics.bottomDirty = true;
      for (const l of ledges.getActiveLedges()) {
        l.stored.dirty = true;
      }
      for (const entry of this.objNodes.values()) {
        entry.lastKey = '';
      }
    }

    // A) Sync document-space settled snowdrifts (zero redraw during scroll!)
    this.syncSettledDrifts(decor, physics, ledges, settings, dpr);

    // B) Sync document-space interactive objects (trees, snowballs, snowmen)
    this.syncDocumentObjects(decor, physics, ledges, scrollY, dpr);

    // C) Draw falling snowflakes & airborne shed particles on fixed viewport canvas
    ctx.clearRect(0, 0, w, h);
    this.drawFlakes(ctx, physics, 0);
    this.drawFlakes(ctx, physics, 1);
    this.drawShedParticles(ctx, physics, scrollY, h);
    this.drawFlakes(ctx, physics, 2);
  }

  /** Minimal 2D canvas fallback mode if advanced rendering hits a browser compatibility error. */
  renderSimpleFallback(
    ctx: CanvasRenderingContext2D,
    physics: NewYearPhysics,
    scrollY: number
  ) {
    const w = physics.viewportW;
    const h = physics.viewportH;
    ctx.clearRect(0, 0, w, h);
    this.drawFlakes(ctx, physics, 0);
    this.drawFlakes(ctx, physics, 1);
    this.drawShedParticles(ctx, physics, scrollY, h);
    this.drawFlakes(ctx, physics, 2);
  }

  private syncSettledDrifts(
    decor: NewYearDecorDOM,
    physics: NewYearPhysics,
    ledges: LedgeManager,
    settings: NewYearSettings,
    dpr: number
  ) {
    const activeLedges = ledges.getActiveLedges();

    if (!settings.accumulation) {
      for (let i = 0; i < activeLedges.length; i++) {
        const off = activeLedges[i].stored.offscreen;
        if (off.parentElement) off.remove();
      }
      if (physics.bottomOffscreen.parentElement) {
        physics.bottomOffscreen.remove();
      }
      return;
    }

    // 1) Desktop card ledges
    const nowMs = performance.now();
    for (let i = 0; i < activeLedges.length; i++) {
      const ledge = activeLedges[i];
      const st = ledge.stored;
      const cols = st.cols;
      let maxVal = 0;
      for (let c = 0; c < cols.length; c++) {
        if (!st.occ[c] && cols[c] > maxVal) maxVal = cols[c];
      }

      if (maxVal < SNOW_EPSILON) {
        if (st.offscreen.parentElement) {
          st.offscreen.remove();
          st.lastPlacedX = -99999;
          st.lastPlacedY = -99999;
          st.lastPlacedOpacity = 1;
          st.offscreen.style.opacity = '';
        }
        continue;
      }

      const chartSlot =
        !ledge.isFixed && ledge.scrollSlotEl && ledge.scrollSlotEl.isConnected
          ? ledge.scrollSlotEl
          : null;
      const targetHost = ledge.isFixed
        ? decor.fixedDriftHost
        : chartSlot || decor.driftHost;
      if (st.offscreen.parentElement !== targetHost) {
        st.offscreen.style.zIndex = '1';
        targetHost.appendChild(st.offscreen);
        st.lastPlacedX = -99999;
        st.lastPlacedY = -99999;
      }

      const peakH = Math.ceil(ledge.maxH * 1.32);
      const cssW = Math.ceil(ledge.width) + CAP_PAD_X * 2;
      const cssH = peakH + CAP_PAD_TOP + CAP_PAD_BOTTOM;
      const pxW = Math.max(1, Math.min(8192, Math.round(cssW * dpr)));
      const pxH = Math.max(1, Math.min(8192, Math.round(cssH * dpr)));

      if (st.offCtx && (st.dirty || st.offscreen.width !== pxW || st.offscreen.height !== pxH)) {
        st.offscreen.width = pxW;
        st.offscreen.height = pxH;
        st.offscreen.style.width = `${cssW}px`;
        st.offscreen.style.height = `${cssH}px`;
        st.offCtx.setTransform(pxW / Math.max(1, cssW), 0, 0, pxH / Math.max(1, cssH), 0, 0);
        this.paintSnowDriftToOffscreen(st.offCtx, cols, st.occ, peakH, cssW, cssH, false);
        st.dirty = false;
      }

      const anchorX = ledge.isFixed
        ? ledge.fixedLeft
        : chartSlot
          ? (ledge.localLeft ?? 0)
          : ledge.docLeft;
      const anchorY = ledge.isFixed
        ? ledge.fixedTop
        : chartSlot
          ? (ledge.localTop ?? 0)
          : ledge.docTop;
      // Live animation / reveal / hover offset & opacity so snow moves in lockstep with every panel
      const { tx, ty, opacity } = ledges.getVisualState(ledge, nowMs);
      const prevOp = st.lastPlacedOpacity ?? 1;
      if (Math.abs(opacity - prevOp) > 0.004) {
        st.lastPlacedOpacity = opacity;
        st.offscreen.style.opacity =
          opacity <= 0.004 ? '0' : opacity >= 0.996 ? '1' : opacity.toFixed(3);
      }
      if (opacity <= 0.004) continue;

      // Seat compact caps right on the outer edge of the top border (never covering it)
      const seatOffset = ledge.isLarge ? 0 : -1;
      const drawX = anchorX + tx - CAP_PAD_X;
      const drawY = anchorY + ty - (peakH + CAP_PAD_TOP) + seatOffset;

      if (Math.abs(drawX - st.lastPlacedX) > 0.05 || Math.abs(drawY - st.lastPlacedY) > 0.05) {
        st.lastPlacedX = drawX;
        st.lastPlacedY = drawY;
        st.offscreen.style.transform = `translate3d(${drawX.toFixed(1)}px, ${drawY.toFixed(1)}px, 0)`;
      }
    }

    // 2) Anchored bottom row (`[data-row="bottom"]` / `.site-footer` in document coordinates)
    if (!settings.snowOnBottom) {
      if (physics.bottomOffscreen.parentElement) {
        physics.bottomOffscreen.remove();
        physics.bottomPlacedX = -99999;
        physics.bottomPlacedY = -99999;
      }
      return;
    }

    const bCols = physics.bottomCols;
    let bMax = 0;
    for (let i = 0; i < bCols.length; i++) {
      if (bCols[i] > bMax) bMax = bCols[i];
    }

    if (bMax < SNOW_EPSILON) {
      if (physics.bottomOffscreen.parentElement) {
        physics.bottomOffscreen.remove();
        physics.bottomPlacedX = -99999;
        physics.bottomPlacedY = -99999;
      }
      return;
    }

    if (physics.bottomOffscreen.parentElement !== decor.driftHost) {
      physics.bottomOffscreen.style.zIndex = '2';
      decor.driftHost.appendChild(physics.bottomOffscreen);
    }

    const bottomRow = ledges.getBottomRow();
    const peakH = Math.ceil(physics.getBottomMaxH() * 1.32);
    const cssW = Math.max(1, Math.ceil(physics.docWidth));
    const cssH = peakH + CAP_PAD_TOP + 6;
    const pxW = Math.max(1, Math.min(8192, Math.round(cssW * dpr)));
    const pxH = Math.max(1, Math.min(8192, Math.round(cssH * dpr)));

    if (
      physics.bottomOffCtx &&
      (physics.bottomDirty ||
        physics.bottomOffscreen.width !== pxW ||
        physics.bottomOffscreen.height !== pxH)
    ) {
      physics.bottomOffscreen.width = pxW;
      physics.bottomOffscreen.height = pxH;
      physics.bottomOffscreen.style.width = `${cssW}px`;
      physics.bottomOffscreen.style.height = `${cssH}px`;
      physics.bottomOffCtx.setTransform(
        pxW / Math.max(1, cssW),
        0,
        0,
        pxH / Math.max(1, cssH),
        0,
        0
      );
      this.paintSnowDriftToOffscreen(physics.bottomOffCtx, bCols, null, peakH, cssW, cssH, true);
      physics.bottomDirty = false;
    }

    const drawX = 0;
    const drawY = bottomRow.docTop - (peakH + CAP_PAD_TOP);
    if (
      Math.abs(drawX - physics.bottomPlacedX) > 0.2 ||
      Math.abs(drawY - physics.bottomPlacedY) > 0.2
    ) {
      physics.bottomPlacedX = drawX;
      physics.bottomPlacedY = drawY;
      physics.bottomOffscreen.style.transform = `translate3d(0px, ${drawY.toFixed(1)}px, 0)`;
    }
  }

  private getOrCreateObjNode(id: number, host: HTMLElement): ObjCanvasEntry {
    let entry = this.objNodes.get(id);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.className = 'ny-obj-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      const ctx = canvas.getContext('2d');
      host.appendChild(canvas);
      entry = {
        canvas,
        ctx,
        lastX: -99999,
        lastY: -99999,
        lastRot: 0,
        lastScale: 1,
        lastW: 0,
        lastH: 0,
        lastKey: '',
      };
      this.objNodes.set(id, entry);
    } else if (entry.canvas.parentElement !== host) {
      host.appendChild(entry.canvas);
      entry.lastX = -99999;
      entry.lastY = -99999;
    }
    return entry;
  }

  private syncDocumentObjects(
    decor: NewYearDecorDOM,
    physics: NewYearPhysics,
    ledges: LedgeManager,
    _scrollY: number,
    dpr: number
  ) {
    const totalCount =
      physics.trees.length + physics.snowballs.length + physics.snowmen.length;
    if (totalCount === 0 && this.objNodes.size === 0) return;

    const seen = new Set<number>();
    const activeLedges = ledges.getActiveLedges();
    const resolveObjMount = (
      host: HTMLElement | 'bottom' | null,
      dragging: boolean,
      pushedOff: boolean | undefined,
      docX: number,
      docY: number,
      hostRelX: number,
      yOffset = 0
    ): { parent: HTMLElement; x: number; y: number } => {
      if (!dragging && !pushedOff && host instanceof HTMLElement) {
        for (let k = 0; k < activeLedges.length; k++) {
          const l = activeLedges[k];
          if (l.el === host && l.scrollSlotEl && l.scrollSlotEl.isConnected) {
            return {
              parent: l.scrollSlotEl,
              x: (l.localLeft ?? 0) + hostRelX,
              y: (l.localTop ?? 0) + yOffset,
            };
          }
        }
      }
      return { parent: decor.objHost, x: docX, y: docY };
    };

    // 1) Christmas trees (completely static: drawn once per size, zero time-based animations!)
    for (let i = 0; i < physics.trees.length; i++) {
      const tr = physics.trees[i];
      seen.add(tr.id);
      const mount = resolveObjMount(tr.host, tr.dragging, tr.pushedOff, tr.x, tr.y, tr.hostRelX, 0);
      const entry = this.getOrCreateObjNode(tr.id, mount.parent);

      const cssWTree = Math.ceil(tr.width * 1.9 + 34);
      const cssHTree = Math.ceil(tr.height * 1.25 + 32);
      const originXTree = cssWTree * 0.5;
      const originYTree = cssHTree - 10;
      const key = `tr:${cssWTree}:${cssHTree}:${tr.width.toFixed(1)}:${tr.height.toFixed(1)}`;

      if (entry.lastKey !== key) {
        entry.lastKey = key;
        if (this.prepareObjCanvas(entry, cssWTree, cssHTree, dpr) && entry.ctx) {
          this.drawTreeLocal(entry.ctx, originXTree, originYTree, tr);
        }
      }

      entry.canvas.style.zIndex = tr.dragging ? '8' : '3';
      this.placeObjCanvas(
        entry,
        mount.x - originXTree,
        mount.y - originYTree,
        tr.pushedOff ? tr.rot || 0 : 0,
        tr.scale ?? 1
      );
    }

    // 2) Snowballs
    for (let i = 0; i < physics.snowballs.length; i++) {
      const b = physics.snowballs[i];
      seen.add(b.id);
      const mount = resolveObjMount(
        b.host,
        b.dragging,
        b.pushedOff,
        b.x,
        b.y,
        b.hostRelX,
        -b.radius
      );
      const entry = this.getOrCreateObjNode(b.id, mount.parent);
      const pad = 16;
      const cssW = Math.ceil(b.radius * 2.25 + pad * 2);
      const cssH = cssW;
      const originX = cssW * 0.5;
      const originY = cssH * 0.5;
      const bSquash = b.squash || 0;
      const rejectBucket = Math.round(Math.min(1, (b.rejectFlashTimer || 0) / 0.4) * 5);
      const key = `sb:${b.radius.toFixed(1)}:${b.rotation.toFixed(2)}:${bSquash.toFixed(3)}:${rejectBucket}`;

      if (entry.lastKey !== key) {
        entry.lastKey = key;
        if (this.prepareObjCanvas(entry, cssW, cssH, dpr) && entry.ctx) {
          this.drawSnowballLocal(entry.ctx, originX, originY, b);
        }
      }

      entry.canvas.style.zIndex = b.dragging ? '9' : '6';
      this.placeObjCanvas(entry, mount.x - originX, mount.y - originY, 0, b.scale ?? 1);
    }

    // 3) Snowmen (completely static: drawn once per shape, zero time-based animations!)
    for (let i = 0; i < physics.snowmen.length; i++) {
      const sm = physics.snowmen[i];
      seen.add(sm.id);
      const mount = resolveObjMount(sm.host, sm.dragging, sm.pushedOff, sm.x, sm.y, sm.hostRelX, 0);
      const entry = this.getOrCreateObjNode(sm.id, mount.parent);
      const maxR = Math.max(...sm.tiers);
      const totalH =
        sm.tiers.reduce((acc, r, idx) => acc + r * (idx === 0 ? 2 : 1.62), 0) +
        sm.tiers[sm.tiers.length - 1] * 2.2;
      const padBottom = Math.max(10, Math.ceil(maxR * 0.22));
      const cssW = Math.ceil(maxR * 5.2 + 30);
      const cssH = Math.ceil(totalH + padBottom + 24);
      const originX = cssW * 0.5;
      const originY = cssH - padBottom;
      const key = `sm:${sm.tiers.map((t) => t.toFixed(1)).join(',')}:${sm.hatStyle}:${sm.scarfColor}:${sm.noseDir}`;

      if (entry.lastKey !== key) {
        entry.lastKey = key;
        if (this.prepareObjCanvas(entry, cssW, cssH, dpr) && entry.ctx) {
          this.drawSnowmanLocal(entry.ctx, originX, originY, sm);
        }
      }

      entry.canvas.style.zIndex = sm.dragging ? '8' : '5';
      this.placeObjCanvas(
        entry,
        mount.x - originX,
        mount.y - originY,
        sm.pushedOff ? sm.rot || 0 : 0,
        sm.scale ?? 1
      );
    }

    // Cleanup removed objects
    for (const [id, entry] of this.objNodes.entries()) {
      if (!seen.has(id)) {
        entry.canvas.remove();
        this.objNodes.delete(id);
      }
    }
  }

  private prepareObjCanvas(
    entry: ObjCanvasEntry,
    cssW: number,
    cssH: number,
    dpr: number
  ): boolean {
    if (!entry.ctx) return false;
    const safeCssW = Math.max(1, cssW);
    const safeCssH = Math.max(1, cssH);
    const pxW = Math.max(1, Math.min(8192, Math.round(safeCssW * dpr)));
    const pxH = Math.max(1, Math.min(8192, Math.round(safeCssH * dpr)));
    if (entry.canvas.width !== pxW || entry.canvas.height !== pxH) {
      entry.canvas.width = pxW;
      entry.canvas.height = pxH;
      entry.canvas.style.width = `${safeCssW}px`;
      entry.canvas.style.height = `${safeCssH}px`;
    }
    entry.ctx.setTransform(pxW / safeCssW, 0, 0, pxH / safeCssH, 0, 0);
    entry.ctx.clearRect(0, 0, safeCssW, safeCssH);
    return true;
  }

  private placeObjCanvas(entry: ObjCanvasEntry, x: number, y: number, rot = 0, scale = 1) {
    if (
      Math.abs(x - entry.lastX) > 0.2 ||
      Math.abs(y - entry.lastY) > 0.2 ||
      Math.abs(rot - entry.lastRot) > 0.3 ||
      Math.abs(scale - entry.lastScale) > 0.005
    ) {
      entry.lastX = x;
      entry.lastY = y;
      entry.lastRot = rot;
      entry.lastScale = scale;
      entry.canvas.style.transform =
        rot !== 0 || scale !== 1
          ? `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`
          : `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  }

  private drawFlakes(ctx: CanvasRenderingContext2D, physics: NewYearPhysics, layer: 0 | 1 | 2) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < physics.flakes.length; i++) {
      const f = physics.flakes[i];
      if (f.caught || f.layer !== layer) continue;
      ctx.globalAlpha = f.alpha;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawShedParticles(
    ctx: CanvasRenderingContext2D,
    physics: NewYearPhysics,
    scrollY: number,
    viewportH: number
  ) {
    if (physics.shedParticles.length === 0) return;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < physics.shedParticles.length; i++) {
      const p = physics.shedParticles[i];
      const vy = p.y - scrollY;
      if (vy < -24 || vy > viewportH + 24) continue;
      const fade = 1 - Math.max(0, (p.life / p.maxLife - 0.72) / 0.28);
      ctx.globalAlpha = p.alpha * fade;
      ctx.beginPath();
      ctx.arc(p.x, vy, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private paintSnowDriftToOffscreen(
    octx: CanvasRenderingContext2D,
    cols: Float32Array,
    occ: Uint8Array | null,
    peakH: number,
    canvasW: number,
    canvasH: number,
    isBottom: boolean
  ) {
    octx.clearRect(0, 0, canvasW, canvasH);
    const baseY = peakH + CAP_PAD_TOP;
    const offsetX = isBottom ? 0 : CAP_PAD_X;
    const len = cols.length;

    let i = 0;
    while (i < len) {
      while (i < len && ((occ && occ[i]) || cols[i] < SNOW_EPSILON)) i++;
      if (i >= len) break;
      const start = i;
      while (i < len && !(occ && occ[i]) && cols[i] >= SNOW_EPSILON) i++;
      const end = i - 1;
      if (end <= start) continue;

      const startX = offsetX + start * COL_STEP;
      const endX = offsetX + end * COL_STEP;
      const segCols = end - start + 1;
      const taperSpan = Math.min(DRIFT_EDGE_TAPER_COLS, Math.max(1, Math.floor(segCols / 2)));
      const getTaper = (c: number) => {
        if (isBottom) {
          // Softly taper down only at viewport boundaries or internal gaps
          const leftDist = c - start;
          const rightDist = end - c;
          const edgeDist = Math.min(leftDist, rightDist);
          if (start > 0 && leftDist < taperSpan) {
            return Math.sin(((leftDist + 0.5) / (taperSpan + 0.5)) * (Math.PI / 2));
          }
          if (end < len - 1 && rightDist < taperSpan) {
            return Math.sin(((rightDist + 0.5) / (taperSpan + 0.5)) * (Math.PI / 2));
          }
          if (edgeDist === 0 && (start === 0 || end === len - 1)) return 0.92;
          return 1;
        }
        const edgeDist = Math.min(c - start, end - c);
        if (edgeDist < taperSpan) {
          // Smooth quarter-sine ramp from 0 -> 1 so snow gently tapers down at every edge/border
          return Math.sin(((edgeDist + 0.35) / (taperSpan + 0.35)) * (Math.PI / 2));
        }
        return 1;
      };

      const startY = baseY - cols[start] * getTaper(start);
      const secondX = offsetX + (start + 1) * COL_STEP;
      const secondY = baseY - cols[start + 1] * getTaper(start + 1);
      const endY = baseY - cols[end] * getTaper(end);

      octx.save();
      if (!isBottom) {
        // Clip strictly above the seat line so shadow / stroke never bleed over the button's top border
        octx.beginPath();
        octx.rect(0, 0, canvasW, baseY);
        octx.clip();
      }

      const traceRidge = () => {
        octx.beginPath();
        octx.moveTo(startX, baseY);
        octx.quadraticCurveTo(startX, startY, (startX + secondX) * 0.5, (startY + secondY) * 0.5);
        for (let c = start + 1; c < end; c++) {
          const x = offsetX + c * COL_STEP;
          const y = baseY - cols[c] * getTaper(c);
          const nx = offsetX + (c + 1) * COL_STEP;
          const ny = baseY - cols[c + 1] * getTaper(c + 1);
          octx.quadraticCurveTo(x, y, (x + nx) * 0.5, (y + ny) * 0.5);
        }
        octx.quadraticCurveTo(endX, endY, endX, baseY);
      };

      traceRidge();
      octx.lineTo(startX, baseY);
      octx.closePath();

      octx.shadowColor = 'rgba(18, 34, 58, 0.28)';
      octx.shadowBlur = 4;
      octx.shadowOffsetY = 2;

      const grad = octx.createLinearGradient(0, baseY - peakH, 0, baseY + 3);
      if (isBottom) {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.85, '#f7fbff');
        grad.addColorStop(1, '#eaf4ff');
      } else {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.62, '#f5faff');
        grad.addColorStop(1, '#d4e8ff');
      }
      octx.fillStyle = grad;
      octx.fill();

      octx.shadowColor = 'transparent';
      octx.lineWidth = 0.9;
      octx.strokeStyle = isBottom ? 'rgba(165, 200, 232, 0.52)' : 'rgba(130, 165, 200, 0.45)';
      // Only the upper snow ridge gets an outline (never along the baseY seat line)
      traceRidge();
      octx.stroke();
      octx.restore();
    }
  }

  private drawSnowballLocal(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    b: Snowball
  ) {
    const r = Number.isFinite(b.radius) && b.radius > 0.5 ? b.radius : 7;
    ctx.save();
    ctx.translate(ox, oy);
    const sq = b.squash || 0;
    if (Math.abs(sq) > 0.002) {
      ctx.scale(1 + sq * 0.3, 1 - sq * 0.26);
    }

    ctx.shadowColor = 'rgba(18, 30, 48, 0.34)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 3;

    const grad = ctx.createRadialGradient(
      -r * 0.32,
      -r * 0.32,
      r * 0.12,
      0,
      0,
      r
    );
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.65, '#f0f7ff');
    grad.addColorStop(1, '#c6dcf4');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = 'transparent';
    const rejectAlpha = Math.min(1, Math.max(0, (b.rejectFlashTimer || 0) / 0.4));
    if (rejectAlpha > 0.02) {
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = `rgba(235, 58, 72, ${(rejectAlpha * 0.88).toFixed(3)})`;
    } else {
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(150, 185, 218, 0.55)';
    }
    ctx.stroke();

    ctx.rotate(b.rotation);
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
  }

  private drawSnowmanLocal(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    sm: Snowman
  ) {
    ctx.save();
    ctx.translate(ox, oy);

    const centers: { cy: number; r: number }[] = [];
    let curY = 0;
    for (let i = 0; i < sm.tiers.length; i++) {
      const r = sm.tiers[i];
      const cy = i === 0 ? -r : curY - r * 0.72;
      centers.push({ cy, r });
      curY = cy - r * 0.9;
    }

    const torso = centers.length === 3 ? centers[1] : centers[0];
    const head = centers[centers.length - 1];
    const belowHead = centers.length >= 2 ? centers[centers.length - 2] : head;

    // 1) Static stick arms behind body
    ctx.strokeStyle = '#5c3621';
    ctx.lineWidth = Math.max(2, torso.r * 0.095);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-torso.r * 0.86, torso.cy - torso.r * 0.06);
    ctx.lineTo(-torso.r * 1.62, torso.cy - torso.r * 0.42);
    ctx.moveTo(-torso.r * 1.36, torso.cy - torso.r * 0.3);
    ctx.lineTo(-torso.r * 1.58, torso.cy - torso.r * 0.64);
    ctx.moveTo(torso.r * 0.86, torso.cy - torso.r * 0.06);
    ctx.lineTo(torso.r * 1.62, torso.cy - torso.r * 0.42);
    ctx.moveTo(torso.r * 1.36, torso.cy - torso.r * 0.3);
    ctx.lineTo(torso.r * 1.58, torso.cy - torso.r * 0.64);
    ctx.stroke();

    const drawSnowSphere = (t: { cy: number; r: number }) => {
      const trR = Number.isFinite(t.r) && t.r > 0.5 ? t.r : 6;
      ctx.save();
      ctx.shadowColor = 'rgba(18, 30, 48, 0.32)';
      ctx.shadowBlur = Math.max(5, trR * 0.25);
      ctx.shadowOffsetY = Math.max(2, trR * 0.08);
      const g = ctx.createRadialGradient(-trR * 0.3, t.cy - trR * 0.3, trR * 0.1, 0, t.cy, trR);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.7, '#eef6ff');
      g.addColorStop(1, '#c3daf2');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, t.cy, trR, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(145, 180, 215, 0.55)';
      ctx.lineWidth = Math.max(1, trR * 0.045);
      ctx.stroke();
      ctx.restore();
    };

    // 2) Body spheres & coal buttons
    for (let i = 0; i < centers.length - 1; i++) {
      drawSnowSphere(centers[i]);
    }
    ctx.fillStyle = '#222429';
    for (let b = -1; b <= 1; b++) {
      ctx.beginPath();
      ctx.arc(
        0,
        torso.cy + b * Math.max(4, torso.r * 0.33),
        Math.max(1.6, torso.r * 0.11),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // 3) Head sphere (drawn before scarf wrap so scarf hugs the neck cleanly under the chin,
    //    and face features are drawn after so the scarf never obscures the mouth/nose/eyes)
    drawSnowSphere(head);

    // 4) Proportional curved scarf wrapping snugly around the neck junction
    const centerDist = Math.max(1, belowHead.cy - head.cy);
    const neckDy =
      centers.length >= 2
        ? Math.max(
            head.r * 0.45,
            Math.min(
              head.r * 0.92,
              (centerDist * centerDist + head.r * head.r - belowHead.r * belowHead.r) /
                (2 * centerDist)
            )
          )
        : head.r * 0.78;
    const neckY = head.cy + neckDy;
    const neckChordHalfW = Math.sqrt(Math.max(head.r * head.r * 0.28, head.r * head.r - neckDy * neckDy));
    // Clamp band strictly to neck silhouette so edges never float outside the snowman
    const bandHalfW = Math.min(head.r * 0.96, Math.max(head.r * 0.62, neckChordHalfW * 1.03));
    const bandH = Math.max(SCARF_BAND_MIN_PX, head.r * SCARF_BAND_HEIGHT_RATIO);
    const curveSag = Math.max(1.2, head.r * SCARF_CURVE_SAG_RATIO);
    const tailSide = sm.noseDir === -1 ? -1 : 1;
    const knotX = tailSide * bandHalfW * 0.42;
    const knotY = neckY + curveSag * 0.55;
    const tailW = Math.max(SCARF_TAIL_MIN_WIDTH_PX, head.r * SCARF_TAIL_WIDTH_RATIO);
    const tailLen = Math.max(6, Math.min(belowHead.r * 1.25, head.r * SCARF_TAIL_LENGTH_RATIO));

    ctx.save();
    // 4a) Continuous hanging tail emerging smoothly from inside the knot down across the body
    const tailTopX = knotX;
    const tailTopY = knotY - bandH * 0.15;
    const tailTipX = knotX + tailSide * (tailW * 0.45 + tailLen * 0.16);
    const tailTipY = knotY + tailLen;
    const tailHalfWTop = tailW * 0.46;
    const tailHalfWBot = tailW * 0.56;

    ctx.shadowColor = 'rgba(20, 12, 16, 0.24)';
    ctx.shadowBlur = Math.max(2, head.r * 0.12);
    ctx.shadowOffsetY = Math.max(1, head.r * 0.05);

    ctx.fillStyle = sm.scarfColor;
    ctx.beginPath();
    ctx.moveTo(tailTopX - tailHalfWTop, tailTopY);
    ctx.quadraticCurveTo(
      tailTopX - tailHalfWTop + tailSide * tailLen * 0.06,
      tailTopY + tailLen * 0.55,
      tailTipX - tailHalfWBot,
      tailTipY - tailW * 0.14
    );
    ctx.quadraticCurveTo(
      tailTipX,
      tailTipY + tailW * 0.24,
      tailTipX + tailHalfWBot,
      tailTipY - tailW * 0.04
    );
    ctx.quadraticCurveTo(
      tailTopX + tailHalfWTop + tailSide * tailLen * 0.08,
      tailTopY + tailLen * 0.52,
      tailTopX + tailHalfWTop,
      tailTopY
    );
    ctx.closePath();
    ctx.fill();

    // Subtle knit stripes near the hanging tail tip (visible when snowman isn't tiny)
    ctx.shadowColor = 'transparent';
    if (tailLen >= 9) {
      ctx.strokeStyle = SCARF_STRIPE_COLOR;
      ctx.lineWidth = Math.max(1, bandH * 0.22);
      ctx.lineCap = 'butt';
      const stripeFrac1 = 0.68;
      const stripeFrac2 = 0.84;
      for (const f of [stripeFrac1, stripeFrac2]) {
        const sx = tailTopX + (tailTipX - tailTopX) * f;
        const sy = tailTopY + (tailTipY - tailTopY) * f;
        const hw = tailHalfWTop + (tailHalfWBot - tailHalfWTop) * f;
        ctx.beginPath();
        ctx.moveTo(sx - hw * 0.88, sy - tailSide * hw * 0.08);
        ctx.lineTo(sx + hw * 0.88, sy + tailSide * hw * 0.08);
        ctx.stroke();
      }
    }

    // 4b) Curved neck collar band hugging the spherical junction under the chin
    const bandTopY = neckY - bandH * 0.42;
    const bandBotY = neckY + bandH * 0.58;
    ctx.shadowColor = 'rgba(20, 12, 16, 0.22)';
    ctx.shadowBlur = Math.max(2, head.r * 0.12);
    ctx.shadowOffsetY = Math.max(1, head.r * 0.05);

    ctx.fillStyle = sm.scarfColor;
    ctx.beginPath();
    ctx.moveTo(-bandHalfW, bandTopY);
    ctx.quadraticCurveTo(0, bandTopY + curveSag, bandHalfW, bandTopY);
    ctx.quadraticCurveTo(
      bandHalfW + bandH * 0.16,
      (bandTopY + bandBotY) * 0.5,
      bandHalfW,
      bandBotY
    );
    ctx.quadraticCurveTo(0, bandBotY + curveSag, -bandHalfW, bandBotY);
    ctx.quadraticCurveTo(
      -bandHalfW - bandH * 0.16,
      (bandTopY + bandBotY) * 0.5,
      -bandHalfW,
      bandTopY
    );
    ctx.closePath();
    ctx.fill();

    // Soft highlight & bottom crease for 3D knit volume
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = Math.max(0.8, bandH * 0.14);
    ctx.beginPath();
    ctx.moveTo(-bandHalfW * 0.86, bandTopY + bandH * 0.22);
    ctx.quadraticCurveTo(0, bandTopY + bandH * 0.22 + curveSag, bandHalfW * 0.86, bandTopY + bandH * 0.22);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(40, 8, 12, 0.22)';
    ctx.lineWidth = Math.max(0.8, bandH * 0.14);
    ctx.beginPath();
    ctx.moveTo(-bandHalfW * 0.9, bandBotY - bandH * 0.08);
    ctx.quadraticCurveTo(0, bandBotY - bandH * 0.08 + curveSag, bandHalfW * 0.9, bandBotY - bandH * 0.08);
    ctx.stroke();

    // 4c) Seamless knot anchoring the hanging tail right onto the collar
    const knotRx = Math.max(1.8, tailW * 0.62);
    const knotRy = Math.max(1.6, bandH * 0.64);
    ctx.fillStyle = sm.scarfColor;
    ctx.beginPath();
    ctx.ellipse(knotX, knotY + bandH * 0.08, knotRx, knotRy, tailSide * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40, 8, 12, 0.26)';
    ctx.lineWidth = Math.max(0.8, head.r * 0.045);
    ctx.stroke();
    ctx.restore();

    // 5) Face features (always drawn cleanly above the scarf)
    ctx.fillStyle = '#1b1d22';
    const eyeY = head.cy - head.r * 0.18;
    const eyeDx = head.r * 0.34;
    ctx.beginPath();
    ctx.arc(-eyeDx, eyeY, Math.max(1.6, head.r * 0.13), 0, Math.PI * 2);
    ctx.arc(eyeDx, eyeY, Math.max(1.6, head.r * 0.13), 0, Math.PI * 2);
    ctx.fill();

    for (let s = -2; s <= 2; s++) {
      const a = (s / 2) * 0.65;
      ctx.beginPath();
      ctx.arc(
        Math.sin(a) * head.r * 0.42,
        head.cy + head.r * 0.2 + Math.cos(a) * head.r * 0.14,
        Math.max(1.1, head.r * 0.078),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    const noseY = head.cy + head.r * 0.04;
    const noseHalfH = Math.max(2.2, head.r * 0.14);
    ctx.fillStyle = '#ff7a1a';
    ctx.beginPath();
    ctx.moveTo(0, noseY - noseHalfH);
    ctx.lineTo(sm.noseDir * (head.r * 0.88), noseY + noseHalfH * 0.22);
    ctx.lineTo(0, noseY + noseHalfH);
    ctx.closePath();
    ctx.fill();

    // 6) Static hat (using cross-browser drawRoundRectPath)
    if (sm.hatStyle === 'tophat') {
      const hatBaseY = head.cy - head.r * 0.7;
      const brimHalfW = head.r * 0.98;
      const brimH = Math.max(4.2, head.r * 0.22);
      const crownHalfW = head.r * 0.66;
      const crownH = head.r * 1.02;
      const ribbonH = Math.max(3.2, head.r * 0.18);

      ctx.fillStyle = '#202227';
      drawRoundRectPath(
        ctx,
        -crownHalfW,
        hatBaseY - brimH * 0.35 - crownH,
        crownHalfW * 2,
        crownH,
        Math.max(2.5, head.r * 0.14)
      );
      ctx.fill();

      ctx.fillStyle = sm.scarfColor;
      ctx.fillRect(-crownHalfW, hatBaseY - brimH * 0.42 - ribbonH, crownHalfW * 2, ribbonH);

      ctx.fillStyle = '#202227';
      drawRoundRectPath(ctx, -brimHalfW, hatBaseY - brimH * 0.5, brimHalfW * 2, brimH, brimH * 0.48);
      ctx.fill();
    } else {
      const hatBaseY = head.cy - head.r * 0.6;
      const domeR = head.r * 0.82;
      const cuffHalfW = head.r * 0.9;
      const cuffH = Math.max(4.5, head.r * 0.26);
      const pomR = Math.max(3.4, head.r * 0.21);

      ctx.fillStyle = sm.scarfColor;
      ctx.beginPath();
      ctx.arc(0, hatBaseY + head.r * 0.04, domeR, Math.PI, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, hatBaseY - domeR - pomR * 0.32, pomR, 0, Math.PI * 2);
      ctx.fill();

      drawRoundRectPath(ctx, -cuffHalfW, hatBaseY - cuffH * 0.45, cuffHalfW * 2, cuffH, cuffH * 0.5);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawTreeLocal(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    tr: ChristmasTree
  ) {
    ctx.save();
    ctx.translate(ox, oy);

    const h = tr.height;
    const w = tr.width;

    ctx.fillStyle = '#6b3e26';
    drawRoundRectPath(ctx, -w * 0.14, -h * 0.17, w * 0.28, h * 0.18, 2);
    ctx.fill();

    const tiers = [
      { yBot: -h * 0.14, yTop: -h * 0.56, halfW: w * 0.52, color: '#1b7a3d' },
      { yBot: -h * 0.38, yTop: -h * 0.78, halfW: w * 0.42, color: '#22944b' },
      { yBot: -h * 0.62, yTop: -h * 0.96, halfW: w * 0.3, color: '#2cb05a' },
    ];

    for (const tier of tiers) {
      ctx.save();
      ctx.shadowColor = 'rgba(10, 26, 18, 0.28)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = tier.color;
      ctx.beginPath();
      ctx.moveTo(0, tier.yTop);
      ctx.lineTo(tier.halfW, tier.yBot);
      ctx.quadraticCurveTo(0, tier.yBot + 4, -tier.halfW, tier.yBot);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = 'rgba(240, 250, 255, 0.8)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-tier.halfW * 0.85, tier.yBot - 1);
      ctx.lineTo(-tier.halfW * 0.55, tier.yBot + 1);
      ctx.moveTo(tier.halfW * 0.55, tier.yBot + 1);
      ctx.lineTo(tier.halfW * 0.85, tier.yBot - 1);
      ctx.stroke();
    }

    // Static decorative ornaments/lights (zero twinkling or time-based animation)
    const lights = [
      { x: -w * 0.22, y: -h * 0.26, c: '#ff4757' },
      { x: w * 0.18, y: -h * 0.3, c: '#ffd32a' },
      { x: 0, y: -h * 0.44, c: '#1e90ff' },
      { x: -w * 0.16, y: -h * 0.56, c: '#ff6b9d' },
      { x: w * 0.14, y: -h * 0.64, c: '#2ed573' },
      { x: -w * 0.06, y: -h * 0.78, c: '#ffd32a' },
    ];

    for (let idx = 0; idx < lights.length; idx++) {
      const l = lights[idx];
      ctx.save();
      ctx.globalAlpha = 0.38;
      ctx.fillStyle = l.c;
      ctx.beginPath();
      ctx.arc(l.x, l.y, 4.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = l.c;
      ctx.beginPath();
      ctx.arc(l.x, l.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    this.drawStar(ctx, 0, -h * 0.99, 6.2, '#ffd32a');
    ctx.restore();
  }

  private drawStar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    color: string
  ) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.shadowColor = '#ffd32a';
    ctx.shadowBlur = 9;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const outer = (i * Math.PI * 2) / 5 - Math.PI / 2;
      const inner = outer + Math.PI / 5;
      if (i === 0) ctx.moveTo(Math.cos(outer) * r, Math.sin(outer) * r);
      else ctx.lineTo(Math.cos(outer) * r, Math.sin(outer) * r);
      ctx.lineTo(Math.cos(inner) * r * 0.46, Math.sin(inner) * r * 0.46);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
