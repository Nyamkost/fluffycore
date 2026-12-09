import React from 'react';
import { Hash, KeyRound, MessageSquareWarning, Tag } from 'lucide-react';
import type { SiteData } from '../types';

interface Props {
  data: SiteData;
}

export const GuidePage: React.FC<Props> = ({ data }) => {
  const { channels, roles, verification, tickets } = data.guide;

  return (
    <div>
      <div className="page-head">
        <div className="page-tag">FluffyCore // Путеводитель Нямки</div>
        <h1 className="page-title">Путеводитель по серверу</h1>
        <p className="page-desc">
          Навигация по основным каналам, ролям сообщества, прохождению
          верификации и системе тикетов.
        </p>
      </div>

      {/* Verification & Tickets */}
      <div className="two-col" style={{ marginBottom: 24 }}>
        <div className="archive-card">
          <div className="archive-bar">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <KeyRound size={14} /> КПП // 〔🔐〕верификация
            </span>
          </div>
          <div className="archive-body">
            <h3 style={{ margin: '0 0 8px', fontFamily: 'var(--font-display)' }}>
              {verification.title}
            </h3>
            <p
              style={{
                margin: 0,
                whiteSpace: 'pre-line',
                lineHeight: 1.55,
                color: 'var(--text-muted)',
                fontSize: '0.92rem',
              }}
            >
              {verification.description}
            </p>
          </div>
        </div>

        <div className="archive-card">
          <div className="archive-bar">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <MessageSquareWarning size={14} /> ПЕРСОНАЛ // 〔📩〕тикеты
            </span>
          </div>
          <div className="archive-body">
            <h3 style={{ margin: '0 0 8px', fontFamily: 'var(--font-display)' }}>
              {tickets.title}
            </h3>
            <p
              style={{
                margin: 0,
                whiteSpace: 'pre-line',
                lineHeight: 1.55,
                color: 'var(--text-muted)',
                fontSize: '0.92rem',
              }}
            >
              {tickets.description.replace(/```/g, '')}
            </p>
          </div>
        </div>
      </div>

      {/* Channels */}
      <div className="archive-card" style={{ marginBottom: 24 }}>
        <div className="archive-bar">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Hash size={14} /> КАНАЛЫ СЕРВЕРА
          </span>
          <span>NyamKa Guide</span>
        </div>
        <div className="archive-body">
          <div className="two-col">
            {channels.map((group) => (
              <div
                key={group.group}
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
                    fontSize: '1.1rem',
                    color: 'var(--choco-caramel)',
                  }}
                >
                  {group.group}
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {group.items.map((ch) => (
                    <div key={ch.name} style={{ fontSize: '0.9rem', lineHeight: 1.45 }}>
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontWeight: 700,
                          background: 'var(--surface)',
                          border: '1.5px solid var(--border)',
                          borderRadius: 6,
                          padding: '2px 7px',
                          marginRight: 6,
                          display: 'inline-block',
                        }}
                      >
                        #{ch.name}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>{ch.desc}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Community Roles */}
      <div className="archive-card">
        <div className="archive-bar">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Tag size={14} /> РОЛИ СООБЩЕСТВА
          </span>
          <span>{roles.length} ролей</span>
        </div>
        <div className="archive-body">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
              gap: 12,
            }}
          >
            {roles.map((r) => (
              <div
                key={r.name}
                style={{
                  background: 'var(--surface-alt)',
                  border: '2px solid var(--border)',
                  borderLeft: `6px solid ${r.color}`,
                  borderRadius: 12,
                  padding: '10px 12px',
                }}
              >
                <div
                  style={{
                    fontWeight: 800,
                    color: r.color,
                    marginBottom: 4,
                    fontSize: '0.94rem',
                  }}
                >
                  @{r.name}
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                  {r.desc}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
