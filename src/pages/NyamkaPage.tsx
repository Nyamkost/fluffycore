import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  Palette,
  Send,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type { SiteData } from '../types';
import { RevealOnScroll, TiltCard } from '../components/EffectsPrimitives';
import { sound } from '../utils/sound';
import { copyTextSafe } from '../utils/clipboard';
import { safeExternalUrl } from '../utils/url';

interface Props {
  data: SiteData;
}

const CHOCO_SWATCHES = [
  { hex: '#FFF3E6', name: 'Молочный крем' },
  { hex: '#D99B72', name: 'Нежная карамель' },
  { hex: '#A85B31', name: 'Молочный шоколад' },
  { hex: '#6B361F', name: 'Какао-глазурь' },
  { hex: '#3B1D12', name: 'Тёмный шоколад' },
  { hex: '#E03E4B', name: 'Спелая клубника' },
];

const GLITCH_TOKENS = [
  'ERR_0xF4//',
  '0xDEAD_CORE',
  'сб0й_#991',
  'ERR_404_X',
  'FATAL::0x7F',
  '?!#%@&*_99%',
  'SYS_0x00_!',
  'NYAMKA.ERR',
];
const GLITCH_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%@&*!?/';

const LIKES_STORAGE_KEY = 'fc_nyamka_likes_v1';

function loadLikesMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LIKES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const safe: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype' && v === 1) {
        safe[k] = 1;
      }
    }
    return safe;
  } catch {
    return {};
  }
}

function makeRandomGlitchFragment(): string {
  if (Math.random() < 0.4) {
    return GLITCH_TOKENS[Math.floor(Math.random() * GLITCH_TOKENS.length)];
  }
  const len = 8 + Math.floor(Math.random() * 4);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += GLITCH_CHARS[Math.floor(Math.random() * GLITCH_CHARS.length)];
  }
  return out;
}

const NyamkaGlitchError: React.FC = () => {
  const [glitchText, setGlitchText] = useState(GLITCH_TOKENS[0]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) setGlitchText(makeRandomGlitchFragment());
    }, 55);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span className="nyamka-glitch-error" aria-hidden="true">
      {glitchText}
    </span>
  );
};

