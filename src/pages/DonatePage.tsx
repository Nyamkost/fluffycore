import React from 'react';
import { Coins, ExternalLink, Heart, Sparkles } from 'lucide-react';
import type { SiteData } from '../types';
import { AnimatedCounter, RevealOnScroll, TiltCard } from '../components/EffectsPrimitives';
import { sound } from '../utils/sound';
import { safeExternalUrl } from '../utils/url';

interface Props {
  data: SiteData;
}

export const DonatePage: React.FC<Props> = ({ data }) => {
  const { donate } = data;
  const totalCollectedRub = donate.donors.reduce((acc, d) => acc + (d.totalRub || 0), 0);

  return (
    <div>
      <div className="page-head">
        <div className="page-tag">FluffyCore // Поддержка сервера</div>
        <h1 className="page-title">Донат и благодарность</h1>
        <p className="page-desc">
          Поддержи сервер монеткой, и получи различные плюшки :3
        </p>
      </div>

      {/* Donation Link (Boosty only - ONLY the button is clickable, not the entire card!) */}
      <RevealOnScroll style={{ marginBottom: 26 }}>
        {donate.links.map((link) => (
          <TiltCard key={link.label} maxDeg={0.8}>
            <div className="archive-card boosty-spotlight">
              <div className="archive-bar">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={14} style={{ color: 'var(--section-accent, var(--strawberry))' }} />
                  ОФИЦИАЛЬНАЯ ССЫЛКА НА ДОНАТ
                </span>
                <span style={{ color: 'var(--section-accent, var(--strawberry))' }}>
                  Собрано сообществом: <AnimatedCounter value={totalCollectedRub} /> ₽
                </span>
              </div>
              <div
                className="archive-body"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 16,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div className="boosty-emblem">🍫</div>
                  <div>
                    <div
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontSize: '1.5rem',
                        fontWeight: 700,
                        color: 'var(--section-accent, var(--strawberry))',
                      }}
                    >
                      {link.label}
                    </div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '1.06rem', marginTop: 4 }}>
                      {link.desc}
                    </div>
                  </div>
                </div>
                <a
                  href={safeExternalUrl(link.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary"
                  onMouseEnter={() => sound.playHover()}
                  onClick={() => sound.playClick()}
                  style={{ flexShrink: 0 }}
                >
                  Перейти на Boosty
                  <ExternalLink size={15} />
                </a>
              </div>
            </div>
          </TiltCard>
        ))}
      </RevealOnScroll>

      {/* Unified Price List (single cohesive color palette across all items) */}
      <RevealOnScroll delayMs={60}>
        <div className="archive-card" style={{ marginBottom: 28 }}>
          <div className="archive-bar">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Coins size={14} /> ЕДИНЫЙ ПРАЙС-ЛИСТ
            </span>
            <span>За покупкой - в ЛС владельцу</span>
          </div>
          <div className="archive-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {donate.priceList.map((row) => (
              <div
                key={row.item}
                className="price-row-card"
                onMouseEnter={() => sound.playHover()}
              >
                <div>
                  <div className="price-row-title">{row.item}</div>
                  <div className="price-row-note">{row.note}</div>
                </div>
                <div className="price-badge-pill">{row.price}</div>
              </div>
            ))}
          </div>
        </div>
      </RevealOnScroll>

      {/* Donors List (Strictly Avatar, Nickname, Total Sum in Rubles + Top-3 badges & floating wave) */}
      <RevealOnScroll delayMs={110}>
        <div className="archive-card">
          <div className="archive-bar">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Heart size={14} style={{ color: 'var(--strawberry)' }} /> ДОСКА БЛАГОДАРНОСТИ ДОНАТЕРАМ
            </span>
            <span>{donate.donors.length} героев</span>
          </div>
          <div className="archive-body">
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                gap: 14,
              }}
            >
              {donate.donors.map((donor, idx) => {
                const medal = idx === 0 ? '👑' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : null;
                return (
                  <div
                    key={donor.id}
                    className={`donor-card ${idx < 3 ? 'donor-top' : ''}`}
                    style={{ animationDelay: `${(idx % 6) * 0.35}s` }}
                    onMouseEnter={() => sound.playHover()}
                  >
                    <div style={{ position: 'relative', flexShrink: 0 }}>
                      {donor.avatarUrl ? (
                        <img
                          src={donor.avatarUrl}
                          alt={donor.name}
                          className="donor-avatar"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = './fluffycore-sun.jpg';
                          }}
                        />
                      ) : (
                        <div className="donor-avatar donor-avatar-fallback">
                          {(Array.from((donor.name || '').trim())[0] || '?').toUpperCase()}
                        </div>
                      )}
                      {medal && <span className="donor-medal">{medal}</span>}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 800,
                          fontSize: '1.08rem',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {donor.name}
                      </div>
                      <div
                        style={{
                          fontFamily: 'var(--font-body)',
                          fontSize: '0.98rem',
                          color: 'var(--strawberry)',
                          fontWeight: 700,
                          marginTop: 2,
                        }}
                      >
                        {donor.totalLabel}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </RevealOnScroll>
    </div>
  );
};
