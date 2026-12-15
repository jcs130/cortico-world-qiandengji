## 0.4.1-rc.71-preview.166

游戏内语音支持按 UUID 查询接收方的服务端状态，按单调时钟安排 Opus 帧发送，并在发送回执中区分 UDP 写入与实际听感。

## 0.4.1-rc.71-preview.165

支持按方块位置或物品查询最近实测的容器库存。

## 0.4.1-rc.71-preview.164

更新共享核心的水面换气交接与未到场挖掘判断。

## 0.4.1-rc.71-preview.163

更新共享核心的笔记修订回执和安全平地脱困方向选择。

## 0.4.1-rc.71-preview.162

更新通用核心，按需启用夜间营地就寝，依据原生入睡和醒来事件核验。

## 0.4.1-rc.71-preview.161

更新通用动作核心，支持玩家空手切磋、指定武器、限制出手次数以及主手回读。

## 0.4.1-rc.71-preview.159

## 0.4.1-rc.71-preview.160

更新 MC 核心到 preview.168。脚本可直接读取带空格与装备位置的 bot.inventory.slots。合成缺料时会在丢弃物品前给出缺口，曾经没有产物的手摆配方可单独重试。

接入按服务器隔离的技能召回，保留失败回执和规则修订依据。

## 0.4.1-rc.71-preview.158

Use the shared combat controller that coordinates chase, target changes and side steps.

## 0.4.1-rc.71-preview.157

接入通用核心的营地与物资查询，按当前服务器、世界和角色隔离。

## 0.4.1-rc.71-preview.156

公开 mymc_appearance，按当前连接核对任意 Agent 自有皮肤。已确认支持 SkinsRestorer 的档案可准备恢复步骤。

## 0.4.1-rc.71-preview.155

同步核心的只读本人皮肤信息。材质缺失和断线时保留未知。

## 0.4.1-rc.71-preview.153

## 0.4.1-rc.71-preview.154

Pin the shared core that preserves item filters when correcting container withdrawals.

Expose the optional independent nearby vocal performance and receipt controls from the native SVC core.

## 0.4.1-rc.71-preview.152

Respect queue ownership and consume the core with scoped digging plans and incremental SVC frames.

## 0.4.1-rc.71-preview.151

Support synchronous native observations and include small program results in completion events.

## 0.4.1-rc.71-preview.150

Run authored programs with an explicit Mindcraft library selector; retain read-only help.

## 0.4.1-rc.71-preview.149

Use the active server voice transport for explicit speech as well as public text.

## 0.4.1-rc.71-preview.148

Consume preview.155 for continuous crafting programs and confirmed public text to native SVC.

## 0.4.1-rc.71-preview.147

Consume preview.154 for the Mindcraft program library on the same Mineflayer body.

## 0.4.1-rc.71-preview.146

Consume core preview.153 for direct single-method dispatch on the active body.

## 0.4.1-rc.71-preview.145

Consume core preview.152 for optional on-client transcription of nearby voice.

## 0.4.1-rc.71-preview.144

Consume core preview.151 with native tool aliases and per-server SVC UDP routing.

## 0.4.1-rc.71-preview.143

Consume core preview.150 to resume normal backoff after all pre-socket candidates fail.

## 0.4.1-rc.71-preview.142

Consume core preview.149 to keep passive inventory observations free of instance-specific tool names.

## 0.4.1-rc.71-preview.141

Consume core preview.148 for in-flight route extension and native inventory reads.

## 0.4.1-rc.71-preview.140

Pin core preview.147 for direction selection and retreat on farmland.

## 0.4.1-rc.71-preview.139

Consume core preview.146 for measured post-drop retreat and exact crop collection.

## 0.4.1-rc.71-preview.138

Expose the mounted snapshot names in current facts for generic Mineflayer and Java clients, so consumers can recognize and retire earlier readings of the same stream.

## 0.4.1-rc.71-preview.137

Consume core preview.145 and expose its optional goal-board admission result.

## 0.4.1-rc.71-preview.136

Use core preview.144 for fast exploration on both generic and server-profile Mineflayer connections.

## 0.4.1-rc.71-preview.135

Use core preview.143 for authenticated public chat and visible gathering.

## 0.4.1-rc.71-preview.134

Integrate profile-scoped World and runtime feedback with the shared core.

## 0.4.1-rc.71-preview.133

- Consume the core explosion-packet boundary fix while preserving TIG service scope, fresh storage and Web-only operation.

## 0.4.1-rc.71-preview.132

- Consume core connection-error stack diagnostics while preserving the existing TIG service-scope storage and Web-only profile behavior.

## 0.4.1-rc.71-preview.131

- Isolate runtime World storage by canonical server/account/agent identity. Named servers use fresh scoped directories; legacy `data/mymc` remains untouched and is never auto-migrated.

## 0.4.1-rc.71-preview.130

Preserve explicit Web-only spectator mode and game voice settings per server profile. Web-only profiles disable automatic Java clients and reject native client launches; other profiles retain their configured capabilities. Consume stable server/account facts for cross-server task isolation.

## 0.4.1-rc.71-preview.129

Resolve named server profiles before World validation and construction. Keep generic TIG/1.21.11 and Tangerine/26.2 connections separate from the explicitly selected Qiandengji pack; add operator profile selection without automatic login. Preserve the prior query, storage, Numen and command-recovery integration.

## 0.4.1-rc.71-preview.128

Integrate the Numen body and shared command feedback with production query paging, nearby speaker attribution, exact trial settlement and detached personal-stash recovery. Keep the official Cortico Core unchanged.

## 0.4.1-rc.71-preview.127

- Resume eligible checkpoint work after environmental escape releases the shared body.

## 0.4.1-rc.71-preview.126

- Recognize the detached personal trial stash opened by the bare browse command and recover it after inactivity.

## 0.4.1-rc.71-preview.125

- Consume measured landing geometry and exact walk-only routes from Agent MC World.

## 0.4.1-rc.71-preview.124

- Consume native ranged combat mode discovery and per-weapon evidence from Agent MC World.

## 0.4.1-rc.71-preview.123

- Validate current personal reward stash slots before action admission and recognize the guaranteed reward in native slot 8.
- Report the exact completed trial instance to the host and preserve native values in paged server query receipts.

## 0.4.1-rc.71-preview.122

- Consume the shared nearby speaker observations for Java text and SVC transcripts. Preserve the speaker's location at sampling time separately from the listener's delivery world.


## 0.4.1-rc.71-preview.121.pack.1

Bind the guide, body and tool surface to the selected server profile. Announce the Qiandengji controller only through its own authenticated connection.

## 0.4.1-rc.71-preview.121

- Keep EssentialsX nearby chat relays separate from server feedback while retaining their unverified display names and current World scope.
- Use the same core command repetition guard for Mineflayer, Java and Numen, with observation-based recovery.

## 0.4.1-rc.71-preview.120

- Consume the companion speech projection from the server interface for relevant nearby remarks.
- Add the Numen body backend using the existing authorized driver and shared tool and observation contracts.

## 0.4.1-rc.71-preview.119

Consume the core that verifies modeled dry-drop landings and keeps runtime collision checks authoritative.

## 0.4.1-rc.71-preview.118

Accept qualified item IDs from transfer receipts when locating and equipping inventory. Confirm the equipped slot before treating a repeat as a new move.

## 0.4.1-rc.71-preview.117

Separate new queries from receipt lookups and bind targeted combat spells to an observed target. Include the portable inventory transfer guide and receipt improvements.

## 0.4.1-rc.71-preview.116

Yield inconclusive sound searches to pending work and report carried scaffold stock and placement refusals.

## 0.4.1-rc.71-preview.115

Expose the synchronized carried inventory and its recent changes through the shared core. Full slot details are available on request.

## 0.4.1-rc.71-preview.114

Personal-stash withdrawals in a body task wait for both a matching server reply and the received inventory stack. Dependent equipment steps can start as soon as both observations arrive.

