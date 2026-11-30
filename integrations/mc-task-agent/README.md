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

- 提交 `mc_task_agent {"action":"start","goal":"用营地物资做一把木镐并拿在主手"}`。受理回执含 `id` 和 `run`。
- World 将原任务结果以 `mc-task-agent.result` 事件传回。需要显式查看或取消时使用回执里的 `id`、`run`，配合 `status` 或 `cancel`。
- MC 核心核对动作终态并保留原生编号。当前 World 参数接入模型并转发其结果，带确定性目标校验的宿主可在核心 SDK 传入校验器。模型报告使用 `reported`。

官方 N.E.K.O. v0.9.1 示例把单条自然语言任务交给独立游戏 Agent，并按 `task_id` 回传结果。这里使用同一职责边界和 Cortico 原生事件接口。[N.E.K.O. 官方示例](https://github.com/Project-N-E-K-O/N.E.K.O/blob/v0.9.1/plugin/plugins/game_agent_minecraft/README.md)
