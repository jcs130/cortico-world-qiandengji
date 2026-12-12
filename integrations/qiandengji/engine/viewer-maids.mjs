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

/**
 * Checks whether the server already delivered a real player skin via player_info
 * for a player-projected entity (so we never overwrite it with a fallback TLM model).
 */
function hasDeliveredPlayerSkin(bot, entity) {
  if (!bot?.players || !entity || entity.type !== 'player') return false;
  const uuid = typeof entity.uuid === 'string' ? entity.uuid.toLowerCase() : '';
  const username = typeof entity.username === 'string' ? entity.username : '';
  const player = (uuid ? Object.values(bot.players).find(p => typeof p?.uuid === 'string' && p.uuid.toLowerCase() === uuid) : null)
    ?? (username ? bot.players[username] : null);
  if (!player) return false;
  if (typeof player.skinData?.url === 'string' && player.skinData.url.length > 0) return true;
  const prop = Array.isArray(player.properties) ? player.properties.slice(0, 64).find(p => p?.name === 'textures') : null;
  if (typeof prop?.value !== 'string' || !prop.value.length || prop.value.length > 16384) return false;
  try {
    const decoded = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8'));
    return typeof decoded?.textures?.SKIN?.url === 'string' && decoded.textures.SKIN.url.length > 0;
  } catch {
    return false;
  }
}

function extractAppearanceInfo(row) {
  const candidates = [];
  const explicitTlmCandidates = [];
  const push = (list, value) => {
    const s = cleanText(value, 128);
    if (s && !list.includes(s)) list.push(s);
  };
  const app = isObj(row.appearance) ? row.appearance : null;
  const appearanceType = app ? cleanText(app.type, 48).toLowerCase() : '';
  const ysmModelId = app
    ? cleanText(app.ysmModelId || (appearanceType === 'ysm' ? app.modelId : ''), 128)
    : '';
  const playerSkinRef = app
    ? cleanText(app.playerSkinTextureUrl || app.playerSkinId, 256)
    : '';
  const usesPlayerOrYsm = appearanceType === 'player_skin_avatar'
    || appearanceType === 'ysm'
    || Boolean(ysmModelId)
    || Boolean(playerSkinRef);
  const projectedEntityUuid = typeof row.projectedEntityUuid === 'string' && UUID.test(row.projectedEntityUuid)
    ? row.projectedEntityUuid.toLowerCase()
    : '';
  const projectionKind = cleanText(row.projectionKind, 32).toLowerCase();

  if (app) {
    push(candidates, app.modelId);
    push(candidates, app.bedrockModelId);
    push(candidates, app.tlmModelId);
    push(candidates, app.fallbackModelId);
    if (!usesPlayerOrYsm) {
      push(explicitTlmCandidates, app.modelId);
      push(explicitTlmCandidates, app.bedrockModelId);
      push(explicitTlmCandidates, app.tlmModelId);
    }
  }
  push(candidates, row.modelId);
  push(candidates, row.tlmModelId);
  if (!usesPlayerOrYsm) {
    push(explicitTlmCandidates, row.modelId);
    push(explicitTlmCandidates, row.tlmModelId);
  }
  const hasAppearanceField = Boolean(app || row.modelId || row.tlmModelId);
  return {
    projectedEntityUuid,
    projectionKind,
    appearanceType,
    ysmModelId,
    playerSkinRef,
    usesPlayerOrYsm,
    hasAppearanceField,
    modelCandidates: candidates,
    explicitTlmCandidates,
  };
}

