import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  Film,
  MessageCircleHeart,
  Users,
} from 'lucide-react';
import type { PageId, SiteData } from '../types';
import { AnimatedCounter, RevealOnScroll, TiltCard } from '../components/EffectsPrimitives';
import { sound } from '../utils/sound';
import { copyTextSafe } from '../utils/clipboard';
import { safeExternalUrl } from '../utils/url';

interface Props {
  data: SiteData;
  onNavigate: (page: PageId) => void;
}

export const HomePage: React.FC<Props> = ({ data }) => {
  const { guild } = data;
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const [bannerParallax, setBannerParallax] = useState({ x: 0, y: 0 });

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const copyInvite = () => {
    sound.playSuccess();
    copyTextSafe(guild.inviteUrl);
    setCopied(true);
    if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copiedTimerRef.current = null;
    }, 2000);
  };

  const features = [
    {
      icon: <Film size={20} />,
      title: 'Общение, ивенты и знакомства',
      text: 'Вы почти всегда найдёте собеседника после тяжёлого дня, а иногда мы собираемся на мероприятия и киновечера. Есть и каналы знакомств по возрастным категориям.',
    },
    {
      icon: <MessageCircleHeart size={20} />,
      title: 'Добрая модерация и свобода',
      text: 'Добрая модерация, которая не замутит за каждый чих и с радостью поможет. Свобода слова, каналы на любые темы и свои правила в голосовых.',
    },
    {
      icon: <Bot size={20} />,
      title: 'Маскот Нямка',
      text: 'Наш милый маскот Нямка, с которым мы планируем сделать бота: скоро можно будет пообщаться с ним, отправлять анонимные сообщения и многое другое.',
    },
  ];

  return (
    <div>
      {/* Main Server Archive Card with Parallax Banner */}
      <div
        className="archive-card"
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return;
          const r = e.currentTarget.getBoundingClientRect();
          const nx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
          const ny = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
          setBannerParallax({ x: nx * -14, y: ny * -10 });
        }}
        onPointerLeave={() => setBannerParallax({ x: 0, y: 0 })}
      >
        <div className="archive-bar">
          <span>Discord // MAIN DATA BASE - {guild.shortName}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="archive-dots">
              <span className="archive-dot" style={{ background: '#e03e4b' }} />
              <span className="archive-dot" style={{ background: '#eb933a' }} />
              <span className="archive-dot" style={{ background: '#38c172' }} />
            </div>
          </div>
        </div>

        <div className="hero-banner-wrap">
          {guild.bannerUrl && (
            <img
              src={guild.bannerUrl}
              alt="Баннер FluffyCore"
              className="hero-banner-img"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              style={{
                transform: `scale(1.08) translate(${bannerParallax.x.toFixed(
                  1
                )}px, ${bannerParallax.y.toFixed(1)}px)`,
                transition: 'transform 0.25s ease-out',
              }}
            />
          )}
          <div className="hero-banner-overlay" />
        </div>

        <div className="archive-body">
          <div className="hero-identity">
            <img
              src={guild.iconUrl || './fluffycore-sun.jpg'}
              alt={guild.name}
              className="hero-icon"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = './fluffycore-sun.jpg';
              }}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <h1 className="hero-main-title">{guild.name}</h1>
              <button
                type="button"
                className="invite-copy-chip"
                onClick={copyInvite}
                data-tooltip="Скопировать ссылку-приглашение"
                aria-label="Скопировать ссылку-приглашение"
              >
                <span>discord.gg/{guild.vanityCode}</span>
                {copied ? (
                  <span
                    style={{
                      color: '#38c172',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Check size={13} /> Скопировано!
                  </span>
                ) : (
                  <Copy size={13} />
                )}
              </button>
            </div>
          </div>

          <p
            style={{
              margin: '0 0 18px',
              lineHeight: 1.62,
              color: 'var(--text-muted)',
            }}
          >
            {guild.description}
          </p>

          <div className="stats-row" style={{ marginBottom: 0 }}>
            <div className="stat-box">
              <div className="stat-val">
                <AnimatedCounter value={guild.memberCount} />
              </div>
              <div className="stat-lbl">Участников</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">
                <span className="online-dot" />
                <AnimatedCounter value={guild.onlineCount ?? 0} />
              </div>
              <div className="stat-lbl">Онлайн</div>
            </div>
            <div className="stat-box">
              <div className="stat-val">
                <AnimatedCounter value={guild.boostCount} durationMs={850} />
              </div>
              <div className="stat-lbl">Бустов</div>
            </div>
          </div>
        </div>
      </div>

      {/* Big Red Full-Width Join Server CTA above the 3 feature cards */}
      <div style={{ marginTop: 22 }}>
        <a
          href={safeExternalUrl(guild.inviteUrl)}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary hero-join-cta"
          onMouseEnter={() => sound.playHover()}
          onClick={() => sound.playClick()}
          style={{
            width: '100%',
            justifyContent: 'center',
            padding: '20px 28px',
            fontSize: 'clamp(1.15rem, 2.2vw, 1.45rem)',
            borderRadius: 18,
            boxShadow: 'var(--card-shadow)',
          }}
        >
          <Users size={24} />
          <span>Зайти на сервер {guild.shortName}</span>
          <ExternalLink size={20} />
        </a>
      </div>

      {/* Cozy Server Highlights */}
      <RevealOnScroll delayMs={60} style={{ marginTop: 22 }}>
        <div className="three-col">
          {features.map((feat) => (
            <TiltCard key={feat.title} maxDeg={4}>
              <div className="feature-pill-card" style={{ height: '100%' }}>
                <div className="feature-pill-icon">{feat.icon}</div>
                <div>
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontWeight: 700,
                      fontSize: '1.18rem',
                    }}
                  >
                    {feat.title}
                  </div>
                  <p
                    style={{
                      margin: '4px 0 0',
                      fontSize: '1.04rem',
                      color: 'var(--text-muted)',
                      lineHeight: 1.52,
                    }}
                  >
                    {feat.text}
                  </p>
                </div>
              </div>
            </TiltCard>
          ))}
        </div>
      </RevealOnScroll>
    </div>
  );
};
