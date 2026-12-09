import type { WorldDefinition } from 'cortico/world.ts';
import { PUBLIC_SERVER_PRESETS } from './public-presets.ts';

export interface SetupOptions {
  deferToolParameters: boolean;
  desktopInteraction: boolean;
  serverPreset: string;
  serverAddress: string;
  username: string;
  auth: string;
  version: string;
  loginConfigFile: string;
  viewerPort: number;
  viewerAssetsDir: string;
  memoryMode: 'local-vector' | 'local' | 'vector' | 'remote';
  memoryProvider: 'powercontext' | 'mem0-platform' | 'mem0-oss' | 'bailian' | 'http';
  memoryEndpoint: string;
  memoryModel: string;
  memoryScopeId: string;
  memoryApiKeyEnv: string;
  memoryReadPreference: 'balanced' | 'local-first' | 'remote-first';
  system1Protocol: 'native' | 'openai-chat' | 'openai-responses';
  system1Endpoint: string;
  system1Model: string;
  system1ApiKeyEnv: string;
  system1TimeoutMs: number;
  system1CombatMode: 'off' | 'shadow' | 'act';
  retrievalEmbeddingsEndpoint: string;
  retrievalEmbeddingsModel: string;
  retrievalEmbeddingsApiKeyEnv: string;
}

export const setupDefaults: Readonly<SetupOptions> = {
  deferToolParameters: false, desktopInteraction: false,
  serverPreset: 'custom',
  serverAddress: '',
  username: '',
  auth: '',
  version: '',
  loginConfigFile: '',
  viewerPort: 0,
  viewerAssetsDir: '',
  memoryMode: 'local-vector',
  memoryProvider: 'powercontext',
  memoryEndpoint: '',
  memoryModel: '',
  memoryScopeId: '',
  memoryApiKeyEnv: '',
  memoryReadPreference: 'balanced',
  system1Protocol: 'native',
  system1Endpoint: '',
  system1Model: '',
  system1ApiKeyEnv: '',
  system1TimeoutMs: 1200,
  system1CombatMode: 'off',
  retrievalEmbeddingsEndpoint: '',
  retrievalEmbeddingsModel: '',
  retrievalEmbeddingsApiKeyEnv: '',
};

type World = ReturnType<WorldDefinition<SetupOptions & { enabled: boolean }>['create']>;
type WorldUi = ReturnType<NonNullable<World['webUi']>>;
type ConfigGroup = NonNullable<WorldUi['config']>[number];
type WorldLamp = NonNullable<WorldUi['lamps']>[number];

