import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Box,
  Check,
  CircleDot,
  Copy,
  ExternalLink,
  FileText,
  Hand,
  Link2,
  RefreshCw,
  RotateCcw,
  Users,
} from 'lucide-react';
import type { PartnerServer, SiteData } from '../types';
import { Partners3DView } from '../components/Partners3DView';
import { isMobileViewport } from '../newyear/ledges';
import { NewYearMode } from '../newyear/newyear-mode';
import { sound } from '../utils/sound';
import { copyTextSafe } from '../utils/clipboard';
import { safeExternalUrl } from '../utils/url';

interface Props {
  data: SiteData;
}

type WeaponMode = 'none' | 'hand' | 'blackhole';

interface Moon {
  angle: number;
  speed: number;
  dist: number;
  size: number;
  color: string;
}

interface OrbNode {
  id: string;
  isCore: boolean;
  partner?: PartnerServer;
  x: number;
  y: number;
  vx: number;
  vy: number;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  radius: number;
  mass: number;
  attached: boolean;
  destroyed: boolean;
  tension: number;
  hasRing: boolean;
  ringTilt: number;
  ringColor: string;
  moons: Moon[];
}

interface SnapSpark {
  id: number;
  x: number;
  y: number;
  createdAt: number;
}

interface BlackHole {
  id: number;
  x: number;
  y: number;
  radius: number;
  stage: number;
  createdAt: number;
  duration: number;
  eternal: boolean;
}

interface DebrisParticle {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  createdAt: number;
}

const RING_RADII: number[][] = [
  [21, 25, 20, 24],
  [27, 32, 23, 29, 25, 31],
  [36, 28, 40, 24, 34, 29, 38],
];
const RING_COLORS = ['#e03e4b', '#aa3b3b', '#eb933a', '#cbb79c', '#a85b31'];
const MOON_COLORS = ['#ffe3e6', '#f7e2cf', '#eb933a', '#d99b72'];

