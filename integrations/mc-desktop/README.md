# 桌宠联机助手

在 Coopanion 的气泡里打字，或按住说话键交代一件 Minecraft Java 里的事。同一个角色接到消息，通过已启用的联机 World 操作游戏，再根据实际回执从桌宠回答。[Coopanion v0.2.27](https://github.com/Pal-AI-Lab/Coopanion/releases/tag/v0.2.27)

## 安装到 Coopanion

这版使用 Coopanion v0.2.27（内置 Cortico v0.2.20），安装扩展需要 Node.js 22 或更新版本和 Corepack。Windows 上先打开 Coopanion 一次完成初始化，再从托盘退出，并在 `Coopanion.exe` 所在目录打开 PowerShell。安装命令会定位本实例的数据目录。Windows 便携 ZIP 首次安装扩展时，先在同一终端运行 `$env:pnpm_config_node_linker = 'hoisted'`，以便之后移动整个便携目录。Windows Steam 版可先运行 `$env:CORTICO_COMPANION_DATA = Join-Path $env:APPDATA 'Coopanion'` 以指向默认数据目录。

```powershell
$program = (Get-Location).Path
if (!(Test-Path -LiteralPath (Join-Path $program 'Coopanion.exe'))) {
    throw '请在 Coopanion.exe 所在目录打开 PowerShell。'
}
$data = Join-Path $program 'data'
if ($env:CORTICO_COMPANION_DATA) {
    $data = $env:CORTICO_COMPANION_DATA
} elseif (!(Test-Path -LiteralPath (Join-Path $data 'home')) -and $env:LOCALAPPDATA) {
    $recordPath = Join-Path $env:LOCALAPPDATA 'Coopanion/data-location.json'
    if (Test-Path -LiteralPath $recordPath) {
        $record = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json
        if ($record.program -eq $program -and $record.data) { $data = $record.data }
    }
}
if (!(Test-Path -LiteralPath (Join-Path $data 'home'))) {
    throw '请先完成这套 Coopanion 的初始化，或指定它当前使用的 CORTICO_COMPANION_DATA。'
}
$extensions = Join-Path $data 'extensions'
New-Item -ItemType Directory -Force -Path $extensions | Out-Null
$workspace = Join-Path $extensions 'pnpm-workspace.yaml'
if (!(Test-Path -LiteralPath $workspace)) { New-Item -ItemType File -Path $workspace | Out-Null }
$core = 'https://github.com/jcs130/minecraft-ai-friend/releases/download/agent-mc-world-v0.5.7-rc.160-preview.202/agent-mc-world-0.5.7-rc.160-preview.202.tgz'
$world = 'https://github.com/jcs130/cortico-world-qiandengji/releases/download/cortico-world-mc-task-agent-v0.1.0-rc.2/cortico-world-mc-task-agent-0.1.0-rc.2.tgz'
$desktop = 'https://github.com/jcs130/cortico-world-qiandengji/releases/download/cortico-world-mc-desktop-v0.1.0-rc.1/cortico-world-mc-desktop-0.1.0-rc.1.tgz'
corepack pnpm@11.28.6 --dir $extensions add $core $world $desktop
```

macOS 和 Linux 将相同三个归档 URL 安装到本实例数据目录下的 `extensions`。macOS 默认 `~/Library/Application Support/Coopanion`，Linux 默认 `${XDG_CONFIG_HOME:-$HOME/.config}/Coopanion`。若启动应用时使用 `CORTICO_COMPANION_DATA`，安装时用同一目录。先创建 `extensions/pnpm-workspace.yaml`，再运行 `corepack pnpm@11.28.6 --dir "扩展目录" add 核心归档URL 联机World归档URL 桌宠助手归档URL`。[Coopanion 数据目录设置](https://github.com/Pal-AI-Lab/Coopanion/blob/v0.2.27/app/main.cjs)

## 第一次使用

1. 重新打开 Coopanion，进设置的高级模式。若同一个游戏角色已由其他 Minecraft World 连接，先在 World 总览停用它。
2. 在「联机 Minecraft」选择千灯纪、TIG 小鱼服或自定义 Java 服务器，填写自己的账号。在 World 总览启用「联机 Minecraft」和「桌宠联机助手」，等待游戏连接显示就绪。[选服、密码和微软认证](../mc-task-agent/README.md#选服与入服)
3. 在桌宠气泡或「对话」页打字，例如“往东走三格，告诉我实际停在哪”。语音可用时，也可以在「语音输入」检查麦克风与说话键。官方默认是快速点一下左 Alt，再按住说话，松开即提交。 [桌宠语音说明](https://github.com/Pal-AI-Lab/Coopanion/blob/v0.2.27/packages/cortico-world-desktop-pet/README.md#语音输入)
4. 在「桌宠联机助手」的「Minecraft 回执」面板查看近期动作。受理表示已经进入游戏队列。完成、失败或取消以原生终态为准。需要确认最终位置时，角色还会查看游戏里的实际位置。

本扩展通过当前 Cortico 人格使用桌宠与游戏工具。日常聊天仍显示在桌宠，游戏内发言仍走游戏 World。回执工具 `mc_desktop_result` 按 `id` 与可选的 `cursor` 查找最近的原生回执。找不到结果时保留等待或未知，切服和重连后按原服务器及连接区分证据。一次 `goto` 完成只证明这次移动结束，探索村庄等目标应由游戏中的实际观察来确认。回执查询保留结构化状态和原因码；缺少具体原因时，可以结合原始游戏回执或当前现场确认。

## 形象、语音和直播

官方桌宠自带气泡、麦克风、可导入的形象包和 OBS 透明浏览器源。可米的 VRM、Drama 音色、唱歌和实际起声口型由个人形象包和可选演出扩展提供，各自独立配置。本联机助手只需要官方桌宠和联机 World。[官方桌宠功能与形象包](https://github.com/Pal-AI-Lab/Coopanion/blob/v0.2.27/packages/cortico-world-desktop-pet/README.md)

验收以实际游戏动作回执和桌宠气泡为准。原生窗口、真实麦克风和输出设备、OBS 实画、正式服务器账号及个人音色的听感需要在对应环境验证。