const WORLD = 'mc-task-agent';
const prefix = 'worlds.' + WORLD;
const serversOption = WORLD + '.presets';
const authOption = WORLD + '.auth';
const memoryModeOption = WORLD + '.memoryMode';
const memoryProviderOption = WORLD + '.memoryProvider';
const memoryPreferenceOption = WORLD + '.memoryReadPreference';
const system1CombatModeOption = WORLD + '.system1CombatMode';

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
  if (kind === memoryModeOption) return [
    { value: 'local-vector', label: zh ? '内置本地混合记忆（默认，零依赖）' : 'Built-in local hybrid memory (default, zero deps)' },
    { value: 'local', label: zh ? '内置本地关键词记忆' : 'Built-in local keyword memory' },
    { value: 'vector', label: zh ? '本地笔记本 + 外部 Embeddings 向量' : 'Local notebook + external embeddings' },
    { value: 'remote', label: zh ? '本地笔记本 + 远程记忆服务' : 'Local notebook + remote memory service' },
  ];
  if (kind === memoryProviderOption) return [
    { value: 'powercontext', label: 'PowerContext' },
    { value: 'mem0-platform', label: 'Mem0 Cloud' },
    { value: 'mem0-oss', label: 'Mem0 Open Source' },
    { value: 'bailian', label: zh ? '阿里云百炼记忆' : 'Alibaba Bailian Memory' },
    { value: 'http', label: zh ? '通用 HTTP 桥接' : 'Generic HTTP Bridge' },
  ];
  if (kind === memoryPreferenceOption) return [
    { value: 'balanced', label: zh ? '本地与远程均衡' : 'Balanced (local + remote)' },
    { value: 'local-first', label: zh ? '优先本地命中' : 'Local first' },
    { value: 'remote-first', label: zh ? '优先远程命中' : 'Remote first' },
  ];
  if (kind === system1CombatModeOption) return [
    { value: 'off', label: zh ? '关闭（仅保留 mc_choose 手动调用）' : 'Off (manual mc_choose only)' },
    { value: 'shadow', label: zh ? '影子模式（记录系统一战局建议，不接管身体）' : 'Shadow (log System 1 choices without acting)' },
    { value: 'act', label: zh ? '实战模式（允许系统一快决策自动微调战术）' : 'Act (allow fast System 1 tactical control)' },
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
        ? '先选服务器，再填写自己的游戏账号。保存后，在 World 总览停用其他 Minecraft World，启用「联机 Minecraft」。'
        : 'Choose your server and enter your own game account. Save, then switch from any other Minecraft World to Multiplayer Minecraft in the World overview.',
      properties: {
        [`${prefix}.deferToolParameters`]: {
          type: 'boolean', title: zh ? '按需展开复杂参数' : 'Load nested parameters on demand', 'x-hot': false,
          description: zh ? '通过 mc_tool_help 查完整参数，执行前仍做完整校验。需要完整声明的模型请关闭。'
            : 'Read nested parameters via mc_tool_help. Full validation still runs before dispatch. Disable for strict schemas.',
        },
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
        [`${prefix}.loginConfigFile`]: {
          type: 'string', title: zh ? '服务器登录文件' : 'Server login file', 'x-hot': false,
          'x-path': { kind: 'file', extensions: ['json'] },
          description: zh ? '千灯纪首次入服时选择与当前角色匹配的私有 JSON 绑定文件。其他服只在需要密码插件时填写。'
            : 'For first-time Qiandengji access, select the private JSON login binding for this character. On other servers, fill this in only if a password plugin requires it.',
        },
        [`${prefix}.desktopInteraction`]: {
          type: 'boolean', title: zh ? '在 Coopanion 桌宠里玩' : 'Play from the Coopanion desktop pet', 'x-hot': false,
          description: zh ? '开启后可从桌宠发送游戏指令，并在「Minecraft 回执」核对动作结果。保存后在 World 总览重启。'
            : 'Enable this to give game instructions from the desktop pet and verify results in Minecraft receipts. Save and restart this World from the overview.',
        },
        [`${prefix}.auth`]: {
          type: 'string', title: zh ? '账号验证' : 'Account authentication', 'x-hot': false,
          enum: ['', 'microsoft', 'offline'], 'x-options': authOption,
          description: zh ? '优先使用服务器预设。自定义服务器请按服主要求选择微软正版或离线。'
            : 'Use the server preset where available. For custom servers, select the authentication required by the operator.',
        },
        [`${prefix}.version`]: {
          type: 'string', title: zh ? 'Java 协议版本' : 'Java protocol version', 'x-hot': false,
          description: zh ? '通常留空。千灯纪使用 Java 1.21.1；其他服务器默认自动识别，也可填写服主指定版本。'
            : 'Usually left blank. Qiandengji uses Java 1.21.1. Other servers default to automatic detection, with an optional exact version override.',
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
        [`${prefix}.memoryMode`]: {
          type: 'string', title: zh ? '游戏记忆模式' : 'Game memory mode', 'x-hot': false,
          enum: ['local-vector', 'local', 'vector', 'remote'], 'x-options': memoryModeOption,
          description: zh
            ? '默认 local-vector 使用内置轻量离线词元向量与本地笔记本，零外部依赖即可开箱即用；可选 vector / remote 扩展远程记忆服务。'
            : 'Defaults to local-vector (built-in zero-dependency CPU token-vector hybrid notebook). Optionally switch to vector or remote.',
        },
        [`${prefix}.memoryProvider`]: {
          type: 'string', title: zh ? '远程记忆服务类型（可选）' : 'Remote memory provider (optional)', 'x-hot': false,
          enum: ['powercontext', 'mem0-platform', 'mem0-oss', 'bailian', 'http'], 'x-options': memoryProviderOption,
          description: zh
            ? '仅在记忆模式为 remote 时使用。所有笔记仍以本地持久化为权威基准。'
            : 'Used only when memoryMode is remote. Local storage always remains the authoritative notebook.',
        },
        [`${prefix}.memoryEndpoint`]: {
          type: 'string', title: zh ? '记忆服务地址（可选）' : 'Memory service endpoint (optional)', 'x-hot': false,
          description: zh
            ? '仅在记忆模式为 vector（完整 embeddings URL）或 remote（服务根地址）时填写。'
            : 'Required when memoryMode is vector (embeddings URL) or remote (service base URL).',
        },
        [`${prefix}.memoryModel`]: {
          type: 'string', title: zh ? '向量模型名称（可选）' : 'Embeddings model (optional)', 'x-hot': false,
          description: zh
            ? '仅在记忆模式为 vector 时使用，填写兼容 OpenAI embeddings 的模型名。'
            : 'Used only when memoryMode is vector.',
        },
        [`${prefix}.memoryScopeId`]: {
          type: 'string', title: zh ? 'PowerContext Scope ID（可选）' : 'PowerContext Scope ID (optional)', 'x-hot': false,
          description: zh
            ? '使用 PowerContext 远程记忆时填写已配置且有权访问的 Scope ID。'
            : 'Existing accessible Scope ID required when memoryProvider is powercontext.',
        },
        [`${prefix}.memoryApiKeyEnv`]: {
          type: 'string', title: zh ? '记忆服务密钥环境变量名（可选）' : 'Memory API key env var (optional)', 'x-hot': false,
          description: zh
            ? '仅填写存放远程记忆凭证的环境变量名称，不要直接填密钥值。'
            : 'Name of the process environment variable holding the remote memory credential (never the raw value).',
        },
        [`${prefix}.memoryReadPreference`]: {
          type: 'string', title: zh ? '本地与远程检索侧重（可选）' : 'Memory read preference (optional)', 'x-hot': false,
          enum: ['balanced', 'local-first', 'remote-first'], 'x-options': memoryPreferenceOption,
          description: zh
            ? '仅在连接远程记忆服务时生效，控制本地与远程结果的融合权重。'
            : 'Controls local vs remote fusion weight when a remote memory backend is enabled.',
        },
        [`${prefix}.system1Protocol`]: {
          type: 'string', title: zh ? '系统一接口协议' : 'System 1 protocol', 'x-hot': false,
          enum: ['native', 'openai-chat', 'openai-responses'],
        },
        [`${prefix}.system1Endpoint`]: {
          type: 'string', title: zh ? '系统一接口地址（可选）' : 'System 1 endpoint (optional)', 'x-hot': false,
          description: zh ? '填完整请求地址。留空时无需快模型，保留原有决策和反射。'
            : 'Use the complete request URL. Leave blank to keep existing decisions and reflexes without a fast model.',
        },
        [`${prefix}.system1Model`]: {
          type: 'string', title: zh ? '系统一模型' : 'System 1 model', 'x-hot': false,
        },
        [`${prefix}.system1ApiKeyEnv`]: {
          type: 'string', title: zh ? '系统一密钥环境变量名' : 'System 1 API key env var', 'x-hot': false,
        },
        [`${prefix}.system1TimeoutMs`]: {
          type: 'integer', title: zh ? '系统一请求上限（毫秒）' : 'System 1 request deadline (ms)',
          minimum: 100, maximum: 5000, 'x-hot': false,
        },
        [`${prefix}.system1CombatMode`]: {
          type: 'string', title: zh ? '系统一自动战斗战术模式' : 'System 1 combat autopilot', 'x-hot': false,
          enum: ['off', 'shadow', 'act'], 'x-options': system1CombatModeOption,
          description: zh ? '需先配置系统一端点才生效；shadow 仅在后台记录战局判断，act 允许快模型低延迟微调近战/拉扯选择。'
            : 'Requires a System 1 endpoint. Shadow logs tactical picks only; act lets the fast model dispatch low-latency tactical adjustments.',
        },
        [`${prefix}.retrievalEmbeddingsEndpoint`]: {
          type: 'string', title: zh ? '资料检索 Embeddings 地址（可选）' : 'Reference embeddings endpoint (optional)', 'x-hot': false,
          description: zh ? '留空使用内置本地检索。连接公开预设时可填写完整 /embeddings 地址，高级模式在客户端档案中配置。'
            : 'Blank uses on-device retrieval. Enter a complete /embeddings URL for public setup, or configure the advanced client profile.',
        },
        [`${prefix}.retrievalEmbeddingsModel`]: {
          type: 'string', title: zh ? '资料检索 Embeddings 模型' : 'Reference embeddings model', 'x-hot': false,
        },
        [`${prefix}.retrievalEmbeddingsApiKeyEnv`]: {
          type: 'string', title: zh ? '资料检索密钥环境变量名' : 'Reference embeddings API key env var', 'x-hot': false,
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
  | { phase: 'inactive' | 'offline' | 'connecting' | 'ready' | 'failed' | 'unavailable'
      | 'server-binding-needed' | 'server-binding-invalid' | 'server-login-pending' | 'server-login-rejected' }
  | { phase: 'game-ready'; version?: string }
  | { phase: 'awaiting-user'; challenge: DeviceChallenge };

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

/** Project only game readiness, typed login state and the current operator device challenge. */
export async function readSetupAuth(getState?: () => Promise<unknown>): Promise<SetupAuthState> {
  if (!getState) return { phase: 'inactive' };
  let state: Record<string, unknown> | undefined;
  try { state = record(await getState()); }
  catch { return { phase: 'unavailable' }; }
  const connection = record(state?.connection);
  const transport = record(connection?.connection);
  const server = record(connection?.server);
  if (transport?.ready === true) {
    const version = server?.actualVersion;
    return typeof version === 'string' && /^\d{1,3}(?:\.\d{1,3}){1,2}$/u.test(version)
      ? { phase: 'game-ready', version } : { phase: 'game-ready' };
  }
  const login = record(transport?.serverLogin);
  if (login?.stage === 'blocked' || login?.stage === 'required') {
    if (login.reason === 'account-not-matched' || login.reason === 'invalid-configuration'
      || login.reason === 'credential-unavailable' || login.reason === 'credential-read-timeout') {
      return { phase: 'server-binding-invalid' };
    }
    return { phase: 'server-login-rejected' };
  }
  if (login?.stage === 'armed' || login?.stage === 'submitted' || login?.stage === 'retrying' || login?.stage === 'confirmed') {
    return { phase: 'server-login-pending' };
  }
  const qiandengjiAddress = PUBLIC_SERVER_PRESETS.find(({ id }) => id === 'qiandengji')?.address;
  if (login?.stage === 'disabled' && typeof server?.host === 'string' && typeof server.port === 'number'
    && `${server.host.toLowerCase()}:${server.port}` === qiandengjiAddress) {
    return { phase: 'server-binding-needed' };
  }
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
