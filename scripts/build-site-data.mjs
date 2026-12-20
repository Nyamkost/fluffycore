import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const snapPath = path.join(rootDir, 'discord-snapshot.json');
const partnersPath = path.join(rootDir, 'partner-invites.json');
const outPath = path.join(rootDir, 'src', 'data', 'siteData.json');

if (!fs.existsSync(snapPath)) {
  console.error('discord-snapshot.json не найден. Запусти npm run sync:discord');
  process.exit(1);
}

const stripBom = (text) => (typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '');

function safeHttpUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const snap = JSON.parse(stripBom(fs.readFileSync(snapPath, 'utf8')));
const partnersRawParsed = fs.existsSync(partnersPath)
  ? JSON.parse(stripBom(fs.readFileSync(partnersPath, 'utf8')))
  : [];
const partnersRaw = Array.isArray(partnersRawParsed) ? partnersRawParsed : [];

const rolesList = Array.isArray(snap.roles) ? snap.roles : [];
const sortedRoles = [...rolesList].sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
const roleById = new Map(rolesList.map((r) => [r.id, r]));
const memberById = new Map((snap.members || []).map((m) => [m.id, m]));
const channelById = new Map();
for (const cat of snap.categories || []) {
  for (const ch of cat.channels || []) {
    channelById.set(ch.id, ch);
  }
}
for (const ch of snap.uncategorizedChannels || []) {
  channelById.set(ch.id, ch);
}

function stripCustomEmojis(text) {
  return (text || '')
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function resolveMentions(text) {
  if (!text) return '';
  return text
    .replace(/<@!?(\d+)>/g, (_, id) => {
      const m = memberById.get(id);
      return m ? m.nick || m.globalName || m.username : 'Участник';
    })
    .replace(/<@&(\d+)>/g, (_, id) => {
      const r = roleById.get(id);
      return r ? `@${r.name}` : '@роль';
    })
    .replace(/<#(\d+)>/g, (_, id) => {
      const ch = channelById.get(id);
      return ch ? `#${ch.name}` : '#канал';
    })
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)')
    .trim();
}

function getRoleColor(nameFragment, fallback, exact = false) {
  const lower = nameFragment.trim().toLowerCase();
  for (const r of sortedRoles) {
    const key = (r.name || '').trim().toLowerCase();
    if (key === lower && r.color) return r.color;
  }
  if (!exact) {
    for (const r of sortedRoles) {
      const key = (r.name || '').trim().toLowerCase();
      if (key.includes(lower) && r.color) return r.color;
    }
  }
  return fallback;
}

