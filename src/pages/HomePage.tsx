import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  Film,
  Heart,
  MessageCircleHeart,
  Mic,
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
      title: 'Общение и киновечера',
      text: 'Вы почти всегда найдете себе собеседника после тяжелого дня, а иногда мы собираемся компанией побольше на различные мероприятия и киновечера!',
    },
    {
      icon: <MessageCircleHeart size={20} />,
      title: 'Добрая модерация',
      text: 'Добрая модерация, которая не замутит вас за каждый чих, а если вам понадобится помощь, то с радостью поможет .˙3',
    },
    {
      icon: <Mic size={20} />,
      title: 'Свобода слова',
      text: 'Свобода слова и разные каналы, где вы сможете общаться на любые темы, будь то политика, 18+ и многое другое. А правила в голосовых каналах вы диктуете сами!',
    },
    {
      icon: <Heart size={20} />,
      title: 'Знакомства по возрасту',
      text: 'Каналы для знакомств по возрастным категориям, где вы можете искать друзей или отношения и не бояться, что после анкеты вам напишут злые дяди или наоборот -⩊-',
    },
    {
      icon: <Bot size={20} />,
      title: 'Маскот Нямка',
      text: 'Тебя порадует и наш милый маскот Нямка, с которым мы планируем сделать бота. В скором времени ты сможешь пообщаться с ним, отправить другим участникам анонимные сообщения и много чего другого, хотя пока он еще в разработке...',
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
          {features.slice(0, 3).map((feat) => (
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
        <div className="two-col" style={{ marginTop: 18 }}>
          {features.slice(3).map((feat) => (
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
