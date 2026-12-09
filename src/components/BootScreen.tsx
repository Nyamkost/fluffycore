import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../utils/sound';

interface Props {
  onFinish: () => void;
}

const BOOT_LINES = [
  '[OK] Запуск FluffyCore // NyamKa.exe (CHOCO-KERNEL v2.6)...',
  '[OK] Подключение к серверу FluffyCore | Furry Femboy...',
  '[OK] Загрузка схемы персонала, свода правил и 3D-орбит...',
  '[OK] Проверка запасов шоколада, клубники и Oreo... 100%',
  '[READY] Привет, милашка! Всё готово, добро пожаловать >:3',
];

export const BootScreen: React.FC<Props> = ({ onFinish }) => {
  const [step, setStep] = useState(0);
  const [closing, setClosing] = useState(false);
  const finishedRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const skipBtnRef = useRef<HTMLButtonElement | null>(null);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const triggerClose = (delayMs: number, withSound: boolean) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setClosing(true);
    if (withSound) sound.playSuccess();
    closeTimerRef.current = window.setTimeout(() => onFinishRef.current(), delayMs);
  };
  const triggerCloseRef = useRef(triggerClose);
  triggerCloseRef.current = triggerClose;

  useEffect(() => {
    skipBtnRef.current?.focus({ preventScroll: true });

    const finishBoot = (withSound = true) => triggerCloseRef.current(400, withSound);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        finishBoot(true);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        skipBtnRef.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    let currentStep = 0;
    const interval = window.setInterval(() => {
      if (currentStep >= BOOT_LINES.length) {
        window.clearInterval(interval);
        finishBoot(true);
        return;
      }
      currentStep += 1;
      sound.playKey();
      setStep(currentStep);
    }, 220);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('keydown', onKeyDown, true);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  const progress = Math.min(100, Math.round((step / BOOT_LINES.length) * 100));

  return (
    <div
      className={`boot-overlay ${closing ? 'boot-closing' : ''}`}
      data-snow="off"
      role="dialog"
      aria-modal="true"
      aria-label="Загрузка FluffyCore"
      onClick={() => triggerClose(300, false)}
    >
      <div className="archive-card boot-window" onClick={(e) => e.stopPropagation()}>
        <div className="archive-bar">
          <span>NyamKa.exe // SYSTEM BOOTLOADER</span>
          <div className="archive-dots">
            <span className="archive-dot" style={{ background: '#e03e4b' }} />
            <span className="archive-dot" style={{ background: '#eb933a' }} />
            <span className="archive-dot" style={{ background: '#38c172' }} />
          </div>
        </div>

        <div className="archive-body" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16 }}>
            <img
              src="./fluffycore-sun.jpg"
              alt="NyamKa Boot"
              className="boot-mascot"
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: '1.45rem',
                  fontWeight: 700,
                }}
              >
                Loading... FluffyCore
              </div>
              <div
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.78rem',
                  color: 'var(--choco-caramel)',
                  marginTop: 2,
                }}
              >
                Инициализация Ядра - {progress}%
              </div>
              <div className="boot-status-chips">
                <span className="boot-chip">CHOCO-OS v2.6</span>
                <span className="boot-chip">SYNC: OK</span>
                <span className="boot-chip">PAWS: 100%</span>
              </div>
            </div>
          </div>

          {/* Progress Bar styled after Nyamka's reference sheet */}
          <div className="boot-progress-track">
            <div
              className="ref-loading-bar"
              style={{
                width: `${Math.max(12, progress)}%`,
                border: 'none',
                boxShadow: 'none',
                height: '100%',
                transition: 'width 0.22s ease-out',
              }}
            />
          </div>

          {/* Boot terminal lines */}
          <div className="boot-terminal">
            {BOOT_LINES.slice(0, Math.max(1, step)).map((line, idx) => (
              <div key={idx} className="boot-line">
                <span style={{ color: 'var(--strawberry)', marginRight: 6 }}>&gt;</span>
                {line}
              </div>
            ))}
            <span className="terminal-cursor">▊</span>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 14,
              gap: 10,
            }}
          >
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '0.72rem',
                color: 'var(--text-muted)',
              }}
            >
              FluffyCore • CHOCO-OS v2.6
            </span>
            <button
              ref={skipBtnRef}
              type="button"
              className="btn-secondary"
              style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              onClick={() => triggerClose(260, false)}
            >
              Пропустить [ESC]
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
