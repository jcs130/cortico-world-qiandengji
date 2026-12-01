import type { WorldDefinition } from 'cortico/world.ts';
import { PUBLIC_SERVER_PRESETS } from './public-presets.ts';

export interface SetupOptions {
  serverPreset: string;
  serverAddress: string;
  username: string;
  auth: string;
  version: string;
  loginConfigFile: string;
  viewerPort: number;
  viewerAssetsDir: string;
}

export const setupDefaults: Readonly<SetupOptions> = {
  serverPreset: 'custom',
  serverAddress: '',
  username: '',
  auth: '',
  version: '',
  loginConfigFile: '',
  viewerPort: 0,
  viewerAssetsDir: '',
};

type World = ReturnType<WorldDefinition<SetupOptions & { enabled: boolean }>['create']>;
type WorldUi = ReturnType<NonNullable<World['webUi']>>;
type ConfigGroup = NonNullable<WorldUi['config']>[number];
type WorldLamp = NonNullable<WorldUi['lamps']>[number];

const WORLD = 'mc-task-agent';
const prefix = 'worlds.' + WORLD;
const serversOption = WORLD + '.presets';
const authOption = WORLD + '.auth';

const serverLabels = {
  qiandengji: { zh: '千灯纪（RPG 模组服）', en: 'Qiandengji (Modded RPG)' },
  tig: { zh: 'TIG 小鱼服（Paper 原版玩法）', en: 'TIG (Vanilla-style Paper)' },
  custom: { zh: '自定义服务器', en: 'Custom Java server' },
};

const chinese = (language?: string) => language?.startsWith('zh') ?? true;
export const setupLabel = (language?: string) => chinese(language) ? '联机 Minecraft' : 'Multiplayer Minecraft';

export function setupConfigOptions(kind: string, language?: string): Array<{ value: string; label: string }> {
  const zh = chinese(language);
  if (kind === serversOption) return PUBLIC_SERVER_PRESETS.map(({ id }) => ({
    value: id,
    label: serverLabels[id][zh ? 'zh' : 'en'],
  }));
  if (kind === authOption) return [
    { value: '', label: zh ? '服务器预设' : 'Server preset default' },
    { value: 'microsoft', label: zh ? '微软正版 Java 账号' : 'Microsoft Java account' },
    { value: 'offline', label: zh ? '离线服允许的游戏名' : 'Offline server username' },
  ];
  return [];
}

/** The stock settings page is available even while this World is stopped. */
export function setupConfigGroup(language?: string): ConfigGroup {
  const zh = chinese(language);
  return {
    id: `world:${WORLD}`,
    owner: `world:${WORLD}`,
    schema: {
      type: 'object',
      title: setupLabel(language),
      description: zh
        ? '选择服务器，填写你自己的账号，再到 World 总览停用内置 Minecraft，启用本 World。修改连接后，在 World 总览重启本 World。'
        : 'Choose a server and enter your own account. In the World overview, disable built-in Minecraft and activate this World. Restart this World after editing its connection.',
      properties: {
        [`${prefix}.serverPreset`]: {
          type: 'string', title: zh ? '服务器' : 'Server', 'x-hot': false,
          enum: PUBLIC_SERVER_PRESETS.map(({ id }) => id), 'x-options': serversOption,
          description: zh ? '千灯纪侧重 RPG 职业和副本。TIG 可用原版 Java 客户端，以生存、建造和探索为主。'
            : 'Qiandengji focuses on RPG classes and dungeons. TIG supports vanilla Java clients for survival, building, and exploration.',
        },
        [`${prefix}.serverAddress`]: {
          type: 'string', title: zh ? '自定义服务器地址' : 'Custom server address', 'x-hot': false,
          description: zh ? '仅在选择自定义服务器时填写。支持域名、域名:端口或 [IPv6]:端口。'
            : 'Used with Custom server. Enter a hostname, hostname:port, or [IPv6]:port.',
        },
        [`${prefix}.username`]: {
          type: 'string', title: zh ? '我的游戏账号' : 'My game account', 'x-hot': false,
          description: zh ? '填你自己的游戏名。千灯纪请先按官网登记 Agent 角色，再填写该角色的游戏名。微软模式使用你自己的账号标识。'
            : 'Enter your own game username. For Qiandengji, register an Agent character on the server website first. Microsoft mode uses your own account identifier.',
        },
        [`${prefix}.auth`]: {
          type: 'string', title: zh ? '账号验证' : 'Account authentication', 'x-hot': false,
          enum: ['', 'microsoft', 'offline'], 'x-options': authOption,
          description: zh ? '优先使用服务器预设。自定义服务器请按服主要求选择微软正版或离线。'
            : 'Use the server preset where available. For custom servers, select the authentication required by the operator.',
        },
        [`${prefix}.version`]: {
          type: 'string', title: zh ? 'Java 协议版本' : 'Java protocol version', 'x-hot': false,
          description: zh ? '通常留空使用预设。自定义服默认自动识别，可明确填写如 1.21.11。'
            : 'Leave blank to use the preset. Custom servers negotiate automatically by default, or enter an exact version such as 1.21.11.',
        },
        [`${prefix}.loginConfigFile`]: {
          type: 'string', title: zh ? '私有登录配置文件（可选）' : 'Private login configuration file (optional)', 'x-hot': false,
          'x-path': { kind: 'file', extensions: ['json'] },
          description: zh ? '需要服务器密码插件时，选与所填账号、地址匹配的私有绑定文件。此项仅填写路径。'
            : 'For server password plugins, select a private binding file for this server and account. This field takes a path.',
        },
        [`${prefix}.viewerPort`]: {
          type: 'integer', title: zh ? '网页观战端口（可选）' : 'Web viewer port (optional)', 'x-hot': false,
          minimum: 0, maximum: 65535,
          description: zh ? '0 表示当前部署不启动网页观战。' : '0 leaves the web viewer off.',
        },
        [`${prefix}.viewerAssetsDir`]: {
          type: 'string', title: zh ? '观战资源目录（可选）' : 'Viewer assets (optional)', 'x-hot': false,
          'x-path': { kind: 'directory' },
          description: zh ? '使用现代观战时，选与实际连接版本匹配的本机资源目录。'
            : 'For the modern viewer, choose local assets matching the connected game version.',
        },
        [`${prefix}.clientConfig`]: {
          type: 'string', title: zh ? '高级模式 · 现有客户端档案' : 'Advanced · existing client profile', 'x-hot': false,
          'x-path': { kind: 'file', extensions: ['json'] },
          description: zh ? '留空使用上方设置。提供现有档案时，该档案控制连接和数据目录。'
            : 'Leave blank to use the settings above. A supplied profile controls the connection and data directory.',
        },
        [`${prefix}.scopeLabel`]: {
          type: 'string', title: zh ? '连接显示名（可选）' : 'Connection label (optional)', 'x-hot': false,
          description: zh ? '留空采用服务器预设名称。' : 'Leave blank to use the preset name.',
        },
      },
    },
  };
}

