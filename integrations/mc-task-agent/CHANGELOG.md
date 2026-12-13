## 0.1.0-rc.154
- Attribute multi-step work to the same speaker across in-game chat, voice and plan receipts.

- Compare shelter exam requirements with actual blueprint geometry before building in the optional guild server pack.
- Offer a separate furnished cabin and keep construction credit and submission tied to server evidence.

## 0.1.0-rc.153

- Verify completed nearby blueprint goals from current site cells, with ordinary sight rules for all probes.
- Pin Viewer SDK preview.357 and keep cross-world, damage and missing-cell checks.

## 0.1.0-rc.152

- Verify new shelters against their actual footprint and repair unambiguous construction links on restored exploration goals.
- Pin Viewer SDK preview.356 for confirmed cursor slots, guarded mic requests, water navigation continuity and tall tree checks.

## 0.1.0-rc.151

- Prioritize confirmed progress over intent when reporting a personal goal.
- Pin Viewer SDK preview.355 for safe workstation placement in shallow recesses and open milestones when a material shortage is still unresolved.

## 0.1.0-rc.150

- Keep activity updates in first person. Check chat, fast drafts and game voice before delivery, preserving real player contributions.
- Expose a bounded recovery cue for a stationary, unowned inventory cursor without enabling idle animations. Respect active work, worker ownership, manual stops and world changes.
- Pin Viewer SDK preview.354 for server-confirmed cursor returns, complete note diagnostics and sparse blueprint terrain protection.

## 0.1.0-rc.149

- Bundle agent-mc-world 0.5.7-rc.160-preview.353 with the verified Viewer, correct resource practice types and the opt-in Harness² recovery loop. Keep offline practice, live verification and host adoption distinct.
- Include reconnect backoff, command pacing, scoped construction and social evidence, and voice and observation fixes since rc.97.

## 0.1.0-rc.97

- 固定共享核心 `0.5.7-rc.160-preview.310` 与兼容 Viewer，使用同一发布包构建、测试与安装。
- 游戏空闲时按需读取 `mc_options {"intent":"inspire"}`。现场保留有上限的探索信息。
- 缩短已观察到的持续空闲唤醒，已受理动作和已验证效果会重置计时。

## 0.1.0-rc.87

- 固定共享核心 `0.5.7-rc.160-preview.300` 并升级 1.21.11 上帝视角近景环绕渲染：
  - 将上帝视角默认构图全面改为**建筑近景环绕**（默认俯角 `42°/46° → 24°`、默认 FOV `46° → 52°`、按精确投影包围盒反推近景距离取代过远包围球、未匹配蓝图默认框宽 `20 → 12` 格、防遮挡不再暴涨拉高至高空）。
  - 新增**远景杂物柔化**（`focusFade`，默认开启）：建筑本体及周边 3.5–4 格院落保持 100% 锐利，远景丛林树冠与区块断崖平滑融入当前天色，大幅提升 VLM 对立面/门窗/屋顶/地基细节的可读性；四向合成默认分辨率升至 `1280×720`（VLM PNG 上限同步提升至 3 MiB），并淡化外框线宽避免遮挡建筑细节。
  - `/godview/` 实时网页展台同步默认近景 360° 环绕与「虚化远景杂物」开关。

## 0.1.0-rc.86

