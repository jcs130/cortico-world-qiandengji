import { assertMinecraftReady, MINECRAFT_CLIENT_DEFAULTS, parseMinecraftServerAddress, type MinecraftClientConfig } from 'agent-mc-world/client';
import { PUBLIC_SERVER_PRESETS, type PublicServerPresetId } from './public-presets.ts';

export { PUBLIC_SERVER_PRESETS, type PublicServerPreset, type PublicServerPresetId } from './public-presets.ts';

export interface PublicConnectionInput {
  serverPreset?: string;
  serverAddress?: string;
  username?: string;
  auth?: string;
  version?: string;
  loginConfigFile?: string;
  viewerPort?: number;
  viewerAssetsDir?: string;
  memoryMode?: string;
  memoryProvider?: string;
  memoryEndpoint?: string;
  memoryModel?: string;
  memoryScopeId?: string;
  memoryApiKeyEnv?: string;
  memoryReadPreference?: string;
  retrievalEmbeddingsEndpoint?: string;
  retrievalEmbeddingsModel?: string;
  retrievalEmbeddingsApiKeyEnv?: string;
}

export interface PublicConnection {
  preset: PublicServerPresetId;
  cfg: MinecraftClientConfig;
  scopeLabel: string;
}

function setting(value: string | undefined, label: string): string {
  if (value === undefined) return '';
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error(`${label}须为单行文本。`);
  }
  return value.trim();
}

/** Resolve the public form to an SDK client config, without opening a connection or reading credentials. */
export function resolvePublicConnection(input: PublicConnectionInput): PublicConnection {
  const selected = setting(input.serverPreset, '服务器选择') || 'custom';
  const preset = PUBLIC_SERVER_PRESETS.find(entry => entry.id === selected);
  if (!preset) throw new Error('请选择千灯纪、小鱼服或自定义服务器。');
  const address = preset.address ?? setting(input.serverAddress, '服务器地址');
  const username = setting(input.username, '账号');
  const auth = setting(input.auth, '认证方式') || preset.auth;
  const version = setting(input.version, '游戏版本') || preset.version;
  const viewerPort = input.viewerPort ?? 0;
  const loginConfigFile = setting(input.loginConfigFile, '自动登录文件');
  const viewerAssetsDir = setting(input.viewerAssetsDir, '观战资源目录');
  const memoryMode = setting(input.memoryMode, '游戏记忆模式') || 'local-vector';
  const memoryProvider = setting(input.memoryProvider, '远程记忆服务类型') || 'powercontext';
  const memoryEndpoint = setting(input.memoryEndpoint, '记忆服务地址');
  const memoryModel = setting(input.memoryModel, '向量模型名称');
  const memoryScopeId = setting(input.memoryScopeId, 'PowerContext Scope ID');
  const memoryApiKeyEnv = setting(input.memoryApiKeyEnv, '记忆服务密钥环境变量名');
  const memoryReadPreference = setting(input.memoryReadPreference, '本地与远程检索侧重') || 'balanced';
  const retrievalEndpoint = setting(input.retrievalEmbeddingsEndpoint, '资料检索 Embeddings 地址');
  const retrievalModel = setting(input.retrievalEmbeddingsModel, '资料检索 Embeddings 模型');
  const retrievalKeyEnv = setting(input.retrievalEmbeddingsApiKeyEnv, '资料检索密钥环境变量名');
  if (retrievalEndpoint && !retrievalModel) throw new Error('启用资料检索 Embeddings 时，请填写模型名。');
  if (retrievalEndpoint && retrievalKeyEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(retrievalKeyEnv))
    throw new Error('请填写资料检索密钥的环境变量名。');
  if (!address) throw new Error('请填写 Java 服务器地址。');
  if (!username) throw new Error('请填写自己的游戏账号。');
  if (auth !== 'offline' && auth !== 'microsoft') throw new Error('请选择离线或微软账号认证。');
  if (preset.id === 'qiandengji' && (auth !== 'offline' || !/^ag_[A-Za-z0-9_]{1,13}$/u.test(username))) {
    throw new Error('千灯纪预设使用已准备好的 ag_ 离线角色，游戏名最多 16 个字符。');
  }
  if (!Number.isInteger(viewerPort) || viewerPort < 0 || viewerPort > 65535) {
    throw new Error('观战端口须为 0 至 65535 的整数。');
  }
  if (memoryMode !== 'local' && memoryMode !== 'local-vector' && memoryMode !== 'vector' && memoryMode !== 'remote') {
    throw new Error('游戏记忆模式须为 local-vector、local、vector 或 remote。');
  }
  if (memoryProvider !== 'powercontext' && memoryProvider !== 'mem0-platform' && memoryProvider !== 'mem0-oss'
    && memoryProvider !== 'bailian' && memoryProvider !== 'http') {
    throw new Error('远程记忆服务类型不受支持。');
  }
  if (memoryReadPreference !== 'balanced' && memoryReadPreference !== 'local-first' && memoryReadPreference !== 'remote-first') {
    throw new Error('本地与远程检索侧重须为 balanced、local-first 或 remote-first。');
  }
  if ((memoryMode === 'vector' || memoryMode === 'remote') && !memoryEndpoint) {
    throw new Error('启用 vector 或 remote 游戏记忆模式时，请填写记忆服务地址。');
  }
  if (memoryMode === 'remote' && memoryProvider === 'powercontext' && !memoryScopeId) {
    throw new Error('使用 PowerContext 远程记忆服务时，请填写 PowerContext Scope ID。');
  }

  const { host, port } = parseMinecraftServerAddress(address);
  const cfg: MinecraftClientConfig = {
    ...structuredClone(MINECRAFT_CLIENT_DEFAULTS), host, port, username, auth, version, viewerPort, loginConfigFile,
    ...(viewerAssetsDir ? { viewerAssetsDir } : {}),
    ...(retrievalEndpoint ? { retrievalEmbeddings: {
      endpoint: retrievalEndpoint, model: retrievalModel,
      ...(retrievalKeyEnv ? { apiKeyEnv: retrievalKeyEnv } : {}),
    } } : {}),
    memory: {
      ...MINECRAFT_CLIENT_DEFAULTS.memory,
      mode: memoryMode,
      provider: memoryProvider,
      endpoint: memoryEndpoint,
      model: memoryModel,
      scopeId: memoryScopeId,
      apiKeyEnv: memoryApiKeyEnv,
      readPreference: memoryReadPreference,
    },
    // Engine child treats an already selected profile as a pinned connection configuration.
    server: preset.id, activeServer: preset.id, servers: undefined,
    loginConfirmation: preset.id === 'qiandengji' ? 'mc-auth-success' : 'plugin',
  };
  assertMinecraftReady(cfg);
  return { preset: preset.id, cfg, scopeLabel: preset.label };
}