## 0.4.1-rc.71-preview.113

Expose read-only batch clean and store previews for the connected player's inventory. The storage guide explains planned and applied slot changes, protected items, and partial transfers.

## 0.4.1-rc.71-preview.112

Audited the live game tools against their effects. Scouting leaves queued actions and ongoing methods alone. A rejected background command preserves the current interaction. Reviewing inbox messages and isolated practice can proceed without taking control of movement.

## 0.4.1-rc.71-preview.111

Minecraft scripts can wait for a bounded number of ticks. Action help now explains how to turn by angle, and tunnel receipts identify the support cell when scaffold placement cannot be confirmed.

## 0.4.1-rc.71-preview.110

Collision rays include a compass bearing. Tunnel previews report footing and available scaffold materials. Occupied waypoints now explain how to check nearby landing sites or preview excavation.

## 0.4.1-rc.71-preview.109

Expose a read-only carried inventory tidy preview. Connect the prepared profession spell to the current fast-combat rules and retain addressed adventure gatherings until their server expiry in the decision view.

## 0.4.1-rc.71-preview.108

Expose both Java player slot identifiers. The optional server pack can read stash capacity and category pages in a single query.

## 0.4.1-rc.71-preview.107

Expose observed native profession details through the single-skill lookup, including before a full ability list arrives.

## 0.4.1-rc.71-preview.106

Pin the shared Java 1.21 movement correction and idle route observations.

## 0.4.1-rc.71-preview.105

Consume the shared HUD event admission and unread-event fixes.

## 0.4.1-rc.71-preview.104

- Consume core preview.101 for bounded, atomic multi-step input corrections.

## 0.4.1-rc.71-preview.103

- Consume the shared resource decision contracts and current material evidence; the World provides the linked Harness2 resource practice through its existing interface.

## 0.4.1-rc.71-preview.102

- Pin the shared Minecraft core with immediate, actionable trajectory scoring feedback.

## 0.4.1-rc.71-preview.101

- Use core preview.98 for grounded shallow-water departures during idle roaming.

## 0.4.1-rc.71-preview.100

- Pin the idle navigation fix for unloaded chunks in core preview.97.

## 0.4.1-rc.71-preview.99

- Pin core preview.96 health-aware descent, cumulative damage costs and arrival/reflex ownership; no server rules change.

## 0.4.1-rc.71-preview.98

- Pin core preview.95 plugin merchant menu lifecycle repair; no server rules change.

## 0.4.1-rc.71-preview.97

- Pin core preview.94 action evidence and neutral position-change contract. No server rules or body execution changes.

## 0.4.1-rc.71-preview.96

- Pin core preview.93 and its public gameplay memory evidence contract. No server rules or body execution changes.

## 0.4.1-rc.71-preview.95

- Consume core preview.92: retain listed combat probe inputs across asynchronous model turns and reloads, and return expired samples as recoverable domain rejections. No change to live tactic adoption, body actions or server rules.

## 0.4.1-rc.71-preview.94

- Pin core preview.91 and its executable trajectory scoring schemas. No separate learning executor or server rule is added.

## 0.4.1-rc.71-preview.93

- Consume completed-trajectory JitRL, multi-step returns, scoring revision review and evidence-linked reuse from the shared core.

## 0.4.1-rc.71-preview.92

- Consume versioned, source-attributed scene guidance from the shared core; preserve native capability and execution contracts.

## 0.4.1-rc.71-preview.91

- Consume versioned, source-attributed scene guidance from the shared core; preserve native capability and execution contracts.

## 0.4.1-rc.71-preview.90

- Consume versioned, source-attributed scene guidance from the shared core; preserve native capability and execution contracts.

## 0.4.1-rc.71-preview.89

- Consume server pack preview.74: discover the native talent tree for the known current class and expose growth lookup without treating an empty basic learnable list as completed advancement. Preserve the generic MC core and body scheduler.

## 0.4.1-rc.71-preview.88

- Consume shared action counterexamples and corrected JitRL neutral estimates; preserve native execution and body ownership.

## 0.4.1-rc.71-preview.87

- Consume shared action counterexamples and corrected JitRL neutral estimates; preserve native execution and body ownership.

## 0.4.1-rc.71-preview.86

- Consume shared-core JitRL memory ranking/feedback and complete choice metadata. No new model service or body scheduler.

## 0.4.1-rc.71-preview.85

- Consume core 0.5.7-rc.160-preview.83 to correlate protection replies and navigation caches with native world identity. No added gameplay restriction or server policy change.

## 0.4.1-rc.71-preview.84

- Observe correlated server query replies before host delivery, so activity identity, guild, trial and skill facts stay current even when duplicate chat is suppressed. Preserve the original event and avoid fabricating chat.
- Apply the same validation and observation order to Mineflayer and Java hosts; ignore partial, failed, foreign-recipient and unrelated query replies.

## 0.4.1-rc.71-preview.83

- Pin core preview.81, including progress-or-error behavior at a tight evidence budget.

## 0.4.1-rc.71-preview.82

- Pin core preview.80 with complete serialized decision-evidence budgets, pageable original references and opt-in official YSM 2.6.5 native synchronization diagnostics. Keep the server protocol package, existing rendering assets and native container protections unchanged.

## 0.4.1-rc.71-preview.81

- Expose native guild promotion, exam status and definition reads through the shared read-only query lane. Preserve server scope, subject UUID, current-connection correlation and raw eligibility; never enroll or submit.
- Add SDK lane regression covering stale arrivals, mutation rejection and exact exam ID.

## 0.4.1-rc.71-preview.80

- Consume shared bounded boat detour repair in core 0.5.7-rc.160-preview.79.

## 0.4.1-rc.71-preview.79

- Consume shared current-view boat activation repair in core 0.5.7-rc.160-preview.78.

## 0.4.1-rc.71-preview.78

- Consume shared boat removal/dismount lifecycle repair in core 0.5.7-rc.160-preview.77.

## 0.4.1-rc.71-preview.77

- Consume shared search continuation and observed search-history repair in core 0.5.7-rc.160-preview.76.

## 0.4.1-rc.71-preview.76

- Pin surface retreat handoff in core 0.5.7-rc.160-preview.75. Retain submerged and recent-hit protection in the shared core.

## 0.4.1-rc.71-preview.75

- Preserve native trial guidance across compatible unversioned summary echoes without refreshing its timestamp; prevent legacy resurrection of a terminal run.

## 0.4.1-rc.71-preview.74

- Retire matching trial terminals and expose bounded, fresh server guidance without executing it or claiming physical departure.

## 0.4.1-rc.71-preview.73

- Pin bounded local idle navigation in core 0.5.7-rc.160-preview.74. Keep generic equipment behavior in the shared core.

## 0.4.1-rc.71-preview.72

- Pin bounded local idle navigation in core 0.5.7-rc.160-preview.73. Keep generic equipment behavior in the shared core.

## 0.4.1-rc.71-preview.71

- Pin automatic workstation hand confirmation in core 0.5.7-rc.160-preview.72. Keep generic equipment behavior in the shared core.

## 0.4.1-rc.71-preview.70

- Pin water travel choice and surface meal continuation in core 0.5.7-rc.160-preview.71. Keep generic equipment behavior in the shared core.

## 0.4.1-rc.71-preview.69

- Pin water travel choice and surface meal continuation in core 0.5.7-rc.160-preview.70. Keep generic equipment behavior in the shared core.

## 0.4.1-rc.71-preview.68

- Pin lost-contact recovery and visibility consistency in core 0.5.7-rc.160-preview.69. Keep generic equipment behavior in the shared core.

## 0.4.1-rc.71-preview.67

- Queue each companion crafting request ID once per connection. Confirm workshop support before submission and read the original server receipt for verified delivery.

## 0.4.1-rc.71-preview.66