function getRoleMembers(nameFragment, exact = false, minPosition = 75) {
  const lower = nameFragment.trim().toLowerCase();
  const eligible = sortedRoles.filter(
    (r) => !r.managed && (r.position ?? 0) >= minPosition
  );
  let matchedRoles = eligible
    .filter((r) => (r.name || '').trim().toLowerCase() === lower)
    .map((r) => r.id);
  if (matchedRoles.length === 0 && !exact) {
    matchedRoles = eligible
      .filter((r) => (r.name || '').trim().toLowerCase().includes(lower))
      .map((r) => r.id);
  }
  if (matchedRoles.length === 0) return [];
  const roleSet = new Set(matchedRoles);
  return (snap.members || [])
    .filter((m) => !m.bot && Array.isArray(m.roles) && m.roles.some((rid) => roleSet.has(rid)))
    .map((m) => ({
      id: m.id,
      name: m.nick || m.globalName || m.username,
      username: m.username,
      avatarUrl: safeHttpUrl(m.avatarUrl),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

// 1. Parse staff-info embed texts from channel 1525627717054234664 (message 0)
const staffInfoMsg = (snap.infoChannelsContent?.['1525627717054234664'] || [])[0];
const staffEmbeds = (staffInfoMsg?.embeds || []).filter(Boolean);

function parseStaffEmbed(matchKeyword) {
  const emb = staffEmbeds.find((e) =>
    (e.title || '').toLowerCase().includes(matchKeyword.toLowerCase())
  );
  if (!emb || !emb.description) return null;
  const raw = emb.description.replace(/<a?:\w+:\d+>/g, '•');
  const sections = raw.split(/\*\*(Обязанности|Команды|Дополнение):?\*\*/i);
  const intro = (sections[0] || '').replace(/\*\*/g, '').trim();
  let duties = [];
  let commands = [];
  let note = null;

  for (let i = 1; i < sections.length; i += 2) {
    const label = (sections[i] || '').toLowerCase();
    const body = (sections[i + 1] || '').trim();
    if (label === 'обязанности') {
      duties = body
        .split(/\r?\n/)
        .map((l) => l.replace(/^[•\-–*]+\s*/, '').trim())
        .filter(Boolean);
    } else if (label === 'команды') {
      commands = body
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && l.toUpperCase() !== 'X');
    } else if (label === 'дополнение') {
      note = body.replace(/\*\*/g, '').trim();
    }
  }
  return { title: emb.title, intro, duties, commands, note };
}

const curatorEmbed = parseStaffEmbed('куратор тостеров');
const toasterEmbed = parseStaffEmbed('тостер - основа');
const eventEmbed = parseStaffEmbed('ивентолог');

const hierarchy = [
  {
    id: 'gussmvd',
    tier: 'Высший надзор',
    level: 1,
    name: 'Оперуполномоченный ГУССМВД',
    fullName: 'Оперуполномоченный Генерального Управления Свободного Северного МВД',
    subtitle: 'Куратор проекта — высшая инстанция над главой',
    color: getRoleColor('оперуполномоченный', '#ff0004'),
    fileTag: 'PROTOCOL_00.sys',
    description:
      'Высший куратор FluffyCore, стоящий над главой сервера. Контролирует ключевые решения, безопасность Ядра и глобальное направление развития сообщества.',
    duties: [
      'Курирование главной администрации и стратегических решений сервера.',
      'Контроль безопасности, разрешение критических и спорных ситуаций высшего уровня.',
      'Одобрение глобальных изменений в структуре, правилах и политике проекта.',
    ],
    commands: ['Полный доступ ко всем системам и протоколам Ядра'],
    note: null,
    members: getRoleMembers('оперуполномоченный'),
  },
  {
    id: 'owner',
    tier: 'Главная администрация',
    level: 2,
    name: 'Пушистая Глава',
    fullName: 'Пушистая Глава',
    subtitle: 'Владелец сервера',
    color: getRoleColor('пушистая глава', '#aa3b3b'),
    fileTag: 'CORE_OWNER.exe',
    description:
      'Владелец и сердце FluffyCore. Отвечает за развитие сервера, атмосферу, партнёрскую программу, экономику и финальные решения по команде.',
    duties: [
      'Управление сервером, его концепцией, оформлением и развитием.',
      'Заключение партнёрств и взаимодействие с дружественными проектами.',
      'Согласование банов, апелляций и назначений в высший состав.',
    ],
    commands: ['Права владельца сервера и управление Ядром'],
    note: null,
    members: getRoleMembers('пушистая глава'),
  },
  {
    id: 'admin',
    tier: 'Главная администрация',
    level: 3,
    name: 'Администратор',
    fullName: 'Администратор',
    subtitle: 'Заместитель владельца',
    color: getRoleColor('администратор', '#cbb79c', true),
    fileTag: 'ADMIN_DEPUTY.dll',
    description:
      'Заместитель владельца и правая рука Пушистой Главы. Помогает управлять сервером, координирует отделы и подменяет владельца в ключевых вопросах.',
    duties: [
      'Помощь владельцу в управлении сервером и принятии административных решений.',
      'Контроль работы персонала, разбор сложных жалоб и апелляций.',
      'Участие в развитии функционала, каналов и правил сообщества.',
    ],
    commands: ['Административные права, модерация высшего уровня'],
    note: null,
    members: getRoleMembers('администратор', true),
  },
  {
    id: 'captain',
    tier: 'Руководство персонала',
    level: 4,
    name: 'Пушистый Капитан',
    fullName: 'Пушистый Капитан (Куратор Тостеров)',
    subtitle: 'Следящий за персоналом',
    color: getRoleColor('пушистый капитан', '#601717'),
    fileTag: 'STAFF_LEAD.cfg',
    description:
      curatorEmbed?.intro ||
      'Выступает связующим звеном между персоналом и главной администрацией, обеспечивая коммуникацию и выполнение поставленных задач.',
    duties: curatorEmbed?.duties || [],
    commands: curatorEmbed?.commands || [],
    note: curatorEmbed?.note || null,
    members: getRoleMembers('пушистый капитан'),
  },
  {
    id: 'senior-toaster',
    tier: 'Модерация',
    level: 5,
    name: 'Старший Тостер',
    fullName: 'Старший Тостер',
    subtitle: 'Более доверенное лицо модерации',
    color: getRoleColor('старший тостер', '#ff3e5a'),
    fileTag: 'MOD_SENIOR.bin',
    description:
      'Опытный и проверенный модератор с расширенными полномочиями. Наставник для младшего состава, разбирает сложные нарушения и имеет доступ к выдаче ЧСП.',
    duties: [
      'Все обязанности Тостера плюс наставничество для младших модераторов.',
      'Разбор сложных конфликтов, спорных тикетов и рецидивов.',
      'Контроль порядка в чатах, форумах и голосовых каналах.',
    ],
    commands: [...(toasterEmbed?.commands || [])],
    note: 'Доступна команда /выдатьчсп и /снятьчсп.',
    members: getRoleMembers('старший тостер'),
  },
  {
    id: 'toaster',
    tier: 'Модерация',
    level: 6,
    name: 'Тостер',
    fullName: 'Тостер',
    subtitle: 'Основа порядка на сервере',
    color: getRoleColor('тостер', '#5b3dff', true),
    fileTag: 'MOD_CORE.bin',
    description:
      toasterEmbed?.intro ||
      'Следит за соблюдением правил в чате и в голосовых каналах, реагируя на нарушения и удаляя нежелательный контент. Помогает участникам разобраться в спорных ситуациях и рассматривает жалобы.',
    duties: toasterEmbed?.duties || [],
    commands: (toasterEmbed?.commands || []).filter(
      (c) => !c.toLowerCase().includes('старшего модератора')
    ),
    note: null,
    members: getRoleMembers('тостер', true),
  },
  {
    id: 'junior-toaster',
    tier: 'Модерация',
    level: 7,
    name: 'Младший Тостер',
    fullName: 'Младший Тостер',
    subtitle: 'Модератор на испытательном сроке',
    color: getRoleColor('младший тостер', '#844f00'),
    fileTag: 'MOD_TRIAL.tmp',
    description:
      'Новый участник команды модерации, проходящий стажировку. Изучает регламент, помогает следить за чатами и учится работе с тикетами под присмотром старших.',
    duties: [
      'Следить за порядком в текстовых и голосовых каналах.',
      'Помогать участникам, отвечать на вопросы и проверять анкеты верификации.',
      'Изучать правила сервера и оттачивать навыки модерации на испытательном сроке.',
    ],
    commands: ['Базовые команды модерации (!мьют, !размьют, !пред)'],
    note: null,
    members: getRoleMembers('младший тостер'),
  },
  {
    id: 'eventolog',
    tier: 'Развлечения и ивенты',
    level: 8,
    name: 'Ивентолог',
    fullName: 'Ивентолог',
    subtitle: 'Душа развлекательной части сервера',
    color: getRoleColor('ивентолог', '#86194b'),
    fileTag: 'EVENTS_FUN.exe',
    description:
      eventEmbed?.intro ||
      'Создаёт атмосферу веселья, организует конкурсы, игры и мероприятия, помогая участникам проводить время вместе.',
    duties: eventEmbed?.duties || [],
    commands: ['Организация и проведение ивентов, киновечеров и конкурсов'],
    note: null,
    members: getRoleMembers('ивентолог'),
  },
  {
    id: 'media-lapka',
    tier: 'Медиа и продвижение',
    level: 9,
    name: 'Медиа Лапка',
    fullName: 'Медиа Лапка',
    subtitle: 'Контент, медиа и продвижение FluffyCore',
    color: getRoleColor('медиа лапка', '#a55d46'),
    fileTag: 'MEDIA_PAW.mov',
    description:
      'Медиа-отдел, подчиняющийся напрямую Пушистой Главе. Отвечает за визуальное и медийное присутствие сервера, ролики, посты и привлечение новой аудитории.',
    duties: [
      'Создание и публикация контента (посты, клипы, анонсы) для продвижения FluffyCore.',
      'Освещение жизни сервера, ивентов и творческих активностей участников.',
      'Совместная работа с Пушистой Главой над медиа-идеями и рекламой.',
    ],
    commands: ['Доступ к медиа-каналам, анонсам и публикациям проекта'],
    note: null,
    members: getRoleMembers('медиа лапка'),
  },
  {
    id: 'project-team',
    tier: 'Разработка и проект',
    level: 10,
    name: 'Команда Проекта',
    fullName: 'Команда Проекта',
    subtitle: 'Техническое и стратегическое развитие FluffyCore',
    color: getRoleColor('команда проекта', '#f9014c'),
    fileTag: 'PROJECT_TEAM.dev',
    description:
      'Спецотдел под прямым курированием ГУССМВД. Занимается технической частью, ботами, сайтом, оформлением и крупными внутренними задачами проекта.',
    duties: [
      'Разработка, поддержка и обновление систем, ботов и сервисов FluffyCore.',
      'Реализация крупных обновлений, визуала и новых фич сообщества.',
      'Выполнение приоритетных задач напрямую от высшего надзора проекта.',
    ],
    commands: ['Технический и проектный доступ по задачам Ядра'],
    note: null,
    members: getRoleMembers('команда проекта'),
  },
];

// Deduplicate members in the main vertical chain of command:
// if a person holds multiple roles in the main column, show them only in their highest role.
const MAIN_COLUMN_ROLE_IDS = [
  'gussmvd',
  'owner',
  'admin',
  'captain',
  'senior-toaster',
  'toaster',
  'junior-toaster',
];
const seenMainColumnMembers = new Set();
for (const roleId of MAIN_COLUMN_ROLE_IDS) {
  const role = hierarchy.find((r) => r.id === roleId);
  if (!role || !Array.isArray(role.members)) continue;
  role.members = role.members.filter((m) => {
    if (seenMainColumnMembers.has(m.id)) return false;
    seenMainColumnMembers.add(m.id);
    return true;
  });
}

// 2. Parse Rules from 1527024554956820520
const rulesMsgs = snap.infoChannelsContent?.['1527024554956820520'] || [];
const ruleSections = [];
for (const m of rulesMsgs) {
  for (const e of (m.embeds || []).filter(Boolean)) {
    const sectionTitle = (e.title || '').replace(/\*\*/g, '').trim();
    if (!sectionTitle || !e.description) continue;
    const rawDesc = resolveMentions(e.description);
    // Split into items starting with **X.Y.
    const lines = rawDesc.split(/\r?\n/);
    const items = [];
    let current = null;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const itemMatch = line.match(/^\*\*\s*(\d+\.\d+(?:\.\d+)?\.?)\s*([^*]*?)\*\*:?\s*(.*)$/);
      if (itemMatch) {
        if (current) items.push(current);
        const code = itemMatch[1].replace(/\.$/, '');
        const heading = itemMatch[2].replace(/:$/, '').trim();
        const rest = itemMatch[3].trim();
        current = {
          code,
          title: heading || `Пункт ${code}`,
          text: rest,
          punishment: null,
        };
      } else if (line.startsWith('```') && line.endsWith('```')) {
        const inner = line.replace(/^```|```$/g, '').replace(/^[•\-]\s*/, '').trim();
        if (current) {
          current.punishment = inner.replace(/^Наказание:\s*/i, '').trim();
        }
      } else {
        const cleanLine = line.replace(/\*\*/g, '');
        if (current) {
          current.text = current.text ? `${current.text}\n${cleanLine}` : cleanLine;
        } else {
          items.push({ code: '', title: '', text: cleanLine, punishment: null });
        }
      }
    }
    if (current) items.push(current);
    ruleSections.push({ title: sectionTitle, items });
  }
}

const appealsEmbed = (snap.infoChannelsContent?.['1511841854662901771'] || [])[0]?.embeds?.[0];
const appeals = {
  title: appealsEmbed?.title || 'Подать апелляцию',
  description: resolveMentions(appealsEmbed?.description || '').replace(/^>\s*/gm, ''),
};

// 3. Guide: Channels & Community Roles (from user's Nyamka screenshots + live role colors)
const guideChannels = [
  {
    group: 'Ядро и новости',
    items: [
      { name: '〔📕〕правила', desc: 'Правила сервера.' },
      { name: '〔📣〕новости', desc: 'Новости сервера.' },
      { name: '〔🛎️〕обьявления', desc: 'Объявления об ивентах, мероприятиях, просмотрах фильмов и т.п.' },
      { name: '〔📫〕вести', desc: 'Контент / Новости.' },
      { name: '〔💰〕деньгииииии', desc: 'Донат на поддержку сервера.' },
      { name: '〔💸〕давать-деньги', desc: 'Миллионеры, которые решили поддержать сервер настоящей монеткой.' },
    ],
  },
  {
    group: 'Персонал и обратная связь',
    items: [
      { name: '〔📩〕тикеты', desc: 'Тикеты (жалобы, запросы ролей и вопросы).' },
      { name: '〔📦〕предложения', desc: 'Ваши идеи для улучшения сервера.' },
      { name: '〔📑〕персонал-инфо', desc: 'Информация и анкеты о персонале сервера.' },
      { name: '〔📝〕набор-в-персонал', desc: 'Форум для подачи заявки в персонал.' },
    ],
  },
  {
    group: 'Чаты и общение',
    items: [
      { name: '〔💬〕общий-чат', desc: 'Основной чатик для общения.' },
      { name: '〔💌〕знакомства', desc: 'Поиск друзей и отношений, доступен с 16 лет.' },
      { name: '〔🍙〕поиск-друзей', desc: 'Поиск друзей, доступен с 13 до 17 лет.' },
      { name: '〔🍥〕хорни-чат', desc: 'NSFW (18+) чат.' },
      { name: '〔🚽〕оффтоп', desc: 'Канал для бот-команд и прочего оффтопа.' },
      { name: '〔🎮〕игровая-зона', desc: 'Обсуждение игр, поиск напарников и т.д.' },
      { name: '〔💢〕токс-чат', desc: 'Чат для разрешения споров и приколов с ослабленными правилами.' },
    ],
  },
  {
    group: 'Форумы и творчество',
    items: [
      { name: '〔🌸〕фемфорум', desc: 'Форум для фембоев.' },
      { name: '〔🍓〕творческое-ядро', desc: 'Форум для тех, кто делится творчеством или принимает заказы.' },
      { name: '〔🔳〕форум', desc: 'Делитесь чем угодно: скриншотами из игр, постройками, музыкой и т.п.' },
    ],
  },
];

const guideRoles = [
  { name: 'Последователи', desc: 'Роль для верифицированных участников.', color: getRoleColor('последователи', '#603823') },
  { name: 'Общительный', desc: 'Выдаётся за 15 ранг в JuniperBot.', color: getRoleColor('общительный', '#cea4e2') },
  { name: 'Радиоведущий', desc: 'Выдаётся за 30 часов в войсе.', color: getRoleColor('радиоведущий', '#38ee61') },
  { name: 'Патриот', desc: 'Роль за поставленный тег сервера.', color: getRoleColor('патриот', '#eeaa5c') },
  { name: 'Полковник Бустеренко', desc: 'Выдаётся за буст сервера.', color: getRoleColor('бустеренко', '#f47fff') },
  { name: 'Валькирия', desc: 'Выдаётся девушкам.', color: getRoleColor('валькирия', '#c14659') },
  { name: 'Творец Ядра', desc: 'Особая роль для активных творцов сообщества.', color: getRoleColor('творец ядра', '#ad0d1a') },
  { name: 'Творец', desc: 'Роль для творцов (рисунки, музыка и т.д.). За получением — в тикеты.', color: getRoleColor('творец', '#6f4f30') },
  { name: 'Новости', desc: 'Пинги о праздниках и изменениях в Discord.', color: getRoleColor('новости', '#ffe168') },
  { name: 'Ивенты', desc: 'Пинги на ивенты (киновечера, игры и т.д.).', color: getRoleColor('ивенты', '#d9b76e') },
  { name: 'Гейм-новости', desc: 'Для тех, кто активно следит за миром гейминга.', color: getRoleColor('гейм-новости', '#9b9b9b') },
  { name: 'Член демократической партии', desc: 'Пинги на голосования сервера.', color: getRoleColor('демократической', '#ffeda4') },
  { name: 'Последователь улитки', desc: 'Новости по War Thunder.', color: getRoleColor('улитки', '#826bc2') },
];

const verifyEmbed = (snap.infoChannelsContent?.['1511841780029460580'] || [])[0]?.embeds?.[0];
const ticketsEmbed = (snap.infoChannelsContent?.['1514388635661893802'] || [])[0]?.embeds?.[0];

// 4. Donate & Donors
const donorsMsgs = snap.infoChannelsContent?.['1512221868466372628'] || [];
const donorsMap = new Map();

function parseDonationAmounts(txt) {
  let rub = 0;
  let usd = 0;
  const clean = (txt || '')
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/<[@#][!&]?\d+>/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .trim();

  // Handle decimal or integer "1.5к", "2,5к", "1к и 3 рублей"
  const kMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:к|k|тыс)(?![а-яa-z])(?:\s*и\s*(\d+))?/i);
  if (kMatch) {
    const kVal = parseFloat(kMatch[1].replace(',', '.'));
    if (Number.isFinite(kVal)) {
      rub += Math.round(kVal * 1000) + (kMatch[2] ? Number(kMatch[2]) : 0);
      return { rub, usd };
    }
  }

  // Handle "3 тысячи долларов" / "1 тысячу" -> count everything in rubles
  const rubWordMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*тысяч[аиу]?/i);
  if (rubWordMatch) {
    const wVal = parseFloat(rubWordMatch[1].replace(',', '.'));
    if (Number.isFinite(wVal)) {
      rub += Math.round(wVal * 1000);
      return { rub, usd };
    }
  }
  if (/целую\s*тыщу/i.test(clean)) {
    rub += 1000;
    return { rub, usd };
  }

  // Explicit "$" or "usd" tokens
  const usdMatch = clean.match(/(?:\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*(?:\$|usd\b))/i);
  if (usdMatch) {
    const uVal = parseFloat((usdMatch[1] || usdMatch[2]).replace(',', '.'));
    if (Number.isFinite(uVal)) {
      usd += uVal;
      return { rub, usd };
    }
  }

  // Space-grouped thousands like "1 500" or "2 000"
  const spacedNumMatch = clean.match(/\b(\d{1,3}(?:[\s\u00A0]\d{3})+)\b/);
  if (spacedNumMatch) {
    rub += Number(spacedNumMatch[1].replace(/[\s\u00A0]/g, ''));
    return { rub, usd };
  }

  // Plain number like "400 рублей", "2000", "844 рубля"
  const numMatch = clean.match(/(\d+)/);
  if (numMatch) {
    rub += Number(numMatch[1]);
  }
  return { rub, usd };
}

