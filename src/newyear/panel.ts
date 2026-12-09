import type { I18nDict } from './i18n';
import { MAX_TREES } from './physics';
import type {
  NewYearPublicState,
  NewYearSettings,
  SnowPreset,
} from './types';

function setIconButtonContent(btn: HTMLElement, iconSvg: string, label: string) {
  let iconWrap = btn.querySelector<HTMLElement>('[data-ny-icon]');
  let labelSpan = btn.querySelector<HTMLElement>('[data-ny-label]');
  if (!iconWrap || !labelSpan) {
    btn.textContent = '';
    iconWrap = document.createElement('span');
    iconWrap.setAttribute('data-ny-icon', '1');
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.style.display = 'inline-flex';
    iconWrap.innerHTML = iconSvg;
    iconWrap.setAttribute('data-ny-icon-key', iconSvg);
    labelSpan = document.createElement('span');
    labelSpan.setAttribute('data-ny-label', '1');
    btn.appendChild(iconWrap);
    btn.appendChild(labelSpan);
  } else if (iconWrap.getAttribute('data-ny-icon-key') !== iconSvg) {
    iconWrap.innerHTML = iconSvg;
    iconWrap.setAttribute('data-ny-icon-key', iconSvg);
  }
  if (labelSpan.textContent !== label) {
    labelSpan.textContent = label;
  }
}

export interface PanelCallbacks {
  onUpdateSettings: (patch: Partial<NewYearSettings>) => void;
  onRunSnowplow: () => void;
  onAddTree: () => void;
  onClearSnowballs: () => void;
  onClearObjects: () => void;
  onTogglePause: () => void;
  onStop: () => void;
}

const SVG_ICONS = {
  sliders: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="2" y1="14" x2="6" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="18" y1="16" x2="22" y2="16"/></svg>`,
  snowflake: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/><path d="m20 16-4-4 4-4"/><path d="m4 8 4 4-4 4"/><path d="m16 4-4 4-4-4"/><path d="m8 20 4-4 4 4"/></svg>`,
  tree: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 14 3 3.3a1 1 0 0 1-.7 1.7H4.7a1 1 0 0 1-.7-1.7L7 14h-.3a1 1 0 0 1-.7-1.7L9 9h-.2A1 1 0 0 1 8 7.3L12 3l4 4.3a1 1 0 0 1-.8 1.7H15l3 3.3a1 1 0 0 1-.7 1.7H17Z"/><path d="M12 22v-3"/></svg>`,
  plow: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 4.5v.5"/><path d="M2 15v-4.5h6.5V7h4.2l2.8 4V15H2Z"/><path d="M15.5 14h4.1"/><path d="M21.5 9.5c-2.1 2.2-2.1 6.3 0 8.5"/><circle cx="5.5" cy="17.5" r="2"/><circle cx="13" cy="17.5" r="2"/></svg>`,
  pause: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
  play: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"/></svg>`,
  stop: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>`,
  sparkles: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>`,
  trash: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`,
  circle: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>`,
  close: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
};

export class NewYearPanelUI {
  private root: HTMLDivElement | null = null;
  private dockEl: HTMLDivElement | null = null;
  private dockBtns: {
    settings: HTMLButtonElement;
    tree: HTMLButtonElement;
    plow: HTMLButtonElement;
    pause: HTMLButtonElement;
  } | null = null;
  private lastPauseIconPaused: boolean | null = null;
  private panelEl: HTMLElement | null = null;
  private panelOpen = false;
  private panelPos: { left: number; top: number } | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;

  private dict: I18nDict;
  private cb: PanelCallbacks;
  private lastState: NewYearPublicState | null = null;

  constructor(dict: I18nDict, cb: PanelCallbacks) {
    this.dict = dict;
    this.cb = cb;
  }

