import fs from 'node:fs';
import path from 'node:path';

const [, , mode, ...args] = process.argv;

function readJson(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

if (mode === 'scan') {
  const dir = args[0];
  const result = {};
  if (dir && fs.existsSync(dir)) {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== '_meta.json');
    for (const file of files) {
      const fullPath = path.join(dir, file);
      try {
        const data = readJson(fullPath);
        const id = String(data.id || path.basename(file, '.json'));
        const msgs = Array.isArray(data.messages) ? data.messages : [];
        const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
        result[id] = {
          lastMessageId: data.lastMessageId || (lastMsg ? String(lastMsg.id) : null),
          messageCount: typeof data.messageCount === 'number' ? data.messageCount : msgs.length,
          accessError: data.accessError ?? null,
        };
      } catch {
        // Ignore corrupt/partial files
      }
    }
  }
  process.stdout.write(JSON.stringify(result));
} else if (mode === 'merge') {
  const [channelFile, deltaFile, name, parentName, fallbackLastId] = args;
  const existing = readJson(channelFile);
  const delta = readJson(deltaFile);
  const deltaObj = Array.isArray(delta)
    ? { messages: delta }
    : delta && typeof delta === 'object'
      ? delta
      : {};
  const existingMsgs = Array.isArray(existing.messages) ? existing.messages : [];
  const newMsgs = Array.isArray(deltaObj.messages) ? deltaObj.messages : [];
  const resolvedName = deltaObj.name !== undefined ? deltaObj.name : name;
  const resolvedParentName =
    deltaObj.parentName !== undefined ? deltaObj.parentName : parentName;
  const resolvedFallbackLastId =
    deltaObj.fallbackLastId !== undefined ? deltaObj.fallbackLastId : fallbackLastId;

  const seenIds = new Set(existingMsgs.map((m) => String(m.id)));
  let added = 0;
  for (const m of newMsgs) {
    if (!m || m.id === undefined || m.id === null) continue;
    const mid = String(m.id);
    if (!seenIds.has(mid)) {
      seenIds.add(mid);
      existingMsgs.push(m);
      added++;
    }
  }

  const lastMsg = existingMsgs.length > 0 ? existingMsgs[existingMsgs.length - 1] : null;
  const resolvedLastId =
    (lastMsg ? String(lastMsg.id) : null) ||
    (resolvedFallbackLastId && resolvedFallbackLastId !== '' ? String(resolvedFallbackLastId) : null) ||
    existing.lastMessageId ||
    null;

  existing.name = resolvedName || existing.name;
  if (resolvedParentName !== undefined) {
    existing.parentName =
      resolvedParentName === '' || resolvedParentName === null ? null : String(resolvedParentName);
  }
  existing.messages = existingMsgs;
  existing.messageCount = existingMsgs.length;
  existing.lastMessageId = resolvedLastId;
  existing.accessError = null;

  const tmpFile = `${channelFile}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(existing), 'utf8');
  fs.renameSync(tmpFile, channelFile);
  process.stdout.write(
    JSON.stringify({
      added,
      messageCount: existingMsgs.length,
      lastMessageId: resolvedLastId,
    })
  );
} else {
  console.error('Usage: node scripts/merge-channel-messages.mjs <scan|merge> ...');
  process.exit(1);
}