- 固定共享核心 `0.5.7-rc.160-preview.299`：彻底隔离建造模式垫脚、寻路与整平，避免三者相互打架：
  - 建筑模式（`build` / 蓝图施工 / 屋顶斜角临时桥）寻路全程强制 `canDig=false`，垫脚白名单严格收窄为专用可清理方块（寻路仅用 `dirt`/`coarse_dirt`/`rooted_dirt`/`mud`，斜角屋顶临时参照桥额外支持 `scaffolding` 竹脚手架，绝不拿 `cobblestone`/木板等建材当垫脚）。
  - 场地整平 `level`（`gradeSiteArea`）全流程锁定 `walkOnlyPath`（禁挖禁垫脚），且每格填平后立即晋升出临时垫脚台账并清掉持久化垫脚记录，杜绝刚填平的地面被寻路挖坑或被 `cleanup` 拆回。
  - 全链路保护已绑定蓝图及其正下方 `y=minY-1` 地基格：寻路 `safeToBreak`、每步自动回收 `reclaimTemporaryScaffold` 与持久化回收 `reclaimActiveTemporaryScaffolds`、跨蓝图冲突清场 `clearBlueprintConflicts` 以及普通 `excavate`（非 `built:"remove"`）均不再误拆已绑定蓝图及地基。
  - 新增 `mc_blueprint { design }` 单份蓝图体积上限校验（`<= 2800` 格），拦截 `20×20×20=8000` 这类必然超时耗尽输出的超大请求，直接引导拆分为相邻模块（主堡 + 角塔 + 庭院/城墙）。
- 更新 `ENV_PROMPT.md` 与 `describe.json`：同步建造模式专用垫脚（自带泥土/竹脚手架）、蓝图与地基自动保护及大型城堡模块化分块设计规范。

## 0.1.0-rc.85

- 更新 `ENV_PROMPT.md` 与 `describe.json`：增加夜间与床位自主行动规范，禁止天黑时在堡里原地干等天亮（有床时主动取/合床安放并睡觉设重生点；无床或同服玩家未睡时插火把继续施工、整理箱子、合成/冶炼或室内布置）。

## 0.1.0-rc.84

- 固定共享核心 `0.5.7-rc.160-preview.298`：彻底修复楼梯/门/熔炉等定向方块放置朝向屡屡出错的根因——Mineflayer `bot.look(..., true)` 仅更新本地内存而不立即发包，导致 `block_place` 抢在下一 50ms 物理帧之前送达服务端并按旧朝向落块；现已在 `placeOnce` 发出 `block_place` 前同步刷新精确 Notchian 朝向 `look` 包，并修复 `skillBuild` 将同材质但错朝向方块误判为“本来就是目标块”且在清障前误测被占格遮挡参照面可见性的问题。

## 0.1.0-rc.83

- 固定共享核心 `0.5.7-rc.160-preview.297`：修复 `retrofit` 蓝图首次施工仅保存初始探测时误报 `phase:"completed" / outcome:"ok"` 导致可米误以为 1 秒瞬间建完房子的 bug（改为 `partial` 并在首行醒目标注「⚠尚未开工，0 格已放，绝对不是施工完成」与下一步 `confirm:true` 指令）；同时在强模型构思提示中明确林地/空地新建房屋用 `site_mode:"new"`。

## 0.1.0-rc.82

- 固定共享核心 `0.5.7-rc.160-preview.296`：加固 `level` 整平保护与执行收敛——全面保护所有已完工/在建绑定蓝图及 `works` 登记自建结构、不再误削圆石/深板岩圆石建筑与平台，并增加 6 次连败熔断、45s 时限、动态就近选块与可采集工具预检，彻底消除在平台上无意义来回乱走。

## 0.1.0-rc.81

- 固定共享核心 `0.5.7-rc.160-preview.295`：修复 System-1 快速回复吞掉玩家原话导致主脑反复追问「你在线不？」的问题（回执同步带回玩家发言内容）；收紧无人点名时的公屏主动发言冷却（60s/90s）、加入 5 分钟重复追问在线去重与 0.68 近似去重、去掉诱发连环重试的短倒计时；启动与等待语音权时自动清理同账号重启遗留的 `speech-floor` 僵尸租约（15s 阈值），根治重进/重启后卡音沉默 3–4 分钟。
- 更新 `ENV_PROMPT.md` 与 `describe.json`：明确禁止无人发言时公屏刷进度与反复追问「你在线不？」，并在冷却/重连时直接继续行动或 `end_turn`。

## 0.1.0-rc.80