- Pin idle strolling and body ownership checks in core 0.5.7-rc.160-preview.67. Keep generic equipment behavior in the shared core.

## 0.4.1-rc.71-preview.65

- Pin offhand defense facts and replacement feedback in core 0.5.7-rc.160-preview.66. Keep generic equipment behavior in the shared core.

## 0.4.1-rc.71-preview.64

- Pin bounded search and fire ownership in core 0.5.7-rc.160-preview.65. Project the current trial state into worker and supervisor facts; keep old victories separate.

## 0.4.1-rc.71-preview.63

- Pin bounded search and fire ownership in core 0.5.7-rc.160-preview.64. Forward trusted unfinished-room counts as expiring search intent; reset on relocation, death and clear.

## 0.4.1-rc.71-preview.62

- Pin equipment handoff and authored candidate provenance in core 0.5.7-rc.160-preview.63. Deliver unresolved decision events through declared World streams; retain existing fire-risk and identity repairs.

## 0.4.1-rc.71-preview.61

- Pin source-owned worker event views and observer recovery contracts in core 0.5.7-rc.160-preview.61. Deliver unresolved decision events through declared World streams; retain existing fire-risk and identity repairs.

## 0.4.1-rc.71-preview.60

- Pin shared combat abstention recovery contracts in core 0.5.7-rc.160-preview.60. Deliver unresolved decision events through declared World streams; retain existing fire-risk and identity repairs.

## 0.4.1-rc.71-preview.59

- Pin core 0.5.7-rc.160-preview.59, retaining the concurrent mainline update and correcting child initialization for learning tools. Preserve current companion UUID observations, scene invalidation and owner direction.

## 0.4.1-rc.71-preview.58

- Pin shared fire-risk and combat-learning evidence capabilities in core 0.5.7-rc.160-preview.57. Join current companion UUID observations before historical positions, invalidate geometry on scene transitions, and expose the real owner direction without assuming absence means teleport failure.

## 0.4.1-rc.71-preview.57

- Pin the shared entity display-name repair in core 0.5.7-rc.160-preview.56. Keep the received name and raw protocol type separate across observation and fast decisions; no server-specific remapping or behavior override.

## 0.4.1-rc.71-preview.56

- Consume core preview.55 and preserve its semantic fact dependencies and critical lifecycle identity through the thin World adapter. The public context entry supplies bounded decision evidence and versioned fact updates for host-managed review. No persona, model or scheduling policy is added to this World.

## 0.4.1-rc.71-preview.55

- Consume shared mounted-state recovery, observed boats and exact food identifiers; preserve scheduler, conversation and model settings.

## 0.4.1-rc.71-preview.54

- Consume shared mounted readiness and verified boat-trip scripts; preserve current scheduler, conversation and model settings.

## 0.4.1-rc.71-preview.53

- Pin the shared current boat-material facts and water travel discovery; preserve scheduler and model configuration.

## 0.4.1-rc.71-preview.52

- Pin the shared core goal-probe and game-voice recovery contracts; keep scheduling and model configuration unchanged.

## 0.4.1-rc.71-preview.51

- Pin the core that exposes current water travel choices to the active execution context.

## 0.4.1-rc.71-preview.50

- Use core preview.49 for actual position evidence on a travel mismatch. Trial status supplies the profiled landing separately from the entrance landmark.

## 0.4.1-rc.71-preview.49

- Consume core preview.48 to confirm door state and preserve walkable waypoints through doorways.

## 0.4.1-rc.71-preview.48

- Consume server pack `0.5.0-rc.50-preview.42` with `dungeon.list` in the independent read-only query lane. Check the server's recipient and requested page, and expose actual site IDs separately from run IDs and event cursors.
- Consume shared core preview.47 so execution fact partitions and native server feedback reach worker hosts through the existing World adapter.

## 0.4.1-rc.71-preview.47

- Consume shared core preview.45: preserve cached no-send placement refusal and its recovery evidence instead of reporting a generic placement failure. Keep the server package, viewer and host action ownership unchanged.

## 0.4.1-rc.71-preview.46

- Consume shared core preview.44, preserving portal collision metadata in optimized searches and preventing scoped entry permission from mutating cached blocks. The server pack and viewer are unchanged.

## 0.4.1-rc.71-preview.45 / server 0.5.0-rc.50-preview.41

- Preserve native companion follow thresholds, pause state and owner distance in dated summaries; later identity/list samples do not refresh old geometry. Keep full server contracts on demand and document automatic following / owner-teleport semantics.

## 0.4.1-rc.71-preview.44

- Pin shared core preview.43 for scoped Nether portal entry, raised-sill navigation, cancellation cleanup and measured dimension-change receipts. Preserve the host's existing execution and server contracts.

## 0.4.1-rc.71-preview.42

- Consume the merged core preview.41 with precise routes, configured route recovery, namespaced targets and exact food recovery IDs.

## 0.4.1-rc.71-preview.41

- Pin shared core preview.40 for exact model-selected ground waypoints, per-segment posture, declared hazards and distinct dense observation unknown reasons. No server-specific navigation or fixed activity script.

## 0.4.1-rc.71-preview.39

- Pin shared core preview.38 for collision-aware short grounded recovery and idle motion, retaining the existing server rules, viewer assets and host contracts.

## 0.4.1-rc.71-preview.38

- Keep dated companion geometry out of current decision fields after expiry, retaining UUID/ownership and lifecycle evidence. Pin shared core preview.37 including explicit cooldown refusal facts.

## 0.4.1-rc.71-preview.37

- Pin shared core preview.36: unify scaffold eligibility and expose effective movement policy in current journey facts. Preserve upstream native task and companion receipt integration.

## 0.4.1-rc.71-preview.36

- Preserve correlated current-connection companion write rejections for original-ID receipt reads; accepted writes still query the server for current progress. Distinguish unlocked companion inventory capacity from empty slots, and pin shared core preview.35 for exact on-demand player inventory slot reads. Keep body execution serialized and never retry an unknown write.

## 0.4.1-rc.71-preview.35

- Pin shared checkpoint evidence core through the World, optional server protocols and API 5 adapter; retain upstream stash tidy/query guidance updates.

## 0.4.1-rc.71-preview.34

- Integrate verified nearby companion replies, late recovery receipt linkage and shared core preview.33. Original-client evidence remains unverified until collected on the original host.
- Protect new evidence directories with a current-user/SYSTEM ACL on Windows before writing private records; preserve POSIX permissions elsewhere.

## 0.4.1-rc.71-preview.33

- Consume the shared bounded server-query reply window through one pinned core archive in the World, optional server package and API 5 adapter.

## 0.4.1-rc.71-preview.32

- Consume the shared exact-goal diagnosis fix through one pinned core archive in the World, optional server peer and API 5 adapter.

## 0.4.1-rc.71-preview.31

- Consume the core short-notice projection fix through the pinned archive in the World and optional server package.

## 0.4.1-rc.71-preview.30

- Consume server pack preview.26 so verified nearby companion replies reach the Persona's existing conversation index. Owner-private replies remain separate.

## 0.4.1-rc.71-preview.29

- Update the pinned server companion client for nearby conversation discovery and native/Harness mode queries. Keep queries independent of the body queue and mode selection as an explicit write.
- Preserve the server-observed conversation route and timestamp in compact companion facts. Correct the on-demand guide to separate public nearby name-addressed conversation from private owner work requests.

## 0.4.1-rc.71-preview.28

- Declare optional fact capabilities independently of current observations, preserving missing values as unknown.
- Require core preview.30 for stable worker fact scopes and explicit absolute short-step orientation.

## 0.4.1-rc.71-preview.27

- Preserve server-attested role and ownership beside personal names in full, nearby and quiet perception.
- Require core preview.29: distinguish current failed replies from normal RPG snapshots and historical skill restrictions.

## 0.4.1-rc.71-preview.26

