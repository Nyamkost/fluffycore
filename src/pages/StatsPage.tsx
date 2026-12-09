import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Check,
  ChevronDown,
  Hash,
  MessageSquare,
  Search,
  TrendingUp,
  Trophy,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { SiteData } from '../types';
import rawMessageStats from '../data/messageStats.json';
import { RevealOnScroll } from '../components/EffectsPrimitives';
import { NewYearMode } from '../newyear/newyear-mode';
import { sound } from '../utils/sound';

type PodiumPeriod = 'all' | 'month' | 'week';
type DailyPeriod = 'all' | 'month' | 'week';

interface PodiumAuthor {
  id: string;
  name: string;
  count: number;
  avatarUrl: string | null;
}

interface LeaderboardEntry {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string | null;
  all: number;
  month: number;
  week: number;
}

interface RankedAuthor extends LeaderboardEntry {
  rank: number;
  count: number;
}

interface DailyMsgPoint {
  date: string;
  total: number;
}

interface MonthlyDynamicPoint {
  key: string;
  label: string;
  joined: number;
  left: number;
}

interface MessageStatsData {
  generatedAt: string;
  latestDate: string | null;
  weekStart?: string | null;
  monthStart?: string | null;
  totalAuthors?: number;
  monthlyDynamics: MonthlyDynamicPoint[];
  topByPeriod: Record<'all' | 'month' | 'week' | 'day', PodiumAuthor[]>;
  days: DailyMsgPoint[];
}

const messageStats = rawMessageStats as unknown as MessageStatsData;

const PODIUM_PERIOD_OPTIONS: { id: PodiumPeriod; label: string }[] = [
  { id: 'all', label: 'Всё время' },
  { id: 'month', label: 'Месяц' },
  { id: 'week', label: 'Неделя' },
];

const DAILY_PERIOD_OPTIONS: { id: DailyPeriod; label: string }[] = [
  { id: 'all', label: 'Всё время' },
  { id: 'month', label: 'Месяц' },
  { id: 'week', label: 'Неделя' },
];

interface Props {
  data: SiteData;
}

