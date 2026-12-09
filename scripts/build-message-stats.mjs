import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const inputDir = path.join(rootDir, 'discord-messages');
const snapshotFile = path.join(rootDir, 'discord-snapshot.json');
const siteDataFile = path.join(rootDir, 'src', 'data', 'siteData.json');
const joinLeaveFile = path.join(inputDir, '1487930245704323193.json');
const outputFile = path.join(rootDir, 'src', 'data', 'messageStats.json');
const leaderboardOutputFile = path.join(rootDir, 'src', 'data', 'messageLeaderboard.json');

const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;

function toMskDateKey(iso) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(ms + MSK_OFFSET_MS).toISOString().slice(0, 10);
}

function shiftDateKey(dateKey, deltaDays) {
  const ms = Date.parse(`${dateKey}T00:00:00Z`) + deltaDays * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

const stripBom = (text) => (typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '');
const USER_CHAT_TYPES = new Set([0, 19, 20, 21]);

// Load member avatars, display names & usernames from discord-snapshot.json
const memberAvatars = new Map();
const memberNames = new Map();
const memberUsernames = new Map();
try {
  if (fs.existsSync(snapshotFile)) {
    const snap = JSON.parse(stripBom(fs.readFileSync(snapshotFile, 'utf8')));
    const members = Array.isArray(snap?.members) ? snap.members : [];
    for (const m of members) {
      if (!m?.id) continue;
      const id = String(m.id);
      if (m.avatarUrl) memberAvatars.set(id, String(m.avatarUrl));
      const bestName = m.nick || m.globalName || m.username;
      if (bestName) memberNames.set(id, String(bestName));
      if (m.username) memberUsernames.set(id, String(m.username));
    }
  }
} catch {}

if (!fs.existsSync(inputDir)) {
  console.warn(`[build-message-stats] Папка ${inputDir} не найдена — пропускаю пересчёт статистики.`);
  process.exit(0);
}

const files = fs
  .readdirSync(inputDir)
  .filter((f) => f.endsWith('.json') && f !== '_meta.json');

const authorNames = new Map();
// dateKey -> { total, authors: Map<authorId, number> }
const dayMap = new Map();

for (const file of files) {
  const fullPath = path.join(inputDir, file);
  let raw;
  try {
    raw = stripBom(fs.readFileSync(fullPath, 'utf8'));
  } catch {
    continue;
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    continue;
  }

  const msgs = Array.isArray(data?.messages) ? data.messages : [];
  if (msgs.length === 0) continue;

  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (!m || m.authorBot) continue;
    if (m.type !== undefined && m.type !== null && !USER_CHAT_TYPES.has(m.type)) continue;
    const authorId = String(m.authorId || '');
    if (!authorId) continue;

    const dateKey = toMskDateKey(m.timestamp);
    if (!dateKey) continue;

    const fallbackName = String(m.authorName || 'Unknown').trim() || 'Unknown';
    authorNames.set(authorId, memberNames.get(authorId) || fallbackName);

    let dEntry = dayMap.get(dateKey);
    if (!dEntry) {
      dEntry = { total: 0, authors: new Map() };
      dayMap.set(dateKey, dEntry);
    }
    dEntry.total++;
    dEntry.authors.set(authorId, (dEntry.authors.get(authorId) || 0) + 1);
  }
}

// Chronological order (oldest -> newest) for the daily chart
const daysChrono = Array.from(dayMap.entries())
  .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  .map(([date, info]) => ({
    date,
    total: info.total,
  }));

const latestDate = daysChrono.length > 0 ? daysChrono[daysChrono.length - 1].date : null;

function getMskWeekStart(dateKey) {
  const dt = new Date(`${dateKey}T00:00:00Z`);
  const diffFromMonday = (dt.getUTCDay() + 6) % 7;
  return shiftDateKey(dateKey, -diffFromMonday);
}

const weekStart = latestDate ? getMskWeekStart(latestDate) : null;
const monthStart = latestDate ? `${latestDate.slice(0, 7)}-01` : null;

function aggregateCounts(minDateKey) {
  const counts = new Map();
  for (const [date, info] of dayMap.entries()) {
    if (minDateKey && date < minDateKey) continue;
    for (const [authorId, cnt] of info.authors.entries()) {
      counts.set(authorId, (counts.get(authorId) || 0) + cnt);
    }
  }
  return counts;
}

const allCounts = aggregateCounts(null);
const monthCounts = aggregateCounts(monthStart);
const weekCounts = aggregateCounts(weekStart);
const dayCounts = aggregateCounts(latestDate);

function computeTop3FromCounts(counts) {
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, count]) => ({
      id,
      name: authorNames.get(id) || 'Unknown',
      count,
      avatarUrl: memberAvatars.get(id) || null,
    }));
}

