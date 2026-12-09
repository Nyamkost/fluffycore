import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  GripHorizontal,
  ShieldAlert,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import type { HierarchyRole, SiteData } from '../types';
import { sound } from '../utils/sound';
import { copyTextSafe } from '../utils/clipboard';

interface Props {
  data: SiteData;
}

interface OrgNodeLayout {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  displayLabel?: string;
}

interface OrgEdgeDef {
  from: string;
  to: string;
  d: string;
}

const CANVAS_W = 960;
const CANVAS_H = 682;

const ORG_NODES: OrgNodeLayout[] = [
  {
    id: 'gussmvd',
    x: 362,
    y: 18,
    w: 236,
    h: 92,
    displayLabel: 'Оперуполномоченный Генерального Управления Свободного Северного МВД',
  },
  { id: 'owner', x: 368, y: 148, w: 224, h: 64 },
  { id: 'admin', x: 368, y: 248, w: 224, h: 58 },
  { id: 'captain', x: 378, y: 358, w: 204, h: 52 },
  { id: 'senior-toaster', x: 378, y: 442, w: 204, h: 50 },
  { id: 'toaster', x: 378, y: 522, w: 204, h: 50 },
  { id: 'junior-toaster', x: 378, y: 602, w: 204, h: 50 },
  // Left & right side branches around the centered main line
  { id: 'eventolog', x: 110, y: 602, w: 176, h: 54 },
  { id: 'media-lapka', x: 616, y: 602, w: 156, h: 54 },
  { id: 'project-team', x: 790, y: 602, w: 156, h: 54 },
];

const ORG_EDGES: OrgEdgeDef[] = [
  // Centered main vertical chain of command (x = 480)
  { from: 'gussmvd', to: 'owner', d: 'M 480 110 L 480 143' },
  { from: 'owner', to: 'admin', d: 'M 480 212 L 480 243' },
  { from: 'admin', to: 'captain', d: 'M 480 306 L 480 353' },
  { from: 'captain', to: 'senior-toaster', d: 'M 480 410 L 480 437' },
  { from: 'senior-toaster', to: 'toaster', d: 'M 480 492 L 480 517' },
  { from: 'toaster', to: 'junior-toaster', d: 'M 480 572 L 480 597' },
  // Left branch: Пушистый Капитан -> Ивентолог
  { from: 'captain', to: 'eventolog', d: 'M 378 384 L 198 384 L 198 597' },
  // Right branches: Пушистая Глава -> Медиа Лапка, ГУССМВД -> Команда Проекта
  { from: 'owner', to: 'media-lapka', d: 'M 592 180 L 694 180 L 694 597' },
  { from: 'gussmvd', to: 'project-team', d: 'M 598 64 L 868 64 L 868 597' },
];

