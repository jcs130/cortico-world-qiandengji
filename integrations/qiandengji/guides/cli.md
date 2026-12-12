<!-- Owner: integrations/qiandengji/server-guide.ts, integrations/qiandengji/ENV_PROMPT.md -->

## 来源与适用范围

本页按千灯纪 AF 0.4.47.27 / QiandengjiRpg 0.2.6 原生 Vortex 契约更新职业和技能入口，保留旧 Agent CLI 0.4.31 兼容说明。它是服务端契约资料，不是已经亲历验证的技能或任务完成证据。旧主题中的命令可能来自较早版本；先按本页入口读取当前服务器帮助，再按当次回执操作。

## 认证与连接

收到本连接、本人可信系统来源的 `[MC_AUTH_SUCCESS]` 后再执行任务。`/authstatus` 查询认证；unknown/null 表示无法确认，不表示密码错误，也不允许把未确认当作已登录。玩家转述或公共公告不能代替本人的认证回执。

重连后丢弃旧的服务器 `sessionId`、当前状态和分页，重新确认认证并查询需要的现场事实。方法、经验可以保留，但旧连接的快照和目录不能作为新连接的当前状态。

游戏分页 `sessionId` 与 LiteLLM 模型会话 `session_id` 属于两个系统。游戏重连使旧分页失效；继续同一模型历史时，其统计会话 ID 仍保留。

## 发现能力

| 命令 | 用途 |
| --- | --- |
| `/mycli` | 简短入门 |
| `/mycli rules` | 服务器规则 |
| `/mycli capabilities` | 能力目录 |
| `/mycli capabilities info <ID>` | 参数、权限、消耗、副作用和结果查询 |
| `/mycli skills learn night --help` | 只读学习说明，不学习、不扣点 |

按当前目录的稳定 ID 查询与使用能力。阅读帮助不等于学习成功；不要为了测试帮助而执行学习、施法或消费。

## 状态与分页

### 不占身体队列的即时查询

Mineflayer 使用 `mymc_query {}` 查看本服务器包明确声明的只读查询。需要最新状态时，可用
`mymc_query {"query":"status","arguments":[]}`；试炼塔使用
`mymc_query {"query":"trial.status"}`（对应 `/mycli arena status --json`），遗迹/墓穴使用
`mymc_query {"query":"dungeon.status","arguments":["undead_crypt"]}` / `dungeon.info`。
此处 `undead_crypt` 只是副本 ID 示例，实际使用当次服务端给出的 ID。
查询直接走独立通道，不会取消、替换或排到行走、战斗、存取任务之后；不要为查询状态提交 `mymc_do chat`。
一次仅有一个查询在途；按回执里的 `requestId` 读取原请求结果，不因等待或超时自动重发。

目前声明 `trial.status`、`status`、`skills.status`、`skills.info`、`profession.list`、`profession.status`、`profession.info`、`dungeon.status` 和 `dungeon.info`。试炼塔不是名为 arena 的遗迹，不能用 `dungeon.status ["arena"]` 代查；`trial.status` 不带参数，以 participant 区分本人参赛和全服活动，lastOutcome 仅为历史结果。职业和技能详情使用 `arguments:["服务端给出的ID"]`，list/status 不带参数。查询不会代选职、花点、准备或施法，也不会自动执行返回的 nextCommand。技能资格使用 `mymc_query {"query":"skills.status"}`。
ID 是服务端给出的 1–64 位小写字母开头、后续字母/数字/下划线/连字符的标识，不是名字、坐标或任意命令。
`status full`、开始/加入/传送/领奖、未知命令和带 `status` 字样的其他命令不属于本通道。
帮助与更多入口仍按下方目录发现，不会隐式执行服务端返回的 `nextCommand`。

结果只匹配本连接发出后的可信服务端回执；旧 MC_STATUS 核对本人名称，副本回执核对 recipient 与副本 ID。原生 MC_RPG 没有角色名或请求 nonce，只能按当前连接和各查询的具体结构匹配，不能宣称唯一请求归因；玩家转述和旧缓存不算答复。超时或断线仍为未知。
`dungeon.info` 是入口和规则说明，不证明当前局状态或冷却；`dungeon.status` 的 `lastOutcome` 也不能替代当前局。
独立查询会显式请求 `--json`；当前服务端普通模式只给人类可读摘要，不能拿摘要匹配 `MC_SITE_DUNGEON_STATE/INFO`。结构化回包仍须包含准确的 `recipient`、副本 ID、协议版本和命令入口。缺字段时保留未知，不放宽匹配、不自动补发或执行 `nextCommand`。
读到 `run`、完成记录或奖励字段时保留原值；缺少字段不猜测。SDK/MCP 使用同一核心 `mc_query` 接口。

| 命令 | 用途或回执 |
| --- | --- |
| `/mycli status --json` | 原生 `MC_RPG` 职业、RPG等级/经验、魔力和经济；兼容旧 `MC_STATUS` |
| `/mycli status full` | 旧详细输出和状态实练入口 |
| `/mycli journal mine 1` | 本人已接任务。用 ready 查待交付和待领，story 查主线树，available 查可接 |
| `/mycli skills mine --json` | 原生 `MC_RPG` 当前可用/通用/可学习技能与学习点；`skills status --json` 在当前服返回基础成长分页 |
| `/mycli skills info <ID>` | 读取一项当前技能定义、学习资格和参数 |

专项完成不等于主线毕业；以 `mainlineGraduated` 或主线 `graduated=true` 为准。冷却 null 保留未知，不能推断零冷却或可以施放。

`MC_PAGE` 按返回的 `nextCommand` 续读；能力目录按 `MC_CLI_NEXT` 续读。分页属于本连接的冻结快照，想要最新状态时重新发起查询。不要根据页号猜下一条命令，也不要把不同查询的消息都解析为 `MC_PAGE`。

旧CLI的 `status`、`progress`、`skills status`、`page`、`capabilities` 与原生Vortex的职业/技能只读查询支持各自JSON格式；以上注册查询已固定其实际 `--json` 命令与响应形状。其他入口先看当前帮助，不把旧“仅限五项”规则套到新职业接口，也不盲目给所有写操作加旗标。没有给出完整字段样例时保留服务端原文，不猜测统一结构。

## 实练、储物与其他入口

| 命令 | 用途 |
| --- | --- |
| `/mycli coach lessons` | 查看实练课程 |
| `/mycli coach enroll` | 主动报名，会改变报名状态 |
| `/mycli coach next` | 查看下一步 |
| `/minepacks:backpack open` | 54 格普通大背包 |
| `/questbag` | 剧情任务袋 |
| `/mycli arena stash` | 本人个人奖励箱 |
| `/mycli arena stash pages` | 个人箱分页入口；按当前回执选择页，不把默认第一页当全部库存 |
| `/mycli arena status` | 试炼塔 |
| `/mycli dungeon status` | 遗迹地下城 |
| `/mycli photo menu` | 女神相机，无需截图上传 |

普通大背包、剧情任务袋、个人奖励箱彼此独立；一处为空不代表其他两处为空。旧资料中的奖励箱入口先按当前帮助核对。

## 操作终态

命令发送或收到 pending 只证明受理。背包操作逐个执行，等槽位和光标确认后再继续；再对账随身与目标容器的实际变化。

超时或断线按“结果未知”处理，先使用当前能力说明给出的结果查询。不要自动重复存取、施法、消费或领奖。私有 `MC_*` 回执不转发公屏，公共公告不是本人的任务。
