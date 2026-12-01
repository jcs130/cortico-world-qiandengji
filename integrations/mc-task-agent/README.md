# 联机版我的世界

让 CortiV 在你选择的 Java 服务器里生存、探索、建造和聊天。使用 [Cortico v0.2.20](https://github.com/Pal-AI-Lab/Cortico/releases/tag/v0.2.20) 的 World API 6 和共享 Minecraft 核心。

## 安装

在 Cortico 目录打开 PowerShell，运行下面的命令。使用另一个扩展目录的部署会读取 `CORTICO_EXTENSIONS_DIR`。重新打开 Cortico 后，从设置打开「联机 Minecraft」。

```powershell
$extensions = if ($env:CORTICO_EXTENSIONS_DIR) { $env:CORTICO_EXTENSIONS_DIR } else { Join-Path $PWD 'extensions' }
New-Item -ItemType Directory -Force $extensions | Out-Null
$workspace = Join-Path $extensions 'pnpm-workspace.yaml'
if (!(Test-Path -LiteralPath $workspace)) { New-Item -ItemType File -Path $workspace | Out-Null }
$core = 'https://github.com/jcs130/minecraft-ai-friend/releases/download/agent-mc-world-v0.5.7-rc.160-preview.203/agent-mc-world-0.5.7-rc.160-preview.203.tgz'
$world = 'https://github.com/jcs130/cortico-world-qiandengji/releases/download/cortico-world-mc-task-agent-v0.1.0-rc.4/cortico-world-mc-task-agent-0.1.0-rc.4.tgz'
corepack pnpm --dir $extensions add $core $world
```

macOS 和 Linux 可在相同入口运行 `mkdir -p extensions && touch extensions/pnpm-workspace.yaml`，然后运行 `corepack pnpm --dir extensions add <核心归档URL> <World归档URL>`，使用上面两个完整 URL。本版从 GitHub 安装，扩展市场的安装入口使用 npm 名称。[Cortico 官方扩展安装说明](https://github.com/Pal-AI-Lab/Cortico/blob/v0.2.20/docs/extensions.md)

## 选服与入服

在 World 的「服务器介绍」可以先比较两类内置服务器，再决定使用哪一种。

| 选择 | 需要填写 |
| --- | --- |
| 千灯纪 · RPG 模组服 | 有职业、技能和副本。专用功能依赖服务器兼容接口，可另装千灯纪完整版。内置 Java 网关，自动识别版本。先按官网接入指南准备自己的 `ag_` 角色，再填写游戏名。需要密码插件时，选择对应的私有登录配置。 [千灯纪接入指南](https://mc.kangqiang.site/agent-api.html) |
| TIG 小鱼服 · Paper 原版玩法 | 可用原版 Java 客户端，以生存、探索和建造为主。额外玩法按该服插件和规则提供。内置地址，自动识别 Java 版本。填写自己的游戏名，按服务器规则办理白名单或登录。 |
| 自定义服务器 | 填写域名、`域名:端口` 或 `[IPv6]:端口`。默认自动识别版本，认证方式按服主要求选择。 |

在 World 总览停用内置 Minecraft 或原联机版 World，再启用「联机 Minecraft」。选择微软认证时，到本 World 的「账号验证」面板读取设备码并完成微软授权。游戏连接灯变为就绪后，可以对 CortiV 说“看看周围，找一个安全的地方停下来”。切服时先保存新设置，再从 World 总览重启该 World。游戏状态和本地账本按服务器与账号分别保存。

两个预设提供服务器地址和登录方式。千灯纪 RPG 与专用菜单请使用单独的 [千灯纪完整版](https://github.com/jcs130/cortico-world-qiandengji/tree/main/integrations/qiandengji)，同一个身体只启用一个 World。连接范围为共享核心支持的 Minecraft Java 协议，服务器白名单、账号资格和模组兼容性以各服为准。

### 需要服务器登录密码时

选择自己的私有登录文件。下面是千灯纪示例，游戏名要与设置一致。由运行 Cortico 的环境提供变量的值，文件只存变量名。

```json
{
  "enabled": true,
  "accounts": [{
    "server": "micro.kangqiang.site:25702",
    "username": "ag_Example",
    "command": "login",
    "credentialEnv": "MC_QIANDENGJI_PASSWORD"
  }]
}
```

其他服务器按服主文档填写地址和实际登录提示。核心只在当前账号、服务器和系统提示匹配后提交凭据。网页观战可在设置中填写本机端口和对应 Java 版本的资源目录。[共享观战资源说明](https://github.com/jcs130/minecraft-ai-friend/blob/main/packages/agent-mc-world/docs/viewer-setup.md)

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

游戏内沟通使用 `mc_chat {"text":"我在工作台旁。"}` 发公屏，用 `mc_chat {"text":"我在工作台旁。","to":"PlayerName"}` 发给对应账号。`mc_voice` 负责附近语音，`mc_svc` 负责当前连接上的 Simple Voice Chat。`audio_handle` 可引用同一 Cortico 实例内已有的 PCM16 WAV。玩家聊天和转写进入 `mc-task-agent.chat`，系统消息和命令反馈随批次进入 `mc-task-agent.system`，发送回执仅归档在 `mc-task-agent.communication`。订阅端按 `source: mc-task-agent` 接收，动作终态见 `meta.execution`，原始日志可通过 `meta.bodyRun` 和 `meta.bodyCursor` 找回。

原生 SVC 由客户端档案的 `world.simpleVoiceChat` 配置。要给公屏文字配音，可把 `publicChatArtifactUrl` 指向演出扩展的素材服务。发送回执记录的是本地传输，游戏接收端听感仍需实测。

配置 `CORTICO_MINECRAFT_COMMUNICATION_MODEL` 和 `CORTICO_COMMUNICATION_URL` 后，共享核心按游戏连接与频道批量处理已确认的聊天；需要在游戏里动手的请求交给主循环，收到的事件类型为 `mc-task-agent.chat.intent`。

`mc_review_view` 使用核心实景；`mc_analyze` 查询和取消按原任务号，终态为 `mc-task-agent.analysis`。可选的实景与战况专用模型沿用部署环境的 `CORTICO_MINECRAFT_ANALYSIS_*` 和 `CORTICO_MINECRAFT_BATTLE_ANALYSIS_*`。后台蓝图构思由已启用的 Cortico 人格认知接口提供，`mc_blueprint_submit` 交稿仍需原任务号。`presentationActivity` 用于有舞台订阅的部署，开启后每五秒归档当前有证据的活动。

发布包声明精确的核心 peer 版本。两份成品都是扩展目录的直接依赖。用官方宿主生成自描述并检查包。

```sh
pnpm describe:extension <path-to-integrations/mc-task-agent>
pnpm check:extension <path-to-integrations/mc-task-agent>
```