- 固定共享核心 `0.5.7-rc.160-preview.294`：新增原生场地整平技能 `level`（支持按蓝图地基+外圈或框选地坪一键削凸填坑，且支持 `mc_scout` 试算）；升级 `auditBuiltStructureSite` 检测 1 格浅坑洼与外圈 2 格凸起，在蓝图开工前自动补实地基悬空、完工后自动整平外圈并在首行高亮未整平告警；在 `skillCollect` 中优先避开自有蓝图 4 格院子地坪，防止自家门口越采越坑。
- 更新 `ENV_PROMPT.md` 与 `describe.json`：同步 `mc_do`/`mc_scout` 的 `level` 技能定义与施工前/完工后整平地坪、不乱丢填坑土石、不在门口挖坑采石规范。

## 0.1.0-rc.79

- 更新 `ENV_PROMPT.md` 与 `describe.json`：统一主意识第一人称表达，明确 `mc_do` 与 `mc_worker` 均为本人自主行动，避免说出“派了个后台 / 后台翻车 / 接了个新活儿 / 接了个任务”等割裂感派单腔。

## 0.1.0-rc.78

- 固定共享核心 `0.5.7-rc.160-preview.293`：修复全服仅单名其他玩家在公屏对话时被误判为旁听/延迟投递导致不在游戏内回复的问题，并在玩家来信附带明确渠道提醒；增强后台 `mc_worker` JSON 解析与格式纠偏重试；为 `mc_goal` 增加防“拆 0 块假结案”校验及在建未完工蓝图提醒。
- 更新 `ENV_PROMPT.md` 与 `describe.json`：明确隔离游戏内回复（`mc_chat`/`mc_voice`）与直播间口播（`avatar_voice`），严禁用 `avatar_voice` 替代游戏内回复。

## 0.1.0-rc.77

- 固定共享核心 `0.5.7-rc.160-preview.292`：大面积非紧急拆木质建筑自动合成可用斧头提速；升级 `mc_blueprint { design }` 附带现场实测地形/既有方块/自有基地/随身+箱内库存档案交由强模型精确算图，并在施工完工判定强制逐格完全匹配（0 少、0 错、0 多，多一格少一格都不算完工）；施工/战斗/反射进行中时不再报告“我站着没动”而改为“我正原地作业”。
- 打通后台 `mc_worker` 与现场快照/语音解说反馈闭环：将 `worker` 与 `ownBase` 纳入场景快照（`SCENE_PARTS`），Worker 运行中注入 `[后台任务执行中]` 并将静止读数修正为“我正后台作业”，在 `accepted` 与第 1 步/每 2 步推送外部进展观察，并在 `pollActivity` 中保持 `performanceActivity.mode='busy'` 且屏蔽误报的空闲唤醒。
- 更新 `ENV_PROMPT.md` 与 `describe.json`：补充非紧急拆木先备斧头与强模型现场精确算图/逐格 100% 匹配验收指引。

## 0.1.0-rc.76

- 固定共享核心 `0.5.7-rc.160-preview.291`：严防隔墙/隔地板放置与隔玻璃挖掘、修复箱子/工作台拆除与自有基地识别、修复记忆域与热聊召回对齐、修复 Windows 下游戏内 SVC 与 Web 观战语音卡顿、完善游戏内 SVC 唱歌 (`OPUS_APPLICATION_AUDIO` / 终态回执 / 免双声道)。
- 更新 `ENV_PROMPT.md` 与 `describe.json`：补充自家基地翻建清理顺序指导（先迁仓拆空箱与工作台、清旧坑与悬空平台、再平地重建）及直播间点歌与游戏内 SVC 唱歌解耦规范。

## 0.1.0-rc.35

- 固定共享核心 `0.5.7-rc.160-preview.250`，随包提供对应版本的 Viewer、网页控制台和附近语音播放支持。
- 在上下文交接后保留当前世界的目标，并从游戏回执提取简短的路线受阻、挑战和脱困证据。

## 0.1.0-rc.31

