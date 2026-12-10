import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const cacheDir = path.join(rootDir, 'public', 'discord-cache');
const jsonFiles = [
  path.join(rootDir, 'src', 'data', 'siteData.json'),
  path.join(rootDir, 'src', 'data', 'messageLeaderboard.json'),
];

const DISCORD_CDN_RE = /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\//i;
const ALLOWED_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

function getExtFromUrl(rawUrl) {
  try {
    const pathname = new URL(rawUrl).pathname;
    const ext = path.extname(pathname).toLowerCase();
    if (ALLOWED_EXTS.has(ext)) return ext;
  } catch {}
  return '.png';
}

function getCacheFilename(url) {
  const hash = crypto.createHash('sha256').update(url).digest('hex').slice(0, 16);
  return `${hash}${getExtFromUrl(url)}`;
}

function collectDiscordUrls(node, out) {
  if (typeof node === 'string') {
    if (DISCORD_CDN_RE.test(node)) out.add(node);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectDiscordUrls(item, out);
    return;
  }
  if (node && typeof node === 'object') {
    for (const val of Object.values(node)) collectDiscordUrls(val, out);
  }
}

function replaceDiscordUrls(node, urlMap) {
  if (typeof node === 'string') {
    return urlMap.get(node) ?? node;
  }
  if (Array.isArray(node)) {
    return node.map((item) => replaceDiscordUrls(item, urlMap));
  }
  if (node && typeof node === 'object') {
    const res = {};
    for (const [k, v] of Object.entries(node)) {
      res[k] = replaceDiscordUrls(v, urlMap);
    }
    return res;
  }
  return node;
}

async function downloadWithRetry(url, destPath) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) {
        if (res.status === 404 || res.status === 403) return false;
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) return false;
      const tmpPath = `${destPath}.tmp`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, destPath);
      return true;
    } catch {
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
  }
  return false;
}

async function main() {
  fs.mkdirSync(cacheDir, { recursive: true });

  const parsedFiles = [];
  const uniqueUrls = new Set();

  for (const filePath of jsonFiles) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const data = JSON.parse(raw);
    collectDiscordUrls(data, uniqueUrls);
    parsedFiles.push({ filePath, data, isPretty: raw.includes('\n') });
  }

  const urlMap = new Map();
  const activeFilenames = new Set();
  const urlsToFetch = [];

  for (const url of uniqueUrls) {
    const filename = getCacheFilename(url);
    const fullPath = path.join(cacheDir, filename);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).size > 0) {
      urlMap.set(url, `./discord-cache/${filename}`);
      activeFilenames.add(filename);
    } else {
      urlsToFetch.push({ url, filename, fullPath });
    }
  }

  let downloaded = 0;
  let failed = 0;
  const CONCURRENCY = 6;
  for (let i = 0; i < urlsToFetch.length; i += CONCURRENCY) {
    const batch = urlsToFetch.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async ({ url, filename, fullPath }) => {
        const ok = await downloadWithRetry(url, fullPath);
        if (ok) {
          downloaded++;
          urlMap.set(url, `./discord-cache/${filename}`);
          activeFilenames.add(filename);
        } else {
          failed++;
        }
      })
    );
  }

  for (const { filePath, data, isPretty } of parsedFiles) {
    const updated = replaceDiscordUrls(data, urlMap);
    const nextText = isPretty ? JSON.stringify(updated, null, 2) : JSON.stringify(updated);
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, nextText, 'utf8');
    fs.renameSync(tmpPath, filePath);
  }

  // Clean up unreferenced files from public/discord-cache (keep if both files still reference ./discord-cache/...)
  const allLocalRefs = new Set(activeFilenames);
  for (const filePath of jsonFiles) {
    if (!fs.existsSync(filePath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    for (const match of text.matchAll(/\.\/discord-cache\/([a-f0-9]+\.[a-z]+)/gi)) {
      allLocalRefs.add(match[1]);
    }
  }

  let removed = 0;
  for (const entry of fs.readdirSync(cacheDir)) {
    if (entry.endsWith('.tmp')) {
      fs.rmSync(path.join(cacheDir, entry), { force: true });
      continue;
    }
    if (!allLocalRefs.has(entry)) {
      fs.rmSync(path.join(cacheDir, entry), { force: true });
      removed++;
    }
  }

  console.log(
    `Discord cache: всего URL=${uniqueUrls.size}, из кэша=${uniqueUrls.size - urlsToFetch.length}, скачано=${downloaded}, ошибок=${failed}, удалено старых=${removed}`
  );
}

main().catch((err) => {
  console.error('Ошибка кэширования картинок:', err);
  process.exit(1);
});