for (const m of donorsMsgs) {
  const txt = m.content || '';
  const mentionMatch = txt.match(/<@!?(\d+)>/);
  const member = mentionMatch ? memberById.get(mentionMatch[1]) : null;
  const displayName = member
    ? member.nick || member.globalName || member.username
    : txt.toLowerCase().includes('священник')
      ? 'Священник'
      : null;
  if (!displayName) continue;

  const { rub, usd } = parseDonationAmounts(txt);
  const key = member ? member.id : displayName;

  if (!donorsMap.has(key)) {
    donorsMap.set(key, {
      id: key,
      name: displayName,
      avatarUrl: safeHttpUrl(member?.avatarUrl),
      totalRub: rub,
      totalUsd: usd,
    });
  } else {
    const existing = donorsMap.get(key);
    existing.totalRub += rub;
    existing.totalUsd += usd;
  }
}

const donorsList = Array.from(donorsMap.values())
  .map((d) => {
    const parts = [];
    if (d.totalRub > 0) parts.push(`${d.totalRub.toLocaleString('ru-RU')} ₽`);
    if (d.totalUsd > 0) parts.push(`${d.totalUsd.toLocaleString('ru-RU')} $`);
    return {
      id: d.id,
      name: d.name,
      avatarUrl: d.avatarUrl,
      totalRub: d.totalRub,
      totalUsd: d.totalUsd,
      totalLabel: parts.join(' + ') || 'Поддержка',
    };
  })
  .sort((a, b) => b.totalUsd * 90 + b.totalRub - (a.totalUsd * 90 + a.totalRub));

