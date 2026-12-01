# Minecraft World 服务器适配

此扩展让官方 CortiV 使用共享 Minecraft 核心的连接、认证和动作工具。门槛为 Cortico v0.2.20 World API 6。主人格直接提交 `mc_do` 等请求，单一 `MinecraftAgentClient` 执行有序技能并回报结果。挂载时关掉内置 `minecraft` World，避免同一账号重复连接或注册重名工具。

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

发布包依赖固定版本的 GitHub Release 核心成品。验证候选时在独立目录用同版本本地 tarball 替换下载源，随后重新按发布 URL 验证。用官方宿主在本目录生成自描述并检查包。

```sh
pnpm describe:extension <path-to-integrations/mc-task-agent>
pnpm check:extension <path-to-integrations/mc-task-agent>
```
