import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { decodeMaidReply, MAID_CHANNEL } from './maid-port.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const TLM_JAR_SHA256 = 'f6db04195820c8508704277ea76d63723804ff236a7b780369ba59ebe5cd9c27';
const DEFAULT_TLM_MODEL_IDS = ['touhou_little_maid:hakurei_reimu', 'authors_and_credits:wine_fox_maid'];

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const cleanText = (v, max = 160) => typeof v === 'string' ? v.replace(/[\r\n\u0000-\u001f]/g, ' ').trim().slice(0, max) : '';
const stripSectionCodes = v => cleanText(v, 160).replace(/§[0-9a-fk-or]/gi, '').trim();

/**
 * Extracts companion name from Qiandengji player-projected maid entities
 * (e.g. `§b[伙伴] §f肥鱼` -> `肥鱼`).
 */
function companionPlayerEntityName(entity) {
  if (!entity || entity.isValid === false || entity.type !== 'player') return '';
  const raw = typeof entity.username === 'string' && entity.username
    ? entity.username
    : (typeof entity.displayName === 'string' ? entity.displayName : '');
  const stripped = stripSectionCodes(raw);
  const match = /^\[伙伴\]\s*(.{1,64})$/u.exec(stripped);
  return match ? match[1].trim() : '';
}

function extractModelCandidates(row) {
  const candidates = [];
  const push = value => {
    const s = cleanText(value, 128);
    if (s && !candidates.includes(s)) candidates.push(s);
  };
  if (isObj(row.appearance)) {
    push(row.appearance.modelId);
    push(row.appearance.bedrockModelId);
    push(row.appearance.tlmModelId);
    push(row.appearance.fallbackModelId);
  }
  push(row.modelId);
  push(row.tlmModelId);
  return candidates;
}

function resolveCatalogEntry(catalog, candidates) {
  if (!catalog || !isObj(catalog.models)) return null;
  const models = catalog.models;
  for (const candidate of candidates) {
    if (models[candidate]?.available) return models[candidate];
    const lower = candidate.toLowerCase();
    for (const [id, entry] of Object.entries(models)) {
      if (entry?.available && id.toLowerCase() === lower) return entry;
    }
    const suffix = lower.includes(':') ? lower.split(':').pop() : lower;
    if (suffix) {
      for (const [id, entry] of Object.entries(models)) {
        if (entry?.available && id.toLowerCase().split(':').pop() === suffix) return entry;
      }
    }
  }
  for (const fallback of DEFAULT_TLM_MODEL_IDS) {
    if (models[fallback]?.available) return models[fallback];
  }
  return null;
}

const seededReplies = new WeakMap();
const activeBridges = new WeakMap();

/** Feed an already-decoded MaidReply into any current or future viewer maid bridge on this bot. */
export function seedMaidReply(bot, reply) {
  if (!bot || !reply || !reply.ok) return;
  let list = seededReplies.get(bot);
  if (!list) { list = []; seededReplies.set(bot, list); }
  if (reply.action === 'list' || reply.action === 'context' || reply.action === 'lifecycle') {
    list.push(reply);
    if (list.length > 16) list.shift();
  }
  const bridge = activeBridges.get(bot);
  if (bridge) bridge(reply);
}

/**
 * Bridges authenticated Qiandengji maid observations (`qiandengji:maids` / `QD_MAID`)
 * and local verified TLM 1.5.3 Bedrock bundles into live modern-viewer sockets,
 * and forwards private `mc_maids chat` replies into the Web Viewer chat stream.
 */