  mount(state: NewYearPublicState) {
    this.lastState = state;
    if (this.root) {
      this.sync(state);
      return;
    }

    const root = document.createElement('div');
    root.className = 'ny-ui-root';
    root.setAttribute('data-newyear-ui', 'true');
    root.setAttribute('data-snow', 'off');
    document.body.appendChild(root);
    this.root = root;

    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.panelOpen) {
        this.panelOpen = false;
        this.renderDock();
        this.renderPanel();
      }
    };
    window.addEventListener('keydown', this.keyHandler);

    this.renderDock();
    this.renderPanel();
  }

  unmount() {
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
    this.dockEl?.remove();
    this.dockEl = null;
    this.dockBtns = null;
    this.lastPauseIconPaused = null;
    this.root?.remove();
    this.root = null;
    this.panelEl = null;
    this.panelOpen = false;
  }

  openPanel() {
    this.panelOpen = true;
    this.renderDock();
    this.renderPanel();
  }

  togglePanel() {
    this.panelOpen = !this.panelOpen;
    this.renderDock();
    this.renderPanel();
  }

  sync(state: NewYearPublicState) {
    this.lastState = state;
    if (!this.root) return;
    this.renderDock();
    if (this.panelOpen) {
      this.syncPanelControls(state);
    }
  }

  private renderDock() {
    if (!this.root || !this.lastState) return;
    const st = this.lastState;
    const d = this.dict;

    const headerSlot = document.getElementById('ny-header-slot');
    const mountParent = headerSlot || this.root;

    if (!this.dockEl) {
      this.dockEl = document.createElement('div');
      this.dockEl.setAttribute('role', 'toolbar');
      this.dockEl.setAttribute('aria-label', d.panelTitle);
      this.dockEl.setAttribute('data-newyear-ui', 'true');
    }

    this.dockEl.className = headerSlot ? 'ny-dock-inline' : 'ny-dock';
    if (this.dockEl.parentElement !== mountParent) {
      mountParent.appendChild(this.dockEl);
    }

    if (!this.dockBtns) {
      const makeBtn = (svg: string, onClick: () => void) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ny-dock-btn';
        btn.innerHTML = svg;
        btn.setAttribute('data-tooltip-pos', 'bottom');
        btn.addEventListener('click', onClick);
        return btn;
      };

      const settings = makeBtn(SVG_ICONS.sliders, () => this.togglePanel());
      const tree = makeBtn(SVG_ICONS.tree, () => this.cb.onAddTree());
      const plow = makeBtn(SVG_ICONS.plow, () => this.cb.onRunSnowplow());
      const pause = makeBtn(st.paused ? SVG_ICONS.play : SVG_ICONS.pause, () =>
        this.cb.onTogglePause()
      );
      this.lastPauseIconPaused = st.paused;

      this.dockEl.innerHTML = '';
      this.dockEl.appendChild(settings);
      this.dockEl.appendChild(tree);
      this.dockEl.appendChild(plow);
      this.dockEl.appendChild(pause);
      this.dockBtns = { settings, tree, plow, pause };
    }

    const updateBtn = (
      btn: HTMLButtonElement,
      tooltip: string,
      active: boolean,
      disabled: boolean
    ) => {
      btn.classList.toggle('is-active', active);
      btn.disabled = disabled;
      btn.setAttribute('data-tooltip', tooltip);
      btn.setAttribute('aria-label', tooltip);
    };

    updateBtn(this.dockBtns.settings, d.dockSettings, this.panelOpen, false);
    this.dockBtns.settings.setAttribute('aria-expanded', String(this.panelOpen));

    updateBtn(
      this.dockBtns.tree,
      `${d.dockTree} (${st.treeCount})`,
      false,
      st.treeCount >= MAX_TREES
    );

    updateBtn(
      this.dockBtns.plow,
      st.snowplowActive ? d.snowplowRunning : d.dockPlow,
      st.snowplowActive,
      false
    );

    if (this.lastPauseIconPaused !== st.paused) {
      this.dockBtns.pause.innerHTML = st.paused ? SVG_ICONS.play : SVG_ICONS.pause;
      this.lastPauseIconPaused = st.paused;
    }
    updateBtn(
      this.dockBtns.pause,
      st.paused ? d.dockResume : d.dockPause,
      st.paused,
      false
    );
  }

  clampOpenPanelToViewport() {
    if (!this.panelOpen || !this.panelEl || !this.panelPos) return;
    const r = this.panelEl.getBoundingClientRect();
    const w = r.width > 0 ? r.width : Math.min(350, window.innerWidth - 24);
    const h = r.height > 0 ? r.height : 120;
    const maxLeft = Math.max(8, window.innerWidth - w - 8);
    const maxTop = Math.max(8, window.innerHeight - Math.min(h, window.innerHeight - 16) - 8);
    const left = Math.max(8, Math.min(maxLeft, this.panelPos.left));
    const top = Math.max(8, Math.min(maxTop, this.panelPos.top));
    this.panelPos = { left, top };
    this.panelEl.style.left = `${left}px`;
    this.panelEl.style.top = `${top}px`;
    this.panelEl.style.right = 'auto';
    this.panelEl.style.bottom = 'auto';
  }

  private renderPanel() {
    if (!this.root || !this.lastState) return;
    if (!this.panelOpen) {
      this.panelEl?.remove();
      this.panelEl = null;
      return;
    }

    const st = this.lastState;
    const d = this.dict;

    // Panel already built and mounted: update controls in place (no teardown / no entrance replay)
    if (this.panelEl && this.panelEl.isConnected) {
      this.syncPanelControls(st);
      return;
    }
    if (this.panelEl) {
      this.panelEl.remove();
      this.panelEl = null;
    }

    const panel = document.createElement('section');
    panel.className = 'ny-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', d.panelTitle);
    panel.setAttribute('data-newyear-ui', 'true');
    panel.setAttribute('data-snow', 'off');
    if (this.panelPos) {
      const panelW = Math.min(350, window.innerWidth - 24);
      const maxLeft = Math.max(8, window.innerWidth - panelW - 8);
      const maxTop = Math.max(8, window.innerHeight - 120);
      const clampedLeft = Math.max(8, Math.min(maxLeft, this.panelPos.left));
      const clampedTop = Math.max(8, Math.min(maxTop, this.panelPos.top));
      this.panelPos = { left: clampedLeft, top: clampedTop };
      panel.style.left = `${clampedLeft}px`;
      panel.style.top = `${clampedTop}px`;
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    } else {
      // Default to the far right margin below the header (never covering centered page content)
      const headerEl = document.querySelector<HTMLElement>('.os-header');
      const headerBottom = headerEl ? Math.round(headerEl.getBoundingClientRect().bottom) : 108;
      const isNarrow = window.innerWidth <= 820;
      const top = Math.max(isNarrow ? 68 : 76, Math.min(window.innerHeight - 260, headerBottom + 14));
      panel.style.top = `${top}px`;
      panel.style.right = isNarrow ? '12px' : '24px';
    }

    // Header (draggable!)
    const head = document.createElement('div');
    head.className = 'ny-panel-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'ny-panel-title-wrap';
    const logoSpan = document.createElement('span');
    logoSpan.className = 'ny-panel-logo';
    logoSpan.setAttribute('aria-hidden', 'true');
    logoSpan.innerHTML = SVG_ICONS.snowflake;
    const titleBox = document.createElement('div');
    titleBox.style.minWidth = '0';
    const titleEl = document.createElement('div');
    titleEl.className = 'ny-panel-title';
    titleEl.textContent = d.panelTitle;
    const subEl = document.createElement('div');
    subEl.className = 'ny-panel-sub';
    subEl.textContent = d.panelSubtitle;
    titleBox.appendChild(titleEl);
    titleBox.appendChild(subEl);
    titleWrap.appendChild(logoSpan);
    titleWrap.appendChild(titleBox);

    const headRight = document.createElement('div');
    headRight.className = 'ny-panel-head-right';

    const badge = document.createElement('span');
    badge.className = `ny-status-badge ${
      st.status === 'paused' ? 'is-paused' : st.status === 'stopped' ? 'is-stopped' : ''
    }`;
    badge.setAttribute('data-ny-badge', '1');
    const badgeDot = document.createElement('span');
    badgeDot.className = 'ny-status-dot';
    const badgeLbl = document.createElement('span');
    badgeLbl.textContent =
      st.status === 'paused'
        ? d.statusPaused
        : st.status === 'stopped'
          ? d.statusStopped
          : d.statusRunning;
    badge.appendChild(badgeDot);
    badge.appendChild(badgeLbl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ny-close-btn';
    closeBtn.innerHTML = SVG_ICONS.close;
    closeBtn.setAttribute('aria-label', d.closeLabel);
    closeBtn.addEventListener('click', () => {
      this.panelOpen = false;
      this.renderDock();
      this.renderPanel();
    });

    headRight.appendChild(badge);
    headRight.appendChild(closeBtn);
    head.appendChild(titleWrap);
    head.appendChild(headRight);

    this.attachPanelDrag(head, panel);
    panel.appendChild(head);

    // Unified single-view body (Snowfall + Drifts & Garlands + Tools all in one category!)
    const body = document.createElement('div');
    body.className = 'ny-body';
    this.buildUnifiedBody(body, st);
    panel.appendChild(body);

    // Footer (Pause / Stop)
    const foot = document.createElement('div');
    foot.className = 'ny-panel-foot';

    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'ny-foot-btn';
    pauseBtn.setAttribute('data-ny-pause', '1');
    setIconButtonContent(
      pauseBtn,
      st.paused ? SVG_ICONS.play : SVG_ICONS.pause,
      st.paused ? d.resumeBtn : d.pauseBtn
    );
    pauseBtn.addEventListener('click', () => this.cb.onTogglePause());

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'ny-foot-btn is-danger';
    setIconButtonContent(stopBtn, SVG_ICONS.stop, d.stopBtn);
    stopBtn.addEventListener('click', () => this.cb.onStop());

    foot.appendChild(pauseBtn);
    foot.appendChild(stopBtn);
    panel.appendChild(foot);

    this.root.appendChild(panel);
    this.panelEl = panel;
  }

  private buildUnifiedBody(body: HTMLDivElement, st: NewYearPublicState) {
    const d = this.dict;
    const s = st.settings;

    // 1) Snowfall presets + density
    const sec1 = document.createElement('div');
    sec1.className = 'ny-section';

    const h1 = document.createElement('div');
    h1.className = 'ny-section-title';
    setIconButtonContent(h1, SVG_ICONS.snowflake, d.snowfallHeading);
    sec1.appendChild(h1);

    const seg = document.createElement('div');
    seg.className = 'ny-segment';
    const presets: { id: SnowPreset; label: string }[] = [
      { id: 'gentle', label: d.presetGentle },
      { id: 'snowfall', label: d.presetSnowfall },
      { id: 'blizzard', label: d.presetBlizzard },
    ];
    for (const pr of presets) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ny-seg-btn ${s.preset === pr.id ? 'is-active' : ''}`;
      b.textContent = pr.label;
      b.setAttribute('data-ny-preset', pr.id);
      b.setAttribute('aria-pressed', String(s.preset === pr.id));
      b.addEventListener('click', () => {
        this.cb.onUpdateSettings({ preset: pr.id });
      });
      seg.appendChild(b);
    }
    sec1.appendChild(seg);

    const desc = document.createElement('div');
    desc.className = 'ny-hint';
    desc.setAttribute('data-ny-preset-desc', '1');
    desc.textContent =
      s.preset === 'gentle'
        ? d.presetGentleDesc
        : s.preset === 'blizzard'
          ? d.presetBlizzardDesc
          : d.presetSnowfallDesc;
    sec1.appendChild(desc);

    sec1.appendChild(
      this.makeSlider(
        d.densityLabel,
        10,
        100,
        s.density,
        '%',
        d.densityLow,
        d.densityHigh,
        (v) => this.cb.onUpdateSettings({ density: v }),
        'density'
      )
    );
    body.appendChild(sec1);

    // 2) Drifts & Garlands
    const sec2 = document.createElement('div');
    sec2.className = 'ny-section';

    const h2 = document.createElement('div');
    h2.className = 'ny-section-title';
    setIconButtonContent(h2, SVG_ICONS.sparkles, d.accumulationHeading);
    sec2.appendChild(h2);

    sec2.appendChild(
      this.makeSwitch(
        d.accumulationToggle,
        s.accumulation,
        (val) => this.cb.onUpdateSettings({ accumulation: val }),
        'accumulation'
      )
    );
    sec2.appendChild(
      this.makeSwitch(
        d.garlandsToggle,
        s.garlands,
        (val) => this.cb.onUpdateSettings({ garlands: val }),
        'garlands'
      )
    );

    const hint = document.createElement('div');
    hint.className = 'ny-hint';
    hint.textContent = d.accumulationHint;
    sec2.appendChild(hint);

    body.appendChild(sec2);

    // 3) Tools (Snowplow, Add Tree, Clear Objects) - all in the same single view!
    const sec3 = document.createElement('div');
    sec3.className = 'ny-section';

    const h3 = document.createElement('div');
    h3.className = 'ny-section-title';
    setIconButtonContent(h3, SVG_ICONS.plow, d.tabTools);
    sec3.appendChild(h3);

    const grid = document.createElement('div');
    grid.className = 'ny-actions-grid';

    const plowBtn = document.createElement('button');
    plowBtn.type = 'button';
    plowBtn.className = 'ny-tool-btn is-primary';
    plowBtn.setAttribute('data-ny-plow-btn', '1');
    setIconButtonContent(
      plowBtn,
      SVG_ICONS.plow,
      st.snowplowActive ? d.snowplowRunning : d.runSnowplow
    );
    plowBtn.addEventListener('click', () => this.cb.onRunSnowplow());
    grid.appendChild(plowBtn);

    const treeBtn = document.createElement('button');
    treeBtn.type = 'button';
    treeBtn.className = 'ny-tool-btn';
    treeBtn.setAttribute('data-ny-tree-btn', '1');
    treeBtn.disabled = st.treeCount >= MAX_TREES;
    setIconButtonContent(treeBtn, SVG_ICONS.tree, `${d.addTree} (${st.treeCount})`);
    treeBtn.addEventListener('click', () => this.cb.onAddTree());
    grid.appendChild(treeBtn);

    const clearAllBtn = document.createElement('button');
    clearAllBtn.type = 'button';
    clearAllBtn.className = 'ny-tool-btn';
    clearAllBtn.setAttribute('data-ny-clear-all', '1');
    setIconButtonContent(
      clearAllBtn,
      SVG_ICONS.trash,
      `${d.clearObjects} (${st.snowballCount + st.snowmanCount + st.treeCount})`
    );
    clearAllBtn.addEventListener('click', () => this.cb.onClearObjects());
    grid.appendChild(clearAllBtn);

    sec3.appendChild(grid);
    body.appendChild(sec3);
  }

  private syncPanelControls(st: NewYearPublicState) {
    if (!this.panelEl) return;
    const d = this.dict;
    const badge = this.panelEl.querySelector<HTMLElement>('[data-ny-badge]');
    if (badge) {
      badge.className = `ny-status-badge ${
        st.status === 'paused' ? 'is-paused' : st.status === 'stopped' ? 'is-stopped' : ''
      }`;
      const labelSpan = badge.querySelector('span:last-child');
      if (labelSpan) {
        labelSpan.textContent =
          st.status === 'paused'
            ? d.statusPaused
            : st.status === 'stopped'
              ? d.statusStopped
              : d.statusRunning;
      }
    }
    // Snowfall presets (in-place class toggle - zero re-render)
    const presetBtns = this.panelEl.querySelectorAll<HTMLButtonElement>('[data-ny-preset]');
    presetBtns.forEach((btn) => {
      const active = btn.getAttribute('data-ny-preset') === st.settings.preset;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    const presetDesc = this.panelEl.querySelector<HTMLElement>('[data-ny-preset-desc]');
    if (presetDesc) {
      const txt =
        st.settings.preset === 'gentle'
          ? d.presetGentleDesc
          : st.settings.preset === 'blizzard'
            ? d.presetBlizzardDesc
            : d.presetSnowfallDesc;
      if (presetDesc.textContent !== txt) presetDesc.textContent = txt;
    }
    const densityRange = this.panelEl.querySelector<HTMLInputElement>('[data-ny-slider="density"]');
    if (densityRange && document.activeElement !== densityRange) {
      const v = String(st.settings.density);
      if (densityRange.value !== v) densityRange.value = v;
      const densityVal = this.panelEl.querySelector<HTMLElement>('[data-ny-slider-val="density"]');
      if (densityVal) densityVal.textContent = `${st.settings.density}%`;
    }
    const accSwitch = this.panelEl.querySelector<HTMLInputElement>('[data-ny-switch="accumulation"]');
    if (accSwitch && accSwitch.checked !== st.settings.accumulation) {
      accSwitch.checked = st.settings.accumulation;
    }
    const garlandSwitch = this.panelEl.querySelector<HTMLInputElement>('[data-ny-switch="garlands"]');
    if (garlandSwitch && garlandSwitch.checked !== st.settings.garlands) {
      garlandSwitch.checked = st.settings.garlands;
    }

    const pauseBtn = this.panelEl.querySelector<HTMLButtonElement>('[data-ny-pause]');
    if (pauseBtn) {
      setIconButtonContent(
        pauseBtn,
        st.paused ? SVG_ICONS.play : SVG_ICONS.pause,
        st.paused ? d.resumeBtn : d.pauseBtn
      );
    }
    const plowBtn = this.panelEl.querySelector<HTMLButtonElement>('[data-ny-plow-btn]');
    if (plowBtn) {
      setIconButtonContent(
        plowBtn,
        SVG_ICONS.plow,
        st.snowplowActive ? d.snowplowRunning : d.runSnowplow
      );
    }
    const treeBtn = this.panelEl.querySelector<HTMLButtonElement>('[data-ny-tree-btn]');
    if (treeBtn) {
      treeBtn.disabled = st.treeCount >= MAX_TREES;
      setIconButtonContent(treeBtn, SVG_ICONS.tree, `${d.addTree} (${st.treeCount})`);
    }
    const clearAllBtn = this.panelEl.querySelector<HTMLButtonElement>('[data-ny-clear-all]');
    if (clearAllBtn) {
      setIconButtonContent(
        clearAllBtn,
        SVG_ICONS.trash,
        `${d.clearObjects} (${st.snowballCount + st.snowmanCount + st.treeCount})`
      );
    }
  }

  private makeSlider(
    label: string,
    min: number,
    max: number,
    value: number,
    suffix: string,
    leftMark: string,
    rightMark: string,
    onChange: (val: number) => void,
    key?: string
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ny-slider-row';

    const head = document.createElement('div');
    head.className = 'ny-slider-head';
    const lbl = document.createElement('span');
    lbl.textContent = label;
    const valEl = document.createElement('span');
    valEl.className = 'ny-slider-val';
    valEl.textContent = `${value}${suffix}`;
    if (key) valEl.setAttribute('data-ny-slider-val', key);
    head.appendChild(lbl);
    head.appendChild(valEl);

    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'ny-range';
    range.min = String(min);
    range.max = String(max);
    range.value = String(value);
    range.setAttribute('aria-label', label);
    if (key) range.setAttribute('data-ny-slider', key);
    range.addEventListener('input', () => {
      const v = Number(range.value);
      valEl.textContent = `${v}${suffix}`;
      onChange(v);
    });

    const marks = document.createElement('div');
    marks.className = 'ny-range-marks';
    const leftSpan = document.createElement('span');
    leftSpan.textContent = leftMark;
    const rightSpan = document.createElement('span');
    rightSpan.textContent = rightMark;
    marks.appendChild(leftSpan);
    marks.appendChild(rightSpan);

    row.appendChild(head);
    row.appendChild(range);
    row.appendChild(marks);
    return row;
  }

  private makeSwitch(
    label: string,
    checked: boolean,
    onChange: (val: boolean) => void,
    key?: string
  ): HTMLLabelElement {
    const row = document.createElement('label');
    row.className = 'ny-check-row';
    const span = document.createElement('span');
    span.textContent = label;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'ny-switch';
    input.checked = checked;
    input.setAttribute('aria-label', label);
    if (key) input.setAttribute('data-ny-switch', key);
    input.addEventListener('change', () => onChange(input.checked));
    row.appendChild(span);
    row.appendChild(input);
    return row;
  }

  private attachPanelDrag(handle: HTMLElement, panel: HTMLElement) {
    let activePointerId: number | null = null;
    let offsetX = 0;
    let offsetY = 0;

    handle.addEventListener('pointerdown', (e) => {
      if (activePointerId !== null) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if ((e.target as Element | null)?.closest('button')) return;
      activePointerId = e.pointerId;
      const r = panel.getBoundingClientRect();
      offsetX = e.clientX - r.left;
      offsetY = e.clientY - r.top;
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {}
    });

    handle.addEventListener('pointermove', (e) => {
      if (activePointerId === null || e.pointerId !== activePointerId) return;
      const r = panel.getBoundingClientRect();
      const left = Math.max(8, Math.min(window.innerWidth - r.width - 8, e.clientX - offsetX));
      const top = Math.max(8, Math.min(window.innerHeight - r.height - 8, e.clientY - offsetY));
      this.panelPos = { left, top };
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });

    const stop = (e: PointerEvent) => {
      if (activePointerId !== null && e.pointerId === activePointerId) {
        activePointerId = null;
      }
    };
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
    handle.addEventListener('lostpointercapture', stop);
  }
}