function formatDateRu(iso: string): string {
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatAgeLabel(days: number): string {
  const months = Math.floor(days / 30);
  const remDays = days % 30;
  if (months <= 0) return `${days} дн.`;
  return `${days} дн. (~${months} мес.${remDays > 0 ? ` ${remDays} дн.` : ''})`;
}

const MONTH_SHORT_RU = [
  'Янв',
  'Фев',
  'Мар',
  'Апр',
  'Май',
  'Июн',
  'Июл',
  'Авг',
  'Сен',
  'Окт',
  'Ноя',
  'Дек',
];

function formatMonthOnlyLabel(point: MonthlyDynamicPoint): string {
  const m = /^\d{4}-(\d{2})$/.exec(point.key);
  if (m) {
    const idx = Number(m[1]) - 1;
    if (idx >= 0 && idx < 12) return MONTH_SHORT_RU[idx];
  }
  return point.label.replace(/\s+\d{2,4}$/, '').trim();
}

export const StatsPage: React.FC<Props> = ({ data }) => {
  const { guild, stats } = data;

  const [chartMode, setChartMode] = useState<'monthly' | 'cumulative'>('monthly');
  const [hoveredMonthKey, setHoveredMonthKey] = useState<string | null>(null);

  const allMonthlyDynamics = messageStats.monthlyDynamics || [];
  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const m of allMonthlyDynamics) {
      const y = m.key.slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    }
    const arr = Array.from(set).sort((a, b) => Number(b) - Number(a));
    return arr.length > 0 ? arr : [String(new Date().getFullYear())];
  }, [allMonthlyDynamics]);

  const [selectedYear, setSelectedYear] = useState<string>(() => availableYears[0]);
  const [yearMenuOpen, setYearMenuOpen] = useState(false);
  const yearDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!yearMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (yearDropdownRef.current && !yearDropdownRef.current.contains(e.target as Node)) {
        setYearMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setYearMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [yearMenuOpen]);

  // Daily messages chart & Top-3 podium state (default: month)
  const [dailyPeriod, setDailyPeriod] = useState<DailyPeriod>('month');
  const [podiumPeriod, setPodiumPeriod] = useState<PodiumPeriod>('month');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  // Full participant leaderboard (lazy-loaded on expand or search)
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[] | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [visibleLbCount, setVisibleLbCount] = useState(50);

  const ensureLeaderboardLoaded = () => {
    if (leaderboard !== null || leaderboardLoading) return;
    setLeaderboardLoading(true);
    import('../data/messageLeaderboard.json')
      .then((mod) => {
        const list = Array.isArray(mod.default) ? (mod.default as LeaderboardEntry[]) : [];
        setLeaderboard(list);
      })
      .catch(() => {
        setLeaderboard([]);
      })
      .finally(() => {
        setLeaderboardLoading(false);
      });
  };

  useEffect(() => {
    setVisibleLbCount(50);
  }, [podiumPeriod, memberQuery]);

  const rankedForPeriod = useMemo<RankedAuthor[]>(() => {
    if (!leaderboard) return [];
    const active = leaderboard
      .filter((a) => (a[podiumPeriod] || 0) > 0)
      .sort((a, b) => (b[podiumPeriod] || 0) - (a[podiumPeriod] || 0) || b.all - a.all);
    return active.map((a, idx) => ({
      ...a,
      rank: idx + 1,
      count: a[podiumPeriod] || 0,
    }));
  }, [leaderboard, podiumPeriod]);

  const allTimeRankMap = useMemo(() => {
    const map = new Map<string, { rank: number; count: number }>();
    if (!leaderboard) return map;
    for (let i = 0; i < leaderboard.length; i++) {
      map.set(leaderboard[i].id, { rank: i + 1, count: leaderboard[i].all });
    }
    return map;
  }, [leaderboard]);

  const normalizedMemberQuery = memberQuery.trim().toLowerCase().replace(/^@+/, '');

  const filteredLeaderboard = useMemo<RankedAuthor[]>(() => {
    if (!normalizedMemberQuery) return rankedForPeriod;
    return rankedForPeriod.filter((a) => {
      if (a.name.toLowerCase().includes(normalizedMemberQuery)) return true;
      if (a.username && a.username.toLowerCase().includes(normalizedMemberQuery)) return true;
      if (a.id.includes(normalizedMemberQuery)) return true;
      return false;
    });
  }, [rankedForPeriod, normalizedMemberQuery]);

  // If searching in month/week yields 0 results, check all-time matches so user still finds themselves
  const allTimeFallbackMatches = useMemo<RankedAuthor[]>(() => {
    if (!normalizedMemberQuery || podiumPeriod === 'all' || !leaderboard || filteredLeaderboard.length > 0) {
      return [];
    }
    const matches: RankedAuthor[] = [];
    for (let i = 0; i < leaderboard.length; i++) {
      const a = leaderboard[i];
      if (
        a.name.toLowerCase().includes(normalizedMemberQuery) ||
        (a.username && a.username.toLowerCase().includes(normalizedMemberQuery)) ||
        a.id.includes(normalizedMemberQuery)
      ) {
        matches.push({ ...a, rank: i + 1, count: a.all });
        if (matches.length >= 20) break;
      }
    }
    return matches;
  }, [normalizedMemberQuery, podiumPeriod, leaderboard, filteredLeaderboard.length]);

  const showLeaderboardPanel = leaderboardOpen || normalizedMemberQuery.length > 0;
  const periodMaxCount = rankedForPeriod.length > 0 ? rankedForPeriod[0].count : 1;

  const podiumAuthors = messageStats.topByPeriod?.[podiumPeriod] || [];
  // Visual podium order: 2nd (left), 1st (center), 3rd (right)
  const podiumSlots = useMemo(() => {
    const slots: { rank: 1 | 2 | 3; author: PodiumAuthor | undefined }[] = [
      { rank: 2, author: podiumAuthors[1] },
      { rank: 1, author: podiumAuthors[0] },
      { rank: 3, author: podiumAuthors[2] },
    ];
    return slots.filter((s) => Boolean(s.author)) as {
      rank: 1 | 2 | 3;
      author: PodiumAuthor;
    }[];
  }, [podiumAuthors]);

  const dailyChart = useMemo(() => {
    const allDays = messageStats.days || [];
    const days =
      dailyPeriod === 'week' && messageStats.weekStart
        ? allDays.filter((d) => d.date >= messageStats.weekStart!)
        : dailyPeriod === 'month' && messageStats.monthStart
          ? allDays.filter((d) => d.date >= messageStats.monthStart!)
          : dailyPeriod === 'week'
            ? allDays.slice(-7)
            : dailyPeriod === 'month'
              ? allDays.slice(-30)
              : allDays;
    const w = 780;
    const h = 210;
    const padL = 44;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    const maxVal = Math.max(100, ...days.map((d) => d.total));

    const points = days.map((d, idx) => {
      const x = days.length <= 1 ? padL : padL + (idx / (days.length - 1)) * pw;
      const y = padT + ph - (d.total / maxVal) * ph;
      return { ...d, idx, x, y };
    });

    const line = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const area =
      points.length > 0
        ? `${line} L ${points[points.length - 1].x.toFixed(1)} ${(padT + ph).toFixed(
            1
          )} L ${points[0].x.toFixed(1)} ${(padT + ph).toFixed(1)} Z`
        : '';

    const MONTH_SHORT = [
      'Янв',
      'Фев',
      'Мар',
      'Апр',
      'Май',
      'Июн',
      'Июл',
      'Авг',
      'Сен',
      'Окт',
      'Ноя',
      'Дек',
    ];
    const xTicks: { x: number; label: string }[] = [];
    if (dailyPeriod === 'week') {
      for (const p of points) {
        const dayNum = Number(p.date.slice(8, 10)) || 1;
        const rawM = Number(p.date.slice(5, 7)) - 1;
        const mIdx = Number.isFinite(rawM) ? Math.max(0, Math.min(11, rawM)) : 0;
        xTicks.push({ x: p.x, label: `${dayNum} ${MONTH_SHORT[mIdx].toLowerCase()}` });
      }
    } else if (dailyPeriod === 'month') {
      const step = Math.max(1, Math.floor((points.length - 1) / 5));
      for (let i = 0; i < points.length; i += step) {
        const p = points[i];
        const dayNum = Number(p.date.slice(8, 10)) || 1;
        const rawM = Number(p.date.slice(5, 7)) - 1;
        const mIdx = Number.isFinite(rawM) ? Math.max(0, Math.min(11, rawM)) : 0;
        xTicks.push({ x: p.x, label: `${dayNum} ${MONTH_SHORT[mIdx].toLowerCase()}` });
      }
    } else {
      let lastYm = '';
      for (const p of points) {
        const ym = p.date.slice(0, 7);
        if (ym !== lastYm) {
          lastYm = ym;
          const rawM = Number(p.date.slice(5, 7)) - 1;
          const mIdx = Number.isFinite(rawM) ? Math.max(0, Math.min(11, rawM)) : 0;
          xTicks.push({ x: p.x, label: MONTH_SHORT[mIdx] });
        }
      }
    }

    const yTicks = [0, Math.round(maxVal / 2), maxVal].map((val) => ({
      val,
      y: padT + ph - (val / maxVal) * ph,
    }));

    return { w, h, padL, padR, padT, padB, pw, ph, maxVal, points, line, area, xTicks, yTicks };
  }, [dailyPeriod]);

  const activeDayPoint =
    hoveredDayIdx !== null
      ? dailyChart.points[hoveredDayIdx] || null
      : dailyChart.points[dailyChart.points.length - 1] || null;

  const serverAgeDays = useMemo(() => {
    const createdMs = Date.parse(stats.createdAt);
    if (!Number.isFinite(createdMs)) return 1;
    const syncedMs = Date.parse(data.syncedAt);
    const refMs = Number.isFinite(syncedMs) ? Math.max(Date.now(), syncedMs) : Date.now();
    return Math.max(1, Math.floor((refMs - createdMs) / 86400000));
  }, [stats.createdAt, data.syncedAt]);

  const monthlyDynamics = useMemo(
    () =>
      allMonthlyDynamics
        .filter((m) => m.key.startsWith(`${selectedYear}-`))
        .map((m) => ({
          ...m,
          label: formatMonthOnlyLabel(m),
        })),
    [allMonthlyDynamics, selectedYear]
  );

  const maxMonthlyCount = useMemo(
    () => Math.max(1, ...monthlyDynamics.map((m) => m.joined)),
    [monthlyDynamics]
  );

  // Build cumulative joins & leaves curves
  const cumulativeSeries = useMemo(() => {
    let runJoined = 0;
    let runLeft = 0;
    return monthlyDynamics.map((m) => {
      runJoined += m.joined;
      runLeft += m.left;
      return {
        ...m,
        cumJoined: runJoined,
        cumLeft: runLeft,
      };
    });
  }, [monthlyDynamics]);

  const maxCumulative = useMemo(
    () => Math.max(1, ...cumulativeSeries.map((c) => Math.max(c.cumJoined, c.cumLeft))),
    [cumulativeSeries]
  );

  // SVG coordinates for cumulative dual-line area chart
  const svgW = 760;
  const svgH = 215;
  const padX = 42;
  const padTop = 26;
  const padBot = 30;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padTop - padBot;

  const curvePoints = cumulativeSeries.map((pt, i) => {
    const x =
      cumulativeSeries.length <= 1
        ? svgW / 2
        : padX + (i / (cumulativeSeries.length - 1)) * plotW;
    const yJoined = padTop + plotH - (pt.cumJoined / maxCumulative) * plotH;
    const yLeft = padTop + plotH - (pt.cumLeft / maxCumulative) * plotH;
    return { ...pt, x, yJoined, yLeft };
  });

  const joinedLinePath = curvePoints
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yJoined.toFixed(1)}`)
    .join(' ');
  const joinedAreaPath =
    curvePoints.length > 0
      ? `${joinedLinePath} L ${curvePoints[curvePoints.length - 1].x.toFixed(1)} ${(
          padTop + plotH
        ).toFixed(1)} L ${curvePoints[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const leftLinePath = curvePoints
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yLeft.toFixed(1)}`)
    .join(' ');
  const leftAreaPath =
    curvePoints.length > 0
      ? `${leftLinePath} L ${curvePoints[curvePoints.length - 1].x.toFixed(1)} ${(
          padTop + plotH
        ).toFixed(1)} L ${curvePoints[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  return (
    <div>
      <div className="page-head">
        <div className="page-tag">FluffyCore // Статистика</div>
        <h1 className="page-title">Статистика сервера FluffyCore</h1>
        <p className="page-desc">
          Интересные факты
        </p>
      </div>

      {/* Top 3 KPI Cards */}
      <div className="stats-kpi-grid">
        <div className="stats-kpi-card">
          <div className="stats-kpi-top">
            <Calendar size={17} />
            <span>Дата создания</span>
          </div>
          <div className="stats-kpi-value">{formatDateRu(stats.createdAt)}</div>
          <div className="stats-kpi-sub">Возраст: {formatAgeLabel(serverAgeDays)}</div>
        </div>

        <div className="stats-kpi-card">
          <div className="stats-kpi-top">
            <Hash size={17} />
            <span>Структура сервера</span>
          </div>
          <div className="stats-kpi-value">
            {stats.channelsTotal} каналов • {stats.rolesCount} ролей
          </div>
          <div className="stats-kpi-sub">
            {stats.categoriesCount} категорий • {stats.channelsByType?.text ?? 0} текст. •{' '}
            {stats.channelsByType?.voice ?? 0} голос. • {stats.channelsByType?.forum ?? 0} форумов
          </div>
        </div>

        <div className="stats-kpi-card">
          <div className="stats-kpi-top">
            <Zap size={17} />
            <span>Бусты и поддержка</span>
          </div>
          <div className="stats-kpi-value">
            Уровень {guild.boostLevel} • {guild.boostCount} бустов
          </div>
          <div className="stats-kpi-sub">
            {stats.staffCount} в команде • {stats.donorsCount} меценатов •{' '}
            {stats.partnersCount} партнёров
          </div>
        </div>
      </div>

      {/* Interactive Dual-Mode Growth Chart */}
      <RevealOnScroll>
        <section className="stats-panel has-dropdown">
          <div className="stats-panel-head stats-reviews-head">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {chartMode === 'monthly' ? <BarChart3 size={17} /> : <TrendingUp size={17} />}
                <span>
                  {chartMode === 'monthly'
                    ? 'Динамика участников по месяцам'
                    : 'Накопительный рост сообщества'}
                </span>
              </div>

              <div ref={yearDropdownRef} className="stats-year-dropdown" data-snow="off">
                <button
                  type="button"
                  className={`stats-year-btn ${yearMenuOpen ? 'is-open' : ''}`}
                  aria-haspopup="listbox"
                  aria-expanded={yearMenuOpen}
                  onClick={() => {
                    sound.playClick();
                    setYearMenuOpen((o) => !o);
                  }}
                >
                  <span>{selectedYear}</span>
                  <ChevronDown size={15} className="stats-year-chevron" />
                </button>
                {yearMenuOpen && (
                  <div className="stats-year-menu" role="listbox" aria-label="Выбор года">
                    {availableYears.map((yr) => {
                      const active = yr === selectedYear;
                      return (
                        <button
                          key={yr}
                          type="button"
                          role="option"
                          aria-selected={active}
                          className={`stats-year-option ${active ? 'is-active' : ''}`}
                          onClick={() => {
                            sound.playClick();
                            setSelectedYear(yr);
                            setYearMenuOpen(false);
                            setHoveredMonthKey(null);
                            NewYearMode.onSubViewSwitch();
                          }}
                        >
                          <span>{yr}</span>
                          {active && <Check size={14} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="explorer-tabs">
              <button
                type="button"
                className={`explorer-tab ${chartMode === 'monthly' ? 'is-active' : ''}`}
                onClick={() => {
                  sound.playClick();
                  setChartMode('monthly');
                  NewYearMode.onSubViewSwitch();
                }}
              >
                По месяцам
              </button>
              <button
                type="button"
                className={`explorer-tab ${chartMode === 'cumulative' ? 'is-active' : ''}`}
                onClick={() => {
                  sound.playClick();
                  setChartMode('cumulative');
                  NewYearMode.onSubViewSwitch();
                }}
              >
                Общий рост
              </button>
            </div>
          </div>

          <div className="stats-panel-body">
            {chartMode === 'monthly' ? (
              <div className="stats-chart">
                {cumulativeSeries.map((item) => {
                  const pct = Math.max(8, Math.round((item.joined / maxMonthlyCount) * 100));
                  const isHovered = hoveredMonthKey === item.key;
                  return (
                    <div
                      key={item.key}
                      className={`stats-bar-col ${isHovered ? 'is-hovered' : ''}`}
                      onMouseEnter={() => {
                        sound.playHover();
                        setHoveredMonthKey(item.key);
                      }}
                      onMouseLeave={() => setHoveredMonthKey(null)}
                    >
                      <div className="stats-bar-nums">
                        <span className="stats-bar-val">+{item.joined}</span>
                        <span className="stats-bar-leave">-{item.left}</span>
                      </div>
                      <div className="stats-bar-track">
                        <div
                          className="stats-bar-fill"
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span className="stats-bar-label">{item.label}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div>
                <div className="stats-cum-legend">
                  <span className="stats-cum-leg-item">
                    <span className="stats-cum-dot is-joined" />
                    <span>Пришло</span>
                  </span>
                  <span className="stats-cum-leg-item">
                    <span className="stats-cum-dot is-left" />
                    <span>Ушло</span>
                  </span>
                </div>
                <div className="stats-area-wrap">
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    className="stats-area-svg"
                    role="img"
                    aria-label="График прихода и ухода участников"
                  >
                    <path d={joinedAreaPath} fill="rgba(224, 62, 75, 0.14)" />
                    <path d={leftAreaPath} fill="rgba(217, 155, 114, 0.16)" />
                    <path
                      d={joinedLinePath}
                      fill="none"
                      stroke="#E03E4B"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={leftLinePath}
                      fill="none"
                      stroke="var(--choco-caramel)"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {curvePoints.map((pt) => {
                      const hovered = hoveredMonthKey === pt.key;
                      return (
                        <g
                          key={pt.key}
                          style={{ cursor: 'pointer' }}
                          onMouseEnter={() => {
                            sound.playHover();
                            setHoveredMonthKey(pt.key);
                          }}
                          onMouseLeave={() => setHoveredMonthKey(null)}
                        >
                          <circle
                            cx={pt.x}
                            cy={pt.yJoined}
                            r={hovered ? 6.5 : 4.5}
                            fill="#E03E4B"
                            stroke="var(--surface)"
                            strokeWidth="2"
                          />
                          <circle
                            cx={pt.x}
                            cy={pt.yLeft}
                            r={hovered ? 6.5 : 4.5}
                            fill="var(--choco-caramel)"
                            stroke="var(--surface)"
                            strokeWidth="2"
                          />
                          <text
                            x={pt.x}
                            y={pt.yJoined - 9}
                            textAnchor="middle"
                            className="stats-svg-val"
                          >
                            {pt.cumJoined}
                          </text>
                          <text
                            x={pt.x}
                            y={svgH - 8}
                            textAnchor="middle"
                            className="stats-svg-lbl"
                          >
                            {pt.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            )}
          </div>
        </section>
      </RevealOnScroll>

      {/* Daily Discord Messages Chart */}
      <RevealOnScroll delayMs={75}>
        <section className="stats-panel" style={{ marginTop: 22 }}>
          <div className="stats-panel-head stats-reviews-head">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <MessageSquare size={17} style={{ color: 'var(--strawberry)' }} />
              <span>Сообщения по дням</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div className="explorer-tabs">
                {DAILY_PERIOD_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`explorer-tab ${dailyPeriod === opt.id ? 'is-active' : ''}`}
                    onClick={() => {
                      sound.playClick();
                      setDailyPeriod(opt.id);
                      setHoveredDayIdx(null);
                      NewYearMode.onSubViewSwitch();
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {activeDayPoint && (
                <div className="msg-day-pill">
                  <span>{formatDateRu(activeDayPoint.date)}</span>
                  <strong>{activeDayPoint.total.toLocaleString('ru-RU')} сообщ.</strong>
                </div>
              )}
            </div>
          </div>

          <div className="stats-panel-body">
            <div className="stats-area-wrap">
              <svg
                viewBox={`0 0 ${dailyChart.w} ${dailyChart.h}`}
                className="stats-area-svg msg-daily-svg"
                role="img"
                aria-label="График сообщений в Discord по дням"
                onPointerLeave={() => setHoveredDayIdx(null)}
                onPointerMove={(e) => {
                  if (dailyChart.points.length === 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const svgX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * dailyChart.w;
                  const norm = Math.max(
                    0,
                    Math.min(1, (svgX - dailyChart.padL) / Math.max(1, dailyChart.pw))
                  );
                  const idx = Math.round(norm * (dailyChart.points.length - 1));
                  setHoveredDayIdx(idx);
                }}
              >
                {dailyChart.yTicks.map((yt) => (
                  <g key={yt.val}>
                    <line
                      x1={dailyChart.padL}
                      y1={yt.y}
                      x2={dailyChart.w - dailyChart.padR}
                      y2={yt.y}
                      stroke="var(--border)"
                      strokeOpacity="0.35"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={dailyChart.padL - 8}
                      y={yt.y + 4}
                      textAnchor="end"
                      className="stats-svg-lbl"
                    >
                      {yt.val}
                    </text>
                  </g>
                ))}

                <path d={dailyChart.area} fill="rgba(224, 62, 75, 0.14)" />
                <path
                  d={dailyChart.line}
                  fill="none"
                  stroke="var(--strawberry)"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {dailyChart.xTicks.map((xt) => (
                  <text
                    key={`${xt.label}-${xt.x}`}
                    x={xt.x}
                    y={dailyChart.h - 6}
                    textAnchor="middle"
                    className="stats-svg-lbl"
                  >
                    {xt.label}
                  </text>
                ))}

                {activeDayPoint && (
                  <g>
                    <line
                      x1={activeDayPoint.x}
                      y1={dailyChart.padT}
                      x2={activeDayPoint.x}
                      y2={dailyChart.padT + dailyChart.ph}
                      stroke="var(--choco-caramel)"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={activeDayPoint.x}
                      cy={activeDayPoint.y}
                      r={5.5}
                      fill="var(--strawberry)"
                      stroke="var(--surface)"
                      strokeWidth="2"
                    />
                  </g>
                )}
              </svg>
            </div>
          </div>
        </section>
      </RevealOnScroll>

      {/* Top 3 Authors Podium */}
      <RevealOnScroll delayMs={85}>
        <section className="stats-panel" style={{ marginTop: 22 }}>
          <div className="stats-panel-head stats-reviews-head">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Trophy size={17} style={{ color: 'var(--strawberry)' }} />
              <span>Топ-3 по сообщениям</span>
            </div>

            <div className="explorer-tabs">
              {PODIUM_PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`explorer-tab ${podiumPeriod === opt.id ? 'is-active' : ''}`}
                  onClick={() => {
                    sound.playClick();
                    setPodiumPeriod(opt.id);
                    NewYearMode.onSubViewSwitch();
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="stats-panel-body">
            <div className="podium-stage">
              {podiumSlots.map(({ rank, author }) => {
                const medal = rank === 1 ? '👑' : rank === 2 ? '🥈' : '🥉';
                return (
                  <div key={`${podiumPeriod}-${rank}-${author.id}`} className={`podium-slot rank-${rank}`}>
                    <div className="podium-user-card">
                      <div className="podium-avatar-wrap">
                        {author.avatarUrl ? (
                          <img
                            src={author.avatarUrl}
                            alt={author.name}
                            className="podium-avatar"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = './fluffycore-sun.jpg';
                            }}
                          />
                        ) : (
                          <div className="podium-avatar podium-avatar-fallback">
                            {(Array.from((author.name || '').trim())[0] || '?').toUpperCase()}
                          </div>
                        )}
                        <span className="podium-medal" aria-hidden="true">
                          {medal}
                        </span>
                      </div>

                      <div className="podium-name" title={author.name}>
                        {author.name}
                      </div>
                      <div className="podium-count">
                        {author.count.toLocaleString('ru-RU')} сообщ.
                      </div>
                    </div>

                    <div className="podium-pedestal">
                      <span className="podium-rank-num">#{rank}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Search & Full Participant Leaderboard */}
            <div className="podium-members-bar" data-snow="off">
              <div className="podium-search-wrap">
                <Search size={15} className="podium-search-icon" aria-hidden="true" />
                <input
                  type="text"
                  className="podium-search-input"
                  value={memberQuery}
                  onFocus={() => ensureLeaderboardLoaded()}
                  onChange={(e) => {
                    ensureLeaderboardLoaded();
                    setMemberQuery(e.target.value);
                  }}
                  placeholder="Найти себя по нику, @username или ID..."
                  aria-label="Поиск участника в рейтинге сообщений"
                />
                {memberQuery && (
                  <button
                    type="button"
                    className="podium-search-clear"
                    onClick={() => {
                      sound.playClick();
                      setMemberQuery('');
                    }}
                    aria-label="Очистить поиск"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <button
                type="button"
                className={`podium-all-btn ${leaderboardOpen ? 'is-open' : ''}`}
                onClick={() => {
                  sound.playClick();
                  ensureLeaderboardLoaded();
                  setLeaderboardOpen((prev) => !prev);
                  NewYearMode.onSubViewSwitch();
                }}
              >
                <Users size={15} />
                <span>
                  {leaderboardOpen
                    ? 'Свернуть список'
                    : `Все участники (${(
                        (leaderboard ? rankedForPeriod.length : messageStats.totalAuthors) || 0
                      ).toLocaleString('ru-RU')})`}
                </span>
                <ChevronDown
                  size={15}
                  className={`podium-all-chevron ${leaderboardOpen ? 'is-open' : ''}`}
                />
              </button>
            </div>

            {showLeaderboardPanel && (
              <div className="podium-leaderboard-wrap" data-snow="off">
                {leaderboardLoading && !leaderboard ? (
                  <div className="podium-lb-empty">Загружаю список участников...</div>
                ) : filteredLeaderboard.length > 0 ? (
                  <>
                    <div className="podium-lb-meta">
                      {normalizedMemberQuery ? (
                        <span>
                          Найдено: <strong>{filteredLeaderboard.length.toLocaleString('ru-RU')}</strong> из{' '}
                          {rankedForPeriod.length.toLocaleString('ru-RU')}
                        </span>
                      ) : (
                        <span>
                          Всего активных за период:{' '}
                          <strong>{rankedForPeriod.length.toLocaleString('ru-RU')}</strong>
                        </span>
                      )}
                    </div>

                    <div className="podium-lb-list">
                      {filteredLeaderboard.slice(0, visibleLbCount).map((author) => {
                        const pct = Math.max(2, Math.min(100, (author.count / Math.max(1, periodMaxCount)) * 100));
                        const allInfo = podiumPeriod !== 'all' ? allTimeRankMap.get(author.id) : null;
                        return (
                          <div
                            key={`${podiumPeriod}-${author.id}`}
                            className={`podium-lb-row ${author.rank <= 3 ? `is-top-${author.rank}` : ''}`}
                          >
                            <div className="podium-lb-rank">#{author.rank}</div>

                            {author.avatarUrl ? (
                              <img
                                src={author.avatarUrl}
                                alt={author.name}
                                className="podium-lb-avatar"
                                loading="lazy"
                                onError={(e) => {
                                  e.currentTarget.onerror = null;
                                  e.currentTarget.src = './fluffycore-sun.jpg';
                                }}
                              />
                            ) : (
                              <div className="podium-lb-avatar podium-lb-avatar-fallback">
                                {(Array.from((author.name || '').trim())[0] || '?').toUpperCase()}
                              </div>
                            )}

                            <div className="podium-lb-info">
                              <div className="podium-lb-name-line">
                                <span className="podium-lb-name" title={author.name}>
                                  {author.name}
                                </span>
                                {author.username && (
                                  <span className="podium-lb-username">@{author.username}</span>
                                )}
                              </div>
                              <div className="podium-lb-bar-track" aria-hidden="true">
                                <div className="podium-lb-bar-fill" style={{ width: `${pct}%` }} />
                              </div>
                            </div>

                            <div className="podium-lb-counts">
                              <span className="podium-lb-count">
                                {author.count.toLocaleString('ru-RU')} сообщ.
                              </span>
                              {allInfo && (
                                <span className="podium-lb-all-sub">
                                  всего: #{allInfo.rank} · {allInfo.count.toLocaleString('ru-RU')}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {filteredLeaderboard.length > visibleLbCount && (
                      <div className="podium-lb-more-wrap">
                        <button
                          type="button"
                          className="btn-secondary podium-lb-more-btn"
                          onClick={() => {
                            sound.playClick();
                            setVisibleLbCount((c) => c + 50);
                          }}
                        >
                          Показать ещё (осталось{' '}
                          {(filteredLeaderboard.length - visibleLbCount).toLocaleString('ru-RU')})
                        </button>
                      </div>
                    )}
                  </>
                ) : allTimeFallbackMatches.length > 0 ? (
                  <>
                    <div className="podium-lb-meta podium-lb-meta-fallback">
                      <span>
                        За выбранный период 0 сообщений, но найдены в рейтинге за всё время:
                      </span>
                      <button
                        type="button"
                        className="podium-lb-switch-btn"
                        onClick={() => {
                          sound.playClick();
                          setPodiumPeriod('all');
                        }}
                      >
                        Переключить на «Всё время»
                      </button>
                    </div>
                    <div className="podium-lb-list">
                      {allTimeFallbackMatches.map((author) => (
                        <div key={`fallback-${author.id}`} className="podium-lb-row is-muted">
                          <div className="podium-lb-rank">#{author.rank}</div>
                          {author.avatarUrl ? (
                            <img
                              src={author.avatarUrl}
                              alt={author.name}
                              className="podium-lb-avatar"
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = './fluffycore-sun.jpg';
                              }}
                            />
                          ) : (
                            <div className="podium-lb-avatar podium-lb-avatar-fallback">
                              {(Array.from((author.name || '').trim())[0] || '?').toUpperCase()}
                            </div>
                          )}
                          <div className="podium-lb-info">
                            <div className="podium-lb-name-line">
                              <span className="podium-lb-name" title={author.name}>
                                {author.name}
                              </span>
                              {author.username && (
                                <span className="podium-lb-username">@{author.username}</span>
                              )}
                            </div>
                          </div>
                          <div className="podium-lb-counts">
                            <span className="podium-lb-count">
                              {author.count.toLocaleString('ru-RU')} за всё время
                            </span>
                            <span className="podium-lb-all-sub">0 за период</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="podium-lb-empty">
                    Участник «{memberQuery.trim()}» не найден в статистике сообщений.
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </RevealOnScroll>
    </div>
  );
};
