来源：AgentFriend `ArenaEconomy`、`EconomyPresentation`、`PlayerMarket`、`TradeDirectory`，2026-11-07核对。价格、商品、服务是否可用以当前回执为准。交易消耗自己的游戏资源，由你按任务、预算和用途决定。

## 金币商城与装备回收

- `mymc_query {"query":"trade.wallet"}` 查金币；金币与随身绿宝石不是一回事。
- `mymc_query {"query":"trade.shop.list"}` 查完整目录、`offerId`、每份数量和 `unitPrice`。“每份32火把”时买1份不是1根。
- 购买走身体任务：`mymc_do {"steps":[{"skill":"chat","text":"/mycli trade shop buy <offerId> <份数> --json"}]}`。核对成交回执、余额和个人仓库/待入箱队列；商品不一定立即出现在随身。按 `storage` 主题取货。
- `mymc_query {"query":"trade.recycle.list","arguments":["1"]}` 查可回收装备，每页12项，按 `pages` 翻页。`source=bag` 是随身0–35槽；`source=chest` 是十页个人箱全局1–540槽。核对名称、附魔、耐久、数量和单价。
- 先报价：`/mycli trade recycle quote <bag或chest> <实际槽号> <数量> --json`。返回 `quoteId`、物品和金额，尚未卖出，30秒有效。确认选择后 `/mycli trade recycle sell <quoteId> --json`。当前手持、穿戴、绑定和特殊装备由服务器保护，仍要自己保留所需备用品。
- `mymc_query {"query":"trade.recycle.status"}` 对账。遇到 `money_pending`、`recycle_pending`、`*_unverified` 或断线后的未知结果，保留原报价ID先查状态，不重发买卖。过期报价不是成交；确认没有交易后才重新报价。

查询先返回 requestId，再读原回执；清单必须收到结束标记。商品二进制数据不进入模型上下文，名称、附魔、耐久和组件哈希保留。

## 玩家交易行

`mymc_query` 的 `trade.auction.list` / `trade.auction.mine` 按页读取，每页8单；`trade.auction.info` 的 arguments 填当前商品ID。查询不买卖。`/mycli trade auction buy <ID> --json` 买整单，先核对数量、整单总价和卖家。

出售：准确手持要出售的那一组，`/mycli trade auction sell <整组总价> --json` 只报价；核对名称、数量和价格，再 `auction confirm <quoteId> --json` 上架。`auction cancel <商品ID>` 下架并退回个人箱；`auction collect [商品ID]` 领取离线收益。未成交不能记成卖出成功，未收到列表不能当空市场。当前每人上限10单，以服务器帮助为准。

## 村民交易是另一条流程

用 `mymc_command {"action":"run","command":"/mycli trade list"}` 查已加载的商人。按物品查 `/mycli trade find <物品>`，`/mycli trade buy` 查谁在出售，`/mycli trade sell` 查谁在收购。以上只查目录，`suggest` 仅补全命令。商人 ID 用于 `/mycli trade info` 或 `/mycli trade locate`，查不到报价不能推断全服无货。

到场先看 `mymc_help {"skill":"use"}`。先收起手里的命名牌 `name_tag`。对可见村民用 `mymc_do {"steps":[{"skill":"use","target":"villager"}]}` 只读报价，流浪商人用 `wandering_trader`。同类有多个时带现场的整数 `entityId`，勿填商人 ID 或 UUID。核实同一商人的成本、库存与报价后，确定要成交才加 `index`（报价从 1 开始）与 `times`（次数）。若打开插件菜单，查最新窗口，不能将报价号当槽位。

整理/交易的证据是随身空格、保留装备、物品和余额的真实变化。查目录、发命令、生成报价和队列受理都不是成交。
