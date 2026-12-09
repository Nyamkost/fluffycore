import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import {
  ArrowLeft,
  CircleDot,
  ExternalLink,
  Link2,
  Move3d,
  RotateCcw,
  Users,
} from 'lucide-react';
import type { PartnerServer, SiteData } from '../types';
import { NewYearMode } from '../newyear/newyear-mode';
import { sound } from '../utils/sound';
import { safeExternalUrl } from '../utils/url';

interface Props {
  data: SiteData;
}

interface MoonState {
  mesh: THREE.Mesh;
  angle: number;
  speed: number;
  dist: number;
  tilt: number;
}

interface PlanetState {
  id: string;
  isCore: boolean;
  partner?: PartnerServer;
  group: THREE.Group;
  sphere: THREE.Mesh;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  orbitTiltX: number;
  orbitTiltZ: number;
  radius: number;
  moons: MoonState[];
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  attached: boolean;
  destroyed: boolean;
}

interface HoleState {
  id: number;
  group: THREE.Group;
  disk: THREE.Mesh;
  lensing: THREE.Mesh;
  pos: THREE.Vector3;
  radius: number;
  baseRadius: number;
}

const SERVER_RING_COLORS = [0xe03e4b, 0xaa3b3b, 0xeb933a, 0xcbb79c, 0xa85b31];
const SERVER_MOON_COLORS = [0xffe3e6, 0xf7e2cf, 0xeb933a, 0xd99b72];
const PLANET_RADII = [18, 24, 16, 22, 28, 19, 23, 17, 26, 20, 29, 18, 22, 25, 16, 24, 21];

function upgradeDiscordIconUrl(url: string | null | undefined): string | null | undefined {
  if (!url) return url;
  if (url.includes('cdn.discordapp.com')) {
    if (/size=\d+/.test(url)) return url.replace(/size=\d+/, 'size=512');
    return `${url}${url.includes('?') ? '&' : '?'}size=512`;
  }
  return url;
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => {
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) std.map.dispose();
        m.dispose();
      });
    } else if (mat) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map) std.map.dispose();
      mat.dispose();
    }
  });
}

function createFallbackTexture(label: string, bgHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, bgHex);
  grad.addColorStop(1, '#3b1d12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#fff8f1';
  ctx.font = 'bold 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(Array.from((label || '').trim()).slice(0, 2).join('').toUpperCase() || '?', 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function extractPaletteFromImage(img: HTMLImageElement): {
  base: string;
  dark: string;
  accent: string;
} {
  const sample = document.createElement('canvas');
  sample.width = 32;
  sample.height = 32;
  const sctx = sample.getContext('2d')!;
  sctx.drawImage(img, 0, 0, 32, 32);
  const pixels = sctx.getImageData(0, 0, 32, 32).data;

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  let bestSat = -1;
  let accR = 224;
  let accG = 140;
  let accB = 90;

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const a = pixels[i + 3];
    if (a < 120) continue;
    rSum += r;
    gSum += g;
    bSum += b;
    count++;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = (max + min) / 2;
    const sat = max === 0 ? 0 : (max - min) / max;
    if (lum > 45 && lum < 235 && sat > bestSat) {
      bestSat = sat;
      accR = r;
      accG = g;
      accB = b;
    }
  }

  const avgR = count ? Math.round(rSum / count) : 90;
  const avgG = count ? Math.round(gSum / count) : 52;
  const avgB = count ? Math.round(bSum / count) : 40;

  const darkR = Math.max(12, Math.round(avgR * 0.48));
  const darkG = Math.max(10, Math.round(avgG * 0.48));
  const darkB = Math.max(12, Math.round(avgB * 0.48));

  return {
    base: `rgb(${avgR}, ${avgG}, ${avgB})`,
    dark: `rgb(${darkR}, ${darkG}, ${darkB})`,
    accent: `rgb(${accR}, ${accG}, ${accB})`,
  };
}