export const PartnersPage: React.FC<Props> = ({ data }) => {
  const stageOuterRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const nodesRef = useRef<OrbNode[]>([]);
  const orbitRadiiRef = useRef<number[]>([]);
  const dragIdRef = useRef<string | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const sparksRef = useRef<SnapSpark[]>([]);
  const blackHolesRef = useRef<BlackHole[]>([]);
  const debrisRef = useRef<DebrisParticle[]>([]);
  const suckedElsRef = useRef<
    Map<
      HTMLElement,
      {
        ox: number;
        oy: number;
        eatRadius: number;
        tx: number;
        ty: number;
        vx: number;
        vy: number;
        rot: number;
        eaten: boolean;
      }
    >
  >(new Map());
  const singularityTimerRef = useRef<number | null>(null);
  const copiedPitchTimerRef = useRef<number | null>(null);
  const hoverClearTimerRef = useRef<number | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(0);
  const singularityActiveRef = useRef(false);
  const singularityEatenRef = useRef(false);
  const [, setTick] = useState(0);
  const [hoveredPartner, setHoveredPartner] = useState<PartnerServer | null>(null);
  const [pinnedPartner, setPinnedPartner] = useState<PartnerServer | null>(null);
  const [weapon, setWeapon] = useState<WeaponMode>(() => (isMobileViewport() ? 'none' : 'hand'));
  const [view3D, setView3D] = useState(false);
  const [showProgram, setShowProgram] = useState(false);
  const [copiedPitch, setCopiedPitch] = useState(false);
  const [singularity, setSingularity] = useState<{
    active: boolean;
    screenX: number;
    screenY: number;
    eaten: boolean;
  }>({ active: false, screenX: 0, screenY: 0, eaten: false });

  const activePartner = pinnedPartner || hoveredPartner;
  singularityActiveRef.current = singularity.active;
  singularityEatenRef.current = singularity.eaten;

  const corePartnerInfo: PartnerServer = {
    id: 'core',
    code: data.guild.vanityCode,
    name: data.guild.name,
    inviteUrl: data.guild.inviteUrl,
    iconUrl: data.guild.iconUrl,
    bannerUrl: data.guild.bannerUrl,
    memberCount: data.guild.memberCount,
    onlineCount: data.guild.onlineCount ?? 0,
    description: data.guild.description,
    index: -1,
  };

  const shatterOrb = (n: OrbNode, now: number, speedMult = 1) => {
    n.destroyed = true;
    n.attached = false;
    setPinnedPartner((prev) => (prev?.id === n.id ? null : prev));
    setHoveredPartner((prev) => (prev?.id === n.id ? null : prev));

    for (let k = 0; k < 14; k++) {
      const ang = (k / 14) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (2.5 + Math.random() * 6) * speedMult;
      debrisRef.current.push({
        id: ++seqRef.current,
        x: n.x,
        y: n.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3 + Math.random() * 5,
        color: k % 3 === 0 ? '#e03e4b' : k % 3 === 1 ? '#eb933a' : '#4a2416',
        createdAt: now,
      });
    }
  };

  const triggerPageSingularity = (bh: BlackHole) => {
    const rect = stageOuterRef.current?.getBoundingClientRect();
    const sx = rect ? rect.left + bh.x : window.innerWidth / 2;
    const sy = rect ? rect.top + bh.y : window.innerHeight / 2;

    setSingularity({ active: true, screenX: sx, screenY: sy, eaten: false });
    if (singularityTimerRef.current) window.clearTimeout(singularityTimerRef.current);
    singularityTimerRef.current = window.setTimeout(() => {
      setSingularity((prev) => (prev.active ? { ...prev, eaten: true } : prev));
    }, 1500);
  };

  const restoreUniverse = () => {
    if (singularityTimerRef.current) {
      window.clearTimeout(singularityTimerRef.current);
      singularityTimerRef.current = null;
    }
    for (const el of suckedElsRef.current.keys()) {
      el.style.transition = '';
      el.style.transform = '';
      el.style.opacity = '';
      el.style.pointerEvents = '';
    }
    suckedElsRef.current.clear();
    setSingularity({ active: false, screenX: 0, screenY: 0, eaten: false });
    blackHolesRef.current = [];
    NewYearMode.setBlackHoles([]);
    const r = stageRef.current?.getBoundingClientRect();
    if (r && r.width > 0 && r.height > 0) initLayout(r.width, r.height);
  };

  useEffect(() => {
    return () => {
      NewYearMode.setBlackHoles([]);
      if (singularityTimerRef.current) window.clearTimeout(singularityTimerRef.current);
      if (copiedPitchTimerRef.current) window.clearTimeout(copiedPitchTimerRef.current);
      if (hoverClearTimerRef.current) window.clearTimeout(hoverClearTimerRef.current);
      for (const el of suckedElsRef.current.keys()) {
        el.style.transition = '';
        el.style.transform = '';
        el.style.opacity = '';
        el.style.pointerEvents = '';
      }
      suckedElsRef.current.clear();
    };
  }, []);

  const initLayout = (width: number, height: number) => {
    const cx = width / 2;
    const cy = height / 2;
    const partners = data.partners.list;
    const minDim = Math.min(width, height);

    const coreRadius = 54;
    const nodes: OrbNode[] = [
      {
        id: 'core',
        isCore: true,
        x: cx,
        y: cy,
        vx: 0,
        vy: 0,
        orbitRadius: 0,
        orbitAngle: 0,
        orbitSpeed: 0,
        radius: coreRadius,
        mass: coreRadius * coreRadius * 4,
        attached: true,
        destroyed: false,
        tension: 0,
        hasRing: false,
        ringTilt: 0,
        ringColor: '#e03e4b',
        moons: [],
      },
    ];

    const ring0 = partners.slice(0, 4);
    const ring1 = partners.slice(4, 10);
    const ring2 = partners.slice(10);
    const rings = [ring0, ring1, ring2].filter((r) => r.length > 0);

    const rawRadii = [coreRadius + 64, coreRadius + 150, coreRadius + 252];
    const maxAllowed = minDim * 0.45;
    const largestOrbit = rawRadii[rings.length - 1] || 1;
    const fitScale = largestOrbit > maxAllowed ? maxAllowed / largestOrbit : 1;
    orbitRadiiRef.current = rings.map((_, idx) => rawRadii[idx] * fitScale);

    let globalIdx = 0;
    rings.forEach((ring, rIdx) => {
      const orbitRadius = orbitRadiiRef.current[rIdx];
      const baseSpeed = rIdx === 0 ? 0.0022 : rIdx === 1 ? 0.0015 : 0.001;

      ring.forEach((p, idxInRing) => {
        const baseR = RING_RADII[rIdx][idxInRing % RING_RADII[rIdx].length] ?? 25;
        const radius = Math.max(17, baseR * (fitScale < 0.85 ? 0.85 : 1));
        const orbitAngle =
          (idxInRing / Math.max(1, ring.length)) * Math.PI * 2 + rIdx * 0.55;
        const x = cx + Math.cos(orbitAngle) * orbitRadius;
        const y = cy + Math.sin(orbitAngle) * orbitRadius;

        // Fewer, cleaner rings (3 planets) & moons (4 planets) instead of cluttering every server
        const hasRing = globalIdx === 4 || globalIdx === 10 || globalIdx === 15;
        const moonCount =
          globalIdx === 1 || globalIdx === 6 || globalIdx === 12 || globalIdx === 16 ? 1 : 0;
        const moons: Moon[] = [];
        for (let m = 0; m < moonCount; m++) {
          moons.push({
            angle: m * Math.PI + globalIdx * 0.8,
            speed: 0.02,
            dist: radius + 10,
            size: 3.5,
            color: MOON_COLORS[globalIdx % MOON_COLORS.length],
          });
        }

        nodes.push({
          id: p.id,
          isCore: false,
          partner: p,
          x,
          y,
          vx: 0,
          vy: 0,
          orbitRadius,
          orbitAngle,
          orbitSpeed: baseSpeed,
          radius,
          mass: radius * radius,
          attached: true,
          destroyed: false,
          tension: 0,
          hasRing,
          ringTilt: ((globalIdx % 5) - 2) * 14,
          ringColor: RING_COLORS[globalIdx % RING_COLORS.length],
          moons,
        });
        globalIdx++;
      });
    });

    nodesRef.current = nodes;
  };

  useEffect(() => {
    if (view3D || showProgram) return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    initLayout(rect.width || 900, rect.height || 740);

    let rafId = 0;
    const step = () => {
      const box = stageRef.current?.getBoundingClientRect();
      const w = box?.width || 900;
      const h = box?.height || 740;
      const cx = w / 2;
      const cy = h / 2;
      const nodes = nodesRef.current;
      const core = nodes[0];
      const now = performance.now();

      sparksRef.current = sparksRef.current.filter((s) => now - s.createdAt < 450);
      const prevBhCount = blackHolesRef.current.length;
      blackHolesRef.current = blackHolesRef.current.filter(
        (bh) => bh.eternal || now - bh.createdAt < bh.duration
      );
      if (
        prevBhCount > 0 &&
        blackHolesRef.current.length === 0 &&
        suckedElsRef.current.size > 0 &&
        !singularityActiveRef.current
      ) {
        for (const el of suckedElsRef.current.keys()) {
          el.style.transition = '';
          el.style.transform = '';
          el.style.opacity = '';
          el.style.pointerEvents = '';
        }
        suckedElsRef.current.clear();
      }

      if (debrisRef.current.length > 0) {
        debrisRef.current = debrisRef.current.filter((d) => now - d.createdAt < 1100);
        for (const d of debrisRef.current) {
          d.x += d.vx;
          d.y += d.vy;
          d.vx *= 0.96;
          d.vy *= 0.96;
        }
      }

      if (dragIdRef.current && lastPointerRef.current) {
        const dragged = nodes.find((n) => n.id === dragIdRef.current);
        if (dragged && now - lastPointerRef.current.time > 40) {
          dragged.vx *= 0.55;
          dragged.vy *= 0.55;
        }
      }

      if (core && !core.destroyed && core.attached && dragIdRef.current !== core.id) {
        core.vx += (cx - core.x) * 0.06;
        core.vy += (cy - core.y) * 0.06;
      }

      // Black Holes: Hole.io-style proportional eating & growth!
      // Small black hole only eats small objects; each eaten object grows it proportionally to that object's size.
      const bhs = blackHolesRef.current;
      for (let i = 0; i < bhs.length; i++) {
        for (let j = i + 1; j < bhs.length; j++) {
          const a = bhs[i];
          const b = bhs[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist < a.radius + b.radius + 60) {
            const areaA = a.radius * a.radius;
            const areaB = b.radius * b.radius;
            a.x = (a.x * areaA + b.x * areaB) / (areaA + areaB);
            a.y = (a.y * areaA + b.y * areaB) / (areaA + areaB);
            a.stage = Math.max(a.stage, b.stage) + 1;
            a.radius = Math.min(2400, Math.hypot(a.radius, b.radius) + 3);
            a.createdAt = now;
            a.duration = Math.max(a.duration, 22000);
            if (a.radius >= 55) a.eternal = true;
            bhs.splice(j, 1);
            j--;
          }
        }
      }

      for (const bh of bhs) {
        const pullRange = Math.max(190, bh.radius * 5.2);
        const basePull = 0.55 + bh.radius * 0.018;

        for (const n of nodes) {
          if (n.destroyed) continue;
          // Sun (FluffyCore) gets pulled & eaten right alongside the rest of the servers!
          const requiredRadius = n.isCore ? 18 : n.radius * 0.92;
          const canEat = bh.radius >= requiredRadius;
          const dx = bh.x - n.x;
          const dy = bh.y - n.y;
          const dist = Math.hypot(dx, dy) || 0.01;

          if (canEat && dist < bh.radius + n.radius * 0.32) {
            shatterOrb(n, now, 0.45);
            bh.radius = Math.min(2400, Math.hypot(bh.radius, n.radius * 0.58) + 1.5);
            bh.createdAt = now;
            if (bh.radius >= 45) bh.eternal = true;
          } else if (dist < pullRange) {
            const norm = (pullRange - dist) / pullRange;
            // Steep cubic falloff: very slow pull at far distances, strong near the black hole
            const falloff = Math.pow(norm, 3.2);
            const weightFactor = canEat ? 1 : 0.14;
            const pull = falloff * basePull * weightFactor;
            const nx = dx / dist;
            const ny = dy / dist;
            n.vx += nx * pull - ny * pull * 0.4;
            n.vy += ny * pull + nx * pull * 0.4;
            if (canEat && dist < pullRange * 0.65) {
              n.attached = false;
              n.tension = 0;
            }
          }
        }
      }

      // Feed active 2D black holes to NewYearMode so ALL snow, snowmen, snowballs, trees & snowplow get sucked in!
      if (bhs.length > 0 && stageOuterRef.current) {
        const stageRect = stageOuterRef.current.getBoundingClientRect();
        const eatenWinter = NewYearMode.setBlackHoles(
          bhs.map((bh) => ({
            screenX: stageRect.left + bh.x,
            screenY: stageRect.top + bh.y,
            radius: bh.radius,
          }))
        );
        const primaryBh = bhs.reduce((best, cur) => (cur.radius > best.radius ? cur : best));
        if (eatenWinter.snowUnits > 0) {
          // Gentle visible growth from snowflakes & snowdrifts (~+1px per ~45 flakes, never runaway)
          primaryBh.radius = Math.min(2400, primaryBh.radius + eatenWinter.snowUnits * 0.022);
        }
        if (eatenWinter.objectRadii.length > 0) {
          for (const objR of eatenWinter.objectRadii) {
            primaryBh.radius = Math.min(
              2400,
              Math.hypot(primaryBh.radius, objR * 0.6) + 1.5
            );
          }
          primaryBh.createdAt = now;
          if (primaryBh.radius >= 45) primaryBh.eternal = true;
        }
      } else {
        NewYearMode.setBlackHoles([]);
      }

      // Proportional eating of page UI & text elements (slower pull when far away)
      if (!singularityActiveRef.current && stageOuterRef.current) {
        const mega = bhs.reduce<BlackHole | null>(
          (best, cur) => (!best || cur.radius > best.radius ? cur : best),
          null
        );
        if (mega && mega.radius >= 16) {
          const rect = stageOuterRef.current.getBoundingClientRect();
          const sx = rect.left + mega.x;
          const sy = rect.top + mega.y;
          const textPullRange = Math.max(260, mega.radius * 6.5);
          const allOrbsEaten = nodes.length > 0 && nodes.every((nd) => nd.destroyed);
          let otherDomRemaining = false;
          for (const [sEl, sSt] of suckedElsRef.current.entries()) {
            if (!sEl.classList.contains('partners-stage-wrap') && !sSt.eaten) {
              otherDomRemaining = true;
              break;
            }
          }
          const els = document.querySelectorAll<HTMLElement>(
            '.page-tag, .nav-pill, .brand-btn, .header-actions button, .header-actions a, .stage-actions-bar button, .arsenal-bar button, .partners-stage-hud, .mobile-nav-item, .mobile-bottom-nav, .ny-garland-bar, .page-head h1, .page-head p, .archive-card li, .archive-bar, .site-footer div, .arsenal-bar, .archive-card, .os-header, .site-footer, .partners-stage-wrap'
          );

          els.forEach((el, idx) => {
            if (el.hasAttribute('data-keep-alive') && !allOrbsEaten) {
              return;
            }
            if (
              el.classList.contains('partners-stage-wrap') &&
              (!allOrbsEaten || otherDomRemaining)
            ) {
              return;
            }
            if (el.closest('[data-singularity-overlay]')) return;
            if (!suckedElsRef.current.has(el)) {
              const r = el.getBoundingClientRect();
              const rawRadius = Math.sqrt(Math.max(100, r.width * r.height)) * 0.27;
              const eatRadius = el.classList.contains('partners-stage-wrap')
                ? 190
                : el.classList.contains('ny-garland-bar') || el.classList.contains('mobile-bottom-nav')
                  ? Math.min(70, Math.max(16, rawRadius))
                  : Math.max(16, rawRadius);
              suckedElsRef.current.set(el, {
                ox: r.left + r.width / 2,
                oy: r.top + r.height / 2,
                eatRadius,
                tx: 0,
                ty: 0,
                vx: 0,
                vy: 0,
                rot: 0,
                eaten: false,
              });
            }
            const st = suckedElsRef.current.get(el)!;
            if (st.eaten) return;

            if (mega.radius < st.eatRadius) return;

            const curX = st.ox + st.tx;
            const curY = st.oy + st.ty;
            const dx = sx - curX;
            const dy = sy - curY;
            const dist = Math.hypot(dx, dy) || 1;

            if (dist < Math.max(24, mega.radius * 0.72)) {
              st.eaten = true;
              el.style.transform = `translate(${(sx - st.ox).toFixed(1)}px, ${(sy - st.oy).toFixed(1)}px) scale(0) rotate(${st.rot.toFixed(1)}deg)`;
              el.style.opacity = '0';
              el.style.pointerEvents = 'none';
              mega.radius = Math.min(2400, Math.hypot(mega.radius, st.eatRadius * 0.62) + 2);
              mega.createdAt = now;
              if (mega.radius >= 45) mega.eternal = true;
              return;
            }

            if (dist < textPullRange) {
              const norm = (textPullRange - dist) / textPullRange;
              const sizeWeight = Math.max(0.35, 1 - st.eatRadius / 320);
              // Steep distance curve: far text drifts very slowly, speeds up as it gets close
              const accel = Math.pow(norm, 2.8) * (0.3 + mega.radius * 0.011) * sizeWeight;
              const nx = dx / dist;
              const ny = dy / dist;
              st.vx = st.vx * 0.89 + nx * accel;
              st.vy = st.vy * 0.89 + ny * accel;
              st.tx += st.vx;
              st.ty += st.vy;
              st.rot += (idx % 2 === 0 ? 1 : -1) * Math.pow(norm, 1.5) * (0.25 + mega.radius * 0.004);

              const origDist = Math.hypot(sx - st.ox, sy - st.oy) || 1;
              const progress = Math.min(1, 1 - dist / origDist);
              const sc = Math.max(0.05, 1 - progress * 0.9);
              const alpha = Math.max(0.05, 1 - progress * 0.9);
              el.style.transform = `translate(${st.tx.toFixed(1)}px, ${st.ty.toFixed(1)}px) scale(${sc.toFixed(2)}) rotate(${st.rot.toFixed(1)}deg)`;
              el.style.opacity = alpha.toFixed(2);
            }
          });
        }
      }

      for (let i = 1; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.destroyed) continue;

        for (const m of n.moons) {
          m.angle += m.speed;
        }

        const isDragged = dragIdRef.current === n.id;

        if (n.attached && core && !core.destroyed) {
          if (!isDragged) {
            n.orbitAngle += n.orbitSpeed;
          }

          const targetX = core.x + Math.cos(n.orbitAngle) * n.orbitRadius;
          const targetY = core.y + Math.sin(n.orbitAngle) * n.orbitRadius;

          const dx = n.x - core.x;
          const dy = n.y - core.y;
          const dist = Math.hypot(dx, dy) || 0.01;
          const distFromOrbit = Math.abs(dist - n.orbitRadius);
          const snapThreshold = 110;
          n.tension = Math.min(1, distFromOrbit / snapThreshold);

          const speed = Math.hypot(n.vx, n.vy);
          if (distFromOrbit > snapThreshold || (!isDragged && speed > 7.2)) {
            n.attached = false;
            n.tension = 0;
            sparksRef.current.push({
              id: ++seqRef.current,
              x: (core.x + n.x) / 2,
              y: (core.y + n.y) / 2,
              createdAt: now,
            });
          } else if (!isDragged) {
            n.vx += (targetX - n.x) * 0.01;
            n.vy += (targetY - n.y) * 0.01;
          }
        } else if (n.attached && core && core.destroyed) {
          // If FluffyCore was swallowed, all planets lose their anchor!
          n.attached = false;
          n.tension = 0;
        } else if (!n.attached && core && !core.destroyed) {
          n.tension = 0;
          if (isDragged) {
            const distToCore = Math.hypot(n.x - core.x, n.y - core.y);
            if (distToCore < core.radius + n.radius + 28) {
              n.attached = true;
              n.orbitAngle = Math.atan2(n.y - core.y, n.x - core.x);
            }
          }
        }
      }

      // Billiard collisions
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        if (a.destroyed) continue;
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          if (b.destroyed) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.01;
          const minDist = a.radius + b.radius + 4;

          if (dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minDist - dist;

            const aDragged = dragIdRef.current === a.id;
            const bDragged = dragIdRef.current === b.id;

            if (!aDragged && !bDragged) {
              const totalMass = a.mass + b.mass;
              a.x -= nx * overlap * (b.mass / totalMass);
              a.y -= ny * overlap * (b.mass / totalMass);
              b.x += nx * overlap * (a.mass / totalMass);
              b.y += ny * overlap * (a.mass / totalMass);
            } else if (aDragged && !bDragged) {
              b.x += nx * overlap;
              b.y += ny * overlap;
            } else if (!aDragged && bDragged) {
              a.x -= nx * overlap;
              a.y -= ny * overlap;
            }

            const effMassA = aDragged ? Math.min(a.mass, b.mass * 2.2) : a.mass;
            const effMassB = bDragged ? Math.min(b.mass, a.mass * 2.2) : b.mass;
            const invA = aDragged ? 0 : 1 / effMassA;
            const invB = bDragged ? 0 : 1 / effMassB;
            const invSum = invA + invB;

            if (invSum > 0) {
              const rvx = b.vx - a.vx;
              const rvy = b.vy - a.vy;
              const velAlongNormal = rvx * nx + rvy * ny;

              if (velAlongNormal < 0) {
                const restitution = 0.86;
                const jImpulse = (-(1 + restitution) * velAlongNormal) / invSum;

                if (!aDragged) {
                  a.vx -= jImpulse * invA * nx;
                  a.vy -= jImpulse * invA * ny;
                }
                if (!bDragged) {
                  b.vx += jImpulse * invB * nx;
                  b.vy += jImpulse * invB * ny;
                }
              }
            }
          }
        }
      }

      // Integrate positions
      for (const n of nodes) {
        if (n.destroyed || dragIdRef.current === n.id) continue;
        const damping = n.isCore ? 0.86 : n.attached ? 0.945 : 0.988;
        n.vx *= damping;
        n.vy *= damping;

        const spd = Math.hypot(n.vx, n.vy);
        if (spd > 24) {
          n.vx = (n.vx / spd) * 24;
          n.vy = (n.vy / spd) * 24;
        }

        n.x += n.vx;
        n.y += n.vy;

        const pad = n.radius + 6;
        const bounce = n.attached ? -0.7 : -0.86;
        if (n.x < pad) {
          n.x = pad;
          n.vx *= bounce;
        } else if (n.x > w - pad) {
          n.x = w - pad;
          n.vx *= bounce;
        }
        if (n.y < pad) {
          n.y = pad;
          n.vy *= bounce;
        } else if (n.y > h - pad) {
          n.y = h - pad;
          n.vy *= bounce;
        }
      }

      if (!singularityEatenRef.current) {
        setTick((v) => (v + 1) % 100000);
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);

    const onResize = () => {
      if (blackHolesRef.current.length > 0 || singularityActiveRef.current) return;
      const r = stageRef.current?.getBoundingClientRect();
      if (r && r.width > 100) initLayout(r.width, r.height);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      NewYearMode.setBlackHoles([]);
    };
  }, [data.partners.list, view3D, showProgram]);

  // Check if everything (all orbs + all UI/text elements) has been eaten
  const isAllEaten = (() => {
    const allOrbs =
      nodesRef.current.length > 0 && nodesRef.current.every((n) => n.destroyed);
    const tracked = Array.from(suckedElsRef.current.values());
    const allDom = tracked.length > 0 && tracked.every((st) => st.eaten);
    return allOrbs && allDom;
  })();

  // Trigger final Singularity automatically once EVERY planet, text, button, and frame has been eaten!
  // By that point the black hole has grown huge proportionally from eating everything on the page.
  useEffect(() => {
    if (singularity.active || !isAllEaten) return;
    const megaBh = blackHolesRef.current.reduce<BlackHole | null>(
      (best, cur) => (!best || cur.radius > best.radius ? cur : best),
      null
    );
    if (megaBh) {
      triggerPageSingularity(megaBh);
    }
  }, [isAllEaten, singularity.active]);

  const fireWeaponAt = (tx: number, ty: number) => {
    const now = performance.now();
    if (weapon !== 'blackhole') return;
    sound.playPulse();

    // Always grow the existing black hole so 2-3 duplicates never appear!
    const existing = blackHolesRef.current[0];
    if (existing) {
      existing.stage += 1;
      existing.radius = Math.min(2400, Math.hypot(existing.radius, 22) + 4);
      existing.createdAt = now;
      existing.duration = 22000;
      if (existing.radius >= 45) existing.eternal = true;
    } else {
      blackHolesRef.current.push({
        id: ++seqRef.current,
        x: tx,
        y: ty,
        radius: 17,
        stage: 1,
        createdAt: now,
        duration: 18000,
        eternal: false,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragIdRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const node = nodesRef.current.find((n) => n.id === dragIdRef.current);
    if (node) {
      const now = performance.now();
      const prev = lastPointerRef.current || { x: node.x, y: node.y, time: now };
      const dt = Math.max(8, now - prev.time);
      const scale = 16 / dt;
      const rawVx = Math.max(-22, Math.min(22, (x - prev.x) * scale * 0.75));
      const rawVy = Math.max(-22, Math.min(22, (y - prev.y) * scale * 0.75));
      node.vx = node.vx * 0.3 + rawVx * 0.7;
      node.vy = node.vy * 0.3 + rawVy * 0.7;
      lastPointerRef.current = { x, y, time: now };
      node.x = Math.max(node.radius + 6, Math.min(rect.width - node.radius - 6, x));
      node.y = Math.max(node.radius + 6, Math.min(rect.height - node.radius - 6, y));
    }
  };

  const handlePointerUp = () => {
    if (dragIdRef.current) {
      const node = nodesRef.current.find((n) => n.id === dragIdRef.current);
      if (node && !node.isCore && node.attached) {
        const flingSpeed = Math.hypot(node.vx, node.vy);
        if (flingSpeed > 6.5) {
          node.attached = false;
          node.tension = 0;
          sparksRef.current.push({
            id: ++seqRef.current,
            x: node.x,
            y: node.y,
            createdAt: performance.now(),
          });
        } else if (nodesRef.current[0]) {
          const core = nodesRef.current[0];
          node.orbitAngle = Math.atan2(node.y - core.y, node.x - core.x);
        }
      }
    }
    dragIdRef.current = null;
    lastPointerRef.current = null;
  };

  const shakeOrbs = () => {
    for (const n of nodesRef.current) {
      if (!n.isCore && !n.destroyed) {
        n.vx += (Math.random() - 0.5) * 16;
        n.vy += (Math.random() - 0.5) * 16;
      }
    }
  };

  const reattachAll = () => {
    restoreUniverse();
  };

  const nodes = nodesRef.current;
  const coreNode = nodes[0];
  const attachedCount = nodes.slice(1).filter((n) => !n.destroyed && n.attached).length;
  const detachedCount = nodes.slice(1).filter((n) => !n.destroyed && !n.attached).length;
  const destroyedCount = nodes.filter((n) => n.destroyed).length;
  const maxBhRadius = Math.round(
    blackHolesRef.current.reduce((m, bh) => Math.max(m, bh.radius), 0)
  );
  const now = performance.now();
  const isArmed = weapon === 'blackhole';
  const isBilliardEnabled = weapon === 'hand';

  const weapons: { id: WeaponMode; label: string; icon: React.ReactNode }[] = [
    { id: 'hand', label: 'Бильярд', icon: <Hand size={15} /> },
    { id: 'blackhole', label: 'Чёрная дыра', icon: <CircleDot size={15} /> },
  ];

  return (
    <div>
      <div
        className="page-head"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          flexWrap: 'wrap',
          gap: 14,
        }}
      >
        <div>
          <div className="page-tag">FluffyCore // Солнечная система партнёров</div>
          <h1 className="page-title">Партнёры FluffyCore</h1>
          <p className="page-desc">Система.</p>
        </div>
        <div className="stage-actions-bar">
          {!showProgram && (
            <>
              <button
                type="button"
                className={view3D ? 'btn-primary' : 'btn-secondary'}
                onClick={() => {
                  sound.playClick();
                  NewYearMode.onSubViewSwitch();
                  restoreUniverse();
                  setPinnedPartner(null);
                  setHoveredPartner(null);
                  setWeapon(isMobileViewport() ? 'none' : 'hand');
                  setView3D((v) => !v);
                }}
              >
                <Box size={16} />
                {view3D ? '2D Вид' : '3D Вид'}
              </button>
              {!view3D && (
                <>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      sound.playClick();
                      shakeOrbs();
                    }}
                  >
                    <RefreshCw size={16} />
                    Встряхнуть
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    data-keep-alive="true"
                    onClick={() => {
                      sound.playClick();
                      reattachAll();
                    }}
                  >
                    <Link2 size={16} />
                    {destroyedCount > 0 ? 'Восстановить всех' : 'Вернуть на орбиты'}
                  </button>
                </>
              )}
            </>
          )}

          <button
            type="button"
            className={`${showProgram ? 'btn-primary' : 'btn-secondary'} partner-prog-btn`}
            onClick={() => {
              sound.playClick();
              NewYearMode.onSubViewSwitch();
              restoreUniverse();
              setPinnedPartner(null);
              setHoveredPartner(null);
              setWeapon(isMobileViewport() ? 'none' : 'hand');
              setShowProgram((v) => !v);
            }}
          >
            <FileText size={16} />
            {showProgram ? 'Вернуться к карте партнёров' : 'Партнёрская программа'}
          </button>
        </div>
      </div>

      {showProgram ? (
        <div className="archive-card page-transition">
          <div className="archive-bar">
            <span>ИНФОРМАЦИЯ О ЗАКЛЮЧЕНИИ ПАРТНЁРКИ // 〔📕〕информация</span>
            <span>FluffyCore Partners</span>
          </div>
          <div className="archive-body">
            <div className="two-col">
              <div
                style={{
                  background: 'var(--surface-alt)',
                  border: '2px solid var(--border)',
                  borderRadius: 14,
                  padding: 16,
                }}
              >
                <h3
                  style={{
                    margin: '0 0 12px',
                    fontFamily: 'var(--font-display)',
                    fontSize: '1.15rem',
                    color: 'var(--strawberry)',
                  }}
                >
                  Условия для партнёрки
                </h3>
                <ol
                  style={{
                    margin: 0,
                    paddingLeft: 20,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    lineHeight: 1.55,
                  }}
                >
                  {data.partners.conditions.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ol>
              </div>

              <div
                style={{
                  background: 'var(--surface-alt)',
                  border: '2px solid var(--border)',
                  borderRadius: 14,
                  padding: 16,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <h3
                    style={{
                      margin: 0,
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.15rem',
                      color: 'var(--choco-caramel)',
                    }}
                  >
                    Текст для партнёрки
                  </h3>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '5px 11px', fontSize: '0.78rem' }}
                    onClick={() => {
                      sound.playSuccess();
                      copyTextSafe(data.partners.pitchRaw || data.partners.pitchText);
                      setCopiedPitch(true);
                      if (copiedPitchTimerRef.current) {
                        window.clearTimeout(copiedPitchTimerRef.current);
                      }
                      copiedPitchTimerRef.current = window.setTimeout(() => {
                        setCopiedPitch(false);
                        copiedPitchTimerRef.current = null;
                      }, 1800);
                    }}
                  >
                    {copiedPitch ? <Check size={14} /> : <Copy size={14} />}
                    {copiedPitch ? 'Скопировано!' : 'Копировать текст'}
                  </button>
                </div>
                <pre
                  style={{
                    margin: 0,
                    whiteSpace: 'pre-wrap',
                    fontFamily: 'var(--font-body)',
                    fontSize: '0.86rem',
                    lineHeight: 1.55,
                    color: 'var(--text-muted)',
                    background: 'var(--surface)',
                    border: '1.5px solid var(--border)',
                    borderRadius: 10,
                    padding: 12,
                  }}
                >
                  {data.partners.pitchText}
                </pre>
              </div>
            </div>
          </div>
        </div>
      ) : view3D ? (
        <Partners3DView data={data} />
      ) : (
        <>
      {/* Weapon Arsenal Bar */}
      <div
        className="arsenal-bar"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          marginBottom: 14,
          padding: '10px 14px',
          background: 'var(--surface)',
          border: '2.5px solid var(--border)',
          borderRadius: 16,
          boxShadow: 'var(--card-shadow-sm)',
        }}
      >
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '0.78rem',
            fontWeight: 700,
            color: 'var(--choco-caramel)',
            marginRight: 4,
          }}
        >
          АРСЕНАЛ:
        </span>
        {weapons.map((w) => {
          const active = weapon === w.id;
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => {
                sound.playClick();
                setWeapon((prev) => {
                  const next = prev === w.id ? 'none' : w.id;
                  if (next === 'blackhole') {
                    setPinnedPartner(null);
                    setHoveredPartner(null);
                  }
                  return next;
                });
              }}
              aria-pressed={active}
              className={active ? 'btn-primary' : 'btn-secondary'}
              style={{
                padding: '6px 12px',
                fontSize: '0.84rem',
                background: active && w.id === 'blackhole' ? '#d92638' : undefined,
              }}
            >
              {w.icon}
              {w.label}
            </button>
          );
        })}
      </div>

      {/* Interactive Solar System / Billiard / Black Hole Stage */}
      <div ref={stageOuterRef}>
      <div
        ref={stageRef}
        className={`partners-stage-wrap ${isArmed ? 'nuke-armed' : ''}`}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          if (!dragIdRef.current) lastPointerRef.current = null;
        }}
        onClick={(e) => {
          if (isArmed && stageRef.current) {
            const rect = stageRef.current.getBoundingClientRect();
            fireWeaponAt(e.clientX - rect.left, e.clientY - rect.top);
            return;
          }
          if (e.target === stageRef.current) setPinnedPartner(null);
        }}
      >
        <div
          className="partners-stage-hud"
          style={{
            position: 'absolute',
            left: 14,
            top: 12,
            zIndex: 10,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '5px 12px',
            borderRadius: 999,
            background: 'var(--surface)',
            border: '2px solid var(--border)',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.74rem',
            fontWeight: 700,
          }}
        >
          <Hand size={14} style={{ color: 'var(--strawberry)' }} />
          <span>На орбите: {attachedCount}</span>
          {detachedCount > 0 && (
            <span style={{ color: 'var(--choco-caramel)' }}>
              • В полёте: {detachedCount}
            </span>
          )}
          {destroyedCount > 0 && (
            <span style={{ color: 'var(--strawberry)' }}>
              • Уничтожено: {destroyedCount} ☢️
            </span>
          )}
          {maxBhRadius > 0 && (
            <span style={{ color: '#9797df' }}>
              • Чёрная дыра: ⌀{maxBhRadius * 2}px 🕳️
            </span>
          )}
        </div>

        {/* SVG Layer */}
        <svg
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        >
          {coreNode &&
            !coreNode.destroyed &&
            orbitRadiiRef.current.map((r, idx) => (
              <circle
                key={idx}
                cx={coreNode.x}
                cy={coreNode.y}
                r={r}
                fill="none"
                stroke="var(--choco-caramel)"
                strokeWidth={1.4}
                strokeDasharray="5 7"
                opacity={0.28}
              />
            ))}

          {coreNode &&
            !coreNode.destroyed &&
            nodes.slice(1).map((n) => {
              if (n.destroyed || !n.attached) return null;
              const isHighlighted =
                activePartner?.id === n.id || dragIdRef.current === n.id;
              const isTense = n.tension > 0.55;
              const midX = (coreNode.x + n.x) / 2;
              const dist = Math.hypot(n.x - coreNode.x, n.y - coreNode.y);
              const sag = Math.max(0, (1 - n.tension) * Math.min(22, dist * 0.06));
              const midY = (coreNode.y + n.y) / 2 + sag;
              return (
                <path
                  key={n.id}
                  d={`M ${coreNode.x} ${coreNode.y} Q ${midX} ${midY} ${n.x} ${n.y}`}
                  fill="none"
                  stroke={
                    isTense || isHighlighted
                      ? 'var(--strawberry)'
                      : 'var(--choco-caramel)'
                  }
                  strokeWidth={isTense ? 3 : isHighlighted ? 2.8 : 1.5}
                  strokeDasharray={isTense ? '4 3' : isHighlighted ? undefined : '4 5'}
                  opacity={isTense ? 0.92 : isHighlighted ? 0.85 : 0.35}
                />
              );
            })}

          {nodes.slice(1).map((n) => {
            if (n.destroyed) return null;
            return (
              <g key={`decor-${n.id}`}>
                {n.hasRing && (
                  <ellipse
                    cx={n.x}
                    cy={n.y}
                    rx={n.radius + 14}
                    ry={n.radius * 0.4}
                    fill="none"
                    stroke={n.ringColor}
                    strokeWidth={2.5}
                    opacity={0.65}
                    transform={`rotate(${n.ringTilt} ${n.x} ${n.y})`}
                  />
                )}
                {n.moons.map((m, mIdx) => {
                  const mx = n.x + Math.cos(m.angle) * m.dist;
                  const my = n.y + Math.sin(m.angle) * m.dist;
                  return (
                    <g key={mIdx}>
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={m.dist}
                        fill="none"
                        stroke="var(--border)"
                        strokeWidth={0.8}
                        strokeDasharray="2 3"
                        opacity={0.22}
                      />
                      <circle
                        cx={mx}
                        cy={my}
                        r={m.size}
                        fill={m.color}
                        stroke="var(--border)"
                        strokeWidth={1.2}
                      />
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Black Holes (only render small < 34px inside stage; >= 34px renders solely in overflow SVG so it never duplicates!) */}
          {blackHolesRef.current
            .filter((bh) => bh.radius < 34)
            .map((bh) => {
            const p = bh.eternal ? 0.5 : (now - bh.createdAt) / bh.duration;
            const pulse = bh.radius + Math.sin(now * 0.015) * 4;
            const alpha = !bh.eternal && p > 0.85 ? (1 - p) / 0.15 : 1;
            return (
              <g key={bh.id} opacity={alpha}>
                <circle
                  cx={bh.x}
                  cy={bh.y}
                  r={pulse + 24}
                  fill="none"
                  stroke="#9797df"
                  strokeWidth={2.5}
                  strokeDasharray="7 6"
                  opacity={0.65}
                />
                <circle
                  cx={bh.x}
                  cy={bh.y}
                  r={pulse + 10}
                  fill="none"
                  stroke="#eb933a"
                  strokeWidth={3}
                  opacity={0.75}
                />
                <circle
                  cx={bh.x}
                  cy={bh.y}
                  r={pulse}
                  fill="#0b0507"
                  stroke="#e03e4b"
                  strokeWidth={3.5}
                />
              </g>
            );
          })}

          {/* Snap Sparks */}
          {sparksRef.current.map((s) => (
            <g key={s.id}>
              <circle
                cx={s.x}
                cy={s.y}
                r={14}
                fill="none"
                stroke="var(--strawberry)"
                strokeWidth={2.5}
                strokeDasharray="4 4"
                opacity={0.8}
              />
              <circle cx={s.x} cy={s.y} r={4} fill="var(--strawberry)" />
            </g>
          ))}

          {debrisRef.current.map((d) => {
            const alpha = Math.max(0, 1 - (now - d.createdAt) / 1100);
            return (
              <circle
                key={d.id}
                cx={d.x}
                cy={d.y}
                r={d.size}
                fill={d.color}
                opacity={alpha}
              />
            );
          })}
        </svg>

        {/* Orbs */}
        {nodes.map((n) => {
          if (n.destroyed) return null;
          const isHovered = activePartner?.id === n.id;
          const imgSrc = n.isCore ? './fluffycore-sun.jpg' : n.partner?.iconUrl;
          const label = n.isCore ? data.guild.shortName : n.partner?.name || '';
          return (
            <div
              key={n.id}
              className={`partner-orb ${n.isCore ? 'core-orb' : ''} ${
                isHovered ? 'hovered' : ''
              }`}
              style={{
                left: n.x,
                top: n.y,
                width: n.radius * 2,
                height: n.radius * 2,
                borderStyle: !n.isCore && !n.attached ? 'dashed' : 'solid',
                touchAction: isBilliardEnabled ? 'none' : 'pan-y',
                cursor: isArmed ? 'crosshair' : isBilliardEnabled ? 'grab' : 'pointer',
              }}
              onPointerDown={(e) => {
                if (isArmed && stageRef.current) {
                  e.stopPropagation();
                  const rect = stageRef.current.getBoundingClientRect();
                  fireWeaponAt(e.clientX - rect.left, e.clientY - rect.top);
                  return;
                }
                e.stopPropagation();
                const targetInfo = n.isCore ? corePartnerInfo : n.partner || null;
                if (!isBilliardEnabled) {
                  if (targetInfo) {
                    setPinnedPartner((prev) => (prev?.id === targetInfo.id ? null : targetInfo));
                  }
                  return;
                }
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                dragIdRef.current = n.id;
                n.vx = 0;
                n.vy = 0;
                if (stageRef.current) {
                  const r = stageRef.current.getBoundingClientRect();
                  lastPointerRef.current = {
                    x: e.clientX - r.left,
                    y: e.clientY - r.top,
                    time: performance.now(),
                  };
                }
              }}
              onClick={(e) => {
                // Prevent stageRef onClick from firing a duplicate black hole after onPointerDown
                if (isArmed) e.stopPropagation();
              }}
              onPointerEnter={(e) => {
                if (e.pointerType === 'touch' || isArmed) return;
                if (hoverClearTimerRef.current) {
                  window.clearTimeout(hoverClearTimerRef.current);
                  hoverClearTimerRef.current = null;
                }
                hoveredIdRef.current = n.id;
                if (n.isCore) {
                  setHoveredPartner(corePartnerInfo);
                } else if (n.partner) {
                  setHoveredPartner(n.partner);
                }
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'touch') return;
                if (hoveredIdRef.current === n.id) hoveredIdRef.current = null;
                if (hoverClearTimerRef.current) window.clearTimeout(hoverClearTimerRef.current);
                hoverClearTimerRef.current = window.setTimeout(() => {
                  hoverClearTimerRef.current = null;
                  setHoveredPartner((prev) => (prev?.id === n.id ? null : prev));
                }, 220);
              }}
              aria-label={label}
            >
              {imgSrc ? (
                <img
                  src={imgSrc}
                  alt={label}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = './fluffycore-sun.jpg';
                  }}
                />
              ) : (
                <span
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontWeight: 700,
                    fontSize: '0.95rem',
                  }}
                >
                  {Array.from((label || '').trim()).slice(0, 2).join('').toUpperCase() || '?'}
                </span>
              )}
            </div>
          );
        })}

        {/* Floating Partner Preview Card (smoothly tracks the orbiting planet; hidden in Black Hole mode or while dragging) */}
        {activePartner && !isArmed && !dragIdRef.current && (() => {
          const activeNode = nodes.find((nd) => nd.id === activePartner.id && !nd.destroyed);
          const stageW = stageRef.current?.clientWidth || 720;
          const stageH = stageRef.current?.clientHeight || 640;
          const cardW = Math.min(340, Math.max(220, stageW - 24));
          const cardH = tooltipRef.current?.offsetHeight || 245;
          let posStyle: React.CSSProperties | undefined;
          if (activeNode) {
            let left: number;
            let top: number;
            if (stageW >= 540) {
              const rightCandidate = activeNode.x + activeNode.radius + 14;
              const leftCandidate = activeNode.x - activeNode.radius - cardW - 14;
              left =
                rightCandidate + cardW + 10 <= stageW
                  ? rightCandidate
                  : leftCandidate >= 10
                    ? leftCandidate
                    : Math.max(10, Math.min(stageW - cardW - 10, activeNode.x - cardW * 0.5));
              top = Math.max(10, Math.min(stageH - cardH - 10, activeNode.y - cardH * 0.45));
            } else {
              left = Math.max(10, Math.min(stageW - cardW - 10, activeNode.x - cardW * 0.5));
              const below = activeNode.y + activeNode.radius + 10;
              const above = activeNode.y - activeNode.radius - cardH - 10;
              top =
                activeNode.y > stageH * 0.52 && above >= 10
                  ? above
                  : Math.max(10, Math.min(stageH - cardH - 10, below));
            }
            posStyle = {
              left: `${left.toFixed(1)}px`,
              top: `${top.toFixed(1)}px`,
              right: 'auto',
              bottom: 'auto',
              width: `${cardW}px`,
            };
          }
          return (
          <div
            ref={tooltipRef}
            className="partner-tooltip"
            style={posStyle}
            onClick={(e) => e.stopPropagation()}
            onPointerEnter={() => {
              if (hoverClearTimerRef.current) {
                window.clearTimeout(hoverClearTimerRef.current);
                hoverClearTimerRef.current = null;
              }
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'touch') return;
              if (!pinnedPartner) {
                if (hoverClearTimerRef.current) window.clearTimeout(hoverClearTimerRef.current);
                hoverClearTimerRef.current = window.setTimeout(() => {
                  hoverClearTimerRef.current = null;
                  setHoveredPartner(null);
                }, 160);
              }
            }}
          >
            <div className="partner-banner">
              {activePartner.bannerUrl && (
                <img
                  src={activePartner.bannerUrl}
                  alt={activePartner.name}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              )}
            </div>
            <div style={{ padding: 14 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: 10,
                  marginTop: activePartner.iconUrl ? -34 : 0,
                  marginBottom: 8,
                  position: 'relative',
                  zIndex: 2,
                }}
              >
                {activePartner.iconUrl && (
                  <img
                    src={activePartner.iconUrl}
                    alt={activePartner.name}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = './fluffycore-sun.jpg';
                    }}
                    style={{
                      width: 54,
                      height: 54,
                      borderRadius: 14,
                      border: '3px solid var(--border)',
                      background: 'var(--surface)',
                      objectFit: 'cover',
                      flexShrink: 0,
                    }}
                  />
                )}
                <div style={{ paddingTop: activePartner.iconUrl ? 22 : 0, minWidth: 0 }}>
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontWeight: 700,
                      fontSize: '1.05rem',
                      lineHeight: 1.2,
                    }}
                  >
                    {activePartner.name}
                  </div>
                  <div
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.73rem',
                      color: 'var(--text-muted)',
                      marginTop: 2,
                    }}
                  >
                    <span className="online-dot" />
                    {(activePartner.onlineCount ?? 0).toLocaleString('ru-RU')} онлайн •{' '}
                    {(activePartner.memberCount ?? 0).toLocaleString('ru-RU')} уч.
                  </div>
                </div>
              </div>

              <p
                style={{
                  margin: '0 0 12px',
                  fontSize: '0.84rem',
                  color: 'var(--text-muted)',
                  lineHeight: 1.45,
                }}
              >
                {activePartner.description}
              </p>

              <div style={{ display: 'flex', gap: 8 }}>
                <a
                  href={safeExternalUrl(activePartner.inviteUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary"
                  style={{
                    flex: 1,
                    justifyContent: 'center',
                    padding: '8px 12px',
                    fontSize: '0.85rem',
                  }}
                >
                  <Users size={15} />
                  Зайти на сервер
                  <ExternalLink size={14} />
                </a>
                {pinnedPartner && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '8px 12px', fontSize: '0.82rem' }}
                    onClick={() => setPinnedPartner(null)}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          </div>
          );
        })()}
      </div>
      </div>
        </>
      )}

      {/* Full-Page Overflow Layer for Giant Black Holes (portaled to body so it never teleports!) */}
      {!showProgram &&
        !view3D &&
        !singularity.active &&
        blackHolesRef.current.some((bh) => bh.radius >= 34) &&
        stageOuterRef.current &&
        createPortal(
          (() => {
            const rect = stageOuterRef.current!.getBoundingClientRect();
            return (
              <svg
                style={{
                  position: 'fixed',
                  inset: 0,
                  width: '100vw',
                  height: '100vh',
                  pointerEvents: 'none',
                  zIndex: 45,
                }}
              >
                {blackHolesRef.current
                  .filter((bh) => bh.radius >= 34)
                  .map((bh) => {
                    const sx = rect.left + bh.x;
                    const sy = rect.top + bh.y;
                    const p = bh.eternal ? 0.5 : (now - bh.createdAt) / bh.duration;
                    const pulse = bh.radius + Math.sin(now * 0.015) * 4;
                    const alpha = !bh.eternal && p > 0.85 ? (1 - p) / 0.15 : 1;
                    return (
                      <g key={`overflow-${bh.id}`} opacity={alpha}>
                        <circle
                          cx={sx}
                          cy={sy}
                          r={pulse + 28}
                          fill="none"
                          stroke="#9797df"
                          strokeWidth={3}
                          strokeDasharray="8 6"
                          opacity={0.7}
                        />
                        <circle
                          cx={sx}
                          cy={sy}
                          r={pulse + 12}
                          fill="none"
                          stroke="#eb933a"
                          strokeWidth={4}
                          opacity={0.8}
                        />
                        <circle
                          cx={sx}
                          cy={sy}
                          r={pulse}
                          fill="#0b0507"
                          stroke="#e03e4b"
                          strokeWidth={4}
                        />
                      </g>
                    );
                  })}
              </svg>
            );
          })(),
          document.body
        )}

      {/* Full-Page Singularity Overlay when mega black hole eats the site! (portaled to body) */}
      {singularity.active &&
        createPortal(
          <div
            data-singularity-overlay
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9999,
              pointerEvents: singularity.eaten ? 'auto' : 'none',
              background: singularity.eaten
                ? 'radial-gradient(circle at center, #080305 0%, #14080c 100%)'
                : 'transparent',
              transition: 'background 1.2s ease 1.1s',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* Expanding Event Horizon Circle */}
            {!singularity.eaten && (
              <div
                style={{
                  position: 'fixed',
                  left: singularity.screenX,
                  top: singularity.screenY,
                  width: 240,
                  height: 240,
                  borderRadius: '50%',
                  background: '#080305',
                  border: '6px solid #e03e4b',
                  boxShadow: '0 0 80px 30px rgba(224, 62, 75, 0.55)',
                  transform: 'translate(-50%, -50%) scale(16)',
                  transition: 'transform 2.4s cubic-bezier(0.55, 0, 0.9, 0.45)',
                }}
              />
            )}

            {singularity.eaten && (
              <div
                className="archive-card"
                style={{
                  maxWidth: 460,
                  margin: 20,
                  textAlign: 'center',
                  animation: 'popIn 0.35s ease-out',
                }}
              >
                <div className="archive-bar">
                  <span>NyamKa.exe // CRITICAL ERROR</span>
                  <span style={{ color: 'var(--strawberry)' }}>SINGULARITY</span>
                </div>
                <div className="archive-body">
                  <div style={{ fontSize: '2.6rem', marginBottom: 8 }}>🕳️🍫</div>
                  <h2 style={{ fontFamily: 'var(--font-display)', margin: '0 0 10px' }}>
                    Чёрная дыра съела весь сайт!
                  </h2>
                  <p style={{ color: 'var(--text-muted)', lineHeight: 1.55, margin: '0 0 18px' }}>
                    Сверхмассивная чёрная дыра поглотила всех партнёров,
                    FluffyCore, весь текст и даже кнопку меню. Нямка в шоке.
                  </p>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={restoreUniverse}
                  >
                    <RotateCcw size={16} />
                    Восстановить сайт
                  </button>
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
