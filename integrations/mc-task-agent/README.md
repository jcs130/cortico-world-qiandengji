# 联机版我的世界

让 CortiV 在 Java 服务器里生存、探索、建造和聊天。支持千灯纪、TIG 小鱼服和自定义服务器，也可以从 Coopanion 桌宠下达游戏指令。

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