function createEquirectangularPlanetTexture(
  url: string | null | undefined,
  label: string,
  maxAnisotropy: number,
  activeImages?: Set<HTMLImageElement>
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const drawFallback = () => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#4a2416');
    grad.addColorStop(0.5, '#8c4a27');
    grad.addColorStop(1, '#2b130b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#fff8f1';
    ctx.font = "bold 96px 'Shantell Sans', sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      Array.from((label || '').trim()).slice(0, 2).join('').toUpperCase() || '?',
      w / 2,
      h / 2
    );
  };

  drawFallback();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;

  if (!url) return tex;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  activeImages?.add(img);
  img.onload = () => {
    if (activeImages && !activeImages.has(img)) return;
    activeImages?.delete(img);
    let palette = { base: '#8c4a27', dark: '#3b1d12', accent: '#e03e4b' };
    try {
      palette = extractPaletteFromImage(img);
    } catch {
      // Safe fallback palette if CORS restricts getImageData
    }

    try {
      // Paint rich planetary atmosphere & subtle cloud bands matching the server's palette
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, palette.dark);
      grad.addColorStop(0.25, palette.base);
      grad.addColorStop(0.5, palette.dark);
      grad.addColorStop(0.75, palette.base);
      grad.addColorStop(1, palette.dark);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Subtle atmospheric stripes around equator
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = palette.accent;
      ctx.fillRect(0, h * 0.18, w, h * 0.08);
      ctx.fillRect(0, h * 0.72, w, h * 0.09);
      ctx.restore();

      // Draw crisp, undistorted high-res circular server avatar on front & back hemispheres
      const drawEmblemAt = (cx: number) => {
        const emblemR = 165;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, h / 2, emblemR + 7, 0, Math.PI * 2);
        ctx.fillStyle = palette.accent;
        ctx.globalAlpha = 0.8;
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.beginPath();
        ctx.arc(cx, h / 2, emblemR, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, cx - emblemR, h / 2 - emblemR, emblemR * 2, emblemR * 2);
        ctx.restore();
      };

      drawEmblemAt(w * 0.5);
      drawEmblemAt(0);
      drawEmblemAt(w);

      tex.needsUpdate = true;
    } catch {
      // Keep crisp fallback if canvas tainted
    }
  };
  img.onerror = () => {
    activeImages?.delete(img);
  };
  img.src = url;
  return tex;
}