export function createViewerMaidBridge(bot, { assetsDir = '', onChat, now = Date.now } = {}) {
  let epoch = randomUUID();
  let disposed = false;
  let catalog = null;
  let catalogLoad = null;
  const catalogDir = assetsDir ? path.join(assetsDir, 'tlm-bedrock-catalog') : '';
  const records = new Map(); // maidUuid -> { uuid, name, modelCandidates, sitting, taskId, lifeState, updatedAt }
  const listeners = new Set();
  const assetCache = new Map(); // sha256 -> Buffer
  const seenChats = new Map(); // dedupe key -> timestamp

  const loadCatalog = () => {
    if (!catalogDir || catalog) return catalogLoad ?? Promise.resolve(catalog);
    if (!catalogLoad) {
      catalogLoad = readFile(path.join(catalogDir, 'catalog.json'), 'utf8')
        .then(raw => {
          const parsed = JSON.parse(raw);
          if (parsed?.schemaVersion === 1 && parsed?.format === 'tlm-bedrock-catalog'
              && parsed?.jarSha256 === TLM_JAR_SHA256 && isObj(parsed.models)) {
            catalog = parsed;
            if (!disposed) {
              for (const payload of snapshot()) emit('maidAppearanceState', payload);
            }
          }
          return catalog;
        })
        .catch(() => null);
    }
    return catalogLoad;
  };

  if (catalogDir) void loadCatalog();

  const emit = (name, payload) => {
    for (const fn of listeners) {
      try { fn(name, payload); } catch { listeners.delete(fn); }
    }
  };

  const findEntity = row => {
    let companionMatch = null;
    for (const entity of Object.values(bot.entities ?? {})) {
      if (!entity || entity.isValid === false || typeof entity.uuid !== 'string') continue;
      if (entity.uuid.toLowerCase() === row.uuid) return entity;
      if (!companionMatch && row.name && companionPlayerEntityName(entity) === row.name) {
        companionMatch = entity;
      }
    }
    return companionMatch;
  };

  const buildPayloadForEntity = (row, entity) => {
    if (!row || row.lifeState === 'dead' || !entity || typeof entity.uuid !== 'string') return null;
    const entry = resolveCatalogEntry(catalog, row.modelCandidates);
    const asset = entry ? {
      available: true,
      format: 'tlm-bedrock-original',
      modelId: entry.modelId,
      jarSha256: TLM_JAR_SHA256,
      bundleSha256: entry.bundleSha256,
      bytes: entry.bytes,
    } : {
      available: false,
      reason: catalog ? 'TLM_MODEL_UNAVAILABLE' : 'TLM_CATALOG_UNAVAILABLE',
    };
    return {
      schemaVersion: 1,
      epoch,
      uuid: entity.uuid.toLowerCase(),
      maidId: row.uuid,
      entityId: entity.id,
      name: row.name,
      modelId: entry?.modelId ?? row.modelCandidates[0] ?? null,
      sitting: row.sitting === true,
      taskId: row.taskId ?? null,
      asset,
    };
  };

  const buildPayload = row => {
    if (!row || row.lifeState === 'dead') return null;
    const entity = findEntity(row);
    return entity ? buildPayloadForEntity(row, entity) : null;
  };

  const findRecordForEntity = entity => {
    const uuid = typeof entity?.uuid === 'string' ? entity.uuid.toLowerCase() : '';
    if (uuid && records.has(uuid)) return records.get(uuid);
    const compName = companionPlayerEntityName(entity);
    if (!compName) return null;
    for (const row of records.values()) {
      if (row.name === compName) return row;
    }
    return {
      uuid,
      name: compName,
      modelCandidates: [],
      sitting: false,
      taskId: null,
      lifeState: 'alive',
      updatedAt: now(),
    };
  };

  const emitBound = row => {
    const bound = buildPayload(row);
    if (bound) emit('maidAppearanceState', bound);
  };

  const recordChatDedupe = (sender, body) => {
    const ts = now();
    for (const [k, at] of seenChats) if (ts - at > 3000) seenChats.delete(k);
    const key = `${sender}\0${body}`;
    if (seenChats.has(key)) return false;
    seenChats.set(key, ts);
    return true;
  };

  const handleMaidReply = reply => {
    if (disposed || !reply || !reply.ok || !isObj(reply.data)) return;
    const d = reply.data;
    const rows = reply.action === 'list' && Array.isArray(d.maids) ? d.maids.slice(0, 12)
      : ['context', 'lifecycle'].includes(reply.action) ? [d] : [];
    for (const row of rows) {
      if (!isObj(row) || typeof row.maidId !== 'string' || !UUID.test(row.maidId)) continue;
      const uuid = row.maidId.toLowerCase();
      const prev = records.get(uuid);
      const candidates = extractModelCandidates(row);
      const next = {
        uuid,
        name: cleanText(row.name, 80) || prev?.name || uuid,
        modelCandidates: candidates.length ? candidates : (prev?.modelCandidates ?? []),
        sitting: typeof row.sitting === 'boolean' ? row.sitting : (prev?.sitting ?? false),
        taskId: typeof row.taskId === 'string' ? cleanText(row.taskId, 80) : (prev?.taskId ?? null),
        lifeState: typeof row.lifeState === 'string' ? row.lifeState : (prev?.lifeState ?? 'alive'),
        updatedAt: now(),
      };
      if (records.size < 32 || records.has(uuid)) {
        records.set(uuid, next);
        if (next.lifeState === 'dead') {
          emit('maidAppearanceRemove', { schemaVersion: 1, uuid });
        } else {
          void loadCatalog();
          emitBound(next);
        }
      }
    }
    if (reply.action === 'chat-result' && d.status === 'replied' && typeof d.maidId === 'string' && onChat) {
      const uuid = d.maidId.toLowerCase();
      const obs = isObj(d.observation) ? d.observation : {};
      const spoken = cleanText(obs.reply, 400);
      if (spoken) {
        const sender = records.get(uuid)?.name || cleanText(obs.maidName, 64) || '伙伴';
        if (recordChatDedupe(sender, spoken)) {
          onChat({
            kind: 'chat',
            sender,
            body: spoken,
            text: `[伙伴] ${sender}: ${spoken}`,
            senderKind: 'companion',
          });
        }
      }
    }
  };

  const selfUuid = () => bot.player?.uuid ?? bot._client?.uuid;

  const onPayload = packet => {
    if (disposed || packet?.channel !== MAID_CHANNEL) return;
    const reply = decodeMaidReply(packet, selfUuid());
    if (reply) handleMaidReply(reply);
  };

  const onMessage = (message, position) => {
    if (disposed || position !== 'system') return;
    const raw = typeof message?.toString === 'function' ? message.toString() : '';
    if (raw.startsWith('QD_MAID ') && raw.length <= 24008) {
      const reply = decodeMaidReply({ channel: MAID_CHANNEL, data: Buffer.from(raw.slice(8), 'utf8') }, selfUuid());
      if (reply) handleMaidReply(reply);
      return;
    }
    // Dedupe public [附近·女仆] or <肥鱼> caption against chat-result so Web Viewer never shows double lines.
    const pub = /^\[(?:附近·)?女仆\]\s*([^：:\r\n]{1,64})[：:]\s*([^\r\n]{1,400})$/u.exec(raw.trimStart())
      ?? /^<([^>\r\n]{1,64})>\s+([^\r\n]{1,400})$/u.exec(raw.trimStart());
    if (pub) recordChatDedupe(pub[1].trim(), pub[2].trim());
  };

  const onEntitySpawn = entity => {
    const row = findRecordForEntity(entity);
    if (!row) return;
    void loadCatalog();
    const bound = buildPayloadForEntity(row, entity);
    if (bound) emit('maidAppearanceState', bound);
  };

  const onEntityGone = entity => {
    const uuid = typeof entity?.uuid === 'string' ? entity.uuid.toLowerCase() : '';
    if (!uuid) return;
    if (records.has(uuid) || companionPlayerEntityName(entity)) {
      emit('maidAppearanceRemove', { schemaVersion: 1, uuid });
    }
  };

  const reset = () => {
    epoch = randomUUID();
    emit('maidAppearanceReset', { schemaVersion: 1 });
    for (const payload of snapshot()) emit('maidAppearanceState', payload);
  };

  bot._client?.on('custom_payload', onPayload);
  bot.on('message', onMessage);
  bot.on('entitySpawn', onEntitySpawn);
  bot.on('entityGone', onEntityGone);
  bot.on('respawn', reset);
  activeBridges.set(bot, handleMaidReply);
  for (const seeded of seededReplies.get(bot) ?? []) handleMaidReply(seeded);

  const snapshot = () => {
    const byEntityUuid = new Map();
    for (const row of records.values()) {
      const bound = buildPayload(row);
      if (bound) byEntityUuid.set(bound.uuid, bound);
    }
    for (const entity of Object.values(bot.entities ?? {})) {
      if (!entity || entity.isValid === false || typeof entity.uuid !== 'string') continue;
      const eUuid = entity.uuid.toLowerCase();
      if (byEntityUuid.has(eUuid)) continue;
      const compName = companionPlayerEntityName(entity);
      if (!compName) continue;
      const bound = buildPayloadForEntity(findRecordForEntity(entity), entity);
      if (bound) byEntityUuid.set(eUuid, bound);
    }
    return [...byEntityUuid.values()];
  };

  const isKnownPlayerName = name => {
    const lower = name.toLowerCase();
    for (const key of Object.keys(bot.players ?? {})) {
      if (key.toLowerCase() === lower) return true;
    }
    return false;
  };

  const isKnownCompanionName = name => {
    for (const row of records.values()) {
      if (row.name === name) return true;
    }
    for (const entity of Object.values(bot.entities ?? {})) {
      if (companionPlayerEntityName(entity) === name) return true;
    }
    return false;
  };

  /**
   * Qiandengji-scoped system chat classifier passed into modern-viewer's viewerChatPacket:
   * - suppresses raw QD_* protocol lines
   * - promotes `[附近·女仆] Name: body` to companion chat
   * - promotes `<Name> body` ONLY when Name matches a known observed maid/companion (never real players or <Server>)
   */
  const classifySystemChat = rawText => {
    if (disposed || typeof rawText !== 'string') return null;
    const trimmed = rawText.trimStart();
    if (/^QD_[A-Z0-9_]+(?:\s|$)/.test(trimmed)) return 'suppress';
    const maidMatch = /^\[(?:附近·)?女仆\]\s*([^：:\r\n]{1,64})[：:]\s*([^\r\n]{1,500})$/u.exec(trimmed);
    if (maidMatch) {
      const sender = maidMatch[1].trim();
      const body = maidMatch[2].trim();
      if (sender && body) {
        return { kind: 'chat', sender, body, text: `[伙伴] ${sender}: ${body}`, senderKind: 'companion' };
      }
    }
    const angleMatch = /^<([^>\r\n]{1,64})>\s+([^\r\n]{1,500})$/u.exec(trimmed);
    if (angleMatch) {
      const sender = angleMatch[1].trim();
      const body = angleMatch[2].trim();
      if (sender && body && !isKnownPlayerName(sender) && isKnownCompanionName(sender)) {
        return { kind: 'chat', sender, body, text: `[伙伴] ${sender}: ${body}`, senderKind: 'companion' };
      }
    }
    return null;
  };

  return {
    snapshot,
    classifySystemChat,
    async resolveAsset(hash) {
      if (disposed || !catalogDir || !SHA256.test(hash ?? '')) return null;
      await loadCatalog();
      if (!catalog || !isObj(catalog.models)) return null;
      const allowed = Object.values(catalog.models).some(entry => entry?.available && entry.bundleSha256 === hash);
      if (!allowed) return null;
      if (assetCache.has(hash)) return assetCache.get(hash);
      try {
        const bytes = await readFile(path.join(catalogDir, 'assets', `${hash}.json`));
        assetCache.set(hash, bytes);
        while (assetCache.size > 16) assetCache.delete(assetCache.keys().next().value);
        return bytes;
      } catch {
        return null;
      }
    },
    subscribeSocket(socket) {
      if (disposed) throw Error('viewer_maids_disposed');
      const fn = (name, payload) => { socket.emit(name, payload); };
      listeners.add(fn);
      fn('maidAppearanceReset', { schemaVersion: 1 });
      for (const row of snapshot()) fn('maidAppearanceState', row);
      return () => listeners.delete(fn);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (activeBridges.get(bot) === handleMaidReply) activeBridges.delete(bot);
      bot._client?.off('custom_payload', onPayload);
      bot.off('message', onMessage);
      bot.off('entitySpawn', onEntitySpawn);
      bot.off('entityGone', onEntityGone);
      bot.off('respawn', reset);
      records.clear();
      listeners.clear();
      assetCache.clear();
      seenChats.clear();
    },
  };
}
