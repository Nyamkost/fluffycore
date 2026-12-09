import fs from 'node:fs';
import path from 'node:path';

const API_BASE = 'https://discord.com/api/v10';

function loadEnv(envPath) {
  if (!fs.existsSync(envPath)) {
    if (process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_GUILD_ID) {
      return;
    }
    console.error('Ошибка: файл .env не найден.');
    console.error('Скопируй .env.example в .env и заполни DISCORD_BOT_TOKEN и DISCORD_GUILD_ID.');
    process.exit(1);
  }
  const content = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function discordFetch(endpoint, token) {
  let netFailures = 0;
  let rateLimitRetries = 0;
  while (true) {
    let res;
    try {
      res = await fetch(`${API_BASE}${endpoint}`, {
        headers: {
          Authorization: `Bot ${token}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(20000),
      });
    } catch (err) {
      if (netFailures < 4) {
        netFailures++;
        await sleep(1500 * netFailures);
        continue;
      }
      throw new Error(`Сетевая ошибка (${endpoint}): ${err.message}`);
    }

    if (res.status === 429) {
      if (rateLimitRetries >= 8) {
        throw new Error(`Discord API 429 limit exceeded (${endpoint})`);
      }
      rateLimitRetries++;
      let retryMs = 2000;
      try {
        const body = await res.json();
        if (Number.isFinite(Number(body?.retry_after))) {
          retryMs = Math.min(30000, Math.ceil(Number(body.retry_after) * 1000) + 250);
        }
      } catch {}
      await sleep(retryMs);
      continue;
    }

    if (res.status >= 500 && netFailures < 4) {
      netFailures++;
      await sleep(1000 * netFailures);
      continue;
    }

    const rem = res.headers.get('X-RateLimit-Remaining');
    const resetAfter = res.headers.get('X-RateLimit-Reset-After');
    if (rem === '0' && resetAfter) {
      const waitMs = Math.ceil(parseFloat(resetAfter) * 1000) + 100;
      if (Number.isFinite(waitMs) && waitMs > 0 && waitMs < 30000) {
        await sleep(waitMs);
      }
    }

    if (!res.ok) {
      const text = await res.text();
      const err = new Error(`Discord API ${res.status} (${endpoint}): ${text}`);
      err.status = res.status;
      throw err;
    }

    return res.json();
  }
}

function intColorToHex(colorInt) {
  if (!colorInt) return null;
  return `#${colorInt.toString(16).padStart(6, '0')}`;
}

const CHANNEL_TYPES = {
  0: 'text',
  2: 'voice',
  4: 'category',
  5: 'announcement',
  13: 'stage',
  15: 'forum',
  16: 'media',
};

async function fetchAllMembers(guildId, token) {
  const members = [];
  let after = '0';
  let batchIndex = 0;
  while (true) {
    let batch;
    try {
      batch = await discordFetch(
        `/guilds/${guildId}/members?limit=1000&after=${after}`,
        token
      );
    } catch (err) {
      err.isFirstBatch = batchIndex === 0;
      throw err;
    }
    if (!Array.isArray(batch) || batch.length === 0) break;
    members.push(...batch);
    if (batch.length < 1000) break;
    after = batch[batch.length - 1].user.id;
    batchIndex++;
  }
  return members;
}

async function main() {
  const rootDir = process.cwd();
  loadEnv(path.join(rootDir, '.env'));

  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  const infoChannelIds = (process.env.INFO_CHANNEL_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!token || token.includes('вставь_сюда')) {
    console.error('Ошибка: не указан DISCORD_BOT_TOKEN в файле .env');
    process.exit(1);
  }
  if (!guildId || guildId.includes('вставь_сюда') || !/^\d{15,22}$/.test(guildId)) {
    console.error('Ошибка: укажи корректный числовой DISCORD_GUILD_ID (15-22 цифры) в файле .env');
    process.exit(1);
  }
  const validInfoChannelIds = infoChannelIds.filter((cid) => {
    if (/^\d{15,22}$/.test(cid)) return true;
    console.warn(`Пропускаю некорректный ID инфо-канала: ${cid}`);
    return false;
  });

  console.log('1/4 Загружаю информацию о сервере и ролях...');
  const guild = await discordFetch(`/guilds/${guildId}?with_counts=true`, token);

  console.log('2/4 Загружаю каналы и категории...');
  const rawChannels = await discordFetch(`/guilds/${guildId}/channels`, token);

  console.log('3/4 Загружаю участников сервера...');
  let rawMembers = [];
  let membersWarning = null;
  try {
    rawMembers = await fetchAllMembers(guildId, token);
  } catch (err) {
    if (err.status === 403 && err.isFirstBatch) {
      membersWarning =
        'Не удалось загрузить участников (403). Включи "Server Members Intent" в Discord Developer Portal -> Bot.';
      console.warn(`Внимание: ${membersWarning}`);
    } else {
      throw err;
    }
  }

  const infoChannelsContent = {};
  if (validInfoChannelIds.length > 0) {
    console.log(`4/4 Загружаю сообщения из указанных инфо-каналов (${validInfoChannelIds.length})...`);
    for (const channelId of validInfoChannelIds) {
      try {
        const messages = await discordFetch(`/channels/${channelId}/messages?limit=50`, token);
        infoChannelsContent[channelId] = messages.reverse().map((m) => ({
          id: m.id,
          author: m.author?.global_name || m.author?.username,
          timestamp: m.timestamp,
          content: m.content,
          embeds: m.embeds?.map((e) => ({
            title: e.title || null,
            description: e.description || null,
            fields: e.fields || [],
          })) || [],
        }));
      } catch (err) {
        console.warn(`Не удалось прочитать канал ${channelId}: ${err.message}`);
      }
    }
  } else {
    console.log('4/4 Инфо-каналы не указаны (INFO_CHANNEL_IDS пуст), пропускаю.');
  }

  const roles = [...(guild.roles || [])]
    .sort((a, b) => b.position - a.position)
    .map((r) => ({
      id: r.id,
      name: r.name,
      position: r.position,
      color: intColorToHex(r.color),
      hoist: r.hoist,
      mentionable: r.mentionable,
      managed: r.managed,
      permissions: r.permissions,
      iconUrl: r.icon
        ? `https://cdn.discordapp.com/role-icons/${r.id}/${r.icon}.png`
        : null,
      unicodeEmoji: r.unicode_emoji || null,
    }));

  const categories = rawChannels
    .filter((c) => c.type === 4)
    .sort((a, b) => a.position - b.position)
    .map((c) => ({
      id: c.id,
      name: c.name,
      position: c.position,
      channels: [],
    }));

  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const uncategorizedChannels = [];

  for (const c of rawChannels.filter((ch) => ch.type !== 4).sort((a, b) => a.position - b.position)) {
    const channelObj = {
      id: c.id,
      name: c.name,
      type: CHANNEL_TYPES[c.type] || `type_${c.type}`,
      position: c.position,
      topic: c.topic || null,
      nsfw: Boolean(c.nsfw),
    };
    if (c.parent_id && categoryMap.has(c.parent_id)) {
      categoryMap.get(c.parent_id).channels.push(channelObj);
    } else {
      uncategorizedChannels.push(channelObj);
    }
  }

  const members = rawMembers.map((m) => ({
    id: m.user.id,
    username: m.user.username,
    globalName: m.user.global_name || null,
    nick: m.nick || null,
    bot: Boolean(m.user.bot),
    avatarUrl: m.user.avatar
      ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=256`
      : null,
    roles: m.roles || [],
    joinedAt: m.joined_at || null,
  }));

  const snapshot = {
    exportedAt: new Date().toISOString(),
    warnings: membersWarning ? [membersWarning] : [],
    guild: {
      id: guild.id,
      name: guild.name,
      description: guild.description || null,
      iconUrl: guild.icon
        ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=512`
        : null,
      bannerUrl: guild.banner
        ? `https://cdn.discordapp.com/banners/${guild.id}/${guild.banner}.png?size=1024`
        : null,
      memberCount: guild.approximate_member_count ?? members.length,
      onlineCount: guild.approximate_presence_count ?? null,
      boostLevel: guild.premium_tier,
      boostCount: guild.premium_subscription_count ?? 0,
      vanityUrlCode: guild.vanity_url_code || null,
    },
    roles,
    categories,
    uncategorizedChannels,
    members,
    infoChannelsContent,
  };

  const outPath = path.join(rootDir, 'discord-snapshot.json');
  const tmpOutPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpOutPath, JSON.stringify(snapshot, null, 2), 'utf8');
  fs.renameSync(tmpOutPath, outPath);

  console.log('');
  console.log(`Готово! Данные сохранены в: ${outPath}`);
  console.log(
    `Сервер: "${snapshot.guild.name}" | Ролей: ${roles.length} | Категорий: ${categories.length} | Участников: ${members.length}`
  );
}

main().catch((err) => {
  console.error('Произошла ошибка:', err.message);
  process.exit(1);
});
