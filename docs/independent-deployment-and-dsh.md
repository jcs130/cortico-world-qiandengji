# 从空环境验证 MC 核心并适配 DSH

本次交付固定到 2026-12-13 的候选版本，使用 Node.js 24。以下链接均为云端资源。宿主机提供凭据、模型与身份，测试请用独立账号和独立数据目录。不要从其他机器复制登录态、记忆、学习分数或插件缓存。只验证 DSH 时，无需安装 Cortico 或主播插件。

## 一、下载与核对

| 组件 | 固定来源 | SHA-256 |
| --- | --- | --- |
| 通用 MC 核心 [源码](https://github.com/jcs130/minecraft-ai-friend/tree/d9ee112aa5012a6f3a0bdd44f4fc4330ffb32883/packages/agent-mc-world) | [agent-mc-world-0.5.7-rc.160-preview.353.tgz](https://github.com/jcs130/minecraft-ai-friend/releases/download/agent-mc-world-v0.5.7-rc.160-preview.353/agent-mc-world-0.5.7-rc.160-preview.353.tgz) | `6edbc8649150eced4c103dc7ac73f5ab2a17be6d2593260fd6eccea1d79d613d` |
| Cortico 联机 World，物理内嵌同版核心 | [cortico-world-mc-task-agent-0.1.0-rc.149.tgz](https://github.com/jcs130/cortico-world-qiandengji/releases/download/cortico-world-mc-task-agent-v0.1.0-rc.149/cortico-world-mc-task-agent-0.1.0-rc.149.tgz) | `a7a16c5fd3d9b6e9e50b6ae8c9b16cfeee9eedff673c516e8401339d3fcdd92c` |
| 可选的独立千灯纪资料包 | [agent-mc-qiandengji-0.5.0-rc.50-preview.110.tgz](https://github.com/jcs130/cortico-world-qiandengji/releases/download/cortico-world-mc-task-agent-v0.1.0-rc.149/agent-mc-qiandengji-0.5.0-rc.50-preview.110.tgz) | `9d66bb46cbe59f8965a0a1b243bfebc0eecbd03e5bcef4f848c41438aaa34482` |
| 可选新版网页渲染器 [源码](https://github.com/jcs130/mc-visual-console/tree/9ad6dad35012773395c6e64496be8df239f19f58) | [renderer-overlay-9ad6dad3.tgz](https://github.com/jcs130/mc-visual-console/releases/download/renderer-overlay-9ad6dad3/renderer-overlay-9ad6dad3.tgz) | `5a7fce719eb3f726518350f0a09699de989b0569302d7ac8615e4b8c077cbd41` |
| 无登录检查脚本 | [verify-external.mjs](https://github.com/jcs130/minecraft-ai-friend/releases/download/agent-mc-world-v0.5.7-rc.160-preview.353/verify-external.mjs) | `1465a0ed2ea2198d8b246e4afa52b29d972c5e2731d1ba59283a198239292d64` |

用 `Get-FileHash -Algorithm SHA256` 或 `sha256sum` 对照后再安装。预发行包来自 GitHub Releases。请保留归档原字节以便复验。

在空目录放核心 tgz 和检查脚本，运行以下命令。检查过程不启动角色。

```sh
npm init -y
npm install --ignore-scripts --no-audit --no-fund ./agent-mc-world-0.5.7-rc.160-preview.353.tgz
node verify-external.mjs
```

另建空目录，只放 World tgz 和同一个检查脚本，避免顶层 SDK 遮住内嵌依赖缺失。

```sh
npm init -y
npm install --ignore-scripts --no-audit --no-fund ./cortico-world-mc-task-agent-0.1.0-rc.149.tgz
node verify-external.mjs --world
```

以上是无登录验包。实际宿主按平台安装所需原生依赖，包括依赖它的 Viewer 所需的 canvas。Cortico 对照基线用 [自有 fork 的 05a42585](https://github.com/jcs130/Cortico/tree/05a42585efb6e6478acf1abae1145a5e858879d2)，pnpm 11.28.6，运行 `pnpm install --frozen-lockfile`、`pnpm run typecheck`、`pnpm test` 及 `pnpm check:extension <已解包且装齐依赖的扩展目录>`。配置只启用需要的服务器档案。World 的 [安装说明](../integrations/mc-task-agent/README.md) 适用于 Cortico。

核心已带兼容的 Web Console 和 Viewer。要验证新版蓝图、运镜、语音时序与光影，在新的空目录中先解出核心的完整 Viewer，再叠加已验证的浏览器文件。保留 .objects 和 versions，不能把覆盖包单独当作资产目录。Windows 下使用 tar.exe。以下命令在第一个 SDK 测试目录中运行。

```sh
mkdir viewer-test
tar -xzf agent-mc-world-0.5.7-rc.160-preview.353.tgz -C viewer-test --strip-components=5 package/dist/runtime/dist/viewer
tar -xzf renderer-overlay-9ad6dad3.tgz -C viewer-test
```

将环境变量 `VIEWER_CHECK_ROOT` 设为 viewer-test 的绝对路径，再运行 `node verify-external.mjs`。验证后把对应档案的 `viewerAssetsDir` 指向此完整目录。覆盖范围为 Java 1.21.1 和 1.21.11 的网页层，沿用基础纹理、mesher 和声音，不含私人角色资源。实测各视角、3D 蓝图差异、物品和语音。接口通过和浏览器真实播放分别记录。

## 二、DSH 更新任务

从 [jcs130/dsh-minecraft-agent](https://github.com/jcs130/dsh-minecraft-agent) 的最新 main 开分支。交接时的 [bcaf5b34](https://github.com/jcs130/dsh-minecraft-agent/tree/bcaf5b345dd603992d736e7b6598cd431f8fe7f0) 是 0.3.0-rc.35。先 fetch。如远端已有更新，先检查变更再整合。

1. 现有 src/managed-core.mjs 锁定 preview.224，package.json 的普通依赖还在 0.5.7-rc.153，可选资料包为 0.5.0-rc.49。分别检查源码安装、托管运行和打包后默认核心的实际解析路径。更新 MANAGED_CORE_VERSION、MANAGED_CORE_SOURCE_SHA256、安装文档、版本、测试与锁文件。注意 GitHub tgz 依赖声明是 URL，打包脚本校验的是包内版本号和锁文件 SHA-512，勿把 URL 当版本号或跳过校验。核对 zod 4.6.6 和 vec3 0.2.0。
2. 复用核心公开出口 agent-mc-world/client、agent-mc-world/decisions、agent-mc-world/learning。目标任务在同一个已连接身体上运行。使用自己的 taskAgent.decide，按原 ID 跟踪、取消与查询终态。保留直接控制、脚本、事件流和独立查询。不要启动第二个身体或复制 Cortico 主循环。通用修复回核心，千灯纪协议只在该服显式启用。普通 Java 服、独立资料包和自定义档案互相隔离。
3. 核对 DSH 宿主版本与插件 engines.dsh。执行 npm run build 生成 lib/plugins/managed-core.mjs，跑 npm test。使用 Node 24 执行以下命令，两个输入都是同一份已校验的 .353 包。

```sh
npm run pack:managed -- ./agent-mc-world-0.5.7-rc.160-preview.353.tgz ./out ./agent-mc-world-0.5.7-rc.160-preview.353.tgz
node scripts/verify-installed-core.mjs <绝对路径的独立DSH配置目录> --require-managed-core
```

第二条在把新包安装到独立的 DSH profile 后执行。启用千灯纪再加 --require-server-pack。需要做到 assets/managed-core/package 和 node_modules/agent-mc-world 均含 dist/runtime/dist 下的 client-console 与 viewer，核对 manifest.viewerIncluded、版本、摘要，实际打开面板和 3D 画面。验证缺少 Viewer、校验值错误时拒收。

## 三、系统一、主模型与 Harness² 分开接入

- 系统一是闭集快速决策，接 createDecisionPort。优先接部署者提供的 StartLux / Jev 类专用接口。本轮实测基线为 native、StartLux-Decision-v1.1-2B-Instant、端点后缀 /v1/systemone、2000ms、战斗 shadow。shadow 只评估，不接管动作。云端 jev-latest 等候选必须独立验证协议、鉴权、候选 ID、置信度和延时。不能只看模型目录就宣称可用。不要将通用聊天模型或 Harness² 的编程模型当成系统一默认值。
- 日常模型与异步学习分别由宿主注入。按独立环境显式配置模型和凭据，不把密钥写入仓库。使用 Responses 的模型保持其协议，不隐式切换。模型对照中 Sol 与 Astra 是学习候选，未作为已部署路由。
- [Harness² 文档](https://github.com/jcs130/minecraft-ai-friend/blob/d9ee112aa5012a6f3a0bdd44f4fc4330ffb32883/packages/agent-mc-world/docs/harness2.md) 及 [Google 固定版本](https://github.com/google-research/harness2/tree/1cfe254e8d25b15f37048c3730134686abe60335)。可选独立 Linux Python 3.12+，Windows 走 WSL。安装核心 bridges/harness2/requirements.txt，再用同一解释器运行 worker.py --check。模型由宿主提供。不开启时基础游戏不应依赖 Python。Cortico 可参考 [practice.ts](../integrations/mc-task-agent/src/practice.ts)、[recovery.ts](../integrations/mc-task-agent/src/recovery.ts) 和 [事件接线](../integrations/mc-task-agent/src/index.ts)。在部署的 runtime/mc-harness2.json 配置 enabled、python、workspace、Windows 的 distro，自动训练另开 autoRecovery，实服采纳另开 adoptRecovery。路径由操作者设置。DSH 复用 SDK 能力，配置由 DSH 管理。
- 显式练习用 Harness2PracticeService 和 Harness2Runner，验证地上捡原木与采集方块两种来源都净增一块。自动恢复用 RecoveryLoop 和 harnessRecoveryTrainer，只消费带真实 evidence 的不同任务终态。同服务器、账号、角色及实际世界隔离，切服时 close。15 分钟内同类失败两次启动，单作用域每小时至多三次，每次最多六次模型调用、八次回放和 150 秒。自动优化对象是取证顺序，用户的身体仍由前台决策控制。离线通过不等于实服成功，后续两个独立匹配终态有真实效果且宿主同意才允许 adopted，再遇同类场景出现 reused 才证明复用。测试重复回执、取消、跳过冲突、无变化、跨世界和负反馈撤回。不要回放破坏性动作或写入模拟成功。
- 最后提交各仓库基线、实际导入版本、包 SHA、测试计数、实服目标完成证据、系统一耗时与应用状态、失败样例，以及没验证到的项目。没有实服样本的项目明确标为待验证。
