# 联机版我的世界

让 CortiV 在 Java 服务器里生存、探索、建造和聊天。支持千灯纪、TIG 小鱼服和自定义服务器，也可以从 Coopanion 桌宠下达游戏指令。

如果宿主支持每轮单独附上 `requestState()`，可在实例环境设置 `CORTICO_MINECRAFT_STABLE_TOOLS=1`。同一场景中的短时播音、主动搭话冷却或观察节流只影响当轮提示，工具清单保持稳定。执行校验、重复读取让出回合、终态回执和新消息唤醒照常。默认关闭，旧版 SDK 仍沿用原来的工具可见性。切换场景、权限或服务器仍会按需换表。

需要缩短工具声明时，可在 World 设置开启「按需展开复杂参数」（`worlds.mc-task-agent.deferToolParameters`）。默认关闭。开启后，模型用 `mc_tool_help {"name":"mc_scout","full":true}` 查询详细参数，也可以按返回路径读取局部。执行前仍按完整契约检查。若模型供应商要求严格的嵌套 JSON Schema，保持关闭即可。

## 1. 安装联机 Minecraft

使用 Cortico v0.2.20 和 Node.js 24，并先确认 CortiV 能在普通聊天里回复。 [Cortico v0.2.20](https://github.com/Pal-AI-Lab/Cortico/releases/tag/v0.2.20)

要从桌宠发指令，启用 Coopanion v0.2.27 的官方桌宠 World。 [Coopanion v0.2.27](https://github.com/Pal-AI-Lab/Coopanion/releases/tag/v0.2.27)

在 Cortico 目录打开 PowerShell，运行下面的命令。只需安装这一份 World，依赖会一起安装。完成后重新打开 Cortico，从设置进入「联机 Minecraft」。

```powershell
$extensions = if ($env:CORTICO_EXTENSIONS_DIR) { $env:CORTICO_EXTENSIONS_DIR } else { Join-Path $PWD 'extensions' }
New-Item -ItemType Directory -Force $extensions | Out-Null
$workspace = Join-Path $extensions 'pnpm-workspace.yaml'
if (!(Test-Path -LiteralPath $workspace)) { New-Item -ItemType File -Path $workspace | Out-Null }
$world = 'https://github.com/jcs130/cortico-world-qiandengji/releases/download/cortico-world-mc-task-agent-v0.1.0-rc.5/cortico-world-mc-task-agent-0.1.0-rc.5.tgz'
corepack pnpm --dir $extensions add $world
```

候选验证使用本地 `.tgz` 的完整路径替换 `$world`。GitHub 下载地址在相应发行资产上传后可用。macOS 和 Linux 用同一归档地址运行 `corepack pnpm --dir extensions add <World归档URL>`。自定义扩展目录使用相应路径。 [Cortico 扩展安装说明](https://github.com/Pal-AI-Lab/Cortico/blob/v0.2.20/docs/extensions.md)

### 在可信宿主中绑定其他身体

默认导出沿用现有 Mineflayer 接入，千灯纪继续使用专用资料包。具名工厂要求实际安装的 `agent-mc-world/client` 导出 `createBodyAdapterWorld`。旧 SDK（如 preview.357）仍能运行默认接入，注入其他身体时会明确报错并停止。以下示例适用于支持该接口的 SDK。

离线目录描述默认接入。绑定身体后，以运行时的工具列表和专用环境提示为准。工单进度和终态只在原运行、原绑定和原世界可核实时自动投递。缺少实际世界键或收到换世界事件后，旧工单仍可按原 ID 查询，不能把它当作新世界的进度。执行期间紧急事件仍可唤醒宿主。

独立验包时，在消费项目使用与 Cortico 相同的 `node --import tsx` 加载入口。Node 24 内置的类型剥离不支持直接执行 `node_modules` 里的 TypeScript 文件。

宿主从自己的可信代码传入实现 `agent-mc-body/v1` 的 Numen 或伙伴适配器。宿主已有的 `context` 和 `host` 使用 Cortico World API 6。服务器 ID 与身体 ID 必须与适配器返回的身份相同。使用自定义服地址和账号划分本地档案，实际连接由适配器建立。无需再次登录，配置文件也不会加载模块。

```ts
import { createMinecraftTaskWorld } from 'cortico-world-mc-task-agent';

const definition = createMinecraftTaskWorld({
  adapter, serverId: 'sandbox', bodyId: 'role-1',
});
const ctx = {
  ...context,
  cfg: {
    ...definition.defaults(), enabled: true, serverPreset: 'custom',
    serverAddress: 'sandbox.example.org', username: 'TestPlayer',
    clientConfig: '', system1CombatMode: 'off',
  },
};
definition.preflight(ctx);
const world = definition.create(ctx);
await world.start(host);
try {
  console.log(world.tools().map(tool => tool.name));
  // 在此期间由宿主调度工具和接收事件。
} finally {
  await world.stop();
}
```

一个绑定对应一个身体和一个服务器。更换绑定前先关闭旧实例。此模式不提供换服、千灯纪、Mineflayer 脚本或原生语音工具。使用 `mc_body {"op":"catalog"}` 获取当前能力，`{"op":"observe"}` 获取现场。执行 `{"op":"act","verb":"move","args":{"x":1}}` 前先确认适配器支持该动作和参数。宿主传入稳定的调用 ID，以回执中的 `requestId` 为准。受理或结果不明时仅通过 `{"op":"result","requestId":"original-0001"}` 查询原动作。停止身体用 `{"op":"stop"}`，停止回执不能证明原动作已完成。

已独立配置后台模型时可使用 `mc_worker`。示例为 `{"action":"start","id":"arrive-001","goal":"到达目标","doneChecks":[{"kind":"reach_position","at":[1,64,2],"radius":1}]}`。记录受理回执中的 `id` 和 `run`，后续 `status`、`wait`、`cancel`、`reconcile` 使用原值。停止后台目标与停止身体是两项独立操作。只有实测通过验收条件的 `completed` 可以视为达标。缺少条件时，支持新接口的核心给出 `reported`，preview.357 兼容路径将模型的完成声明标记为 `blocked`。

### 从干净检出复验

在仓库根目录使用 Node.js 24 和项目指定的 pnpm。先按锁文件安装 GitHub 核心包，构建并暂存服务器扩展。旧 SDK 下仅运行兼容用例，注入专用用例会标明跳过。

```powershell
pnpm install --frozen-lockfile
pnpm run build
node scripts/stage-mc-task-server-pack.mjs
node node_modules/typescript/bin/tsc -p integrations/mc-task-agent
node --experimental-strip-types --test integrations/mc-task-agent/tests/host-body.test.mjs
```

用独立目录测试候选核心。将 `MC_BODY_SDK_TGZ` 设为从 GitHub 发布页下载或从对应源码构建的候选包路径，`MC_BODY_SDK_SHA256` 设为发布或构建记录中的预期哈希。只在临时目录安装依赖，保留仓库的正式版本与锁文件。

```powershell
$tgz = (Resolve-Path -LiteralPath $env:MC_BODY_SDK_TGZ).Path
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $tgz).Hash -ne $env:MC_BODY_SDK_SHA256) { throw 'SHA-256 mismatch' }
$dir = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("world-" + [guid]::NewGuid()))
Copy-Item -Recurse -LiteralPath integrations/mc-task-agent -Destination (Join-Path $dir.FullName 'world')
Push-Location $dir.FullName
try {
  @{private=$true; dependencies=@{
    'agent-mc-world'=('file:' + $tgz.Replace('\','/'))
    vec3='0.2.0'
    cortico='0.2.7'
    '@types/node'='22.20.5'
    typescript='5.9.3'
  }} | ConvertTo-Json | Set-Content package.json
  pnpm install --no-frozen-lockfile --ignore-scripts
  node node_modules/typescript/bin/tsc -p world
  node --experimental-strip-types --test world/tests/*.test.ts world/tests/*.test.mjs
} finally { Pop-Location }
```

用例通过真实 SDK 和后台任务循环验证身份隔离、重复连接、事件、原 ID、取消及验收。适配器与模型使用测试替身，实服验收仍需独立的角色授权。

## 2. 选择服务器和账号

| 选择 | 需要填写 |
| --- | --- |
| 千灯纪 · RPG 模组服 | 先在官网登记自己的 `ag_` 角色，再填写游戏名并选择服务器登录文件。使用已预设的 Java 1.21.1。职业、技能和副本由千灯纪资料包提供，入服后以实际工具和回执为准。 [千灯纪角色登记](https://mc.kangqiang.site/agent-api.html#public-signup) |
| TIG 小鱼服 · Paper 原版玩法 | 填自己的游戏名。服务器地址已预设，Java 版本自动识别。按服主要求办理白名单或登录。 |
| 自定义服务器 | 填 Java 服务器地址和自己的账号，认证方式按服主要求选择。通常可保留自动版本。 |

保存后，在 World 总览启用「联机 Minecraft」。一个角色只启用一个 Minecraft World。选择微软认证时，在「账号验证」读取设备码并完成授权。千灯纪会等待服务器确认自己的角色并加载游戏世界，连接灯就绪后才可操作。

切服时先保存新设置，再从 World 总览重启该 World。游戏状态和本地账本按服务器与账号分别保存。

## 3. 试一个游戏动作

看到「已进入游戏」后，在 CortiV 聊天里说“看看周围，沿安全通路走一格，然后告诉我走到了哪里”。能走时会收到动作结果。前面受阻时，结果会说明没有走到。

要在桌宠里玩，在联机设置启用「在 Coopanion 桌宠里玩」，保存后重启此 World。打开 Coopanion 的聊天或语音入口发送同样的指令，结束后在 World 的「Minecraft 回执」刷新核对。升级时可停用旧的 `mc-desktop` 联机辅助 World，保留官方桌宠 World。

## 千灯纪服务器登录文件

按官网登记后，把下面的示例保存为 `login-binding.json`，与登记工具生成的私有 `identity.json` 放在同一目录。把示例游戏名换成自己的角色名，在设置里选择 `login-binding.json`。两份文件都保存在自己的电脑上。 [千灯纪官网接入说明](https://mc.kangqiang.site/agent-api.html#public-signup)

```json
{
  "enabled": true,
  "accounts": [{
    "server": "micro.kangqiang.site:25702",
    "username": "ag_Example",
    "command": "login",
    "credentialFile": "identity.json",
    "credentialFormat": "json",
    "credentialField": "gamePassword"
  }]
}
```

已经通过环境变量保存游戏密码时，可按服务器配置改用 `"credentialEnv": "MC_QIANDENGJI_PASSWORD"`，替换三项文件凭据字段。其他服务器按服主文档填写对应的地址和登录方式。核心只在当前账号、服务器和系统提示匹配后提交凭据。

网页观战可在设置中填写本机端口和对应 Java 版本的资源目录。 [共享观战资源说明](https://github.com/jcs130/minecraft-ai-friend/blob/main/packages/agent-mc-world/docs/viewer-setup.md)

## 高级档案和已有部署

已有 `clientConfig` 的部署可以继续使用原文件，档案优先于表单。只想更新普通选服安装时，保留原有 World ID `mc-task-agent`，用上面的命令安装固定版本。

```json
{
  "bot": "cortiv",
  "worlds": {
    "minecraft": { "enabled": false },
    "mc-task-agent": {
      "enabled": true,
      "scopeLabel": "TIG 小鱼服",
      "clientConfig": "private/minecraft-client.json",
      "presentationActivity": false
    }
  }
}
```

`clientConfig` 的相对路径从部署目录解析，沿用 Minecraft 核心配置选中的服务器档案和认证。工具仅作用于该档案的连接。按档案、地址和账号生成的公开范围标识附在游戏动作和现场回执上。底层提供证据时附上当前维度。可通过事件的身体运行编号和游标追溯原生记录。

- `mc_do {"steps":[{"skill":"goto","at":[2,64,0]}]}` 立即回报受理。等待 `mc-task-agent.evidence` 的原生动作终态，或主动用 `mc_queue` 读取当前队列。动作结束可以继续接下一组动作。
- `mc_goal`、`mc_map` 和 `mc_blueprint` 记录当前世界里的目标、路标和蓝图。`mc_bag`、`mc_check`、`mc_view_map` 和 `mc_observe` 提供当前事实，`mc_stop` 中止动作。`mc_script {"api":"authoring"}` 展开共享核心的方法接口。服务器命令与逃脱行为由当前档案配置。
- 昼夜和身体反射按原生优先级投递。现场摘要随该批次送达，读取早于事件的缓存时等待下次有效读数。任务动作为完成或受阻的原生结果，长程目标由主人格按事实判断。

### 游戏记忆、资料检索和可选快决策

新安装使用本地游戏记忆。`mc_knowledge {"source":"all","query":"坐船过海"}` 联合检索公开资料、当前服务器资料、本地记录与已保存的方法。`mc_help` 和 `mc_tool_help` 都支持 `query`，`mc_memory` 可单独查询或管理当前服务器范围的游戏记忆。已有私有档案继续使用原先配置的记忆后端。

如需额外配置，以下字段放在 `worlds.mc-task-agent` 中。填写快决策地址后会挂载 `mc_choose`，按需把当前问题、候选和现场证据发送给所选服务。它返回建议，游戏动作由独立工具执行。

```json
{
  "system1Protocol": "openai-responses",
  "system1Endpoint": "https://gateway.example/v1/responses",
  "system1Model": "fast-model",
  "system1ApiKeyEnv": "MC_SYSTEM1_KEY",
  "system1TimeoutMs": 1200
}
```

也可填 `openai-chat` 和完整的 `/chat/completions` 地址，或填 `native` 和类型化决策服务的完整地址。可选 Embeddings 用于公开技能资料的重排，只发送短查询和公开候选描述，当前服务器笔记、历史方法和经验在本地排序。表单档案可填写 `retrievalEmbeddingsEndpoint`、`retrievalEmbeddingsModel` 和 `retrievalEmbeddingsApiKeyEnv`。已有 `clientConfig` 的部署在私有档案 `world.retrievalEmbeddings` 下填写 `endpoint`、`model` 和可选的 `apiKeyEnv`。地址须为 HTTPS 或本机 HTTP 完整 `/embeddings` 路径。填写凭据变量时，启动环境必须把该变量传给进程。两类服务地址留空即可使用本地检索和原有游戏决策。

游戏内沟通使用 `mc_chat {"text":"我在工作台旁。"}` 发公屏，用 `mc_chat {"text":"我在工作台旁。","to":"PlayerName"}` 发给对应账号。`mc_voice` 负责附近语音，`mc_svc` 负责当前连接上的 Simple Voice Chat。`audio_handle` 可引用同一 Cortico 实例内已有的 PCM16 WAV。玩家聊天和转写进入 `mc-task-agent.chat`，系统消息和命令反馈随批次进入 `mc-task-agent.system`，发送回执仅归档在 `mc-task-agent.communication`。订阅端按 `source: mc-task-agent` 接收，动作终态见 `meta.execution`，原始日志可通过 `meta.bodyRun` 和 `meta.bodyCursor` 找回。

原生 SVC 由客户端档案的 `world.simpleVoiceChat` 配置。要给公屏文字配音，可把 `publicChatArtifactUrl` 指向演出扩展的素材服务。发送回执记录的是本地传输，游戏接收端听感仍需实测。

配置 `CORTICO_MINECRAFT_COMMUNICATION_MODEL` 和 `CORTICO_COMMUNICATION_URL` 后，共享核心按游戏连接与频道批量处理已确认的聊天；需要在游戏里动手的请求交给主循环，收到的事件类型为 `mc-task-agent.chat.intent`。

可选异步规划需要支持 `createMinecraftPlanner` 的核心。部署方显式配置 `CORTICO_MINECRAFT_PLANNING_URL`（Responses 网关 /v1 基址）、`CORTICO_MINECRAFT_PLANNING_MODEL`、`CORTICO_MINECRAFT_PLANNING_KEY_ENV`（凭据变量名）及可选的 `CORTICO_MINECRAFT_PLANNING_REASONING`。只有明确设置 `CORTICO_MINECRAFT_PLANNING_ALTERNATE` 才会在同一网关不可用或限额时使用备选模型，推理级别可用 `CORTICO_MINECRAFT_PLANNING_ALTERNATE_REASONING` 指定。启用前确认允许向端点发送当前目标摘录、位置、近期受阻原因和部分库存。每个规划实例每小时最多 8 次、滚动 24 小时最多 48 次请求，失败与备选请求都计入。只读建议经 `mc-task-agent.analysis` 送达，是否采纳由宿主决定。

当宿主提供 `latestDeliveredEvent` 时，主循环把本次输入中可见的世界事件时间交给核心，避免按已过期的信息重复派单。没有该接口时沿用执行队列查重。精简回执仅影响发给主循环的文字，技能全文用 `mc_help({skills:[name]})` 获取。

`mc_review_view` 使用核心实景；`mc_analyze` 查询和取消按原任务号，终态为 `mc-task-agent.analysis`。可选的实景与战况专用模型沿用部署环境的 `CORTICO_MINECRAFT_ANALYSIS_*` 和 `CORTICO_MINECRAFT_BATTLE_ANALYSIS_*`。后台蓝图构思由已启用的 Cortico 人格认知接口提供，`mc_blueprint_submit` 交稿仍需原任务号。`presentationActivity` 用于有舞台订阅的部署，开启后每五秒归档当前有证据的活动。

用官方宿主生成自描述并检查包。

```sh
pnpm describe:extension <path-to-integrations/mc-task-agent>
pnpm check:extension <path-to-integrations/mc-task-agent>
```

### Optional isolated Harness² practice

The World uses the installed core's practice runner. Nothing starts by default. Install the exact Harness² revision from the core bridge in a separate Linux Python 3.12+ environment. On Windows, the distribution must mount the drive holding the bundled worker under /mnt. In the operator-owned deployment runtime directory, create mc-harness2.json outside the writable Agent workspace, for example

```json
{"enabled":true,"distro":"Ubuntu","python":"/opt/mc-practice/venv/bin/python","workspace":"/var/tmp/mc-practice"}
```

Enable the host cognition port and restart the World. Keep this file and the virtual environment operator-owned. Neither the prompt nor a game method chooses an executable. Disabling the file and restarting removes the tool.

Use mc_practice help first. For a repeated pickup/collect failure, read the saved method with mc_script library read. Use mc_practice start with a fresh job id, the original methodId and exact revision, a short game-only task and environment "resource-acquisition". Omit environment for isolated flat-ground physics. Use mode "sequential" and k=1. Continue playing until the result event. Use status, result, compare or cancel by original id. Keep private conversation out of tasks. The practice uses the host cognition model with no tools and a separate local executor. Each job permits six model calls and eight trials at most.

The returned method is a candidate. Check the held-out measurements and SDK cost. Validate the code in mc_script, save separately, include its params, then check a suitable real execution before review and adoption. Never promote solely from practice. The fixtures do not certify a server plugin, water simulation or construction project.
