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
  if (!address) throw new Error('请填写 Java 服务器地址。');
  if (!username) throw new Error('请填写自己的游戏账号。');
  if (auth !== 'offline' && auth !== 'microsoft') throw new Error('请选择离线或微软账号认证。');
  if (preset.id === 'qiandengji' && (auth !== 'offline' || !/^ag_[A-Za-z0-9_]{1,13}$/u.test(username))) {
    throw new Error('千灯纪预设使用已准备好的 ag_ 离线角色，游戏名最多 16 个字符。');
  }
  if (!Number.isInteger(viewerPort) || viewerPort < 0 || viewerPort > 65535) {
    throw new Error('观战端口须为 0 至 65535 的整数。');
  }

  const { host, port } = parseMinecraftServerAddress(address);
  const cfg: MinecraftClientConfig = {
    ...structuredClone(MINECRAFT_CLIENT_DEFAULTS), host, port, username, auth, version, viewerPort, loginConfigFile,
    ...(viewerAssetsDir ? { viewerAssetsDir } : {}),
    // Engine child treats an already selected profile as a pinned connection configuration.
    server: preset.id, activeServer: preset.id, servers: undefined,
    loginConfirmation: preset.id === 'qiandengji' ? 'mc-auth-success' : 'plugin',
  };
  assertMinecraftReady(cfg);
  return { preset: preset.id, cfg, scopeLabel: preset.label };
}