- Use server-confirmed personal names directly in perception while retaining structured NPC identity and ownership.
- Require core preview.28: pair nearby game speech with authored text, retain separate durable receipts and remove fixed per-packet upload waits.

## 0.4.1-rc.71-preview.25

- Bind server-confirmed companion UUIDs to the shared semantic identity port. Snapshot, proximity, attention and SDK observations consistently name the companion while preserving the raw protocol type. Release identity mappings on reconnect, without overriding players or unrelated entities.
- Preserve equipment names from the native companion inventory response in compact observations.

## 0.4.1-rc.71-preview.24

- Correlate visible companion UUIDs with the current server-owned companion identity using the shared core observation note. Keep raw entity types, visibility and targeting unchanged; distinguish native companion identity from a compatibility appearance.
- Retain native identity and item display names in compact companion observations so a custom weapon is not mistaken for a different registry item.

## 0.4.1-rc.71-preview.23

- Consume the deployed 0.1.8-life companion contract: retain server-observed survival, persisted recovery and historical deaths in bounded companion summaries, keeping unloaded state unknown.
- Accept original native death events before the tombstone arrives, preserving episode identity and ownership checks. Update on-demand guidance without new autonomous actions.

## 0.4.1-rc.71-preview.22

- Declare companion query branches for read-only workers; writes retain the existing body queue and receipt checks.
- Keep life, equipment and operation timestamps separate. Deliver actual life-state changes once; old tombstone episodes cannot override later survival of the same UUID.
- Include compact sitting, movement and equipment observations in companion summaries; full inventory and task catalog remain on demand.

## 0.4.1-rc.71-preview.21

- Pin the shared combat scene-change fix and explicit automatic-rule/program ownership readout in core preview.26. Retain the optional server pack and existing external viewer assets.

## 0.4.1-rc.71-preview.20

- Add bounded read-only queries for all ten personal storage pages, inventory slots, shop/recycling catalogues and player market. Preserve page/stream identity, names, enchantments, durability and currency; omit serialized item bytes from model context.
- Preserve explicit open-store commands instead of rewriting them as pending-reward queries. Replace obsolete storage restrictions with current remote transfer and trade contracts.
- Consume core multipart query completion and exact failed-action documentation. Mutations still use the single body queue; no automatic transfers or purchases.

## 0.4.1-rc.71-preview.19

- Consume core preview.24: trident/mace melee recognition, explicit weapon choice, persisted weapon preference and equipment/mobility discovery.
- Consume bounded, result-confirmed enchanting and exact same-name item selection, with on-demand equipment guidance.
- Retain the previously prepared companion identity and native companion adapter fixes. No production state, model configuration or viewer assets are changed.

## 0.4.1-rc.71-preview.18

- Consume shared named-entity identity and lifecycle evidence. Unknown NPC button menus no longer masquerade as storage loot.
- Add optional native companion discovery, dialogue, inventory, equipment and receipt tools on the original authenticated connection. Writes use the existing body queue and retained operation IDs; ownership and tombstone evidence stay separate from ordinary mobs, unavailable chunks and task completion.
- Keep bounded companion observations in the supervisor overview and expose full inventory and native task contracts on demand. Preserve the existing delegated execution and source-owned event views.

## 0.4.1-rc.71-preview.17

- Consume the core's source-authored supervisor event views and tool-help routing capability without changing original event delivery or worker execution contracts. The host chooses dispatch, projection and review policy; the World remains a thin adapter.

## 0.4.1-rc.71-preview.16

- Consume shared report/wait contracts, healing-aware fast decisions and expiring search clues. A priority heal only defers offensive selection when sent; cooldown does not starve other authored rules.

## 0.4.1-rc.71-preview.15

- Consume the shared body-control capability: nearby speech remains independent while a host worker controls the body. Preserve the original voice queue, request identity and transmission receipts.

## 0.4.1-rc.71-preview.14

- Consume shared position-dependent collision replay correction for recorded dripstone and bamboo. Clarify default flat fixtures versus explicitly selected recorded cases.

## 0.4.1-rc.71-preview.13

- Consume shared background method validation and recorded-scene replay. Route explicitly selected cases to the isolated physics adapter and wake the original practice execution on settlement.

## 0.4.1-rc.71-preview.12

- Consume shared combat rule radius evaluation without arbitrary RPG numeric ceilings, with exact validation diagnostics.

## 0.4.1-rc.71-preview.11

- Consume explicit 32-block engagement, cancellable idle strolls and public current-body status from the shared core.

## 0.4.1-rc.71-preview.9

- Recognize correlated native query failures immediately, retaining failure details and next commands without retry.
- Consume core contact-only fire rescue, configurable jump/retaliation, precise biome labels and ranged target lease and acquisition fixes. Distinguish active combat continuity from idle in decision details.

## 0.4.1-rc.71-preview.8

- Expose native activity attribution separately from completion evidence. Keep current owned runs distinct from historical outcomes and other parties, and expose command subjects for host assignment checks.

## 0.4.1-rc.71-preview.7

- Pin shared workstation route selection and interaction reach. Prefer a confirmed walking route, retain unknown routes and cancellation, and keep native crafting/inventory confirmation.

## 0.4.1-rc.71-preview.6

- Pin shared authentication-aware death recovery. Login proxy zero-health packets no longer hide a synchronized player inventory; a fresh authenticated zero-health packet still starts genuine recovery. No automatic reconnect or action replay.

## 0.4.1-rc.71-preview.5

- Pin shared native inventory component decoding and explicit decode-failure recovery. Preserve thin adapter behavior and actual server confirmation. No automatic reconnect or replay.

## 0.4.1-rc.71-preview.4

- Pin the shared core combat query classification and absolute RPG health thresholds. Preserve thin adapter behavior, explicit tactic adoption, cooldowns and the single-body lease. No automatic strategy changes or production reload.

## 0.4.1-rc.71-preview.3

- Consume core respawn health/episode facts and native readiness diagnostics. Keep transport, recovery health and physical landing separate. No server restart or fabricated position. Unpublished, not loaded.

## 0.4.1-rc.71-preview.2

- Pin core rc.160-preview.3 with compact inventory previews; retain full internal click validation, Java 1.21.1 item decoding and the common-skill reply matcher. External viewer configuration stays unchanged. Candidate only, not published or loaded.

## 0.4.1-rc.71-preview.1

- Consume the version-scoped Java 1.21.1 food-component codec repair in core rc.160-preview.2. Preserve the existing external viewer assets.
- Accept complete query-only common-skill details without inventing a learned flag; mutation acknowledgements and mismatched skill IDs still do not complete queries.
- Retain upstream nested skill invocation fixes and original-body recovery. Local candidate, not published or loaded.

## 0.4.1-rc.70

- Publish the verified original-body recovery and nested native skill invocation fixes with core 0.5.7-rc.153 and server pack 0.5.0-rc.49.
- Keep optional server features, host-owned credentials/personas/memory, one-connection ownership, and explicit authentication/readiness checks.

## 0.4.1-rc.69

- Consume core rc.151-preview.1: validate landing blocks before path expansion, report measured control stalls, and retain bounded recovery evidence in native task events.
- Apply the same recovery evidence to the original-body observer without replacing its executor or replaying actions.
- Accept server-reported nested skill invocation routes, preserving the original command and requiring actual effect receipts separately.

## 0.4.1-rc.68

- 消费服务器包 0.5.0-rc.48-preview.1 的官方一键接入助手；游戏核心、角色与现役加载不变。

## 0.4.1-rc.67

- Export an optional observer for the original Minecraft executor, using the shared core's dependency, observed-effect and repeated no-effect evaluation. Keep the original body queue, task terminals and explicit independent speech.

## 0.4.1-rc.65

- Consume shared core rc.147 coordinate withdrawal and pinned-workstation interaction reach. Retain native window admission, cancellation and confirmed inventory accounting.
- Keep optional neutral protocol rc.44 and the existing host/voice configuration unchanged. Local candidate; source, packaging, loading and live acceptance are separate.

