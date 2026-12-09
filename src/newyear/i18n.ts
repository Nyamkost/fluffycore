import type { LangCode } from './types';

export interface I18nDict {
  panelTitle: string;
  panelSubtitle: string;
  statusRunning: string;
  statusPaused: string;
  statusStopped: string;
  tabSnow: string;
  tabTools: string;
  tabAdvanced: string;
  snowfallHeading: string;
  presetGentle: string;
  presetSnowfall: string;
  presetBlizzard: string;
  presetGentleDesc: string;
  presetSnowfallDesc: string;
  presetBlizzardDesc: string;
  densityLabel: string;
  densityLow: string;
  densityHigh: string;
  accumulationHeading: string;
  accumulationToggle: string;
  snowOnFixedToggle: string;
  snowOnBottomToggle: string;
  accumulationHint: string;
  runSnowplow: string;
  snowplowRunning: string;
  addTree: string;
  clearSnowballs: string;
  clearObjects: string;
  garlandsToggle: string;
  toolsHint: string;
  windStrength: string;
  flakeSize: string;
  maxDriftScale: string;
  powerSaveLabel: string;
  powerAuto: string;
  powerOn: string;
  powerOff: string;
  excludedSelectorsLabel: string;
  excludedSelectorsPlaceholder: string;
  pauseBtn: string;
  resumeBtn: string;
  stopBtn: string;
  closeLabel: string;
  dockSettings: string;
  dockTree: string;
  dockPlow: string;
  dockPause: string;
  dockResume: string;
  dockClear: string;
  headerToggleOn: string;
  headerToggleOff: string;
}

const RU: I18nDict = {
  panelTitle: 'Новогодний режим',
  panelSubtitle: 'Снег, гирлянды, снеговики и снегоуборщик',
  statusRunning: 'Работает',
  statusPaused: 'Пауза',
  statusStopped: 'Остановлено',
  tabSnow: 'Зима и декор',
  tabTools: 'Инструменты',
  tabAdvanced: 'Дополнительно',
  snowfallHeading: 'Снегопад',
  presetGentle: 'Лёгкий',
  presetSnowfall: 'Снегопад',
  presetBlizzard: 'Метель',
  presetGentleDesc: 'Редкие плавные хлопья и лёгкое покачивание.',
  presetSnowfallDesc: 'Уютный ровный снегопад разных размеров хлопьев.',
  presetBlizzardDesc: 'Густые хлопья, порывистый ветер и косое падение.',
  densityLabel: 'Густота снега',
  densityLow: 'Легко',
  densityHigh: 'Густо',
  accumulationHeading: 'Сугробы и гирлянды',
  accumulationToggle: 'Накопление снега',
  snowOnFixedToggle: 'Снег на закреплённых элементах (шапка и т.п.)',
  snowOnBottomToggle: 'Снег внизу экрана',
  accumulationHint:
    'Потяни за сугроб, чтобы скатать снежный шар; сложи 2-3 шара в снеговика. На большой шар можно посадить Нямку - она будет кататься! Тяжёлым шаром можно придавить Нямку, снеговика или ёлку.',
  runSnowplow: 'Запустить снегоуборщик',
  snowplowRunning: 'Остановить снегоуборщик',
  addTree: 'Добавить ёлку',
  clearSnowballs: 'Убрать снежки',
  clearObjects: 'Убрать объекты',
  garlandsToggle: 'Рождественские гирлянды',
  toolsHint: 'Снеговиков и ёлки можно перетаскивать на любые карточки и кнопки. Снегоуборщик соберёт их в колонну и увезёт за край экрана.',
  windStrength: 'Сила ветра',
  flakeSize: 'Размер хлопьев',
  maxDriftScale: 'Макс. толщина сугробов',
  powerSaveLabel: 'Режим экономии',
  powerAuto: 'Авто',
  powerOn: 'Вкл',
  powerOff: 'Выкл',
  excludedSelectorsLabel: 'Исключённые селекторы',
  excludedSelectorsPlaceholder: '.no-snow, #banner',
  pauseBtn: 'Пауза',
  resumeBtn: 'Продолжить',
  stopBtn: 'Стоп',
  closeLabel: 'Закрыть настройки',
  dockSettings: 'Настройки новогоднего режима',
  dockTree: 'Добавить ёлку',
  dockPlow: 'Запустить снегоуборщик',
  dockPause: 'Пауза',
  dockResume: 'Продолжить',
  dockClear: 'Убрать объекты',
  headerToggleOn: 'Выключить новогодний режим',
  headerToggleOff: 'Включить новогодний режим',
};

const EN: I18nDict = {
  panelTitle: 'New Year Mode',
  panelSubtitle: 'Snow, garlands, snowmen & snowplow',
  statusRunning: 'Running',
  statusPaused: 'Paused',
  statusStopped: 'Stopped',
  tabSnow: 'Winter & Decor',
  tabTools: 'Tools',
  tabAdvanced: 'Advanced',
  snowfallHeading: 'Snowfall',
  presetGentle: 'Gentle',
  presetSnowfall: 'Snowfall',
  presetBlizzard: 'Blizzard',
  presetGentleDesc: 'Soft sparse drift with delicate snowflakes.',
  presetSnowfallDesc: 'Cozy snowfall with small, medium, and large flakes.',
  presetBlizzardDesc: 'Dense sweeping snow with gusty winds.',
  densityLabel: 'Snow Density',
  densityLow: 'Light',
  densityHigh: 'Heavy',
  accumulationHeading: 'Drifts & Garlands',
  accumulationToggle: 'Snow Accumulation',
  snowOnFixedToggle: 'Snow on pinned elements (header, etc.)',
  snowOnBottomToggle: 'Snow at bottom of screen',
  accumulationHint:
    'Pull snowdrifts to roll snowballs; stack 2-3 for a snowman. Drop Nyamka on a big snowball so she rides it! Heavy snowballs can also squish Nyamka, snowmen, and trees.',
  runSnowplow: 'Run Snowplow',
  snowplowRunning: 'Stop Snowplow',
  addTree: 'Add Christmas Tree',
  clearSnowballs: 'Clear Snowballs',
  clearObjects: 'Clear Objects',
  garlandsToggle: 'Christmas Garlands',
  toolsHint: 'Drag snowmen and trees onto any card or button. The snowplow pushes them off the screen in a marching line.',
  windStrength: 'Wind Strength',
  flakeSize: 'Flake Size',
  maxDriftScale: 'Max Snowdrift Depth',
  powerSaveLabel: 'Power Saving',
  powerAuto: 'Auto',
  powerOn: 'On',
  powerOff: 'Off',
  excludedSelectorsLabel: 'Excluded Selectors',
  excludedSelectorsPlaceholder: '.no-snow, #banner',
  pauseBtn: 'Pause',
  resumeBtn: 'Resume',
  stopBtn: 'Stop',
  closeLabel: 'Close settings',
  dockSettings: 'New Year settings',
  dockTree: 'Add Christmas tree',
  dockPlow: 'Run snowplow',
  dockPause: 'Pause',
  dockResume: 'Resume',
  dockClear: 'Clear objects',
  headerToggleOn: 'Disable New Year mode',
  headerToggleOff: 'Enable New Year mode',
};

export const I18N: Record<LangCode, I18nDict> = { ru: RU, en: EN };