- 固定共享核心 0.5.7-rc.160-preview.240，内含网页控制台和 Viewer。
- 本人放置的船在下船前重新核对干岸，走到岸边后短暂等待落地确认再收船。keepBoat 用于靠岸留船，明确要主动下水才用 off:true 配合 leaveInWater:true。

## 0.1.0-rc.30

- 固定共享核心 0.5.7-rc.160-preview.239，内含网页控制台和 Viewer。
- 靠岸后可回收本人刚放置且已确认归属的普通船。支持保留原船，近岸浅水拾取有距离和时间限制，按背包变化核验结果。

## 0.1.0-rc.29

- 固定共享核心 0.5.7-rc.160-preview.238，内含网页控制台和 Viewer。
- 改进水面游泳与靠岸脱困。探索里程碑可通过 mc_goal.milestone.evidenceId 引用同世界、同版本、同一步骤的现场旁证，仍需明确判断。

## 0.1.0-rc.28

- 固定共享核心 0.5.7-rc.160-preview.237，内含网页控制台和 Viewer。
- 更新小地图观测与画面，修正岸边船只交互。

## 0.1.0-rc.27

- 固定共享核心 0.5.7-rc.160-preview.236，内含网页控制台和 Viewer。
- 同步乘船画面和水路准备修复。

## 0.1.0-rc.26

- 固定共享核心 0.5.7-rc.160-preview.235，内含网页控制台和 Viewer。
- 乘船时物理事件停止投递，过期任务也能释放对动作队列的占用。

## 0.1.0-rc.25

- 固定共享核心 0.5.7-rc.160-preview.234，内含网页控制台和 Viewer。
- 快聊按频道、消息和发言人核对宿主提供的称呼。生成期间撤销的联系人不会沿用旧草稿。没有宿主接口时沿用原路径。

## 0.1.0-rc.24

- 固定共享核心 preview.233，附带 Viewer 与网页控制台。新增子地图视角，现场按需投递水路选项，离开后明确标记旧读数失效。
- 可选按需展开复杂工具参数。保留原调用路径、完整校验和千灯纪工具映射。
- 结合任务回执与当前目标恢复空闲行动。玩家接近提示按世界和账号去重，保留后续挥手。向演出层透传任务播报范围。

## 0.1.0-rc.23

- 接入 agent-mc-world preview.232，包含网页控制台与 Viewer。
- 世界消息去除重复前缀。现场按变化投递，过期字段明确失效，重连、切世界和上下文交接后重新提供完整现场。180 秒后下次有效采样也会刷新全量。

## 0.1.0-rc.22

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.222`：
  - 修复多世界共用 `overworld` 维度类型时的跨世界临时垫脚误拆风险：持久账本按服务器、账号与原生世界（`readWorldIdentity`）+ `stateId` 隔离，并在原生 `block_dig` 发包与物理刻延迟排空阶段二次核验世界与归属；旧版仅按维度记录的条目保留为不触发拆除的历史记录。
  - 合入上游初始观战完整快照修复与遮挡挖掘 `walkOnly` 约束（PR #572）。

## 0.1.0-rc.21

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.221`：新增持久化自建临时垫脚账本与 `cleanup` 安全 `walkOnly` 走近拆净（含先挪离柱顶再自顶向下拆）、`excavate` 遮挡走近复检、蓝图按 `stopAfter` 分层清场、1.21.11 轻植被自动清理、外圈 2 格寻路垫脚高惩罚及直接 `build` 自动清自有临时垫脚。

## 0.1.0-rc.20

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.219`：修复协议 `>= 773`（含 `1.21.11` / `774` 与 `26.2`）下 `SlotComponent.bees` 缺少 `TypedEntityData` `varint` 实体类型 ID 前缀导致的 `entity_metadata` 错位断线（`array size is abnormally large, not reading: 168493065`）。

## 0.1.0-rc.19

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.218`：建造占格失败内联具体占格方块、熔炼缺燃料/非炉子坐标提示可用燃料与附近炉位，并将 `mc_observe` 标为 `snapshot` 避免历史体素读数长期占用上下文。
- 将 `IdleReadinessWakePolicy` 调整为 60s 首次 / +120s 重试，并在收到原生 `minecraft.task` 生命周期事件或成功派发身体动作时即时重置空闲计时，避免 5 秒采样间隙误计时。