## 0.4.1-rc.64

- Consume shared core rc.146 planning-versus-movement stall evidence, preserving upstream continuous-water fixes and owned-route cancellation. Keep optional server protocols and host selection independent.
- Keep neutral protocol rc.44 unchanged on its compatible peer range; use one pinned core in SDK/MCP and host consumers. Local candidate; no publication or server change.

## 0.4.1-rc.63

- Consume shared core rc.144 interaction approach and countdown event-stream fixes; keep native hand/effect verification, single-body ownership and optional server protocols.
- Keep neutral protocol rc.44 unchanged on its compatible peer range; use one pinned core in SDK/MCP and host consumers. Local candidate; no publication or server change.

## 0.4.1-rc.62

- Consume the verified core rc.140 food-risk reference, concrete explicit-meal preflight and current inventory/recovery facts. Keep explicit requests permitted and real side effects visible.
- Retain the integrated native chat audiences, nearby voice, profession routes, memory identity and shared retained-body casting interface.
- Lock the matched neutral/core candidate and validate fresh SDK/MCP and host consumption. Publication, loading and natural gameplay results remain separate.

## 0.4.1-rc.61

- Integrate the validated rc.60 branch and upstream shared-cast factory on the mainline. Keep native command-route checks, class-bound profession learning facts, observed chat audiences, nearby voice and memory identity bindings.
- Expose the same native command-route diagnostic through the retained-body cast port; do not append failed cast arguments to another namespace or replay unknown sends. Keep core rc.139 pinned for reproducible consumer verification.
- Keep the neutral protocol package on a compatible core peer, selected once by the host/World. Remove the duplicate runtime core dependency and verify the real publication manifests during release checks.
- Local candidate only. Source integration does not replace the running rc.60 package or authorize another reload.

## 0.4.1-rc.57-casttools.2

- Extract the existing `mc_cast` implementation into one public factory for hosts retaining their own body. The neutral Engine consumes the same implementation; no extra connection, movement owner or automatic cast loop is added.
- Export the existing validated skill/state parsers and observation ledger for explicit retained-body composition. Keep authentication, downed state, cooldowns and server effect evidence with their original owners. A send exception remains unknown and is never replayed automatically.
- Consume the matching neutral candidate. Include the explicit dungeon `--json` query repair so a text summary is not falsely treated as a lost protocol reply. Local candidates only; source, packaging, loading and gameplay effects are separate.


## 0.4.1-rc.60

Consume core rc.135 complete safety-preemption terminals and equipped ranged-defense choice. Preserve rc.59 native skill routes and chat audience semantics; no new server rules, tactics or live actions.

## 0.4.1-rc.59

Consume core rc.132 chat audience evidence and neutral rc.41 native skill invocation routes. Preserve raw sender identity, distinguish nearby/shout/private scope, and report known command-route mismatches before dispatch without automatic rerouting.

## 0.4.1-rc.58

Consume core rc.131 to retain existing memory-service identity bindings across native map changes without merging local spatial notebooks or weakening ownership checks.

Include the reviewed profession ability projection: read validated native profession spells into the existing combat contracts and one current skills entry point. Preserve level/point/bonus learning-node facts, class-change invalidation and the original observation clocks. Observing a spell does not automatically author or adopt a combat tactic.

## 0.4.1-rc.57

Consume core rc.130 with nearby voice, native-world isolation and server/account goal intention continuity; preserve request ledgers and expose separate output modes.

## 0.4.1-rc.56

- Preserve server-provided learning levels, point costs, descriptions, bonuses and granted active spell IDs. Publish a bounded current learning index and expose full observed nodes on demand without learning or spending automatically.
- Invalidate stale skill details after class/point changes and retain their original source clocks in restored history.
- Pin core rc.129 for exact-footing diagnostics, historical container contradictions and query-specific argument recovery.

- Consume the validated Vortex `profession.abilities` layer alongside common abilities. Preserve server cost and cooldown readings in the existing shared combat/viewer contracts; observing a new spell does not author or enable a tactic.
- Expose a read-only `mc_skills` in the neutral engine. Keep current profession spells separate from common spells and the timestamped learnable list. New native snapshots update availability without a relog; class changes and disconnects invalidate it.
- Cormy's `mymc_skills` uses the same live engine projection, with one correctly named tool and historical-catalog fallback for older engines. Prefer the newer of CLI and native observations, retain unknowns, and keep point spending, preparation, casting and verified effects distinct.
- Existing shared `mc_combat_tactic` rules/programs compose observed skill IDs. Tests cover a profession spell followed by a ready common spell, class invalidation and independent Cormy consumption; these are offline checks, not claims of live tactical mastery.

## 0.4.1-rc.55

- Preserve bounded native Vortex progression guidance in the current RPG facts, including the actual missing prerequisite and next query. Keep source time and unknown flags; never choose a class, spend points or follow a command automatically.
- Publish changes to the server guidance even when class and level stay the same; discard obsolete guidance when a new observation omits it or the connection is reset.
- Read the native profile before the skill list once on a live spawn, rather than first invalidating an already-read skill list when class identity arrives later. Replaced-connection timers do nothing; no polling or automatic progression action is added.
- Add read-only native profession list/status/info and skill detail query contracts. Match their distinct published response shapes and exact IDs; mutation receipts, unknown IDs and write arguments do not satisfy a read.
- Update the on-demand skills guide for the formal AF.27 RPG release: unselected class versus common abilities, starter skills, learning nodes, preparation and the independent casting tool. No extra resident skill directory.
- Export the same neutral RPG projection through the server engine entry for independent consumers. Core remains the explicitly pinned rc.119 for this isolated server-protocol fix; newer core changes are not implicitly deployed.

## 0.4.1-rc.54

- Consume core 0.5.7-rc.119: completed travel legs offer the existing safe checkpoint so pending short work need not wait for the full route.
- Retain the current position-only server travel contract, public transport/login hooks, opt-in fact updates and the already-satisfied navigation guard.
- Keep shared viewer c0b9a7a6 with first-person cave visibility and original inventory armor fixes. No new host gameplay policy or implicit fact-stream adoption.
- Source and packed checks are separate from publication, deployment and live behavior.

## 0.4.1-rc.53

- Parse the published native Vortex profile from private mcagent:state and MC_RPG, retaining class, RPG level/xp, learning points, prepared skill, mana and economy observations. Keep vanilla experience separate and unavailable money unknown.
- Fix status queries for the native JSON response and add read-only skills.status. Retain legacy MC_STATUS and source/connection checks; native packets do not carry a request nonce or subject.
- Invalidate current skill advice on backend/class changes, keep old catalogs historical, coalesce progression notifications and ignore replaced-bot packets.

## 0.4.1-rc.52

- Consume core 0.5.7-rc.116 and expose its generic request-effect classification and conservative rejected-speech omission helpers to hosts.
- Retain native action receipts, explicit step dependencies and unchanged World parsing/queue contracts.
- Includes prior water, food and native RPG discovery repairs. Source/package checks do not establish live behavior improvements.

## 0.4.1-rc.51

- Consume core 0.5.7-rc.115: choose reachable shores in one path search, allow real detours and confirm dry landing.
- Keep empty partial searches pending and retain cancellation/ownership cleanup; vertical swim_to pulses keep their heading.
- Preserve rc.50 native RPG discovery and evidence-based World guidance; no new host-specific movement rules.

## 0.4.1-rc.50

- Consume core 0.5.7-rc.114: confirmed food hand swaps, truthful consumption outcomes and connection-generation facts.
- Read native RPG skills as a compact current index with change events; preserve legacy observations for on-demand history.
- Skill metadata, target, equipment and repeated-observation checks guide decisions instead of imposing World admission policy. Server/execution failures remain authoritative.

## 0.4.1-rc.49

- Consume core 0.5.7-rc.113: actual logical chat-send receipts with source clocks, public/private address and queued task/step correlation.
- Declare the non-waking chat.sent event. Admission and recipient acknowledgment remain separate.