export const HierarchyPage: React.FC<Props> = ({ data }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [copiedUser, setCopiedUser] = useState<string | null>(null);

  const chartShellRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    offsetX: number;
    offsetY: number;
  }>({ active: false, offsetX: 0, offsetY: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);
  const [panelSize, setPanelSize] = useState<{
    width: number;
    height: number;
    defaultLeft: number;
    defaultTop: number;
  } | null>(null);

  const roleMap = useMemo(() => {
    const m = new Map<string, HierarchyRole>();
    for (const r of data.hierarchy) m.set(r.id, r);
    return m;
  }, [data.hierarchy]);

  const selectedRole = selectedId ? roleMap.get(selectedId) || null : null;
  const activeFocusId = hoveredId || selectedId;

  const cycleRole = (dir: -1 | 1) => {
    sound.playClick();
    const ordered = data.hierarchy.map((r) => r.id);
    if (ordered.length === 0) return;
    const curIdx = selectedId ? ordered.indexOf(selectedId) : 0;
    const nextIdx = (curIdx + dir + ordered.length) % ordered.length;
    setSelectedId(ordered[nextIdx]);
  };

  useEffect(() => {
    if (!selectedRole) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') {
        dragStateRef.current.active = false;
        setDragging(false);
        setSelectedId(null);
      } else if (e.key === 'ArrowLeft') {
        cycleRole(-1);
      } else if (e.key === 'ArrowRight') {
        cycleRole(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRole, selectedId, data.hierarchy]);

  useEffect(() => {
    if (!selectedRole) {
      return;
    }

    const syncPanelMetrics = () => {
      if (window.innerWidth <= 960) {
        dragStateRef.current.active = false;
        setDragging(false);
        setPanelSize(null);
        return;
      }
      const shell = chartShellRef.current;
      const headerEl = document.querySelector<HTMLElement>('.os-header');
      const headerH = headerEl ? Math.round(headerEl.getBoundingClientRect().bottom) : 112;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(460, vw - 32);
      const chartH = shell ? Math.round(shell.getBoundingClientRect().height) : 640;
      const maxH = Math.max(180, vh - headerH - 28);
      const height = Math.min(Math.max(460, chartH), maxH);
      const defaultLeft = Math.max(12, vw - width - 20);
      const shellTop = shell ? Math.round(shell.getBoundingClientRect().top) : headerH + 14;
      const defaultTop = Math.max(
        headerH + 12,
        Math.min(shellTop, vh - height - 14)
      );

      setPanelSize({ width, height, defaultLeft, defaultTop });
      setDragPos((prev) => {
        if (!prev) return null;
        return {
          left: Math.max(8, Math.min(vw - width - 8, prev.left)),
          top: Math.max(8, Math.min(vh - Math.min(height, 140) - 8, prev.top)),
        };
      });
    };

    syncPanelMetrics();
    const raf = requestAnimationFrame(syncPanelMetrics);
    const t = window.setTimeout(syncPanelMetrics, 260);
    const ro =
      typeof ResizeObserver !== 'undefined' && chartShellRef.current
        ? new ResizeObserver(syncPanelMetrics)
        : null;
    if (chartShellRef.current) ro?.observe(chartShellRef.current);
    window.addEventListener('resize', syncPanelMetrics, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
      ro?.disconnect();
      window.removeEventListener('resize', syncPanelMetrics);
    };
  }, [selectedRole]);

  const handlePanelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panelSize || window.innerWidth <= 960) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    dragStateRef.current = {
      active: true,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
    };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePanelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active || !panelSize) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(
      8,
      Math.min(vw - panelSize.width - 8, e.clientX - dragStateRef.current.offsetX)
    );
    const top = Math.max(
      8,
      Math.min(vh - 96, e.clientY - dragStateRef.current.offsetY)
    );
    setDragPos({ left: Math.round(left), top: Math.round(top) });
  };

  const handlePanelPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleSelectNode = (id: string) => {
    sound.playClick();
    setSelectedId((prev) => (prev === id ? null : id));
  };

  const copiedCmdTimerRef = useRef<number | null>(null);
  const copiedUserTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedCmdTimerRef.current) window.clearTimeout(copiedCmdTimerRef.current);
      if (copiedUserTimerRef.current) window.clearTimeout(copiedUserTimerRef.current);
    };
  }, []);

  const copyCommand = (e: React.MouseEvent, cmd: string) => {
    e.stopPropagation();
    sound.playSuccess();
    copyTextSafe(cmd);
    setCopiedCmd(cmd);
    if (copiedCmdTimerRef.current) window.clearTimeout(copiedCmdTimerRef.current);
    copiedCmdTimerRef.current = window.setTimeout(() => {
      setCopiedCmd(null);
      copiedCmdTimerRef.current = null;
    }, 1600);
  };

  const copyUsername = (username: string) => {
    sound.playSuccess();
    copyTextSafe(`@${username}`);
    setCopiedUser(username);
    if (copiedUserTimerRef.current) window.clearTimeout(copiedUserTimerRef.current);
    copiedUserTimerRef.current = window.setTimeout(() => {
      setCopiedUser(null);
      copiedUserTimerRef.current = null;
    }, 1500);
  };

  return (
    <div>
      <div className="page-head">
        <div className="page-tag">FluffyCore // Персонал сервера ({data.stats.staffCount} чел.)</div>
        <h1 className="page-title">Иерархия персонала FluffyCore</h1>
      </div>

      {/* Floating draggable dossier panel (portaled to body so page-transition transform never traps position:fixed) */}
      {selectedRole &&
        createPortal(
          <aside
            ref={panelRef}
            data-snow="off"
            className={`org-detail-panel ${panelSize ? 'is-draggable' : 'is-compact'} ${
              dragging ? 'is-dragging' : ''
            }`}
            style={
              panelSize
                ? {
                    ['--role-color' as string]: selectedRole.color,
                    position: 'fixed',
                    left: `${dragPos ? dragPos.left : panelSize.defaultLeft}px`,
                    top: `${dragPos ? dragPos.top : panelSize.defaultTop}px`,
                    width: `${panelSize.width}px`,
                    height: `${panelSize.height}px`,
                    right: 'auto',
                    bottom: 'auto',
                    maxHeight: 'none',
                  }
                : { ['--role-color' as string]: selectedRole.color }
            }
            aria-label={`Информация о должности ${selectedRole.name}`}
          >
            <div
              className="org-detail-head"
              onPointerDown={handlePanelPointerDown}
              onPointerMove={handlePanelPointerMove}
              onPointerUp={handlePanelPointerUp}
              onPointerCancel={handlePanelPointerUp}
              title="Перетащи окно за шапку"
            >
              <div style={{ minWidth: 0 }}>
                <div className="role-meta-top">
                  <span
                    className="role-level-badge"
                    style={{
                      borderColor: selectedRole.color,
                      color: selectedRole.color,
                    }}
                  >
                    УРОВЕНЬ {String(selectedRole.level).padStart(2, '0')}
                  </span>
                  <span className="role-tier-label">{selectedRole.tier}</span>
                </div>
                <h2 className="org-detail-title" style={{ color: selectedRole.color }}>
                  {selectedRole.name}
                </h2>
                <div className="org-detail-sub">{selectedRole.subtitle}</div>
              </div>

              <div className="org-detail-head-actions">
                <button
                  type="button"
                  className="nyamka-min-btn"
                  onClick={() => cycleRole(-1)}
                  data-tooltip="Предыдущая должность"
                  data-tooltip-pos="bottom"
                  aria-label="Предыдущая должность"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="nyamka-min-btn"
                  onClick={() => cycleRole(1)}
                  data-tooltip="Следующая должность"
                  data-tooltip-pos="bottom"
                  aria-label="Следующая должность"
                >
                  <ChevronRight size={15} />
                </button>
                {panelSize && (
                  <span className="org-drag-grip" aria-hidden="true">
                    <GripHorizontal size={16} />
                  </span>
                )}
                <button
                  type="button"
                  className="org-detail-close"
                  onClick={() => {
                    sound.playClick();
                    setSelectedId(null);
                  }}
                  aria-label="Закрыть карточку должности"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            <div className="org-detail-body">
              {selectedRole.fullName !== selectedRole.name && (
                <div className="org-fullname">
                  Полное название: {selectedRole.fullName}
                </div>
              )}

              <p className="org-desc-text">{selectedRole.description}</p>

              {/* Staff members holding this role */}
              <div className="org-section-box">
                <h4 className="org-section-head">
                  <Users size={15} />
                  <span>
                    Кто стоит на должности ({selectedRole.members?.length || 0})
                  </span>
                </h4>

                {selectedRole.members && selectedRole.members.length > 0 ? (
                  <div className="org-members-list">
                    {selectedRole.members.map((m) => (
                      <div
                        key={m.id}
                        className="org-member-chip org-member-clickable"
                        onClick={() => copyUsername(m.username)}
                        data-tooltip={`Скопировать @${m.username}`}
                      >
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt={m.name}
                            className="org-member-avatar"
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = './fluffycore-sun.jpg';
                            }}
                          />
                        ) : (
                          <span
                            className="org-member-avatar org-member-fallback"
                            style={{ background: selectedRole.color }}
                          >
                            {(Array.from((m.name || '').trim())[0] || '?').toUpperCase()}
                          </span>
                        )}
                        <div className="org-member-info" style={{ flex: 1 }}>
                          <div className="org-member-name">{m.name}</div>
                          <div className="org-member-user">@{m.username}</div>
                        </div>
                        {copiedUser === m.username && (
                          <span className="org-copied-badge">
                            <Check size={12} /> Скопировано
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="org-empty-members">Должность сейчас свободна</div>
                )}
              </div>

              {/* Duties & tasks */}
              {(selectedRole.duties?.length ?? 0) > 0 && (
                <div className="org-section-box">
                  <h4 className="org-section-head">
                    <ClipboardList size={15} />
                    <span>Обязанности и задачи</span>
                  </h4>
                  <ul className="role-list">
                    {selectedRole.duties.map((duty, i) => (
                      <li key={i}>{duty}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Permissions & commands */}
              {(selectedRole.commands?.length ?? 0) > 0 && (
                <div className="org-section-box">
                  <h4 className="org-section-head">
                    <Terminal size={15} />
                    <span>Права и команды</span>
                  </h4>
                  <div className="org-cmd-list">
                    {selectedRole.commands.map((cmd, i) => (
                      <div
                        key={i}
                        className="cmd-chip cmd-chip-clickable"
                        onClick={(e) => copyCommand(e, cmd)}
                        data-tooltip="Нажми, чтобы скопировать"
                        aria-label="Нажми, чтобы скопировать"
                      >
                        <span>{cmd}</span>
                        {copiedCmd === cmd && (
                          <span className="org-copied-badge">
                            <Check size={12} /> Скопировано
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedRole.note && (
                <div className="org-note-box">
                  <ShieldAlert
                    size={17}
                    style={{ color: 'var(--strawberry)', flexShrink: 0, marginTop: 2 }}
                  />
                  <span>
                    <strong>Дополнение:</strong> {selectedRole.note}
                  </span>
                </div>
              )}
            </div>
          </aside>,
          document.body
        )}

      <div className={`org-workspace ${selectedRole ? 'has-panel' : ''}`}>
        <div ref={chartShellRef} className="org-chart-shell">
          <div className="org-chart-scroll">
            <div
              className="org-chart-canvas"
              style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
            >
              <svg
                className="org-chart-svg"
                viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id="orgArrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6.5"
                    markerHeight="6.5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.2 L 8.5 5 L 0 8.8 z" className="org-arrow-head" />
                  </marker>
                  <marker
                    id="orgArrowActive"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.2 L 8.5 5 L 0 8.8 z" className="org-arrow-head-active" />
                  </marker>
                </defs>

                {ORG_EDGES.map((edge) => {
                  if (!roleMap.has(edge.from) || !roleMap.has(edge.to)) return null;
                  const isHighlighted =
                    activeFocusId === edge.from || activeFocusId === edge.to;
                  return (
                    <g key={`${edge.from}-${edge.to}`}>
                      <path
                        d={edge.d}
                        className={`org-edge ${isHighlighted ? 'is-active' : ''}`}
                        markerEnd={
                          isHighlighted ? 'url(#orgArrowActive)' : 'url(#orgArrow)'
                        }
                      />
                    </g>
                  );
                })}
              </svg>

              {ORG_NODES.map((node) => {
                const role = roleMap.get(node.id);
                if (!role) return null;
                const isSelected = selectedId === node.id;
                const memberCount = role.members?.length || 0;

                return (
                  <button
                    key={node.id}
                    type="button"
                    className={`org-node ${isSelected ? 'is-selected' : ''}`}
                    style={{
                      left: `${(node.x / CANVAS_W) * 100}%`,
                      top: `${(node.y / CANVAS_H) * 100}%`,
                      width: `${(node.w / CANVAS_W) * 100}%`,
                      height: `${(node.h / CANVAS_H) * 100}%`,
                      ['--role-color' as string]: role.color,
                    }}
                    onClick={() => handleSelectNode(node.id)}
                    onMouseEnter={() => {
                      sound.playHover();
                      setHoveredId(node.id);
                    }}
                    onMouseLeave={() =>
                      setHoveredId((prev) => (prev === node.id ? null : prev))
                    }
                    aria-pressed={isSelected}
                  >
                    <span className="org-node-accent" aria-hidden="true" />
                    <span className="org-node-title">
                      {node.displayLabel || role.name}
                    </span>
                    <span
                      className="org-node-count"
                      title={`Участников на должности: ${memberCount}`}
                    >
                      <Users size={11} />
                      <span>{memberCount}</span>
                    </span>
                  </button>
                );
              })}

              {/* Compositor-anchored slot so snowdrifts, winter objects, and Nyamka scroll in zero-lag lockstep */}
              <div className="ny-chart-slot-clip" data-newyear-ui="true" data-snow="off">
                <div className="ny-chart-slot" data-newyear-ui="true" data-snow="off" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
