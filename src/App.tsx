import React, { Component, Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Cookie,
  ExternalLink,
  Heart,
  Home,
  Moon,
  Music,
  Network,
  Shield,
  Snowflake,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import rawSiteData from './data/siteData.json';
import type { PageId, SiteData } from './types';
import { HomePage } from './pages/HomePage';
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy<T>(async (): Promise<{ default: T }> => {
    try {
      const mod = await factory();
      try {
        sessionStorage.removeItem('fc_chunk_reload');
      } catch {}
      return mod;
    } catch (err) {
      let alreadyReloaded = false;
      try {
        alreadyReloaded = sessionStorage.getItem('fc_chunk_reload') === '1';
        if (!alreadyReloaded) {
          sessionStorage.setItem('fc_chunk_reload', '1');
        }
      } catch {}
      if (!alreadyReloaded) {
        window.location.reload();
        return await new Promise<{ default: T }>(() => {});
      }
      throw err;
    }
  });
}

class PageErrorBoundary extends Component<
  { children: React.ReactNode; onReset?: () => void },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; onReset?: () => void }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(err: unknown) {
    console.error('[FluffyCore] Page render error:', err);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="archive-card"
          style={{ maxWidth: 520, margin: '40px auto', textAlign: 'center' }}
        >
          <div className="archive-bar">
            <span>FluffyCore // Восстановление</span>
          </div>
          <div className="archive-body" style={{ padding: '28px 22px' }}>
            <p style={{ margin: '0 0 16px', color: 'var(--text-muted)' }}>
              Сайт обновился на сервере или вкладка долго спала. Нажмите кнопку ниже, чтобы
              обновить страницу.
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                if (this.props.onReset) {
                  this.setState({ hasError: false });
                  this.props.onReset();
                } else {
                  window.location.reload();
                }
              }}
            >
              Обновить страницу
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const HierarchyPage = lazyWithRetry(() =>
  import('./pages/HierarchyPage').then((m) => ({ default: m.HierarchyPage }))
);
const RulesPage = lazyWithRetry(() =>
  import('./pages/RulesPage').then((m) => ({ default: m.RulesPage }))
);
const DonatePage = lazyWithRetry(() =>
  import('./pages/DonatePage').then((m) => ({ default: m.DonatePage }))
);
const PartnersPage = lazyWithRetry(() =>
  import('./pages/PartnersPage').then((m) => ({ default: m.PartnersPage }))
);
const StatsPage = lazyWithRetry(() =>
  import('./pages/StatsPage').then((m) => ({ default: m.StatsPage }))
);
const NyamkaPage = lazyWithRetry(() =>
  import('./pages/NyamkaPage').then((m) => ({ default: m.NyamkaPage }))
);
import { InteractiveBackground } from './components/InteractiveBackground';
import { ChocoDripSvg } from './components/EffectsPrimitives';
import { NyamkaCompanion } from './components/NyamkaCompanion';
import { sound } from './utils/sound';
import { safeExternalUrl } from './utils/url';
import { NewYearMode } from './newyear/newyear-mode';
import './newyear/newyear-mode.css';

const data = rawSiteData as unknown as SiteData;

const VALID_PAGES: PageId[] = [
  'home',
  'hierarchy',
  'rules',
  'donate',
  'partners',
  'nyamka',
  'stats',
];

function readPageFromHash(): PageId {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  return (VALID_PAGES as string[]).includes(raw) ? (raw as PageId) : 'home';
}

const NAV_ITEMS: { id: PageId; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  { id: 'home', label: 'Главная', shortLabel: 'Главная', icon: <Home size={17} /> },
  { id: 'hierarchy', label: 'Персонал', shortLabel: 'Персонал', icon: <Shield size={17} /> },
  { id: 'rules', label: 'Правила', shortLabel: 'Правила', icon: <BookOpen size={17} /> },
  { id: 'donate', label: 'Донат', shortLabel: 'Донат', icon: <Heart size={17} /> },
  { id: 'partners', label: 'Партнёры', shortLabel: 'Партнёры', icon: <Network size={17} /> },
  { id: 'nyamka', label: 'Нямка', shortLabel: 'Нямка', icon: <Sparkles size={17} /> },
  { id: 'stats', label: 'Статистика', shortLabel: 'Стата', icon: <BarChart3 size={17} /> },
];

const KONAMI_SEQ = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'KeyB',
  'KeyA',
];