## 0.4.1-rc.48

- Consume core 0.5.7-rc.112: native PowerContext conditional replacement/recoverable forgetting, usable-loadout checks before automatic combat, and the Java 1.21.1 viewer material/confirmed-cast fixes.
- Preserve explicit melee and emergency behavior, original notebook history and optional server-pack boundaries.

## 0.4.1-rc.47

- Consume core rc.111: persistent follow now offers grounded checkpoints for explicitly queued work and auto-eating. Resume the original task after rechecking its named target, preserving combat and emergency control ownership.
- Keep explicit append ordering and existing SDK/MCP contracts. Offline validation does not establish live gameplay improvement.

## 0.4.1-rc.46

- Consume core rc.110: when a full hotbar has a named selected item, prefer exchanging an ordinary stack while preserving the selected shortcut. Both stacks and cursor remain server-confirmed; rejection and cancellation never trigger repeated slot attempts.
- Keep the existing SDK/MCP equip contract and all model, goal, memory, viewer and voice settings. Candidate checks do not establish live combat improvement.

## 0.4.1-rc.45

- Consume core rc.109: default 64-block surrounding entity awareness and separately labelled nearby occlusion (8 blocks, configurable). Snapshot, attention and battlefield use the same radius.
- Preserve strict visibility gates for actions and completion checks; hidden enemies do not satisfy visible-enemy spell thresholds.
- Prioritize nearby threats and players over drops in compact summaries, with explicit omission counts. Local terrain scans remain bounded.

## 0.4.1-rc.44

- Consume core rc.108: nearby entity awareness no longer depends on camera facing; the default surrounding range is 32 blocks, with camera-only mode and a 1–64 block range available in configuration.
- Preserve line-of-sight, unknown terrain and invisibility checks. Block discovery retains requested candidates up to 2,048 before visibility filtering.
- Gameplay reach, body ownership and other Worlds remain unchanged. Offline tests do not establish live exploration or combat gains.

## 0.4.1-rc.43

- Consume core rc.107: equip stored items through a free hotbar slot before moving an unrelated selected item. Server confirmation precedes selection; rejected or cancelled exchanges do not retry.
- Preserve full-hotbar behavior and existing context, navigation and rendering fixes. Loading and live gameplay acceptance remain separate.

## 0.4.1-rc.42

- Consume core rc.106: propagate failed pathfinder door interactions to the original task and release queued recovery without repeating every workstation or falsely blacklisting destinations.
- Retain the prior projectile/shield and combat/context fixes. No host or model configuration changes. Candidate validation is separate from live adoption.

## 0.4.1-rc.41

- Consume core rc.105 and shared viewer 127eb187: transmit short-lived observed projectiles before removal, render original projectile assets, and display active shield use for the actual hand.
- Retain rc.104 combat/control and paginated experience fixes. No host, private character asset, gameplay policy or model configuration changes.
- Local candidate only; offline protocol and rendering checks do not establish live blocking success.

## 0.4.1-rc.40

- Consume Agent MC World rc.104: confirm the server inventory state before drawing a bow, bound equipment waits, and keep cancellation effective after late acknowledgements.
- Propagate failed ranged execution into a weapon fallback or retreat. Cornered combat no longer treats a failed weapon equip or a usable bow as permission to hit with food.
- Apply the existing stuck cooldown to proactive engagement candidates as well as execution, while keeping injury-triggered self-defence available.
- Read paginated experience summaries without opening all 1,024 recent records; explicit detail reads retain original evidence, and pagination arguments are no longer silently ignored.
- Local candidate only; tests and packaging do not establish live combat improvement.

## 0.4.1-rc.39

- Consume core rc.103: preserve native death episode outcomes, recheck weapon/ammunition before fast engagement, and expose equipment discovery through the shared SDK/MCP contract.
- No host model, private memory, speech service or server defaults are embedded in the core.

## 0.4.1-rc.38

- Consume shared core rc.102: keep valid nearby bow targets distinct from preferred combat range, and return bounded query repair information with a direct read-only action-help reference.
- Separate critical low-oxygen/drowning rescue from ordinary passive floating; the independent emergency switch defaults on without changing an existing passive-floating preference. Surface an explicit melee/bow loadout mismatch as factual admission information without changing the requested action.
- Consume server rc.34: learn a dungeon command root only from trusted matching INFO/STATE feedback; reject misplaced cast calls with an unsent normal-command candidate. The root does not confirm subcommands, arguments or permission.
- Include the shared viewer's corrected special-block materials and held-item animation. Explicit external viewer directories still require their own asset update.
- Preserve scoped goals and memory from rc.37. No automatic command execution, publication or live reload is performed by this build.

## 0.4.1-rc.37

- Consume shared core rc.101 with explicit operation-experience field types and limits, plus actionable validation errors. Invalid reflection submissions do not save partial memories; evidence requirements remain unchanged and content is not automatically rewritten.
- Retain rc.36 goal recovery, combat equipment safeguards and shared viewer updates. The neutral server package remains rc.33; no server rules or live configuration change.

## 0.4.1-rc.36

- Consume shared core rc.100 goal-intention recovery and confirmed main-hand equipment handling. Goals survive a restart with the same scoped data directory; historical intent is kept distinct from freshly verified progress and no action is replayed automatically.
- Consume the shared viewer's bow orientation, projectile rendering and compact skill bar together with immediate projectile updates from the shared core. Explicit external viewer asset directories still require their own asset update.
- Keep the unchanged neutral server package on its compatible core peer range. The World pins the tested candidate without duplicating generic game logic.
- Candidate only: no npm publication or live reload is performed by the build.

## 0.4.1-rc.35

- Consume shared core rc.99 independent query dispatch and actual-send reply timing. Declared personal and dungeon state queries no longer need to wait behind body movement.
- Match fresh attributed replies by exact recipient and subject; disclose missing request nonces, bounded reuse, timeout unknown and no automatic resend. Mutating commands retain their ordered task semantics.
- Preserve current navigation, scoped game history and normal chat/voice scheduling; no role-specific behavior or hidden model loop.
- Keep journey observations in fresh decision inputs; permit bounded ordinary movement while route advice is pending, with task, connection and safety changes still invalidating it. Document optional detours and safe resumption through the shared body queue.

## 0.4.1-rc.34

- Consume shared core rc.98, including explicit goal field validation and authoritative command recovery hooks; preserve normal task terminal and death evidence.
- Learn command usage only from attributed server feedback. When a known non-spell command is mistakenly sent through cast, return an unsent correction with the observed usage and a normal chat action; unknown or confirmed spell routes remain available.
- Keep corrections connection-scoped and time-bounded, with no automatic command execution or hard-coded activity choice. Regenerate the API 6 declaration and API 5 compatibility adapter from the pinned core archive.
- Candidate only: publication, deployment and natural game effects require separate verification.

## 0.4.1-rc.33

- Include the missing Harness² practice browser panel. Read-only status, isolated comparisons, unknown usage and failures now have explicit views; opening the page starts no model or game action.
- Check every declared panel for both backends and server-pack settings before packaging. Ship `verify:webui` for independent installed-package verification.
- Cancel page polling on navigation, avoid overlapping reads, and allow refresh after a failed read.

## 0.4.1-rc.32

- Consume core rc.94: identical attributed memory retries reuse their persisted ID and do not refresh timestamps or duplicate remote writes. No server-specific deduplication is added to this adapter.

## 0.4.1-rc.30

- Consume core rc.93 verified opening-spell choices and server-message provenance. Keep gameplay implementation in the public core.
- This is a loading candidate; game participation, damage, escape and speech effects require fresh live validation.

## 0.4.1-rc.29

- Consume core rc.92 verified opening-spell choices and server-message provenance. Keep gameplay implementation in the public core.
- This is a loading candidate; game participation, damage, escape and speech effects require fresh live validation.

