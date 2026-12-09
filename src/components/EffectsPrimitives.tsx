import React, { useEffect, useRef, useState } from 'react';

// Smooth scroll-triggered reveal wrapper
export const RevealOnScroll: React.FC<{
  children: React.ReactNode;
  delayMs?: number;
  className?: string;
  style?: React.CSSProperties;
}> = ({ children, delayMs = 0, className = '', style }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(
    () => typeof window !== 'undefined' && typeof IntersectionObserver === 'undefined'
  );

  useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.intersectionRatio > 0) {
            setVisible(true);
            obs.disconnect();
            break;
          }
        }
      },
      { threshold: 0, rootMargin: '0px 0px 40px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [visible]);

  return (
    <div
      ref={ref}
      className={`reveal-block ${visible ? 'is-visible' : ''} ${className}`}
      style={{
        ...style,
        transitionDelay: visible ? undefined : `${delayMs}ms`,
      }}
    >
      {children}
    </div>
  );
};

// Interactive 3D mouse-tilt wrapper with soft specular shine
export const TiltCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  maxDeg?: number;
  onClick?: () => void;
}> = ({ children, className = '', style, maxDeg = 6, onClick }) => {
  const ref = useRef<HTMLDivElement | null>(null);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType === 'touch') return;
    const r = el.getBoundingClientRect();
    const nx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
    const ny = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
    const rotY = nx * maxDeg;
    const rotX = -ny * maxDeg;
    el.style.transform = `perspective(1200px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateY(-1.5px)`;
    el.style.setProperty('--glare-x', `${((nx + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty('--glare-y', `${((ny + 0.5) * 100).toFixed(1)}%`);
  };

  const handleLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = '';
  };

  return (
    <div
      ref={ref}
      className={`tilt-card ${className}`}
      style={style}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      onPointerCancel={handleLeave}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      {children}
    </div>
  );
};

// Animated count-up number
export const AnimatedCounter: React.FC<{ value: number; durationMs?: number }> = ({
  value,
  durationMs = 1100,
}) => {
  const safeValue = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (durationMs <= 0) {
      setDisplay(safeValue);
      return;
    }
    let start: number | null = null;
    let rafId = 0;
    const tick = (ts: number) => {
      if (start === null) start = ts;
      const p = Math.min(1, Math.max(0, (ts - start) / durationMs));
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(safeValue * eased));
      if (p < 1) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [safeValue, durationMs]);

  return <>{display.toLocaleString('ru-RU')}</>;
};

// Authentic melting chocolate drip SVG divider under header with glossy caramel specular highlights
export const ChocoDripSvg: React.FC = () => (
  <div className="choco-melt-wrap" aria-hidden="true">
    <svg
      viewBox="0 0 1440 28"
      preserveAspectRatio="none"
      style={{ width: '100%', height: 19, display: 'block' }}
    >
      <path
        d="M0,0 L1440,0 L1440,8 C1390,8 1380,24 1345,24 C1310,24 1300,7 1250,7 C1200,7 1190,19 1150,19 C1110,19 1095,6 1040,6 C985,6 975,26 935,26 C895,26 885,8 830,8 C775,8 765,20 725,20 C685,20 675,6 620,6 C565,6 555,25 515,25 C475,25 465,8 410,8 C355,8 345,18 305,18 C265,18 255,6 200,6 C145,6 135,23 95,23 C55,23 45,8 0,8 Z"
        fill="var(--border)"
      />
      {/* Glossy caramel shine arcs on largest chocolate droplets */}
      <path
        d="M89,14 Q95,20 102,15 M509,15 Q515,22 522,16 M929,16 Q935,23 942,17 M1339,14 Q1345,21 1352,15"
        fill="none"
        stroke="rgba(255, 240, 224, 0.34)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  </div>
);
