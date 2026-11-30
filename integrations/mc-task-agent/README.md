# Minecraft 任务 World

此 World 使用 Cortico v0.2.19 的官方 World API 6。Cortico 继续运行 CortiV 和自己的对话循环。World 接受一条完整目标，把执行交给 `agent-mc-world`，用原任务编号回传终态。

选任意已授权的 Minecraft 实例。比较官方基线时启用 `worlds.minecraft`；试用任务 World 时，把它禁用并启用 `worlds.mc-task-agent`。同一角色只挂载一个身体。此包使用独立的 `agent-mc-world` 客户端配置，沿用该配置中已明确选择的服务端档案和认证方式。

```json
{
  "bot": "cortiv",
  "worlds": {
    "minecraft": { "enabled": false },
    "mc-task-agent": {
      "enabled": true,
      "scopeLabel": "TIG 小鱼服",
      "clientConfig": "private/minecraft-client.json",
      "model": "your-configured-model",
      "modelUrl": "http://127.0.0.1:4000/v1/responses",
      "modelSecret": "MC_MODEL_KEY",
      "reasoningEffort": "none"
    }
  }
}
```

`clientConfig` 的相对路径从部署目录解析。`modelSecret` 是 Cortico 私有环境中已有的变量名，匿名端点可留空。连接模型由 MC 核心使用，宿主可以沿用它原有的模型。初次构建用共享核心的已验证候选归档。当前版本为本地集成试验。

请按部署填写 `scopeLabel`。旧配置可省略并由 SDK 选择的服务器档案派生显示名。任务、回执和游戏聊天带有独立的 `scope`，通过当前档案、连接地址和账号生成。SDK 可提供证据时，附上脱敏的 `realm` 标识和接收端的精确世界键 `world`。跨服的同名玩家和同坐标没有共同身份。旧连接的迟到结果保持原归属，留作核对。

- 提交 `mc_task_agent {"goal":"用营地物资做一把木镐并拿在主手"}`。游戏连接和宿主调用提供任务身份，受理回执含 `scope`、`id`、`run`。
- World 在 `mc-task-agent.result` 中回传原任务结果。需要查询或取消已知任务时，用 `mc_task_control` 携带同一回执里的三个标识和 `action: "status"` 或 `action: "cancel"`。旧连接的回执会被明确拒绝。
- MC 核心核对动作终态并保留原生编号。当前 World 参数接入模型并转发其结果，带确定性目标校验的宿主可在核心 SDK 传入校验器。模型报告使用 `reported`。

环境变化和身体反射沿用核心的投递优先级。昼夜与紧急状况可唤醒主人格，普通增量可以随批次送达。宿主分批渲染时读取当前连接的精简现场。执行中的子动作终态作为短证据搭车，完整目标结束才单独通知。原始游戏事件和回执可用其运行标识与游标追溯。

游戏内沟通使用 `mc_chat {"text":"我在工作台旁。"}` 发公屏，或用 `mc_chat {"text":"我在工作台旁。","to":"PlayerName"}` 发给指定账号。使用 `mc_voice` 查看或发附近语音，使用 `mc_svc` 操作当前连接上的原生 Simple Voice Chat。`audio_handle` 可引用同一 Cortico 实例内已有的 PCM16 WAV。玩家聊天和转写进入 `mc-task-agent.chat`；发送侧的文字及语音回执只归档在 `mc-task-agent.communication`。发送完成表示客户端传输结束，接收端听感需要实测。

对于使用原生 SVC 的服务器，在客户端配置的 `world.simpleVoiceChat` 显式启用 `enabled`，填写匹配版本的 `officialJar`，并按目标服务器设置 `udpPort`。`publicChatArtifactUrl` 指向演出扩展的语音素材服务基址。同一份公屏文字由核心通过 `/api/voice-artifacts` 获取 WAV，再由当前游戏连接的 SVC 播出。需要接收语音转写时配置 `transcriptionEndpoint`。私聊和游戏命令保留各自的文字投递范围。

官方 N.E.K.O. v0.9.1 示例把单条自然语言任务交给独立游戏 Agent，并按 `task_id` 回传结果。这里使用同一职责边界和 Cortico 原生事件接口。[N.E.K.O. 官方示例](https://github.com/Project-N-E-K-O/N.E.K.O/blob/v0.9.1/plugin/plugins/game_agent_minecraft/README.md)