export interface SetupConnectionStatus {
  configured: boolean;
  ready?: boolean;
  phase?: string;
  serverLabel?: string;
  needsRestart?: boolean;
}

export function setupLamps(status: SetupConnectionStatus, language?: string): WorldLamp[] {
  const zh = chinese(language);
  if (!status.configured) return [{ label: zh ? '游戏连接' : 'Game connection', state: 'offline',
    hint: zh ? '先到设置页选择服务器并填写账号。' : 'Choose a server and enter an account in Settings.' }];
  const label = status.serverLabel || (zh ? '游戏连接' : 'Game connection');
  if (status.needsRestart) return [{ label, state: status.ready ? 'online' : 'offline',
    hint: zh ? '连接设置已更改，请在 World 总览重启以连接新服务器。'
      : 'Connection settings changed. Restart this World from the overview to apply them.' }];
  if (status.ready) return [{ label, state: 'online', hint: zh ? '游戏连接已就绪。' : 'Game connection is ready.' }];
  if (status.phase === 'connecting' || status.phase === 'retrying' || status.phase === 'starting') return [{
    label, state: 'loading', hint: zh ? '正在连接或等待服务端验证。' : 'Connecting or awaiting server authentication.',
  }];
  return [{ label, state: 'offline', hint: zh ? '启用本 World 以连接。更改设置后，可在 World 总览重启。'
    : 'Activate this World to connect. Restart it in the World overview after changing settings.' }];
}

export const setupServerGuidePanel = (language?: string): NonNullable<WorldUi['panels']>[number] => ({
  id: 'servers',
  title: chinese(language) ? '服务器介绍' : 'Server guide',
});

export const setupAuthPanel = (language?: string): NonNullable<WorldUi['panels']>[number] => ({
  id: 'account',
  title: chinese(language) ? '账号验证' : 'Account sign-in',
});

interface DeviceChallenge {
  verificationUri: string;
  userCode: string;
  expiresAt: string;
}

export type SetupAuthState =
  | { phase: 'inactive' | 'offline' | 'connecting' | 'ready' | 'failed' | 'unavailable' }
  | { phase: 'awaiting-user'; challenge: DeviceChallenge };

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

/** Copy only the provider's public operator challenge. This is never part of model facts. */
export async function readSetupAuth(getState?: () => Promise<unknown>): Promise<SetupAuthState> {
  if (!getState) return { phase: 'inactive' };
  let state: Record<string, unknown> | undefined;
  try { state = record(await getState()); }
  catch { return { phase: 'unavailable' }; }
  const connection = record(state?.connection);
  const account = record(record(connection?.accounts)?.agent);
  if (record(state?.configuredAuthentication)?.agent !== 'microsoft' && account?.mode !== 'microsoft')
    return { phase: 'offline' };
  if (account?.phase === 'ready') return { phase: 'ready' };
  if (account?.phase === 'failed') return { phase: 'failed' };
  if (account?.phase !== 'awaiting-user' || account.mode !== 'microsoft') return { phase: 'connecting' };
  const challenge = record(account.challenge);
  const { verificationUri, userCode, expiresAt } = challenge ?? {};
  if (typeof verificationUri !== 'string' || verificationUri.length > 240
    || typeof userCode !== 'string' || !/^[a-z0-9-]{4,24}$/i.test(userCode)
    || typeof expiresAt !== 'string' || expiresAt.length > 32 || !(Date.parse(expiresAt) > Date.now())) return { phase: 'connecting' };
  try {
    const uri = new URL(verificationUri);
    if (uri.protocol !== 'https:' || uri.port || uri.username || uri.password || uri.search || uri.hash
      || !['www.microsoft.com', 'microsoft.com', 'login.microsoftonline.com'].includes(uri.hostname))
      return { phase: 'connecting' };
    return { phase: 'awaiting-user', challenge: { verificationUri: uri.href, userCode, expiresAt } };
  } catch { return { phase: 'connecting' }; }
}