function loadSphereTexture(
  url: string | null | undefined,
  label: string,
  fallbackHex: string,
  maxAnisotropy: number
): THREE.Texture {
  if (!url) return createFallbackTexture(label, fallbackHex);
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const tex = loader.load(
    url,
    (loaded) => {
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.anisotropy = maxAnisotropy;
      loaded.minFilter = THREE.LinearMipmapLinearFilter;
      loaded.magFilter = THREE.LinearFilter;
      loaded.needsUpdate = true;
    },
    undefined,
    () => {
      const fb = createFallbackTexture(label, fallbackHex);
      (tex as THREE.Texture<TexImageSource>).image = fb.image;
      tex.needsUpdate = true;
      fb.dispose();
    }
  );
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export const Partners3DView: React.FC<Props> = ({ data }) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const planetsRef = useRef<PlanetState[]>([]);
  const holesRef = useRef<HoleState[]>([]);
  const holeSeqRef = useRef(0);
  const holeModeRef = useRef(false);
  const selectedIdRef = useRef<string | null>(null);

  const camOrbitRef = useRef({
    yaw: 0.35,
    pitch: 0.48,
    distance: 660,
    target: new THREE.Vector3(0, 0, 0),
  });

  const dragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
    touchAxis: null as null | 'h' | 'v',
  });
  const maxAnisoRef = useRef(4);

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
  const singularityActiveRef = useRef(false);
  const activeImagesRef = useRef<Set<HTMLImageElement>>(new Set());

  const [selectedPartner, setSelectedPartner] = useState<PartnerServer | null>(null);
  const [holeMode, setHoleMode] = useState(false);
  const [holeCount, setHoleCount] = useState(0);
  const [destroyedCount, setDestroyedCount] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [singularity, setSingularity] = useState<{
    active: boolean;
    screenX: number;
    screenY: number;
    eaten: boolean;
  }>({ active: false, screenX: 0, screenY: 0, eaten: false });

  useEffect(() => {
    holeModeRef.current = holeMode;
  }, [holeMode]);

  const clearActiveImages = () => {
    for (const img of activeImagesRef.current) {
      img.onload = null;
      img.onerror = null;
      img.src = '';
    }
    activeImagesRef.current.clear();
  };

  const buildPlanets = (scene: THREE.Scene, maxAnisotropy: number) => {
    clearActiveImages();
    // Dispose & clear previous planet groups
    for (const p of planetsRef.current) {
      scene.remove(p.group);
      disposeObject3D(p.group);
    }

    const partners = data.partners.list;
    const states: PlanetState[] = [];

    // Central Sun: FluffyCore (crisp 64x48 sphere + high anisotropy)
    const coreGroup = new THREE.Group();
    const coreTex = loadSphereTexture('./fluffycore-sun-3d.jpg', 'FC', '#aa3b3b', maxAnisotropy);
    const coreMat = new THREE.MeshStandardMaterial({
      map: coreTex,
      emissive: new THREE.Color(0x551912),
      emissiveIntensity: 0.55,
      roughness: 0.45,
      metalness: 0.1,
    });
    const coreSphere = new THREE.Mesh(new THREE.SphereGeometry(62, 64, 48), coreMat);
    coreSphere.rotation.y = -Math.PI / 2 + 0.35;
    coreGroup.add(coreSphere);
    scene.add(coreGroup);

    states.push({
      id: 'core',
      isCore: true,
      group: coreGroup,
      sphere: coreSphere,
      orbitRadius: 0,
      orbitAngle: 0,
      orbitSpeed: 0,
      orbitTiltX: 0,
      orbitTiltZ: 0,
      radius: 62,
      moons: [],
      pos: new THREE.Vector3(0, 0, 0),
      vel: new THREE.Vector3(0, 0, 0),
      attached: true,
      destroyed: false,
    });

    const ring0 = partners.slice(0, 4);
    const ring1 = partners.slice(4, 10);
    const ring2 = partners.slice(10);
    const rings = [ring0, ring1, ring2].filter((r) => r.length > 0);
    const orbitRadii = [145, 245, 355];

    let gIdx = 0;
    rings.forEach((ring, rIdx) => {
      const orbitRadius = orbitRadii[rIdx];
      const baseSpeed = rIdx === 0 ? 0.003 : rIdx === 1 ? 0.002 : 0.0013;
      const orbitTiltX = (rIdx - 1) * 0.12;
      const orbitTiltZ = (rIdx % 2 === 0 ? 1 : -1) * 0.08;

      ring.forEach((p, idxInRing) => {
        const radius = PLANET_RADII[gIdx % PLANET_RADII.length];
        const pGroup = new THREE.Group();

        // Only a few select planets get rings (3 total) or a single moon (4 total) - clean & uncluttered!
        const hasRing = gIdx === 4 || gIdx === 10 || gIdx === 15;
        const moonCount = gIdx === 1 || gIdx === 6 || gIdx === 12 || gIdx === 16 ? 1 : 0;

        const tex = createEquirectangularPlanetTexture(
          upgradeDiscordIconUrl(p.iconUrl),
          p.name,
          maxAnisotropy,
          activeImagesRef.current
        );
        const mat = new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.56,
          metalness: 0.08,
        });
        const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 36), mat);
        pGroup.add(sphere);

        if (hasRing) {
          const ringColor = SERVER_RING_COLORS[gIdx % SERVER_RING_COLORS.length];
          const ringGeo = new THREE.RingGeometry(radius * 1.38, radius * 1.72, 64);
          const ringMat = new THREE.MeshBasicMaterial({
            color: ringColor,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.72,
          });
          const ringMesh = new THREE.Mesh(ringGeo, ringMat);
          ringMesh.rotation.x = Math.PI / 2 + ((gIdx % 3) - 1) * 0.18;
          ringMesh.rotation.y = ((gIdx % 3) - 1) * 0.15;
          pGroup.add(ringMesh);
        }

        const moons: MoonState[] = [];
        for (let m = 0; m < moonCount; m++) {
          const moonSize = 3.5;
          const moonMat = new THREE.MeshStandardMaterial({
            color: SERVER_MOON_COLORS[(gIdx + m) % SERVER_MOON_COLORS.length],
            roughness: 0.65,
          });
          const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(moonSize, 20, 16), moonMat);
          pGroup.add(moonMesh);
          moons.push({
            mesh: moonMesh,
            angle: m * Math.PI + gIdx * 0.7,
            speed: 0.024,
            dist: radius + 15,
            tilt: (gIdx % 2 === 0 ? 1 : -1) * 0.35,
          });
        }

        const orbitAngle =
          (idxInRing / Math.max(1, ring.length)) * Math.PI * 2 + rIdx * 0.6;
        const lx = Math.cos(orbitAngle) * orbitRadius;
        const lz = Math.sin(orbitAngle) * orbitRadius;
        const y1 = -lz * Math.sin(orbitTiltX);
        const z1 = lz * Math.cos(orbitTiltX);
        const wx = lx * Math.cos(orbitTiltZ) - y1 * Math.sin(orbitTiltZ);
        const wy = lx * Math.sin(orbitTiltZ) + y1 * Math.cos(orbitTiltZ);

        pGroup.position.set(wx, wy, z1);
        scene.add(pGroup);

        states.push({
          id: p.id,
          isCore: false,
          partner: p,
          group: pGroup,
          sphere,
          orbitRadius,
          orbitAngle,
          orbitSpeed: baseSpeed,
          orbitTiltX,
          orbitTiltZ,
          radius,
          moons,
          pos: new THREE.Vector3(wx, wy, z1),
          vel: new THREE.Vector3(0, 0, 0),
          attached: true,
          destroyed: false,
        });
        gIdx++;
      });
    });

    planetsRef.current = states;
    setDestroyedCount(0);
  };

  const createGargantuaMesh = (baseRadius: number) => {
    const group = new THREE.Group();

    // Pitch-black 3D Event Horizon sphere
    const horizon = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 32),
      new THREE.MeshBasicMaterial({ color: 0x000000 })
    );
    group.add(horizon);

    // Vertical gravitational lensing photon halo (Interstellar style!)
    const lensing = new THREE.Mesh(
      new THREE.TorusGeometry(1.24, 0.09, 16, 64),
      new THREE.MeshBasicMaterial({
        color: 0xffd280,
        transparent: true,
        opacity: 0.9,
      })
    );
    group.add(lensing);

    // Horizontal tilted golden-orange accretion disk
    const disk = new THREE.Mesh(
      new THREE.RingGeometry(1.25, 2.75, 64),
      new THREE.MeshBasicMaterial({
        color: 0xffa710,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    disk.rotation.x = Math.PI / 2 - 0.14;
    group.add(disk);

    group.scale.setScalar(baseRadius);
    return { group, disk, lensing };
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

    const scene = sceneRef.current;
    if (scene) {
      for (const h of holesRef.current) {
        scene.remove(h.group);
        disposeObject3D(h.group);
      }
      holesRef.current = [];
      buildPlanets(scene, maxAnisoRef.current);
    }

    selectedIdRef.current = null;
    singularityActiveRef.current = false;
    setSelectedPartner(null);
    setHoleCount(0);
    setDestroyedCount(0);
    setSingularity({ active: false, screenX: 0, screenY: 0, eaten: false });
    NewYearMode.setBlackHoles([]);
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 900;
    const height = container.clientHeight || 740;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setWebglFailed(true);
      return;
    }
    setWebglFailed(false);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(48, width / height, 1, 5000);
    cameraRef.current = camera;

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const maxAnisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 4);
    maxAnisoRef.current = maxAnisotropy;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lighting for 3D volumetric spheres
    scene.add(new THREE.AmbientLight(0xffe8d6, 0.85));
    const sunLight = new THREE.PointLight(0xffb899, 2.8, 2200, 0.5);
    sunLight.position.set(0, 0, 0);
    scene.add(sunLight);
    const rimLight = new THREE.DirectionalLight(0xfff3e8, 0.9);
    rimLight.position.set(200, 350, 300);
    scene.add(rimLight);

    // Subtle 3D starfield
    const starCount = 350;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPositions[i * 3] = (Math.random() - 0.5) * 2200;
      starPositions[i * 3 + 1] = (Math.random() - 0.5) * 1600;
      starPositions[i * 3 + 2] = (Math.random() - 0.5) * 2200;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    scene.add(
      new THREE.Points(
        starGeo,
        new THREE.PointsMaterial({ color: 0xf7e2cf, size: 3, transparent: true, opacity: 0.55 })
      )
    );

    // 3D Orbital Ring Lines
    [145, 245, 355].forEach((r, rIdx) => {
      const tiltX = (rIdx - 1) * 0.12;
      const tiltZ = (rIdx % 2 === 0 ? 1 : -1) * 0.08;
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s < 96; s++) {
        const a = (s / 96) * Math.PI * 2;
        const lx = Math.cos(a) * r;
        const lz = Math.sin(a) * r;
        const y1 = -lz * Math.sin(tiltX);
        const z1 = lz * Math.cos(tiltX);
        const wx = lx * Math.cos(tiltZ) - y1 * Math.sin(tiltZ);
        const wy = lx * Math.sin(tiltZ) + y1 * Math.cos(tiltZ);
        pts.push(new THREE.Vector3(wx, wy, z1));
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({
        color: 0xcbb79c,
        transparent: true,
        opacity: 0.28,
      });
      scene.add(new THREE.LineLoop(lineGeo, lineMat));
    });

    buildPlanets(scene, maxAnisotropy);

    let rafId = 0;
    const tmpVec = new THREE.Vector3();

    const animate = () => {
      const planets = planetsRef.current;
      const holes = holesRef.current;

      // Merge nearby Gargantua black holes (stationary - no auto camera spin!)
      for (let i = 0; i < holes.length; i++) {
        for (let j = i + 1; j < holes.length; j++) {
          const a = holes[i];
          const b = holes[j];
          if (a.pos.distanceTo(b.pos) < a.radius + b.radius + 60) {
            a.pos.lerp(b.pos, 0.5);
            a.group.position.copy(a.pos);
            a.radius = Math.min(2400, Math.hypot(a.radius, b.radius) + 4);
            a.group.scale.setScalar(a.radius);
            scene.remove(b.group);
            disposeObject3D(b.group);
            holes.splice(j, 1);
            j--;
            setHoleCount(holes.length);
          }
        }
      }

      // Gargantua 3D physics & eating
      for (const h of holes) {
        h.disk.rotation.z += 0.035;
        h.lensing.lookAt(camera.position);

        const pullRange = Math.max(240, h.radius * 5.8);
        for (const p of planets) {
          if (p.destroyed) continue;
          const requiredRadius = p.isCore ? 18 : p.radius * 0.9;
          const canEat = h.radius >= requiredRadius;
          const dist = p.pos.distanceTo(h.pos) || 0.01;

          if (canEat && dist < h.radius + p.radius * 0.38) {
            p.destroyed = true;
            p.attached = false;
            p.group.visible = false;
            h.radius = Math.min(2400, Math.hypot(h.radius, p.radius * 0.58) + 2);
            h.group.scale.setScalar(h.radius);
            setDestroyedCount((c) => c + 1);
            if (selectedIdRef.current === p.id) {
              selectedIdRef.current = null;
              setSelectedPartner(null);
            }
          } else if (dist < pullRange) {
            const norm = (pullRange - dist) / pullRange;
            const falloff = Math.pow(norm, 2.6);
            const weightFactor = canEat ? 1 : 0.14;
            const pull = falloff * (0.85 + h.radius * 0.025) * weightFactor;
            tmpVec.subVectors(h.pos, p.pos).normalize();
            // 3D spiral pull
            p.vel.x += tmpVec.x * pull - tmpVec.z * pull * 0.38;
            p.vel.y += tmpVec.y * pull;
            p.vel.z += tmpVec.z * pull + tmpVec.x * pull * 0.38;
            if (canEat && dist < pullRange * 0.68) {
              p.attached = false;
            }
          }
        }
      }

      // Update 3D planets (always orbiting + rotating on axis!)
      for (const p of planets) {
        if (p.destroyed) continue;
        p.sphere.rotation.y += p.isCore ? 0.006 : 0.012;

        if (p.isCore) {
          if (p.attached) {
            p.vel.x += (0 - p.pos.x) * 0.06;
            p.vel.y += (0 - p.pos.y) * 0.06;
            p.vel.z += (0 - p.pos.z) * 0.06;
            p.vel.multiplyScalar(0.84);
          } else {
            p.vel.multiplyScalar(0.985);
          }
          p.pos.add(p.vel);
          p.group.position.copy(p.pos);
          sunLight.position.copy(p.pos);
        } else {
          if (p.attached) {
            p.orbitAngle += p.orbitSpeed;
            const lx = Math.cos(p.orbitAngle) * p.orbitRadius;
            const lz = Math.sin(p.orbitAngle) * p.orbitRadius;
            const y1 = -lz * Math.sin(p.orbitTiltX);
            const z1 = lz * Math.cos(p.orbitTiltX);
            const tx = lx * Math.cos(p.orbitTiltZ) - y1 * Math.sin(p.orbitTiltZ);
            const ty = lx * Math.sin(p.orbitTiltZ) + y1 * Math.cos(p.orbitTiltZ);

            p.vel.x += (tx - p.pos.x) * 0.08;
            p.vel.y += (ty - p.pos.y) * 0.08;
            p.vel.z += (z1 - p.pos.z) * 0.08;
            p.vel.multiplyScalar(0.82);
          } else {
            p.vel.multiplyScalar(0.985);
          }

          p.pos.add(p.vel);
          p.group.position.copy(p.pos);

          for (const m of p.moons) {
            m.angle += m.speed;
            m.mesh.position.set(
              Math.cos(m.angle) * m.dist,
              Math.sin(m.angle) * Math.sin(m.tilt) * m.dist,
              Math.sin(m.angle) * Math.cos(m.tilt) * m.dist
            );
          }
        }
      }

      // Camera follows moving selected planet smoothly!
      const camOrb = camOrbitRef.current;
      const focused = selectedIdRef.current
        ? planets.find((p) => p.id === selectedIdRef.current && !p.destroyed)
        : null;
      const goalTarget = focused ? focused.pos : new THREE.Vector3(0, 0, 0);
      const goalDist = focused ? (focused.isCore ? 230 : 175) : 660;

      camOrb.target.lerp(goalTarget, 0.14);
      camOrb.distance += (goalDist - camOrb.distance) * 0.09;

      const cosP = Math.cos(camOrb.pitch);
      camera.position.set(
        camOrb.target.x + Math.sin(camOrb.yaw) * cosP * camOrb.distance,
        camOrb.target.y + Math.sin(camOrb.pitch) * camOrb.distance,
        camOrb.target.z + Math.cos(camOrb.yaw) * cosP * camOrb.distance
      );
      camera.lookAt(camOrb.target);

      // Proportional eating of page UI & text elements + ALL winter snow/objects/snowplow by Gargantua!
      if (holes.length > 0 && outerRef.current) {
        const mega = holes.reduce((best, cur) => (cur.radius > best.radius ? cur : best));
        const rect = outerRef.current.getBoundingClientRect();
        const projected = mega.pos.clone().project(camera);
        const sx = rect.left + (projected.x * 0.5 + 0.5) * rect.width;
        const sy = rect.top + (-projected.y * 0.5 + 0.5) * rect.height;
        const screenRadius = Math.max(18, Math.min(260, mega.radius * 0.55));

        const eatenWinter = NewYearMode.setBlackHoles(
          holes.map((h) => {
            const p = h.pos.clone().project(camera);
            return {
              screenX: rect.left + (p.x * 0.5 + 0.5) * rect.width,
              screenY: rect.top + (-p.y * 0.5 + 0.5) * rect.height,
              radius: Math.max(18, Math.min(260, h.radius * 0.55)),
            };
          })
        );
        let holeGrew = false;
        if (eatenWinter.snowUnits > 0) {
          // Gentle visible growth from snowflakes & snowdrifts (~+1px per ~45 flakes, never runaway)
          mega.radius = Math.min(2400, mega.radius + eatenWinter.snowUnits * 0.022);
          holeGrew = true;
        }
        if (eatenWinter.objectRadii.length > 0) {
          for (const objR of eatenWinter.objectRadii) {
            mega.radius = Math.min(2400, Math.hypot(mega.radius, objR * 0.45) + 1.5);
          }
          holeGrew = true;
        }
        if (holeGrew) {
          mega.group.scale.setScalar(mega.radius);
        }

        if (mega.radius >= 20 && !singularityActiveRef.current) {
          const textPullRange = Math.max(300, screenRadius * 6.5);

          const els = document.querySelectorAll<HTMLElement>(
            '.page-tag, .nav-pill, .brand-btn, .header-actions button, .header-actions a, .stage-actions-bar button, .partners-stage-hud, .mobile-nav-item, .mobile-bottom-nav, .ny-garland-bar, .page-head h1, .page-head p, .archive-card li, .archive-bar, .site-footer div, .archive-card, .os-header, .site-footer, .partners-stage-wrap'
          );

          const allPlanetsEaten = planets.length > 0 && planets.every((p) => p.destroyed);

          // Check if every non-stage DOM element has been eaten before touching .partners-stage-wrap!
          let otherDomRemaining = false;
          for (const [el, st] of suckedElsRef.current.entries()) {
            if (!el.classList.contains('partners-stage-wrap') && !st.eaten) {
              otherDomRemaining = true;
              break;
            }
          }

          els.forEach((el, idx) => {
            if (el.closest('[data-singularity-overlay]')) return;
            if (!suckedElsRef.current.has(el)) {
              const r = el.getBoundingClientRect();
              const rawRadius = Math.sqrt(Math.max(100, r.width * r.height)) * 0.24;
              const eatRadius = el.classList.contains('partners-stage-wrap')
                ? 220
                : el.classList.contains('ny-garland-bar') || el.classList.contains('mobile-bottom-nav')
                  ? Math.min(72, Math.max(18, rawRadius))
                  : Math.max(18, rawRadius);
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

            // Keep the 3D stage visible until ALL planets and ALL other UI elements have been sucked in!
            if (el.classList.contains('partners-stage-wrap') && (!allPlanetsEaten || otherDomRemaining)) {
              return;
            }
            const effectiveRadius = mega.radius * 0.55;
            if (effectiveRadius < st.eatRadius * 0.75) return;

            const curX = st.ox + st.tx;
            const curY = st.oy + st.ty;
            const dx = sx - curX;
            const dy = sy - curY;
            const dist = Math.hypot(dx, dy) || 1;

            // Use screenRadius (not raw 3D world radius) so elements visibly fly all the way into the hole!
            if (dist < Math.max(22, Math.min(85, screenRadius * 0.55))) {
              st.eaten = true;
              el.style.transform = `translate(${(sx - st.ox).toFixed(1)}px, ${(sy - st.oy).toFixed(1)}px) scale(0) rotate(${st.rot.toFixed(1)}deg)`;
              el.style.opacity = '0';
              el.style.pointerEvents = 'none';
              mega.radius = Math.min(2400, Math.hypot(mega.radius, st.eatRadius * 0.45) + 1.5);
              mega.group.scale.setScalar(mega.radius);
              return;
            }

            if (dist < textPullRange) {
              const norm = (textPullRange - dist) / textPullRange;
              const sizeWeight = Math.max(0.35, 1 - st.eatRadius / 320);
              const accel = Math.pow(norm, 2.2) * (0.45 + screenRadius * 0.015) * sizeWeight;
              const nx = dx / dist;
              const ny = dy / dist;
              st.vx = st.vx * 0.88 + nx * accel;
              st.vy = st.vy * 0.88 + ny * accel;
              st.tx += st.vx;
              st.ty += st.vy;
              st.rot += (idx % 2 === 0 ? 1 : -1) * Math.pow(norm, 1.5) * 0.35;

              const origDist = Math.hypot(sx - st.ox, sy - st.oy) || 1;
              const progress = Math.min(1, 1 - dist / origDist);
              const sc = Math.max(0.08, 1 - progress * 0.88);
              const alpha = Math.max(0.1, 1 - progress * 0.85);
              el.style.transform = `translate(${st.tx.toFixed(1)}px, ${st.ty.toFixed(1)}px) scale(${sc.toFixed(2)}) rotate(${st.rot.toFixed(1)}deg)`;
              el.style.opacity = alpha.toFixed(2);
            }
          });

          // Trigger Singularity ONLY after EVERY planet and EVERY UI element has been visibly sucked in!
          const tracked = Array.from(suckedElsRef.current.values());
          const allDom = tracked.length > 0 && tracked.every((s) => s.eaten);
          if (allPlanetsEaten && allDom && !singularityActiveRef.current) {
            singularityActiveRef.current = true;
            setSingularity({ active: true, screenX: sx, screenY: sy, eaten: false });
            if (singularityTimerRef.current) window.clearTimeout(singularityTimerRef.current);
            singularityTimerRef.current = window.setTimeout(() => {
              setSingularity((cur) => (cur.active ? { ...cur, eaten: true } : cur));
            }, 1400);
          }
        }
      } else {
        NewYearMode.setBlackHoles([]);
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 900;
      const h = container.clientHeight || 740;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      NewYearMode.setBlackHoles([]);
      if (singularityTimerRef.current) window.clearTimeout(singularityTimerRef.current);
      clearActiveImages();
      for (const el of suckedElsRef.current.keys()) {
        el.style.transition = '';
        el.style.transform = '';
        el.style.opacity = '';
        el.style.pointerEvents = '';
      }
      suckedElsRef.current.clear();
      disposeObject3D(scene);
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [data]);

  const handleStageClick = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = mountRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!container || !scene || !camera) return;

    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);

    if (holeModeRef.current) {
      sound.playPulse();
      // Intersect ray with horizontal orbital plane y = 0 (stationary in 3D space!)
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(plane, hit)) {
        raycaster.ray.at(500, hit);
      }
      // Clamp reasonably into the solar system space
      if (hit.length() > 650) hit.setLength(650);

      // Always grow the existing 3D black hole so duplicates never appear!
      const existing = holesRef.current[0];
      if (existing) {
        existing.radius = Math.min(2400, Math.hypot(existing.radius, 24) + 5);
        existing.group.scale.setScalar(existing.radius);
      } else {
        const initR = 26;
        const { group, disk, lensing } = createGargantuaMesh(initR);
        group.position.copy(hit);
        scene.add(group);
        holesRef.current.push({
          id: ++holeSeqRef.current,
          group,
          disk,
          lensing,
          pos: hit.clone(),
          radius: initR,
          baseRadius: initR,
        });
        setHoleCount(holesRef.current.length);
      }
      return;
    }

    // Raycast against 3D spheres to select a planet!
    const meshes = planetsRef.current
      .filter((p) => !p.destroyed)
      .map((p) => p.sphere);
    const hits = raycaster.intersectObjects(meshes, false);
    if (hits.length > 0) {
      const hitMesh = hits[0].object;
      const found = planetsRef.current.find((p) => p.sphere === hitMesh);
      if (found) {
        sound.playPop();
        if (found.isCore) {
          selectedIdRef.current = 'core';
          setSelectedPartner({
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
          });
        } else {
          selectedIdRef.current = found.id;
          setSelectedPartner(found.partner || null);
        }
      }
    }
  };

  return (
    <div ref={outerRef}>
      <div
        className="partners-stage-wrap"
        style={{
          cursor: holeMode ? 'crosshair' : isDragging ? 'grabbing' : 'grab',
          background:
            'radial-gradient(circle at 50% 45%, rgba(170, 59, 59, 0.22), rgba(14, 7, 6, 0.98) 72%)',
        }}
        onPointerDown={(e) => {
          setIsDragging(true);
          dragRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            moved: false,
            touchAxis: null,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.lastX;
          const dy = e.clientY - dragRef.current.lastY;
          const totalDx = Math.abs(e.clientX - dragRef.current.startX);
          const totalDy = Math.abs(e.clientY - dragRef.current.startY);
          if (totalDx + totalDy > 5) dragRef.current.moved = true;

          // On touchscreens, let vertical swipes scroll the page smoothly (pan-y); horizontal swipes orbit 3D!
          if (e.pointerType === 'touch') {
            if (!dragRef.current.touchAxis && totalDx + totalDy > 8) {
              dragRef.current.touchAxis = totalDy > totalDx * 1.2 ? 'v' : 'h';
            }
            if (dragRef.current.touchAxis === 'v') {
              dragRef.current.active = false;
              setIsDragging(false);
              return;
            }
          }

          camOrbitRef.current.yaw -= dx * 0.006;
          if (e.pointerType !== 'touch') {
            camOrbitRef.current.pitch = Math.max(
              -1.2,
              Math.min(1.2, camOrbitRef.current.pitch + dy * 0.006)
            );
          }
          dragRef.current.lastX = e.clientX;
          dragRef.current.lastY = e.clientY;
        }}
        onPointerUp={(e) => {
          if (!dragRef.current.moved) {
            handleStageClick(e);
          }
          dragRef.current.active = false;
          setIsDragging(false);
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setIsDragging(false);
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
          setIsDragging(false);
        }}
      >
        {/* 3D WebGL Mount */}
        <div
          ref={mountRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        />
        {webglFailed && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 24,
              textAlign: 'center',
              color: 'var(--text)',
              fontWeight: 700,
              zIndex: 45,
            }}
          >
            3D-режим временно недоступен (WebGL отключён или контекст потерян). Переключись на 2D Вид.
          </div>
        )}

        {/* 3D HUD */}
        <div
          style={{
            position: 'absolute',
            left: 14,
            top: 12,
            zIndex: 40,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div
            className="partners-stage-hud"
            style={{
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
            <Move3d size={14} style={{ color: 'var(--strawberry)' }} />
            <span>3D Сферы • Крути мышкой и кликай по планетам</span>
          </div>

          <button
            type="button"
            className={holeMode ? 'btn-primary' : 'btn-secondary'}
            style={{
              padding: '5px 12px',
              fontSize: '0.78rem',
              background: holeMode ? '#d92638' : undefined,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setHoleMode((v) => !v);
            }}
          >
            <CircleDot size={14} />
            Чёрная дыра
          </button>

          {(holeCount > 0 || destroyedCount > 0) && (
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                restoreUniverse();
              }}
            >
              <Link2 size={14} />
              Восстановить 3D
            </button>
          )}

          {selectedPartner && (
            <button
              type="button"
              className="btn-primary"
              style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                selectedIdRef.current = null;
                setSelectedPartner(null);
              }}
            >
              <ArrowLeft size={14} />
              Назад к орбитам
            </button>
          )}
        </div>

        {/* Focused Planet Info Card */}
        {selectedPartner && (
          <div
            className="partner-tooltip"
            style={{ zIndex: 50 }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="partner-banner">
              {selectedPartner.bannerUrl && (
                <img
                  src={selectedPartner.bannerUrl}
                  alt={selectedPartner.name}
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
                  marginTop: selectedPartner.iconUrl ? -34 : 0,
                  marginBottom: 8,
                  position: 'relative',
                  zIndex: 2,
                }}
              >
                {selectedPartner.iconUrl && (
                  <img
                    src={selectedPartner.iconUrl}
                    alt={selectedPartner.name}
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
                <div style={{ paddingTop: selectedPartner.iconUrl ? 22 : 0, minWidth: 0 }}>
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontWeight: 700,
                      fontSize: '1.05rem',
                      lineHeight: 1.2,
                    }}
                  >
                    {selectedPartner.name}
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
                    {(selectedPartner.onlineCount ?? 0).toLocaleString('ru-RU')} онлайн •{' '}
                    {(selectedPartner.memberCount ?? 0).toLocaleString('ru-RU')} уч.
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
                {selectedPartner.description}
              </p>

              <div style={{ display: 'flex', gap: 8 }}>
                <a
                  href={safeExternalUrl(selectedPartner.inviteUrl)}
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
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '8px 12px', fontSize: '0.82rem' }}
                  onClick={() => {
                    selectedIdRef.current = null;
                    setSelectedPartner(null);
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Singularity Overlay when 3D Gargantua eats the entire site! (portaled to body) */}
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
              transition: 'background 1.1s ease 0.4s',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {!singularity.eaten && (
              <div
                style={{
                  position: 'fixed',
                  left: singularity.screenX,
                  top: singularity.screenY,
                  width: 240,
                  height: 240,
                  borderRadius: '50%',
                  background: '#000',
                  border: '6px solid #ffa710',
                  boxShadow: '0 0 90px 35px rgba(255, 167, 16, 0.65)',
                  transform: 'translate(-50%, -50%) scale(16)',
                  transition: 'transform 1.4s cubic-bezier(0.55, 0, 0.9, 0.45)',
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