## 0.4.1-rc.28

- Consume core rc.91 message batch reads, precise selector correction and scoped query-result revisions. No duplicated inbox implementation or autonomous retry loop.

## 0.4.1-rc.27

- Consume the rc.90 core candidate combining current task-progress facts and PR #10 control-pattern statistics.
- Preserve unknown motion for swimming, flying, directional movement and view changes; no movement or goal policy is added by this adapter.
- This is a local loading candidate; package publication and natural game effects remain separate.

## 0.4.1-rc.26

- Consume shared core rc.89 and its self-contained current task progress facts; original history and terminal receipts remain independently retrievable.
- Provide concrete defaults for the optional local MineDojo index and retrieval mode, and regenerate the tool self-description from the actual current core contracts.
- This local candidate is not published or loaded; provider token, cache and latency effects require a separately authorized live trial.

## 0.4.1-rc.25

- Consume the verified public core rc.86 archive and align development checks with official Cortico 0.2.7 / World API 6.
- Retain base-viewer readiness, cancellable background audio preparation and reviewed storage migration from rc.24.
- Preserve legacy notebook scope unless a stable owner ID is explicitly configured. Mineral queries and external memory services remain opt-in.
- Adapt optional core settings to Cortico's concrete WebUI defaults: an empty notebook ID retains the old scope, and the default skin toggle retains automatic stored-skin behavior.
- This source candidate has not been published or loaded into a production deployment.

## 0.4.1-rc.24

- Consume shared core rc.85: a verified base-viewer handoff lets the body start while full audio preparation continues; reviewed ledger copies use bounded parallel I/O without removing integrity checks.
- Own, cancel and settle background audio preparation; show incomplete/error state and allow audio-only retry without reconnecting or replaying game work.
- Return unverified preparation state before the engine is mounted instead of calling the absent child process.
- This is an unpublished source candidate; production loading and final rendered/audio behavior require separate validation.

## 0.4.1-rc.23

- Consume server pack rc.22, which requires the host's shared Agent MC World core through a peer dependency instead of independently resolving another engine version.
- Keep the rc.84 core and existing API 6 runtime behavior. This packaging update does not reload a deployed World.

## 0.4.1-rc.22

- Pin shared core rc.84, including upstream AuthMe login-receipt compatibility and phase-specific timeout diagnostics.
- Use the current public Cortico World API 6, public cognition fields and explicit optional decision-service configuration. No private provider registry or debug WebSocket dependency.
- Isolate data under the World namespace; offer reviewed, hash-verified copy-only migration and retain originals. Hold gameplay while legacy adoption is pending.
- Normalize event ownership, pending views, returned event envelopes and UI storage keys without rewriting player text, dimensions or evidence identities.
- Preserve dynamic host capabilities across observation wrappers. Local practice cancellation discards late replies without claiming remote cancellation.

## 0.4.1-rc.21

- Pin shared core rc.82: reconcile an already received complete server correction when a click does not match prediction, fail that operation without replay and restore later inventory access. Missing/partial and unsent receipts remain fenced.
- Native Mineflayer 1.20.6/1.21.1 denial regression and detached packed runtime validation.

## 0.4.1-rc.20

- Pin shared MC core rc.81: preserve received item instance names in player gestures and detached script equipment snapshots; unknown names remain unknown.
- Site observations distinguish occluded/unloaded targets from air, retain current self-contact separately and cache unknown geometry reads within the call.
- Public observations entry and native staircase/slab descent, optical glass and physical collision acceptance. No server rules or model configuration changes.

## 0.4.1-rc.19

- Pin shared MC core rc.80: matched quality/SDK-work evaluation, Pareto recommendations and explicit optimization usage.
- Practice compare/stage reuse the scoped original method library, validate exact source and preserve parent/selected versions. Unknown save results are reconciled rather than replayed.
- Expose a bounded practice continuation index in request facts; isolated results remain separate from actual-world execution and adoption.
- Optional reflection errors retain safe stage diagnostics and continue independent evaluation without replaying trials or inventing lessons.
- Includes prior compatible combat choices, proactive engagement and optional journey detours.

## 0.4.1-rc.18

- Pin shared MC core rc.79: one categorical fast request can select an explicit step-plus-ability combination, with fresh checks and separate component receipts.
- Observed journey discoveries wake the host with the original task/destination and optional safe-checkpoint detours. No forced stops, fixed village routine or hidden model loop.
- Reuse existing perception and bounded recent notification indexes; current context retains a short attributed reading.
- Decision details retain the original distribution, per-component application results and later observations.

## 0.4.1-rc.17

- Pin shared MC core rc.78: proactive combat uses the actual pursuit pool before injury, pauses resumable work and restores its checkpoint; enemy watching is reserved for explicit authored programs.
- Namespaced entity rules match native vanilla IDs; default choices retain ongoing attacks and expose available spells.
- Decision activity joins request/result identity and uses the public core display contract to distinguish candidates, refusal, keep and accepted dispatch; target relations remain attributed to request samples.
- Includes upstream bounded voxel continuation, paged observations and trustworthy MCP receipts. No model ownership or credential changes.
- Declare the newly visible view-distance default as Mineflayer's existing 12 chunks so API 5/6 configuration validation remains complete.

## 0.4.1-rc.16

- Pin Agent MC World rc.75 with bounded original failure details and the engine-free execution reading SDK. Existing World tools, server rules and model ownership stay with their current owners.
- Terminal evidence retains task identity, recovery conditions, truncation and client-visible changes. No implicit action, model call or goal completion is added.
- Keep generation-directory annotations in full help while omitting them from compact request declarations; validation fields and the original generation contract remain available.

## 0.4.1-rc.15

- Pin Agent MC World rc.72 with the shared engine-free context reading SDK; preserve existing World tool, event and server contracts. The private Bot consumes the same packed core.
- Inherit upstream partial-stow reserve and offline-validation disconnect fixes. Source/packaging acceptance is separate from live gameplay results.
- Preserve the official portal helper's pinned LF bytes on Windows checkout; retain exact viewer resource byte rules.

# integrations/qiandengji：薄适配与资料包变更

## 0.4.1-rc.14

- 开始页面接入千灯纪官网邀请：准备账号、查询建号结果、续用身份文件及明确开始连接。
- 邀请流程复用官网 SHA-256 锁定的注册工具；先持久化身份和请求号，pending/unknown 查询原请求，连接前重新核验 ready 与 gameAccountCreated。
- 游戏入口使用官网确认的 micro.kangqiang.site:25702 / Java 1.21.1；旧账号与已连接身体不会因网站接入准备而切换。
- 中立服务器包公开网站接入客户端；核心 rc.69 支持直接读取私有 JSON 凭据字段，避免复制游戏密码。

## 0.4.1-rc.13

- Consume shared core rc.68: a scoped login can renew on the existing connection after trusted authorization revocation.
- Require fresh server confirmation before game operations resume; stop duplicate submissions, immediate revoke/confirm loops, password rejection and two-factor challenges.
- Keep the recovery in the shared SDK/MCP engine. Host session, goals and personal memory remain with the host.

## 0.4.1-rc.11

- Consume shared core rc.67: all vanilla shulker boxes participate in container discovery, historical records, interaction and navigation protection.
- Keep upstream compiled child processes independent of the development TypeScript loader and stop retries after an exact-cell placement denial.
- Distinguish a satisfied travel destination from an actually dispatched server command.
- Verify public API 6 consumers with Cortico 0.2.5 and retain the private API 5 compatibility check.

## 0.4.1-rc.10

- Consume core rc.63, including the upstream method terminal wake correction and explicit Harness² practice service.
- Add background method practice through host-owned task cognition and shared source-version, physics, evidence and game-memory contracts.
- Keep isolated eligibility separate from source library validation, real execution, review and adoption.

## 0.4.1-rc.9

