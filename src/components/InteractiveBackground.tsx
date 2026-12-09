import React, { useEffect, useRef } from 'react';
import { sound } from '../utils/sound';

interface Props {
  dark: boolean;
  partyMode?: boolean;
}

interface FloatingMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vRot: number;
  kind: 'star' | 'plus' | 'choco' | 'dot' | 'paw' | 'heart';
  color: string;
  depth: number;
}

interface ClickSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  rot: number;
  vRot: number;
  color: string;
  kind: 'star' | 'heart' | 'dot';
}

const LIGHT_COLORS = ['#cf4753', '#9e562e', '#d6873c', '#66341f', '#b8648f'];
const DARK_COLORS = ['#de5460', '#d68a45', '#cf936c', '#ead2bc', '#b56a40'];
const PARTY_COLORS = ['#e03e4b', '#eb933a', '#38c172', '#9797df', '#ff73b3', '#ffd166'];

export const InteractiveBackground: React.FC<Props> = ({
  dark,
  partyMode = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sparksRef = useRef<ClickSpark[]>([]);
  const mouseRef = useRef({ x: -1000, y: -1000, normX: 0, normY: 0, isTouch: false });
  const darkRef = useRef(dark);
  const partyRef = useRef(partyMode);

  useEffect(() => {
    darkRef.current = dark;
  }, [dark]);

  useEffect(() => {
    partyRef.current = partyMode;
  }, [partyMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = window.innerWidth;
    let height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isMobile = width < 768;
    const count = isMobile ? 24 : 46;
    const kinds: FloatingMote['kind'][] = ['star', 'paw', 'plus', 'choco', 'heart', 'dot'];
    const palette = darkRef.current ? DARK_COLORS : LIGHT_COLORS;

    const motes: FloatingMote[] = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 16,
      vy: -10 - Math.random() * 18,
      size: 4.2 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.78,
      kind: kinds[i % kinds.length],
      color: palette[i % palette.length],
      depth: 0.3 + Math.random() * 0.7,
    }));

    let lastResizeW = width;
    const onResize = () => {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      if (nextW === lastResizeW && Math.abs(nextH - height) < 120) return;
      lastResizeW = nextW;
      width = nextW;
      height = nextH;
      const d = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * d);
      canvas.height = Math.round(height * d);
      ctx.setTransform(d, 0, 0, d, 0, 0);
    };

    const onPointerMove = (e: PointerEvent) => {
      mouseRef.current.isTouch = e.pointerType === 'touch';
      mouseRef.current.x = e.clientX;
      mouseRef.current.y = e.clientY;
      mouseRef.current.normX = (e.clientX / Math.max(1, width) - 0.5) * 2;
      mouseRef.current.normY = (e.clientY / Math.max(1, height) - 0.5) * 2;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const target = e.target instanceof Element ? e.target : null;
      if (
        target &&
        !target.closest(
          'input, textarea, pre, code, [contenteditable="true"], p, li, h1, h2, h3, .rule-item, .org-desc-text, .org-fullname, .org-note-box, .price-row-title, .price-row-note, .stats-kpi-value, .stats-kpi-sub, .stats-chart-note, .stats-rate10-caption, .org-member-name, .org-member-user, .donor-card > div:last-child, .feature-pill-card > div:last-child, .art-caption > div'
        )
      ) {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) {
          sel.removeAllRanges();
        }
      }

      if (
        target &&
        !target.closest(
          'button, a, input, textarea, select, label, summary, video, audio, [role="button"], [role="radio"], [role="dialog"], .org-node, .org-detail-head, .partner-orb, .partners-stage-wrap, .art-card, .rule-item, .cmd-chip-clickable, .org-member-clickable, .boot-overlay, .lightbox-backdrop, .ny-ui-root, .ny-panel, .nyamka-pet-hitbox'
        )
      ) {
        sound.playClick();
      }

      // Lightweight tactile burst on click/tap (capped so rapid clicks stay silky smooth)
      if (sparksRef.current.length > 64) return;
      const colors = partyRef.current
        ? PARTY_COLORS
        : darkRef.current
          ? DARK_COLORS
          : LIGHT_COLORS;
      const burstCount = e.pointerType === 'touch' ? 6 : 8;
      const sparkKinds: ClickSpark['kind'][] = ['star', 'heart', 'dot'];
      for (let i = 0; i < burstCount; i++) {
        const ang = (i / burstCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
        const spd = 48 + Math.random() * 88;
        sparksRef.current.push({
          x: e.clientX,
          y: e.clientY,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 24,
          size: 3.5 + Math.random() * 3.8,
          alpha: 0.92,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 5,
          color: colors[i % colors.length],
          kind: sparkKinds[i % sparkKinds.length],
        });
      }
    };

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });

    const drawStar = (
      targetCtx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      r: number,
      rot: number
    ) => {
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.rotate(rot);
      targetCtx.beginPath();
      for (let i = 0; i < 5; i++) {
        const outerA = (i * Math.PI * 2) / 5 - Math.PI / 2;
        const innerA = outerA + Math.PI / 5;
        if (i === 0) targetCtx.moveTo(Math.cos(outerA) * r, Math.sin(outerA) * r);
        else targetCtx.lineTo(Math.cos(outerA) * r, Math.sin(outerA) * r);
        targetCtx.lineTo(Math.cos(innerA) * r * 0.45, Math.sin(innerA) * r * 0.45);
      }
      targetCtx.closePath();
      targetCtx.fill();
      targetCtx.restore();
    };

    const drawHeart = (
      targetCtx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      r: number,
      rot: number
    ) => {
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.rotate(rot * 0.35);
      const s = r * 0.11;
      targetCtx.beginPath();
      targetCtx.moveTo(0, 3.5 * s);
      targetCtx.bezierCurveTo(-5 * s, -1.5 * s, -9.5 * s, 2.5 * s, 0, 9.5 * s);
      targetCtx.bezierCurveTo(9.5 * s, 2.5 * s, 5 * s, -1.5 * s, 0, 3.5 * s);
      targetCtx.closePath();
      targetCtx.fill();
      targetCtx.restore();
    };

    const drawPaw = (cx: number, cy: number, r: number, rot: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot * 0.4);
      // Main pad
      ctx.beginPath();
      ctx.ellipse(0, r * 0.25, r * 0.58, r * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
      // 4 cute toes
      const toes = [
        { x: -r * 0.62, y: -r * 0.28, rx: r * 0.2, ry: r * 0.26, a: -0.35 },
        { x: -r * 0.22, y: -r * 0.56, rx: r * 0.2, ry: r * 0.28, a: -0.12 },
        { x: r * 0.22, y: -r * 0.56, rx: r * 0.2, ry: r * 0.28, a: 0.12 },
        { x: r * 0.62, y: -r * 0.28, rx: r * 0.2, ry: r * 0.26, a: 0.35 },
      ];
      for (const t of toes) {
        ctx.beginPath();
        ctx.ellipse(t.x, t.y, t.rx, t.ry, t.a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    let rafId = 0;
    let lastTime = performance.now();
    let smoothNormX = mouseRef.current.normX;
    let smoothNormY = mouseRef.current.normY;

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.0005, (now - lastTime) / 1000));
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      const follow = 1 - Math.exp(-16 * dt);
      const rawMx = mouseRef.current.x;
      const rawMy = mouseRef.current.y;
      smoothNormX += (mouseRef.current.normX - smoothNormX) * follow;
      smoothNormY += (mouseRef.current.normY - smoothNormY) * follow;

      const parX = smoothNormX * 16;
      const parY = smoothNormY * 16;
      const activePalette = partyRef.current
        ? PARTY_COLORS
        : darkRef.current
          ? DARK_COLORS
          : LIGHT_COLORS;

      // Subtle warm cursor aura on desktop (exact live coordinates, zero lag)
      if (!mouseRef.current.isTouch && rawMx > -200 && rawMy > -200) {
        const auraR = 165;
        const grad = ctx.createRadialGradient(rawMx, rawMy, 4, rawMx, rawMy, auraR);
        grad.addColorStop(
          0,
          darkRef.current ? 'rgba(222, 84, 96, 0.085)' : 'rgba(209, 67, 79, 0.07)'
        );
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(rawMx, rawMy, auraR, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let idx = 0; idx < motes.length; idx++) {
        const m = motes[idx];
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.rot += m.vRot * dt;

        if (m.y < -24) {
          m.y = height + 24;
          m.x = Math.random() * width;
        }
        if (m.x < -24) m.x = width + 24;
        if (m.x > width + 24) m.x = -24;

        const drawX = m.x + parX * m.depth;
        const drawY = m.y + parY * m.depth;

        const dx = drawX - rawMx;
        const dy = drawY - rawMy;
        const dist = Math.hypot(dx, dy);
        if (dist < 115 && dist > 1) {
          m.x += (dx / dist) * 58 * dt;
          m.y += (dy / dist) * 58 * dt;
        }

        const color = activePalette[idx % activePalette.length];
        ctx.save();
        ctx.globalAlpha = partyRef.current ? 0.36 : darkRef.current ? 0.24 : 0.22;
        ctx.fillStyle = color;
        ctx.strokeStyle = color;

        if (m.kind === 'star') {
          drawStar(ctx, drawX, drawY, m.size * 1.15, m.rot);
        } else if (m.kind === 'paw') {
          drawPaw(drawX, drawY, m.size * 1.35, m.rot);
        } else if (m.kind === 'heart') {
          drawHeart(ctx, drawX, drawY, m.size * 1.25, m.rot);
        } else if (m.kind === 'plus') {
          ctx.translate(drawX, drawY);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(-m.size, 0);
          ctx.lineTo(m.size, 0);
          ctx.moveTo(0, -m.size);
          ctx.lineTo(0, m.size);
          ctx.stroke();
        } else if (m.kind === 'choco') {
          ctx.translate(drawX, drawY);
          ctx.rotate(m.rot);
          ctx.fillRect(-m.size * 0.8, -m.size * 0.6, m.size * 1.6, m.size * 1.2);
        } else {
          ctx.beginPath();
          ctx.arc(drawX, drawY, m.size * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Tactile click burst sparks (rendered on background canvas behind cards & panels)
      for (let i = sparksRef.current.length - 1; i >= 0; i--) {
        const s = sparksRef.current[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 170 * dt;
        s.rot += s.vRot * dt;
        s.alpha -= 1.85 * dt;
        if (s.alpha <= 0) {
          sparksRef.current.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, s.alpha);
        ctx.fillStyle = s.color;
        if (s.kind === 'star') {
          drawStar(ctx, s.x, s.y, s.size * 1.35, s.rot);
        } else if (s.kind === 'heart') {
          drawHeart(ctx, s.x, s.y, s.size * 1.35, s.rot);
        } else {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.size * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      rafId = requestAnimationFrame(render);
    };

    const startLoop = () => {
      if (rafId || document.hidden) return;
      lastTime = performance.now();
      rafId = requestAnimationFrame(render);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        startLoop();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    startLoop();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
};