// Full participant leaderboard across all time, month, and week (sorted by all-time desc)
const fullLeaderboard = Array.from(allCounts.entries())
  .sort((a, b) => b[1] - a[1])
  .map(([id, all]) => {
    const name = authorNames.get(id) || 'Unknown';
    const username = memberUsernames.get(id) || '';
    const avatarUrl = memberAvatars.get(id) || null;
    const entry = {
      id,
      name,
      all,
      month: monthCounts.get(id) || 0,
      week: weekCounts.get(id) || 0,
    };
    if (username && username.toLowerCase() !== name.toLowerCase()) {
      entry.username = username;
    }
    if (avatarUrl) {
      entry.avatarUrl = avatarUrl;
    }
    return entry;
  });

// Monthly joins & leaves from 〔📗〕зашедшие-и-ушедшие + siteData.json
const monthlyDynamics = [];
try {
  const siteData = fs.existsSync(siteDataFile)
    ? JSON.parse(stripBom(fs.readFileSync(siteDataFile, 'utf8')))
    : null;
  const baseMonths = Array.isArray(siteData?.stats?.monthlyJoins)
    ? siteData.stats.monthlyJoins
    : [];

  const logMonthStats = new Map();
  if (fs.existsSync(joinLeaveFile)) {
    const jl = JSON.parse(stripBom(fs.readFileSync(joinLeaveFile, 'utf8')));
    const msgs = Array.isArray(jl?.messages) ? jl.messages : [];
    for (const m of msgs) {
      const dateKey = toMskDateKey(m.timestamp);
      if (!dateKey) continue;
      const ym = dateKey.slice(0, 7);
      let entry = logMonthStats.get(ym);
      if (!entry) {
        entry = { joins: 0, botMsgs: 0 };
        logMonthStats.set(ym, entry);
      }
      if (m.type === 7) entry.joins++;
      else if (m.authorBot) entry.botMsgs++;
    }
  }

  for (const m of baseMonths) {
    const log = logMonthStats.get(m.key);
    if (!log) {
      monthlyDynamics.push({
        key: m.key,
        label: m.label,
        joined: m.count,
        left: 0,
      });
    } else {
      const joined = Math.max(m.count, log.joins);
      const left =
        log.botMsgs > log.joins
          ? log.botMsgs - log.joins
          : Math.max(0, joined - m.count);
      monthlyDynamics.push({
        key: m.key,
        label: m.label,
        joined,
        left,
      });
    }
  }
} catch {}

const output = {
  generatedAt: new Date().toISOString(),
  latestDate,
  weekStart,
  monthStart,
  totalAuthors: fullLeaderboard.length,
  monthlyDynamics,
  topByPeriod: {
    all: computeTop3FromCounts(allCounts),
    month: computeTop3FromCounts(monthCounts),
    week: computeTop3FromCounts(weekCounts),
    day: computeTop3FromCounts(dayCounts),
  },
  days: daysChrono,
};

fs.mkdirSync(path.dirname(outputFile), { recursive: true });
const tmpOutputFile = `${outputFile}.tmp`;
fs.writeFileSync(tmpOutputFile, JSON.stringify(output), 'utf8');
fs.renameSync(tmpOutputFile, outputFile);

const tmpLeaderboardFile = `${leaderboardOutputFile}.tmp`;
fs.writeFileSync(tmpLeaderboardFile, JSON.stringify(fullLeaderboard), 'utf8');
fs.renameSync(tmpLeaderboardFile, leaderboardOutputFile);

const sizeKb = (fs.statSync(outputFile).size / 1024).toFixed(1);
const lbSizeKb = (fs.statSync(leaderboardOutputFile).size / 1024).toFixed(1);
console.log(
  `Done! ${daysChrono.length} days, ${fullLeaderboard.length} authors, latest=${latestDate}. Output: ${outputFile} (${sizeKb} KB), ${leaderboardOutputFile} (${lbSizeKb} KB)`
);
console.log('Top 3 (all):', output.topByPeriod.all.map((a) => `${a.name} (${a.count}, avatar=${Boolean(a.avatarUrl)})`));
console.log('Top 3 (month):', output.topByPeriod.month.map((a) => `${a.name} (${a.count}, avatar=${Boolean(a.avatarUrl)})`));
console.log('Top 3 (week):', output.topByPeriod.week.map((a) => `${a.name} (${a.count}, avatar=${Boolean(a.avatarUrl)})`));
console.log('Top 3 (day):', output.topByPeriod.day.map((a) => `${a.name} (${a.count}, avatar=${Boolean(a.avatarUrl)})`));