function resolveCatalogEntry(catalog, candidates, { allowFallback = true } = {}) {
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
  if (!allowFallback) return null;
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
  if (reply.action === 'list' || reply.action === 'context' || reply.action === 'nearby' || reply.action === 'lifecycle') {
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
  const records = new Map(); // maidUuid -> record
  const mountedEntityUuids = new Set(); // entity UUIDs currently mounted with maidAppearanceState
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
              for (const payload of snapshot()) {
                mountedEntityUuids.add(payload.uuid);
                emit('maidAppearanceState', payload);
              }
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

  const unmountEntityUuid = uuid => {
    if (!uuid || !mountedEntityUuids.has(uuid)) return;
    mountedEntityUuids.delete(uuid);
    emit('maidAppearanceRemove', { schemaVersion: 1, uuid });
  };

  const findEntity = row => {
    let companionMatch = null;
    for (const entity of Object.values(bot.entities ?? {})) {
      if (!entity || entity.isValid === false || typeof entity.uuid !== 'string') continue;
      const eUuid = entity.uuid.toLowerCase();
      if (eUuid === row.uuid || (row.projectedEntityUuid && eUuid === row.projectedEntityUuid)) return entity;
      if (!companionMatch && row.name && companionPlayerEntityName(entity) === row.name) {
        companionMatch = entity;
      }
    }
    return companionMatch;
  };

  const buildPayloadForEntity = (row, entity) => {
    if (!row || row.lifeState === 'dead' || !entity || typeof entity.uuid !== 'string') return null;
    const isPlayerProjection = entity.type === 'player';
    if (isPlayerProjection) {
      // Never hide a player-projected companion's real server skin or YSM 3D actor behind a default TLM model.
      if (row.usesPlayerOrYsm || hasDeliveredPlayerSkin(bot, entity)) return null;
      const explicitCandidates = Array.isArray(row.explicitTlmCandidates) ? row.explicitTlmCandidates : [];
      if (!explicitCandidates.length) return null;
      const entry = resolveCatalogEntry(catalog, explicitCandidates, { allowFallback: false });
      if (!entry) return null;
      return {
        schemaVersion: 1,
        epoch,
        uuid: entity.uuid.toLowerCase(),
        maidId: row.uuid,
        entityId: entity.id,
        name: row.name,
        modelId: entry.modelId,
        sitting: row.sitting === true,
        taskId: row.taskId ?? null,
        asset: {
          available: true,
          format: 'tlm-bedrock-original',
          modelId: entry.modelId,
          jarSha256: TLM_JAR_SHA256,
          bundleSha256: entry.bundleSha256,
          bytes: entry.bytes,
        },
      };
    }
    const entry = resolveCatalogEntry(catalog, row.modelCandidates, { allowFallback: true });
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
    if (uuid) {
      for (const row of records.values()) {
        if (row.projectedEntityUuid === uuid) return row;
      }
    }
    const compName = companionPlayerEntityName(entity);
    if (!compName) return null;
    for (const row of records.values()) {
      if (row.name === compName) return row;
    }
    return {
      uuid,
      projectedEntityUuid: uuid,
      projectionKind: entity.type === 'player' ? 'player' : '',
      name: compName,
      usesPlayerOrYsm: false,
      modelCandidates: [],
      explicitTlmCandidates: [],
      sitting: false,
      taskId: null,
      lifeState: 'alive',
      updatedAt: now(),
    };
  };

  const emitBound = row => {
    const entity = findEntity(row);
    if (!entity || typeof entity.uuid !== 'string') return;
    const eUuid = entity.uuid.toLowerCase();
    const bound = buildPayloadForEntity(row, entity);
    if (bound) {
      mountedEntityUuids.add(bound.uuid);
      emit('maidAppearanceState', bound);
    } else {
      unmountEntityUuid(eUuid);
    }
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
    const rows = (reply.action === 'list' || reply.action === 'nearby') && Array.isArray(d.maids) ? d.maids.slice(0, 12)
      : ['context', 'lifecycle'].includes(reply.action) ? [d] : [];
    for (const row of rows) {
      if (!isObj(row) || typeof row.maidId !== 'string' || !UUID.test(row.maidId)) continue;
      const uuid = row.maidId.toLowerCase();
      const prev = records.get(uuid);
      const info = extractAppearanceInfo(row);
      const next = {
        uuid,
        projectedEntityUuid: info.projectedEntityUuid || prev?.projectedEntityUuid || '',
        projectionKind: info.projectionKind || prev?.projectionKind || '',
        appearanceType: info.hasAppearanceField ? info.appearanceType : (prev?.appearanceType ?? ''),
        ysmModelId: info.hasAppearanceField ? info.ysmModelId : (prev?.ysmModelId ?? ''),
        playerSkinRef: info.hasAppearanceField ? info.playerSkinRef : (prev?.playerSkinRef ?? ''),
        usesPlayerOrYsm: info.hasAppearanceField ? info.usesPlayerOrYsm : (prev?.usesPlayerOrYsm ?? false),
        name: cleanText(row.name, 80) || prev?.name || uuid,
        modelCandidates: info.modelCandidates.length ? info.modelCandidates : (prev?.modelCandidates ?? []),
        explicitTlmCandidates: info.hasAppearanceField ? info.explicitTlmCandidates : (prev?.explicitTlmCandidates ?? []),
        sitting: typeof row.sitting === 'boolean' ? row.sitting : (prev?.sitting ?? false),
        taskId: typeof row.taskId === 'string' ? cleanText(row.taskId, 80) : (prev?.taskId ?? null),
        lifeState: typeof row.lifeState === 'string' ? row.lifeState : (prev?.lifeState ?? 'alive'),
        updatedAt: now(),
      };
      if (records.size < 32 || records.has(uuid)) {
        records.set(uuid, next);
        if (next.lifeState === 'dead') {
          mountedEntityUuids.delete(uuid);
          emit('maidAppearanceRemove', { schemaVersion: 1, uuid });
          if (next.projectedEntityUuid && next.projectedEntityUuid !== uuid) {
            mountedEntityUuids.delete(next.projectedEntityUuid);
            emit('maidAppearanceRemove', { schemaVersion: 1, uuid: next.projectedEntityUuid });
          }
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
    if (bound) {
      mountedEntityUuids.add(bound.uuid);
      emit('maidAppearanceState', bound);
    } else if (typeof entity?.uuid === 'string') {
      unmountEntityUuid(entity.uuid.toLowerCase());
    }
  };

  const onEntityGone = entity => {
    const uuid = typeof entity?.uuid === 'string' ? entity.uuid.toLowerCase() : '';
    if (!uuid) return;
    if (mountedEntityUuids.delete(uuid) || records.has(uuid)) {
      emit('maidAppearanceRemove', { schemaVersion: 1, uuid });
    }
  };

  const reset = () => {
    epoch = randomUUID();
    mountedEntityUuids.clear();
    emit('maidAppearanceReset', { schemaVersion: 1 });
    for (const payload of snapshot()) {
      mountedEntityUuids.add(payload.uuid);
      emit('maidAppearanceState', payload);
    }
  };

  const onPlayerSkin = player => {
    const uuid = typeof player?.uuid === 'string' ? player.uuid.toLowerCase() : '';
    if (!uuid || !mountedEntityUuids.has(uuid)) return;
    const entity = Object.values(bot.entities ?? {}).find(
      e => e && e.isValid !== false && typeof e.uuid === 'string' && e.uuid.toLowerCase() === uuid,
    );
    if (entity && hasDeliveredPlayerSkin(bot, entity)) unmountEntityUuid(uuid);
  };

  bot._client?.on('custom_payload', onPayload);
  bot.on('message', onMessage);
  bot.on('entitySpawn', onEntitySpawn);
  bot.on('entityGone', onEntityGone);
  bot.on('playerJoined', onPlayerSkin);
  bot.on('playerUpdated', onPlayerSkin);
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
      for (const row of snapshot()) {
        mountedEntityUuids.add(row.uuid);
        fn('maidAppearanceState', row);
      }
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
      bot.off('playerJoined', onPlayerSkin);
      bot.off('playerUpdated', onPlayerSkin);
      bot.off('respawn', reset);
      records.clear();
      mountedEntityUuids.clear();
      listeners.clear();
      assetCache.clear();
      seenChats.clear();
    },
  };
}