export default function App() {
  const [page, setPage] = useState<PageId>(() => readPageFromHash());
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('fc_theme_dark') !== '0';
    } catch {
      return true;
    }
  });
  const [sfxMuted, setSfxMuted] = useState(() => sound.isSfxMuted());
  const [musicOn, setMusicOn] = useState(() => sound.isMusicPlaying());
  const [newYearOn, setNewYearOn] = useState(false);
  const [treatSignal, setTreatSignal] = useState(0);

  useEffect(() => {
    return sound.subscribeMusic(() => {
      setMusicOn(sound.isMusicPlaying());
    });
  }, []);
  const [partyMode, setPartyMode] = useState(false);

  // Client-only initialization of isolated NewYearMode module
  useEffect(() => {
    NewYearMode.init({
      excludeSelector:
        '.lightbox-backdrop, .boot-overlay, .partner-tooltip, .nyamka-pet-hitbox, .nyamka-treat-fab',
      lang: 'ru',
      defaultEnabled: true,
      auto: false,
    });
    return NewYearMode.subscribe((st) => {
      setNewYearOn(st.enabled);
    });
  }, []);

  // Sync URL hash / browser history <-> active SPA tab
  useEffect(() => {
    const syncFromLocation = () => {
      const next = readPageFromHash();
      setPage((prev) => {
        if (prev !== next) {
          window.scrollTo({ top: 0, behavior: 'auto' });
          return next;
        }
        return prev;
      });
    };
    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, []);

  // Konami Code Easter egg
  useEffect(() => {
    let konamiIdx = 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const targetEl = e.target instanceof Element ? e.target : null;
      if (targetEl?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.code === KONAMI_SEQ[konamiIdx]) {
        konamiIdx += 1;
        if (konamiIdx === KONAMI_SEQ.length) {
          konamiIdx = 0;
          sound.playSuccess();
          setPartyMode((p) => !p);
        }
      } else {
        konamiIdx = e.code === KONAMI_SEQ[0] ? 1 : 0;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Keep CSS --header-offset synced to fixed .os-header height so content never hides beneath it
  const headerRef = React.useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const syncHeaderOffset = () => {
      const h = el.offsetHeight;
      if (h > 0) {
        document.documentElement.style.setProperty('--header-offset', `${h}px`);
      }
      NewYearMode.rescan();
    };
    syncHeaderOffset();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncHeaderOffset) : null;
    ro?.observe(el);
    window.addEventListener('resize', syncHeaderOffset, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncHeaderOffset);
    };
  }, []);

  // Clean route transition on SPA tab switch so previous page's snow never falls onto the new page
  const prevPageRef = React.useRef<PageId | null>(null);
  useEffect(() => {
    if (prevPageRef.current === null || prevPageRef.current === page) {
      prevPageRef.current = page;
      NewYearMode.setRouteKey(page);
      return;
    }
    prevPageRef.current = page;
    NewYearMode.onRouteChange(page);
    const t = window.setTimeout(() => NewYearMode.rescan(), 320);
    return () => window.clearTimeout(t);
  }, [page]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    try {
      localStorage.setItem('fc_theme_dark', dark ? '1' : '0');
    } catch {}
  }, [dark]);

  useEffect(() => {
    if (partyMode) {
      document.documentElement.setAttribute('data-party', 'true');
    } else {
      document.documentElement.removeAttribute('data-party');
    }
  }, [partyMode]);

  const navigate = useCallback((next: PageId) => {
    const safeNext: PageId = (VALID_PAGES as string[]).includes(next) ? next : 'home';
    sound.playClick();
    setPage(safeNext);
    try {
      const nextHash = safeNext === 'home' ? '#home' : `#${safeNext}`;
      if (window.location.hash !== nextHash) {
        window.history.pushState(null, '', nextHash);
      }
    } catch {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const newYearTooltip = newYearOn
    ? 'Выключить новогодний режим'
    : 'Включить новогодний режим';
  const musicTooltip = musicOn ? 'Выключить музыку' : 'Включить музыку';
  const sfxTooltip = sfxMuted ? 'Включить звуки кликов' : 'Выключить звуки кликов';
  const themeTooltip = dark ? 'Светлая тема' : 'Тёмный шоколад';

  const syncedLabel = (() => {
    const normalized = String(data.syncedAt || '').replace(/(\.\d{3})\d+Z$/, '$1Z');
    const dt = new Date(normalized);
    return Number.isNaN(dt.getTime()) ? 'недавно' : dt.toLocaleString('ru-RU');
  })();

  return (
    <div data-page={page} className="app-shell">
      <InteractiveBackground
        dark={dark}
        partyMode={partyMode}
      />

      <div className="app-flow">
        <header ref={headerRef} className="os-header">
          <div className="choco-drip-bar" />
          <div className="os-header-inner">
            <div className="header-actions">
              <a
                href={safeExternalUrl(data.guild.inviteUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary header-discord-btn"
                onMouseEnter={() => sound.playHover()}
                onClick={() => sound.playClick()}
              >
                <span>Discord</span>
                <ExternalLink size={16} />
              </a>

              <div className="header-utility-group">
                <button
                  type="button"
                  className={`icon-btn ${musicOn ? 'icon-btn-active' : ''}`}
                  onClick={() => {
                    const playing = sound.toggleMusic();
                    setMusicOn(playing);
                  }}
                  data-tooltip={musicTooltip}
                  data-tooltip-pos="bottom"
                  aria-label={musicTooltip}
                  aria-pressed={musicOn}
                >
                  <Music size={19} />
                </button>

                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    const muted = sound.toggleSfx();
                    setSfxMuted(muted);
                  }}
                  data-tooltip={sfxTooltip}
                  data-tooltip-pos="bottom"
                  aria-label={sfxTooltip}
                  aria-pressed={sfxMuted}
                >
                  {sfxMuted ? <VolumeX size={19} /> : <Volume2 size={19} />}
                </button>

                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    sound.playClick();
                    setDark((d) => !d);
                  }}
                  data-tooltip={themeTooltip}
                  data-tooltip-pos="bottom"
                  aria-label={themeTooltip}
                  aria-pressed={!dark}
                >
                  {dark ? <Sun size={20} /> : <Moon size={20} />}
                </button>

                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    sound.playPop();
                    setTreatSignal((s) => s + 1);
                  }}
                  data-tooltip="Бросить вкусняшку"
                  data-tooltip-pos="bottom"
                  aria-label="Бросить вкусняшку"
                >
                  <Cookie size={19} />
                </button>
              </div>
            </div>

            <nav className="nav-pills desktop-nav" aria-label="Навигация">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-pill ${page === item.id ? 'active' : ''}`}
                  onMouseEnter={() => sound.playHover()}
                  onClick={() => navigate(item.id)}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </nav>

            <div className="ny-header-controls">
              <div
                id="ny-header-slot"
                className="ny-header-slot"
                data-newyear-ui="true"
              />
              <button
                type="button"
                className={`icon-btn ny-toggle-btn ${newYearOn ? 'is-active' : ''}`}
                onClick={() => {
                  sound.playClick();
                  NewYearMode.toggle();
                }}
                data-tooltip={newYearTooltip}
                data-tooltip-pos="bottom"
                aria-label={newYearTooltip}
                aria-pressed={newYearOn}
              >
                <Snowflake size={20} />
              </button>
            </div>
          </div>
          <ChocoDripSvg />
        </header>

        <main className="main-wrap">
          <div key={page} className="page-transition">
            {page === 'home' && <HomePage data={data} onNavigate={navigate} />}
            {page !== 'home' && (
              <PageErrorBoundary key={page}>
                <Suspense
                  fallback={
                    <div
                      style={{
                        padding: '48px 16px',
                        textAlign: 'center',
                        color: 'var(--text-muted)',
                        fontSize: '1.05rem',
                      }}
                    >
                      Загрузка раздела...
                    </div>
                  }
                >
                  {page === 'hierarchy' && <HierarchyPage data={data} />}
                  {page === 'rules' && <RulesPage data={data} />}
                  {page === 'donate' && <DonatePage data={data} />}
                  {page === 'partners' && <PartnersPage data={data} />}
                  {page === 'stats' && <StatsPage data={data} />}
                  {page === 'nyamka' && <NyamkaPage data={data} />}
                </Suspense>
              </PageErrorBoundary>
            )}
          </div>
        </main>

        <footer className="site-footer" data-row="bottom">
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: 10,
              flexWrap: 'wrap',
              alignItems: 'center',
            }}
          >
            <span>
              FluffyCore | Furry Femboy
            </span>
          </div>
          <div style={{ marginTop: 6, opacity: 0.78 }}>
            Данные синхронизированы с Discord:{' '}
            {syncedLabel}
          </div>
        </footer>
      </div>

      {/* Strictly bounded document-space slot for settled snowdrifts & snowplow */}
      <div id="ny-doc-slot" className="ny-doc-slot" aria-hidden="true" />

      {/* Interactive Pixel Nyamka Companion */}
      <NyamkaCompanion
        enabled
        dark={dark}
        pageKey={page}
        treatSignal={treatSignal}
      />

      {/* Mobile App-Style Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav" aria-label="Мобильная навигация">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`mobile-nav-item ${page === item.id ? 'active' : ''}`}
            onClick={() => navigate(item.id)}
          >
            {item.icon}
            <span>{item.shortLabel}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