## 0.1.0-rc.18

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.217`，熔炉/酿造台预估完成提醒改用 `flush` 主动触发。
- 接入 `IdleReadinessWakePolicy`，在游戏本体持续空闲（90s 首次、+180s 重试）时通过 `flush` 推送客观空闲观测线索。

## 0.1.0-rc.17

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.216`，更新观战流式传送与缺列补发，支持新版 1.21.11 观战渲染器。

## 0.1.0-rc.16

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.215`，支持 Java 1.21.2+ 木种船只和竹筏实体与下船协议，按实际世界键隔离路标和行动坐标。
- 切换通知使用原生回执中的目标世界，现场读数跟上后再展示新世界坐标。

## 0.1.0-rc.15

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.214`，改善采收与掉落拾取的现场核实、行路诊断与失败经验归并。
- 在回执元数据中保留四项可验证的变化标记，供后台复盘引用。

## 0.1.0-rc.14

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.212`，开放探索选项和可选的系统一战术，接入安全通路、梯井和脚手架。

## 0.1.0-rc.13

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.211`，开放探索选项和可选的系统一战术，接入安全通路、梯井和脚手架。

## 0.1.0-rc.12

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.210`，挂载内置游戏笔记，统一资料和技能检索，并支持可选的系统一协议与 Embeddings。

## 0.1.0-rc.11

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.209`，修正玩家切磋的持武器判断、空手互动和重生清理。

## 0.1.0-rc.10

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.208`，含埋入沙砾脱困、对齐挖掘及视线修复，加入朝向放置、建筑 DSL 和竣工审评。
- 外景审评支持第三人称。俯视审评只接受能证明画面限于已见地表的观战资源，TIG 当前可用第一或第三人称。

## 0.1.0-rc.9

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.207`，含装备附魔摘要、队列默认回执预算和工具 schema 分层压缩。

## 0.1.0-rc.8

- 固定共享 Minecraft 核心 `0.5.7-rc.160-preview.206`，加载满背包光标恢复、行动依赖纠错、脚本预检、寻路及观察读数修复。

## 0.1.0-rc.7

- 采用共享 Minecraft 核心 `0.5.7-rc.160-preview.205`。网页观战显示当前服务器可公开的加入地址和端口。

# Changelog

## 0.1.0-rc.6

- 采用共享 Minecraft 核心 `0.5.7-rc.160-preview.204`，包含熔炉投料确认与烹炼状态修复。

## 0.1.0-rc.5

- Install Multiplayer Minecraft from one World archive.
- Add an optional desktop pet integration to the same active game connection, with scoped action receipts.
- Default the Qiandengji preset to Java 1.21.1 and show whether the game is ready or the private login binding needs attention.

## 0.1.0-rc.4

- Add a setup guide that explains modded RPG and vanilla-style Paper servers before connecting.

## 0.1.0-rc.3

- Update the exact core pin to the release with character-neutral SDK documentation.

## 0.1.0-rc.2

- Add Qiandengji, TIG and custom Java server setup in Cortico settings.
- Show Microsoft device authorization in an operator-only panel.
- Isolate the default game state directory by selected server and account. Keep existing private client profiles compatible.
- Pin the shared core as an exact peer so both GitHub release files install directly with stock Cortico's pnpm.

## 0.1.0-rc.1

- Mount the shared Minecraft Agent SDK as a Cortico World API 6 extension.
- Preserve direct batch tools, script execution, scoped action evidence and independently submitted game speech.
- Resolve the connection, authentication, viewer and server behavior from a deployment-local client profile.
