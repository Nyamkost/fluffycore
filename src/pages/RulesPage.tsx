import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RotateCcw, Search } from 'lucide-react';
import type { SiteData } from '../types';
import { RevealOnScroll } from '../components/EffectsPrimitives';
import { sound } from '../utils/sound';
import { copyTextSafe } from '../utils/clipboard';

interface Props {
  data: SiteData;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightQuery(text: string, rawQuery: string): React.ReactNode {
  const q = rawQuery.trim();
  if (!q) return text;
  const regex = new RegExp(`(${escapeRegExp(q)})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="rule-highlight">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export const RulesPage: React.FC<Props> = ({ data }) => {
  const [query, setQuery] = useState('');
  const [activeSec, setActiveSec] = useState<number | 'all'>('all');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const totalRulesCount = useMemo(
    () => data.rules.sections.reduce((acc, s) => acc + s.items.length, 0),
    [data.rules.sections]
  );

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.rules.sections
      .map((sec, idx) => ({ ...sec, origIdx: idx }))
      .filter((sec) => activeSec === 'all' || sec.origIdx === activeSec)
      .map((sec) => {
        return {
          ...sec,
          items: sec.items.filter((item) => {
            if (!q) return true;
            return (
              (item.code || '').toLowerCase().includes(q) ||
              (item.title || '').toLowerCase().includes(q) ||
              (item.text || '').toLowerCase().includes(q) ||
              (item.punishment || '').toLowerCase().includes(q)
            );
          }),
        };
      })
      .filter((sec) => sec.items.length > 0);
  }, [data.rules.sections, query, activeSec]);

  const shownCount = useMemo(
    () => filteredSections.reduce((acc, s) => acc + s.items.length, 0),
    [filteredSections]
  );

  const isFiltered = query.trim().length > 0 || activeSec !== 'all';

  const copyRuleRef = (item: {
    code: string;
    title: string;
    text: string;
    punishment: string | null;
  }) => {
    if (!item.code) return;
    if (window.getSelection()?.toString().trim()) return;
    sound.playSuccess();
    const fullText = [
      `${item.code}. ${item.title}`,
      item.text,
      item.punishment ? `Наказание: ${item.punishment}` : null,
    ]
      .filter(Boolean)
      .join('\n');
    copyTextSafe(fullText);
    setCopiedCode(item.code);
    if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedCode(null);
      copiedTimerRef.current = null;
    }, 1600);
  };

  const renderRuleText = (text: string) => {
    // Convert "ToS (https://discord.com/terms)" or raw URLs into clickable links while highlighting search query
    const pattern = /(ToS\s*\((https?:\/\/[^\s),.;:!?»"']+)\)|https?:\/\/[^\s),.;:!?»"']+)/g;
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push(
          <React.Fragment key={`t-${lastIndex}`}>
            {highlightQuery(text.slice(lastIndex, match.index), query)}
          </React.Fragment>
        );
      }
      const url = match[2] || match[1];
      const label = match[2] ? 'ToS Discord' : url;
      parts.push(
        <a
          key={`a-${match.index}`}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.stopPropagation();
            sound.playClick();
          }}
          style={{
            color: 'var(--strawberry)',
            textDecoration: 'underline',
            fontWeight: 800,
          }}
        >
          {label}
        </a>
      );
      lastIndex = pattern.lastIndex;
    }
    if (lastIndex < text.length) {
      parts.push(
        <React.Fragment key={`t-end`}>
          {highlightQuery(text.slice(lastIndex), query)}
        </React.Fragment>
      );
    }
    return parts.length > 0 ? parts : highlightQuery(text, query);
  };

  return (
    <div>
      <div className="page-head">
        <div className="page-tag">
          FluffyCore // Правила сервера • Показано: {shownCount} из {totalRulesCount}
        </div>
        <h1 className="page-title">Правила сервера</h1>
        <p className="page-desc">
          Актуальный свод правил FluffyCore.
        </p>
      </div>

      {/* Search & Section Filter Bar */}
      <div className="rules-toolbar">
        <div className="search-wrap">
          <Search size={17} className="search-icon" />
          <input
            type="search"
            className="search-input"
            style={{ paddingLeft: 38, marginBottom: 0, maxWidth: '100%' }}
            placeholder="Поиск по правилам (флуд, 1.9, бан, реклама)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="rules-filter-pills">
          <div className="rules-filter-tray">
            <button
              type="button"
              className={`nav-pill ${activeSec === 'all' ? 'active' : ''}`}
              onClick={() => {
                sound.playClick();
                setActiveSec('all');
              }}
            >
              Все разделы
            </button>
            {data.rules.sections.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`nav-pill ${activeSec === idx ? 'active' : ''}`}
                onClick={() => {
                  sound.playClick();
                  setActiveSec(idx);
                }}
              >
                Раздел {idx + 1}
              </button>
            ))}
          </div>
          {isFiltered && (
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '6px 11px', fontSize: '0.8rem' }}
              onClick={() => {
                sound.playClick();
                setQuery('');
                setActiveSec('all');
              }}
            >
              <RotateCcw size={13} />
              <span>Сбросить</span>
            </button>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        {filteredSections.map((sec) => (
          <RevealOnScroll key={sec.origIdx}>
            <div className="archive-card">
              <div className="archive-bar">
                <span>{sec.title}</span>
                <span>{sec.items.length} пунктов</span>
              </div>
              <div className="archive-body">
                {sec.items.map((item, i) => (
                  <div
                    key={i}
                    className="rule-item"
                    onClick={() => copyRuleRef(item)}
                    style={{ cursor: item.code ? 'pointer' : 'default' }}
                  >
                    <div
                      style={{
                        fontWeight: 800,
                        marginBottom: 4,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                    >
                      {item.code && (
                        <span className="rule-code">
                          {highlightQuery(item.code, query)}.
                        </span>
                      )}
                      <span>{highlightQuery(item.title, query)}</span>
                      {item.code && copiedCode === item.code && (
                        <span
                          style={{
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.72rem',
                            color: '#38c172',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                          }}
                        >
                          <Check size={13} /> Скопировано!
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        whiteSpace: 'pre-line',
                        lineHeight: 1.65,
                        fontSize: '1.16rem',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {renderRuleText(item.text)}
                    </div>
                    {item.punishment && (
                      <div className="rule-punish">
                        Наказание: {highlightQuery(item.punishment, query)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </RevealOnScroll>
        ))}

        {filteredSections.length === 0 && (
          <div className="archive-card">
            <div className="archive-body">
              Ничего не найдено по запросу «{query}». Попробуй сбросить фильтр!
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