- Consume independent core rc.60 through the same public SDK/MCP and World contracts.
- Expose the shared ten-item work/mobility routine catalogue, bounded underwater routing and real vehicle/gliding input capabilities without copying them into this adapter.
- Preserve recorded-goal revision evidence and native terrain readiness checks from upstream.
- Keep complete API 6 declarations and validate the actual core resolved from each packed consumer.
- This source candidate is not published or loaded; models, voices, character assets and game connections are unchanged.


## 0.4.1-rc.8

- Pin the independent Minecraft core rc.54, including public capture/archive helpers; no AIGC or performance code copied into the World.

# Changelog

## 0.4.1-rc.12

- Put ordinary Minecraft and the optional 千灯纪 RPG pack in the first connection step; keep protocol and viewer port optional.
- Reopen an already connected, unchanged account without restarting the World or cancelling its current body task. Changed settings and disconnected sessions remain reconnectable.
- Explain installation, independent World state, shared host models and on-demand game guides using the same API 6 extension contract.

## 0.4.1-rc.7

- Add the passive presentation export declaration using the independent core public types.
- Cover every World and neutral package export in the official-host consumer check.

## 0.4.1-rc.6

- Publish complete public declarations for the API 6 World, neutral server configuration, host decisions and server manifest.
- Check the live World definition against the official Cortico type; core runtime and original archives are unchanged.

## 0.4.1-rc.5

- Consume core rc.53: retain ordinary captures, camera/game evidence and optional voxel exports; move image/video/music creation to the independent AIGC World.
- Preserve original photo archives and return explicit migration receipts for legacy create/enhance requests; no implicit cross-World call or image-provider scan.
- Keep Persona-owned appearance references outside the game adapter and exchange media through host-resolved blob handles.
- Build and validate against Cortico 0.2.4 / API 6, with the private API 5 wrapper checked separately.
- This source candidate is not published or loaded into the running host.

## 0.4.1-rc.4

- Consume core rc.49 with shared wake classification, compact facts, event condensation and movement/observation repetition diagnostics.
- Keep exact MCP tool validation and on-demand full schemas when its compact catalogue is explicitly enabled.
- Protect player/private chat, unknown chat, task and goal evidence from built-in tutorial text filters.
- Retain the unlimited-by-default viewer audience fix and the same locked viewer/audio inputs from rc.3.
- These SDK helpers require explicit host adoption; this dependency update does not silently change wake policy, model settings or journal retention.
- This candidate is prepared locally, not published or loaded into a running host.

## 0.4.1-rc.3

- Add an operator quick-start panel: server address and account, save/start/stop and actual viewer links, through Cortico WorldContext only.
- Preserve host models, memory and unrelated settings; keep Microsoft authorization visible and server-specific rules opt-in.
- Consume core rc.47 shared address parsing and resumable, hash-verified full audio setup in a deployment cache; no missing-file success claims.
- Restore the account/connection panel when the optional server pack is enabled; keep request acceptance separate from game readiness.
- Include viewer archive identity in cache selection and keep prepared paths out of saved operator settings, so later renderer updates take effect.
- Follow Cortico 0.2.3 / API 6 self-description, tags and isolated package verification; retain a separate private API 5 build.

## 0.4.1-dev.20261019.7

- Consume shared core rc.45 ranked-choice validation and candidate-specific combat intents through the existing host decision port.
- Recheck relevant actor changes while tolerating unrelated bystander visibility; retain ownership, identity, target and geometry validation.
- Distinguish abstention, kept control and accepted dispatch in receipts; dispatch alone does not certify game progress.
- Restore the existing single delayed fresh-sample retry for cold-start scheduling timeouts in authored combat programs, without raising budgets.

## 0.4.1-dev.20261019.6

- Consume core rc.44 inventory organization through the shared action, help and script contracts.
- Merge/sort carried or open storage and apply explicit surplus retention rules; do not install an automatic discard policy.
- Preserve server-confirmed slots, exact custom item components and unresolved cursors on interruption.

## 0.4.1-dev.20261019.5

- Consume core rc.42 authored-action composition, persisted execution/review evidence and explicit reusable-version selection.
- Expose the core's bounded method index and progressive authoring help without copying game logic into the adapter.
- Preserve candidate versus selected versions and failed trials; saved code and completed programs do not certify learning.

## 0.4.1-dev.20261019.4

- Consume independent core rc.41 with codec-correct acknowledgements for first and subsequent End exits.
- Lock shared viewer 1cbd5574 with generated crossbow direction, native enchantment glint, compact skill panels and reconnect repairs.
- Check the public API 6 extension against Cortico 0.2.3; retain the separate private API 5 compatibility package.

## 0.4.1-dev.20261019.3

- Offer on-demand parameter descriptions through the shared core while retaining full tool help and validation constraints.
- Retain trusted work-acceptance rejections with their timestamp until a newer accepted, delivered or empty work state.

## 0.4.1-dev.20261018.10

- Consume shared core rc.31 feet-cell coordinates consistently in task queues, progress and observations.
- Preserve successful spatial checks, their named coordinates and unknown cells instead of hiding confirmed support among failed assertions.
- Keep Minecraft logic in the shared core; no framework, model, voice or server changes.

## 0.4.1-dev.20261018.9

- Retain exploration requirements, phase and next step from acceptance and stage hand-off replies; an unrelated server notice still ends response correlation.
- Consume shared core rc.30 current HUD readings and semantic title/progress updates through SDK and text-only observation.
- Retain multiline guild status phase, checklist, missing requirements and next step, correlated with the same fresh response.
- Retain current-task MC_MARKET_SURVEY/CHECK phase and nextAction without promoting ready to completed or mixing task IDs.
- Update observations before event admission and include the guild state once in request facts; historical acceptance remains explicitly dated.

## 0.4.1-dev.20261018.8

- Consume shared core rc.29: finish offhand replacement once the requested equipment and empty cursor are server-confirmed.
- Remove the unnecessary post-goal layout restoration that failed during live acceptance; retain all items and the selected hotbar.
- Keep rejection and unknown-outcome evidence intact; do not rewrite the original failed task as success.

## 0.4.1-dev.20261018.7

- Consume shared core rc.28 offhand equipment exchanges that preserve an empty cursor and original hotbar contents.
- Retain authoritative server confirmation, refusal evidence and unknown-outcome recovery.
- Distinguish missing inventory snapshots from received snapshots whose slots or cursor disagree; no framework, model or voice changes.

## 0.4.1-dev.20261017.4

- Reuse shared received-message search, retention and provenance logic while preserving legacy files.
- Provide effective namespaced tool-schema discovery in generic, server and native adapters.
- Pin the shared core information-capability update; keep server protocols optional and host code unchanged.

## 0.4.1-dev.20261017.2

- Default block protection checks run after an operation fails; explicit preflight remains configurable.
- Include the latest generic viewer, held-map preview, complete Java sounds and original music assets.
- Use Cortico API 6 WebUI names and export tool/event self-description for offline inspection.
## 0.4.1-rc.31

- Add a small, on-demand discovery guide for client/server photos, books, flight, blink, learning, professions and respec. Keep game eligibility and terminal evidence separate from historical documentation.
- Consume server pack rc.30 with the same core rc.93. Avoid binding the discovery heading to an obsolete CLI version. This documentation candidate does not change a character build or claim that every skill was executed live.
## 0.4.1-rc.60

- Preserve the deployed memory, profession, nearby voice and chat-scope interfaces while consuming the integrated core.
- Publish exact read-only query argument contracts and request explicit JSON dungeon replies. Missing IDs are reported with the selected contract; no command or unknown result is retried automatically.
## 0.4.1-rc.71-preview.10

- Expose native trial.status through the existing non-body query lane; correlate MC_TRIAL_STATE by trusted connection and exact recipient, preserving current participation and historical outcomes separately.
- Distinguish trial tower queries from site dungeons in the same on-demand catalogue and attribute trial reads to their activity subject.