export const NyamkaPage: React.FC<Props> = ({ data }) => {
  const { nyamka } = data;
  const [activeRef, setActiveRef] = useState(0);
  const [activeVariants, setActiveVariants] = useState<Record<string, number>>({});
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const copiedHexTimerRef = useRef<number | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [refLightboxIdx, setRefLightboxIdx] = useState<number | null>(null);

  // Gallery likes state
  const [likes, setLikes] = useState<Record<string, number>>(() => loadLikesMap());

  const lightboxIdx = useMemo(() => {
    if (!lightboxSrc) return null;
    const idx = nyamka.gallery.findIndex((g) => g.src === lightboxSrc);
    return idx >= 0 ? idx : null;
  }, [lightboxSrc, nyamka.gallery]);

  useEffect(() => {
    if (lightboxIdx === null && refLightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxSrc(null);
        setRefLightboxIdx(null);
      } else if (lightboxIdx !== null && nyamka.gallery.length > 0 && e.key === 'ArrowRight') {
        const next = nyamka.gallery[(lightboxIdx + 1) % nyamka.gallery.length];
        if (next) setLightboxSrc(next.src);
      } else if (lightboxIdx !== null && nyamka.gallery.length > 0 && e.key === 'ArrowLeft') {
        const prev =
          nyamka.gallery[(lightboxIdx - 1 + nyamka.gallery.length) % nyamka.gallery.length];
        if (prev) setLightboxSrc(prev.src);
      } else if (refLightboxIdx !== null && nyamka.references.length > 0 && e.key === 'ArrowRight') {
        setRefLightboxIdx((refLightboxIdx + 1) % nyamka.references.length);
      } else if (refLightboxIdx !== null && nyamka.references.length > 0 && e.key === 'ArrowLeft') {
        setRefLightboxIdx(
          (refLightboxIdx - 1 + nyamka.references.length) % nyamka.references.length
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, refLightboxIdx, nyamka.gallery, nyamka.references.length]);

  const copyColor = (hex: string) => {
    sound.playSuccess();
    copyTextSafe(hex);
    setCopiedHex(hex);
    if (copiedHexTimerRef.current) window.clearTimeout(copiedHexTimerRef.current);
    copiedHexTimerRef.current = window.setTimeout(() => {
      setCopiedHex(null);
      copiedHexTimerRef.current = null;
    }, 1500);
  };

  useEffect(() => {
    return () => {
      if (copiedHexTimerRef.current) window.clearTimeout(copiedHexTimerRef.current);
    };
  }, []);

  const toggleLikeArt = (e: React.MouseEvent, src: string) => {
    e.stopPropagation();
    sound.playPop();
    setLikes((prev) => {
      const cur = prev[src] || 0;
      const nextVal = cur > 0 ? 0 : 1;
      const next = { ...prev, [src]: nextVal };
      if (nextVal === 0) delete next[src];
      try {
        localStorage.setItem(LIKES_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const activeGalleryItem = lightboxIdx !== null ? nyamka.gallery[lightboxIdx] : null;
  const activeRefItem =
    refLightboxIdx !== null ? nyamka.references[refLightboxIdx] : null;
  const currentRefIdx = nyamka.references[activeRef] ? activeRef : 0;
  const currentRefItem = nyamka.references[currentRefIdx] || null;
  const isLightboxOpen = Boolean(activeGalleryItem || activeRefItem);

  useEffect(() => {
    if (!isLightboxOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isLightboxOpen]);

  return (
    <div>
      <div className="page-head">
        <div className="page-tag">FluffyCore // Маскот сервера</div>
        <h1 className="page-title">Маскот сервера - {nyamka.name}</h1>
        <p className="page-desc nyamka-page-desc">
          {nyamka.lore}
          <NyamkaGlitchError />
        </p>
      </div>

      {/* Reference Sheet + System Specs & Chocolate Palette */}
      <div className="hero-grid" style={{ marginBottom: 30 }}>
        <div className="archive-card">
          <div className="archive-bar">
            <span>Референс Нямки</span>
            <div style={{ display: 'flex', gap: 6 }}>
              {nyamka.references.map((ref, idx) => (
                <button
                  key={ref.src}
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setActiveRef(idx);
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 8,
                    border: '1.5px solid var(--border)',
                    background: activeRef === idx ? 'var(--strawberry)' : 'var(--surface)',
                    color: activeRef === idx ? '#fff' : 'var(--text)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                  }}
                >
                  Версия {idx + 1}
                </button>
              ))}
            </div>
          </div>
          <div className="archive-body" style={{ padding: 14 }}>
            {currentRefItem && (
            <img
              src={currentRefItem.src}
              alt={currentRefItem.title}
              onClick={() => {
                sound.playClick();
                setRefLightboxIdx(currentRefIdx);
              }}
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = './fluffycore-sun.jpg';
              }}
              style={{
                width: '100%',
                borderRadius: 12,
                border: '2px solid var(--border)',
                cursor: 'pointer',
                display: 'block',
                transition: 'transform 0.25s ease',
              }}
            />
            )}
          </div>
        </div>

        <div className="archive-card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="archive-bar">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={14} /> ИНФОРМАЦИЯ О НЯМКЕ
            </span>
            <span>FluffyCore</span>
          </div>
          <div className="archive-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="ref-loading-bar" />
            {nyamka.facts.map((f) => (
              <div
                key={f.label}
                style={{
                  background: 'var(--surface-alt)',
                  border: '2px solid var(--border)',
                  borderRadius: 12,
                  padding: '10px 14px',
                }}
              >
                <div
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.74rem',
                    color: 'var(--choco-caramel)',
                    fontWeight: 700,
                  }}
                >
                  {f.label}
                </div>
                <div style={{ fontWeight: 700, marginTop: 2 }}>{f.value}</div>
              </div>
            ))}

            {/* Interactive Chocolate Palette from Nyamka's Reference Sheet */}
            <div
              style={{
                background: 'var(--surface-alt)',
                border: '2px solid var(--border)',
                borderRadius: 12,
                padding: '12px 14px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  color: 'var(--choco-caramel)',
                  marginBottom: 8,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Palette size={13} /> ПАЛИТРА
                </span>
                {copiedHex && (
                  <span style={{ color: '#38c172', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <Check size={12} /> {copiedHex}
                  </span>
                )}
              </div>
              <div className="swatch-row">
                {CHOCO_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    className="choco-swatch"
                    style={{ background: sw.hex }}
                    onClick={() => copyColor(sw.hex)}
                    data-tooltip={`${sw.name} (${sw.hex})`}
                    aria-label={`${sw.name} (${sw.hex}) - нажми, чтобы скопировать`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Unified Gallery */}
      <RevealOnScroll>
        <div className="page-tag" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <ImageIcon size={14} /> ГАЛЕРЕЯ ({nyamka.gallery.length})
        </div>
        <h2 style={{ fontFamily: 'var(--font-display)', margin: '0 0 14px', fontSize: '1.5rem' }}>
          Галерея
        </h2>

        <div className="gallery-grid">
          {nyamka.gallery.map((item) => {
              const variants =
                item.variants && item.variants.length > 0 ? item.variants : [item.src];
              const rawIdx = activeVariants[item.src] ?? 0;
              const vIdx = variants[rawIdx] ? rawIdx : 0;
              const displaySrc = variants[vIdx];
              const isLiked =
                Object.prototype.hasOwnProperty.call(likes, item.src) && likes[item.src] === 1;
              return (
                <TiltCard
                  key={item.src}
                  maxDeg={5}
                  onClick={() => {
                    sound.playClick();
                    setLightboxSrc(item.src);
                  }}
                >
                  <div className="art-card" onMouseEnter={() => sound.playHover()}>
                    {item.kind === 'gif' ? (
                      <video
                        src={displaySrc}
                        autoPlay
                        loop
                        muted
                        playsInline
                      />
                    ) : (
                      <img
                        src={displaySrc}
                        alt={item.title}
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = './fluffycore-sun.jpg';
                        }}
                      />
                    )}
                    <div className="art-caption art-caption-flex">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="art-title">{item.title}</div>
                        <div className="art-credit">{item.credit}</div>
                        {variants.length > 1 && (
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: 4,
                              marginTop: 6,
                            }}
                          >
                            {variants.map((vSrc, idx) => (
                              <button
                                key={vSrc}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  sound.playClick();
                                  setActiveVariants((prev) => ({
                                    ...prev,
                                    [item.src]: idx,
                                  }));
                                }}
                                style={{
                                  padding: '2px 8px',
                                  borderRadius: 7,
                                  border: '1.5px solid var(--border)',
                                  background:
                                    vIdx === idx ? 'var(--strawberry)' : 'var(--surface)',
                                  color: vIdx === idx ? '#fff' : 'var(--text)',
                                  fontFamily: 'var(--font-mono)',
                                  fontSize: '0.68rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                                aria-label={`Версия ${idx + 1}`}
                              >
                                {idx + 1}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        className={`art-like-btn ${isLiked ? 'is-liked' : ''}`}
                        onClick={(e) => toggleLikeArt(e, item.src)}
                        aria-label={isLiked ? 'Убрать из любимых' : 'Добавить в любимые'}
                        data-tooltip={isLiked ? 'В избранном!' : 'Лайкнуть арт'}
                      >
                        <Heart size={15} fill={isLiked ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>
                </TiltCard>
              );
          })}
        </div>
      </RevealOnScroll>

      {/* Reference Sheet Split Lightbox (matches Gallery Lightbox) */}
      {activeRefItem &&
        refLightboxIdx !== null &&
        createPortal(
          <div className="lightbox-backdrop" data-snow="off" onClick={() => setRefLightboxIdx(null)}>
            <div
              className="lightbox-content"
              style={{ maxWidth: 'min(920px, 94vw)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="archive-bar">
                <span>
                  {activeRefItem.title} ({refLightboxIdx + 1}/{nyamka.references.length})
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="nyamka-min-btn"
                    onClick={() =>
                      setRefLightboxIdx(
                        (refLightboxIdx - 1 + nyamka.references.length) %
                          nyamka.references.length
                      )
                    }
                    data-tooltip="Предыдущий (←)"
                    data-tooltip-pos="bottom"
                    aria-label="Предыдущий референс"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="nyamka-min-btn"
                    onClick={() =>
                      setRefLightboxIdx((refLightboxIdx + 1) % nyamka.references.length)
                    }
                    data-tooltip="Следующий (→)"
                    data-tooltip-pos="bottom"
                    aria-label="Следующий референс"
                  >
                    <ChevronRight size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label="Закрыть"
                    onClick={() => setRefLightboxIdx(null)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text)',
                      display: 'inline-flex',
                      marginLeft: 4,
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="lightbox-split">
                <div className="lightbox-media-box">
                  <img
                    src={activeRefItem.src}
                    alt={activeRefItem.title}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = './fluffycore-sun.jpg';
                    }}
                  />
                </div>

                <div className="lightbox-info-panel">
                  <div className="page-tag" style={{ marginBottom: 10 }}>
                    Информация об арте
                  </div>
                  <h3
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.35rem',
                      margin: '0 0 14px',
                      lineHeight: 1.2,
                    }}
                  >
                    {activeRefItem.title}
                  </h3>

                  <div
                    style={{
                      background: 'var(--surface-alt)',
                      border: '2px solid var(--border)',
                      borderRadius: 12,
                      padding: '10px 12px',
                      marginBottom: 14,
                    }}
                  >
                    <div
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.72rem',
                        color: 'var(--choco-caramel)',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <User size={13} /> ХУДОЖНИК
                    </div>
                    <div style={{ fontWeight: 800, fontSize: '1rem', marginTop: 3 }}>
                      {activeRefItem.credit.replace(/^Art by\s+/i, '')}
                    </div>
                  </div>

                  {activeRefItem.tgUrl && (
                    <a
                      href={safeExternalUrl(activeRefItem.tgUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary"
                      onClick={() => sound.playClick()}
                      style={{ width: '100%', justifyContent: 'center' }}
                    >
                      <Send size={15} />
                      ТГК художника
                      <ExternalLink size={14} />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Gallery Lightbox with Artist Info & TGC Link */}
      {activeGalleryItem &&
        lightboxIdx !== null &&
        createPortal(
          <div className="lightbox-backdrop" data-snow="off" onClick={() => setLightboxSrc(null)}>
            <div
              className="lightbox-content"
              style={{ maxWidth: 'min(920px, 94vw)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="archive-bar">
                <span>
                  {activeGalleryItem.title} ({lightboxIdx + 1}/{nyamka.gallery.length})
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="nyamka-min-btn"
                    onClick={() => {
                      const prev =
                        nyamka.gallery[
                          (lightboxIdx - 1 + nyamka.gallery.length) % nyamka.gallery.length
                        ];
                      if (prev) setLightboxSrc(prev.src);
                    }}
                    data-tooltip="Предыдущий (←)"
                    data-tooltip-pos="bottom"
                    aria-label="Предыдущий арт"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="nyamka-min-btn"
                    onClick={() => {
                      const next = nyamka.gallery[(lightboxIdx + 1) % nyamka.gallery.length];
                      if (next) setLightboxSrc(next.src);
                    }}
                    data-tooltip="Следующий (→)"
                    data-tooltip-pos="bottom"
                    aria-label="Следующий арт"
                  >
                    <ChevronRight size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label="Закрыть"
                    onClick={() => setLightboxSrc(null)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text)',
                      display: 'inline-flex',
                      marginLeft: 4,
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="lightbox-split">
                <div className="lightbox-media-box">
                  {activeGalleryItem.kind === 'gif' ? (
                    <video
                      src={
                        (activeGalleryItem.variants &&
                          activeGalleryItem.variants[
                            activeVariants[activeGalleryItem.src] ?? 0
                          ]) ||
                        activeGalleryItem.src
                      }
                      autoPlay
                      loop
                      muted
                      playsInline
                    />
                  ) : (
                    <img
                      src={
                        (activeGalleryItem.variants &&
                          activeGalleryItem.variants[
                            activeVariants[activeGalleryItem.src] ?? 0
                          ]) ||
                        activeGalleryItem.src
                      }
                      alt={activeGalleryItem.title}
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = './fluffycore-sun.jpg';
                      }}
                    />
                  )}
                </div>

                <div className="lightbox-info-panel">
                  <div className="page-tag" style={{ marginBottom: 10 }}>
                    Информация об арте
                  </div>
                  <h3
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.35rem',
                      margin: '0 0 14px',
                      lineHeight: 1.2,
                    }}
                  >
                    {activeGalleryItem.title}
                  </h3>

                  {activeGalleryItem.variants && activeGalleryItem.variants.length > 1 && (
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'nowrap',
                        gap: 5,
                        marginBottom: 14,
                      }}
                    >
                      {activeGalleryItem.variants.map((vSrc, idx) => {
                        const curIdx = activeVariants[activeGalleryItem.src] ?? 0;
                        return (
                          <button
                            key={vSrc}
                            type="button"
                            onClick={() => {
                              sound.playClick();
                              setActiveVariants((prev) => ({
                                ...prev,
                                [activeGalleryItem.src]: idx,
                              }));
                            }}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              whiteSpace: 'nowrap',
                              padding: '5px 6px',
                              borderRadius: 8,
                              border: '1.5px solid var(--border)',
                              background:
                                curIdx === idx ? 'var(--strawberry)' : 'var(--surface)',
                              color: curIdx === idx ? '#fff' : 'var(--text)',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            Версия {idx + 1}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div
                    style={{
                      background: 'var(--surface-alt)',
                      border: '2px solid var(--border)',
                      borderRadius: 12,
                      padding: '10px 12px',
                      marginBottom: 14,
                    }}
                  >
                    <div
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.72rem',
                        color: 'var(--choco-caramel)',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <User size={13} /> ХУДОЖНИК
                    </div>
                    <div style={{ fontWeight: 800, fontSize: '1rem', marginTop: 3 }}>
                      {activeGalleryItem.credit}
                    </div>
                  </div>

                  {activeGalleryItem.tgUrl && (
                    <a
                      href={safeExternalUrl(activeGalleryItem.tgUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary"
                      onClick={() => sound.playClick()}
                      style={{ width: '100%', justifyContent: 'center' }}
                    >
                      <Send size={15} />
                      ТГК художника
                      {activeGalleryItem.tgNote && (
                        <span
                          style={{
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.72rem',
                            padding: '1px 6px',
                            borderRadius: 6,
                            background: 'rgba(0,0,0,0.28)',
                          }}
                        >
                          {activeGalleryItem.tgNote}
                        </span>
                      )}
                      <ExternalLink size={14} />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