const donate = {
  links: [
    {
      label: 'Boosty',
      url: 'https://boosty.to/fluffycore',
      accent: '#f15f2c',
      desc: 'Поддержать развитие сервера FluffyCore на Boosty',
    },
  ],
  priceList: [
    {
      item: 'Роль @Поддержал сервер монеткой',
      price: 'от 100 ₽',
      note: 'Почётная роль в списке участников и попадание на доску донатеров',
      color: getRoleColor('поддержал сервер монеткой', '#eb933a'),
    },
    {
      item: 'Роль @Богатей',
      price: 'от 500 ₽',
      note: 'Выделенная престижная роль мецената FluffyCore',
      color: getRoleColor('богатей', '#369876'),
    },
    {
      item: 'Кастомная роль с эмодзи',
      price: 'от 800 ₽',
      note: 'Уникальная персональная роль с названием, цветом и эмодзи на ваш выбор',
      color: '#ff6b81',
    },
    { item: 'Размьют', price: 'от 200 ₽', note: 'В зависимости от срока и причины' },
    { item: 'Разбан / снятие ЧСП', price: 'от 600 ₽', note: 'В зависимости от срока и причины' },
  ],
  donors: donorsList,
};

// 5. Partners
function cleanPartnerPitch(raw, serverName) {
  if (!raw) return 'Дружественный сервер-партнёр FluffyCore.';
  const lines = raw
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/```[a-z]*\n?([\s\S]*?)```/g, '$1')
    .split(/\r?\n/)
    .map((l) => l.replace(/^[#>*\s─━═╔╚╭╰✦•\-—]+/, '').replace(/[─━═╗╝╮╯✦]+$/, '').trim())
    .filter((l) => l.length > 15 && !l.toLowerCase().includes('discord.gg'));
  const snippet = lines.slice(0, 2).join(' ').replace(/\*\*/g, '').trim();
  if (!snippet) return `Дружественный сервер-партнёр ${serverName}.`;
  return snippet.length > 180 ? `${snippet.slice(0, 177).trim()}...` : snippet;
}

const partners = partnersRaw.map((p, idx) => ({
  id: p.guildId || p.code,
  code: p.code,
  name: p.name,
  inviteUrl:
    safeHttpUrl(p.inviteUrl) ||
    (p.code ? `https://discord.gg/${encodeURIComponent(String(p.code))}` : null),
  iconUrl: safeHttpUrl(p.iconUrl),
  bannerUrl: safeHttpUrl(p.bannerUrl),
  memberCount: p.memberCount || 0,
  onlineCount: p.onlineCount || 0,
  description: p.description || cleanPartnerPitch(p.rawPitch, p.name),
  index: idx,
}));

const partnerConditions = [
  'Ваш сервер должен быть по фурри / фембой тематике.',
  'Если нам что-то не понравится, мы оставляем за собой право отказать в партнёрстве.',
  'За заключением партнёрки обращайтесь к владельцу сервера.',
];

// Extract exact partnership pitch text from channel 1513995883757179062
const partnerInfoMsgs = snap.infoChannelsContent?.['1513995883757179062'] || [];
const partnerPitchMsg = partnerInfoMsgs[1]?.content || '';
const partnerPitchPretty = partnerPitchMsg
  .replace(/\u001b\[[0-9;]*m/g, '')
  .replace(/^-#\s*/gm, '')
  .replace(/```ansi\s*/g, '')
  .replace(/```/g, '')
  .replace(/\[⠀\]\([^)]+\)/g, '')
  .replace(/\*\*/g, '')
  .replace(/~~/g, '')
  .replace(/[ \t]+$/gm, '')
  .replace(/https?:\/\/discord\.gg\/GnKSBDMGaY/gi, 'https://discord.gg/fluffycore')
  .replace(/discord\.gg\/GnKSBDMGaY/gi, 'discord.gg/fluffycore')
  .trim();

// 6. Nyamka Mascot
const nyamka = {
  name: 'Нямка',
  processName: 'NyamKa.exe',
  role: 'Маскот сервера FluffyCore',
  lore: 'Нямка - ИИ, полностью контролирующий сервер, который очень любит всякие вкусняшки. В основном она пока-что только помогает, но ',
  facts: [
    { label: 'Материал', value: 'Шоколад (Латекс)' },
    { label: 'Пол', value: '???' },
  ],
  references: [
    { src: './nyamka/ref-1.jpg', title: 'Референс Нямки — базовая форма', credit: 'Art by HipaaaH!~', tgUrl: 'https://t.me/Hipa_aaH' },
    { src: './nyamka/ref-2.jpg', title: 'Референс Нямки — в худи и гольфах', credit: 'Art by HipaaaH!~', tgUrl: 'https://t.me/Hipa_aaH' },
  ],
  gallery: [
    {
      src: './nyamka/video-1.mp4',
      title: 'paws at you',
      credit: 'Plkddd',
      tgUrl: 'https://t.me/plkddd',
      kind: 'gif',
    },
    {
      src: './nyamka/art-7.jpg',
      title: 'С леденцом и лапками',
      credit: 'Vir_solitarius',
      tgUrl: 'https://t.me/vir_solitarius',
      kind: 'image',
    },
    {
      src: './nyamka/art-6.jpg',
      title: 'Нямка с Oreo',
      credit: 'VA',
      tgUrl: 'https://t.me/+YFB9xtOsheA3Yzky',
      tgNote: '18+',
      kind: 'image',
    },
    {
      src: './nyamka/art-4.jpg',
      title: 'Истинная сущность Нямки',
      credit: 'VELIAR.png',
      tgUrl: 'https://t.me/veliarpng',
      kind: 'image',
    },
    {
      src: './nyamka/art-5.jpg',
      title: 'Нямка в алтыне',
      credit: 'VELIAR.png',
      tgUrl: 'https://t.me/veliarpng',
      kind: 'image',
    },
    {
      src: './nyamka/art-1.jpg',
      title: 'Идёт за мандаринами',
      credit: 'Сlawylox200',
      tgUrl: 'https://t.me/clawylox200',
      kind: 'image',
    },
    {
      src: './nyamka/art-2.jpg',
      title: 'чудовище',
      credit: 'GLORPCAT',
      tgUrl: 'https://t.me/glooorpcat',
      kind: 'image',
    },
    {
      src: './nyamka/art-3.png',
      title: 'Тыквенная Нямка',
      credit: '𝙰𝚑𝚛𝚒𝚢𝚢',
      tgUrl: 'https://t.me/ahriyy',
      kind: 'image',
    },
    {
      src: './nyamka/art-8.jpg',
      title: "I'm FICUS",
      credit: 'MUTSUGARU',
      tgUrl: 'https://t.me/MUTSUGARU',
      kind: 'image',
    },
    {
      src: './nyamka/art-10-1.jpg',
      variants: [
        './nyamka/art-10-1.jpg',
        './nyamka/art-10-2.jpg',
        './nyamka/art-10-3.jpg',
      ],
      title: 'Нямко разбила ёлку',
      credit: 'GLORPCAT',
      tgUrl: 'https://t.me/glooorpcat',
      kind: 'image',
    },
  ],
};

// 7. Server Statistics & Interesting Facts (computed directly from Discord snapshot)
const DISCORD_EPOCH = 1420070400000n;
const createdAtMs = Number((BigInt(snap.guild.id) >> 22n) + DISCORD_EPOCH);
const createdAtIso = new Date(createdAtMs).toISOString();

const humanMembers = (snap.members || []).filter((m) => !m.bot);

const allChannels = [
  ...(snap.uncategorizedChannels || []),
  ...(snap.categories || []).flatMap((c) => c.channels || []),
];
const channelsByType = { text: 0, voice: 0, forum: 0, other: 0 };
for (const ch of allChannels) {
  if (ch.type === 'text' || ch.type === 'announcement') channelsByType.text++;
  else if (ch.type === 'voice' || ch.type === 'stage') channelsByType.voice++;
  else if (ch.type === 'forum' || ch.type === 'media') channelsByType.forum++;
  else channelsByType.other++;
}

const MONTH_NAMES_RU = [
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
const monthMap = new Map();
const dayMap = new Map();
for (const m of humanMembers) {
  if (!m.joinedAt) continue;
  const ym = m.joinedAt.slice(0, 7);
  monthMap.set(ym, (monthMap.get(ym) || 0) + 1);
  const d = m.joinedAt.slice(0, 10);
  dayMap.set(d, (dayMap.get(d) || 0) + 1);
}

const monthlyJoins = Array.from(monthMap.entries())
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([key, count]) => {
    const [yr, mo] = key.split('-').map(Number);
    const label = `${MONTH_NAMES_RU[(mo || 1) - 1]} ${String(yr).slice(-2)}`;
    return { key, label, count };
  });

const peakDayEntry = Array.from(dayMap.entries()).sort((a, b) => b[1] - a[1])[0] || null;
const peakMonthEntry =
  monthlyJoins.length > 0
    ? [...monthlyJoins].sort((a, b) => b.count - a.count)[0]
    : null;

const exportedAtMs = Date.parse(snap.exportedAt);
const refMs = Number.isFinite(exportedAtMs) ? exportedAtMs : Date.now();
const ageDays = Math.max(1, (refMs - createdAtMs) / 86400000);
const avgJoinsPerDay = Number((humanMembers.length / ageDays).toFixed(1));

const staffMemberIds = new Set();
for (const hr of hierarchy) {
  for (const m of hr.members || []) staffMemberIds.add(m.id);
}

const stats = {
  createdAt: createdAtIso,
  rolesCount: (snap.roles || []).length,
  categoriesCount: (snap.categories || []).length,
  channelsTotal: allChannels.length,
  channelsByType,
  staffCount: staffMemberIds.size,
  partnersCount: partners.length,
  donorsCount: donate.donors.length,
  avgJoinsPerDay,
  peakDay: peakDayEntry ? { date: peakDayEntry[0], count: peakDayEntry[1] } : null,
  peakMonth: peakMonthEntry,
  monthlyJoins,
  reviewsChannelUrl: `https://discord.com/channels/${snap.guild.id}/1565780439136731147`,
};

const siteData = {
  syncedAt: snap.exportedAt,
  guild: {
    id: snap.guild.id,
    name: snap.guild.name,
    shortName: 'FluffyCore',
    description:
      'FluffyCore — уютный сервер от своих для своих, для общения с фурри, фембоями и не только! Здесь ты сможешь найти новых друзей, заглянуть на ивенты или просто пообщаться в теплой атмосфере.',
    iconUrl: safeHttpUrl(snap.guild.iconUrl),
    bannerUrl: safeHttpUrl(snap.guild.bannerUrl),
    memberCount: snap.guild.memberCount,
    onlineCount: snap.guild.onlineCount,
    boostLevel: snap.guild.boostLevel,
    boostCount: snap.guild.boostCount,
    inviteUrl:
      safeHttpUrl(
        `https://discord.gg/${encodeURIComponent(String(snap.guild.vanityUrlCode || 'fluffycore'))}`
      ) || 'https://discord.gg/fluffycore',
    vanityCode: snap.guild.vanityUrlCode || 'fluffycore',
  },
  hierarchy,
  rules: {
    sections: ruleSections,
    appeals,
  },
  guide: {
    channels: guideChannels,
    roles: guideRoles,
    verification: {
      title: verifyEmbed?.title || 'Добро пожаловать!',
      description: resolveMentions(verifyEmbed?.description || '').replace(/^>\s*/gm, ''),
    },
    tickets: {
      title: ticketsEmbed?.title || 'Тикеты',
      description: resolveMentions(ticketsEmbed?.description || ''),
    },
  },
  donate,
  partners: {
    list: partners,
    conditions: partnerConditions,
    pitchRaw: partnerPitchMsg,
    pitchText: partnerPitchPretty,
  },
  nyamka,
  stats,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const tmpOutPath = `${outPath}.tmp`;
fs.writeFileSync(tmpOutPath, JSON.stringify(siteData, null, 2), 'utf8');
fs.renameSync(tmpOutPath, outPath);
console.log(`siteData.json собран! Ролей иерархии: ${hierarchy.length} | Разделов правил: ${ruleSections.length} | Донатеров: ${donate.donors.length} | Партнёров: ${partners.length}`);
