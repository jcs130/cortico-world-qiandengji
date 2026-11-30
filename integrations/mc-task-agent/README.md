# Minecraft World 服务器适配

此扩展让官方 CortiV 使用 Minecraft 核心的服务器连接与认证，通过 `mc_do` 等原生游戏工具直接行动。官方 Cortico v0.2.19 的 Persona 负责决定接下来做什么，身体执行有序技能并回报结果。当前扩展与内置 Minecraft World 共用一种使用方式，同一角色应只启用其中一个入口。

## 选择 Minecraft 底座

默认使用 Cortico 内置 Minecraft World。启用 `worlds.minecraft.enabled`，关闭 `worlds.mc-task-agent.enabled`。在自有 Cortico fork 中配置 `worlds.minecraft.serverLoginFile` 引用账号绑定文件，用 `connectedServicesProfileFile` 接入现有的增强观战和语音档案。

内置 World 的 `controlMode` 默认 `direct`，`worker` 则由目标执行者调用相同的游戏队列。模式变化在重载后生效，两种模式使用同一个认证档案和相同的观战、SVC 配置。需要 SDK 的游戏执行器时可显式选择本扩展，先停止内置 World。

```json
{
  "bot": "cortiv",
  "worlds": {
    "minecraft": { "enabled": false },
    "mc-task-agent": {
      "enabled": true,
      "scopeLabel": "TIG 小鱼服",
      "clientConfig": "private/minecraft-client.json"
    }
  }
}
```

`clientConfig` 的相对路径从部署目录解析，沿用 Minecraft 核心配置选中的服务器档案和认证。工具仅作用于该档案的连接。按档案、地址和账号生成的公开范围标识附在游戏动作和现场回执上。底层提供证据时附上当前维度。可通过事件的身体运行编号和游标追溯原生记录。

- `mc_do {"steps":[{"skill":"goto","at":[2,64,0]}]}` 立即回报受理。等待 `mc-task-agent.evidence` 的原生动作终态，或主动用 `mc_queue` 读取当前队列。动作结束可以继续接下一组动作。
- `mc_goal`、`mc_map` 和 `mc_blueprint` 记录当前世界里的目标、路标和蓝图。用 `mc_bag`、`mc_check`、`mc_view_map` 查看现状，用 `mc_stop` 中止身体的动作。涉及服主权限的传送由服务器配置管理。
- 昼夜和身体反射按原生优先级投递。现场摘要随该批次送达，读取早于事件的缓存时等待下次有效读数。任务动作为完成或受阻的原生结果，长程目标由主人格按事实判断。

游戏内沟通使用 `mc_chat {"text":"我在工作台旁。"}` 发公屏，用 `mc_chat {"text":"我在工作台旁。","to":"PlayerName"}` 发给对应账号。 `mc_voice` 负责附近语音， `mc_svc` 负责当前连接上的 Simple Voice Chat。 `audio_handle` 可引用同一 Cortico 实例内已有的 PCM16 WAV。玩家聊天和转写进入 `mc-task-agent.chat`，发送侧回执仅归档在 `mc-task-agent.communication`。

原生 SVC 由客户端档案的 `world.simpleVoiceChat` 配置。要给公屏文字配音，可把 `publicChatArtifactUrl` 指向演出扩展的素材服务。发送回执记录的是本地传输，游戏接收端听感仍需实测。
