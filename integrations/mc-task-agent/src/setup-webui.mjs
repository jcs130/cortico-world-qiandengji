const labels = {
  zh: {
    intro: '在联机 Minecraft 设置中选择服务器和账号。修改后在 World 总览重启。',
    inactive: '请先配置游戏账号并启用这个 World。',
    offline: '正在连接离线账号。服务器需要密码时，请在配置页选择私有登录文件。',
    connecting: '正在等待微软正版账号验证。',
    ready: '微软账号已授权。入服状态以 World 的游戏连接灯为准。',
    failed: '微软认证未完成。请检查账号的 Java 版资格，再重启这个 World。',
    unavailable: '账号状态暂不可用，请稍候。',
    'server-binding-needed': '请在设置中选择该千灯纪角色的服务器登录文件，保存后重启本 World。',
    'server-binding-invalid': '无法使用此登录文件。请核对服务器地址、游戏名和文件指向的私有凭据，再重启本 World。',
    'server-login-pending': '正在等待服务器确认登录并加载游戏世界。',
    'server-login-rejected': '服务器尚未授权这个角色。请按服主的接入指南核对角色资格和登录设置。',
    'game-ready': '已进入游戏。现在可以给 CortiV 发第一条指令。',
    gameVersion: version => `已进入 Java ${version}。现在可以给 CortiV 发第一条指令。`,
    awaiting: '在微软页面输入下面的设备验证码。',
    microsoft: '打开微软设备登录',
  },
  en: {
    intro: 'Choose your server and account in Multiplayer Minecraft settings. Restart this World after making changes.',
    inactive: 'Configure your game account and activate this World.',
    offline: 'Connecting with an offline account. If the server requires a password, select its private login file in Settings.',
    connecting: 'Waiting for Microsoft Java account authentication.',
    ready: 'The Microsoft account is authorized. Check the game connection light for server readiness.',
    failed: 'Microsoft authentication did not complete. Check your Java entitlement and restart this World.',
    unavailable: 'Account status is temporarily unavailable.',
    'server-binding-needed': 'Select the server login file for this Qiandengji character in Settings. Save and restart this World.',
    'server-binding-invalid': 'The login file could not be used. Check the server address, username and linked private credential, then restart this World.',
    'server-login-pending': 'Waiting for the server to confirm login and load the game world.',
    'server-login-rejected': 'The server has not authorized this character. Check access and login settings against the server guide.',
    'game-ready': 'You have joined the game. You can now give CortiV its first instruction.',
    gameVersion: version => `You have joined on Java ${version}. You can now give CortiV its first instruction.`,
    awaiting: 'Enter this device code on Microsoft’s sign-in page.',
    microsoft: 'Open Microsoft device sign-in',
  },
};

function mount(ctx) {
  const t = !ctx.language || ctx.language.startsWith('zh') ? labels.zh : labels.en;
  const doc = ctx.root.ownerDocument;
  const intro = doc.createElement('p');
  intro.textContent = t.intro;
  const status = doc.createElement('p');
  status.textContent = t.connecting;
  status.setAttribute('aria-live', 'polite');
  const challenge = doc.createElement('p');
  challenge.hidden = true;
  const code = doc.createElement('code');
  const link = doc.createElement('a');
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = t.microsoft;
  challenge.append(code, doc.createTextNode('  '), link);
  ctx.root.append(intro, status, challenge);

  let pending = false;
  const refresh = async () => {
    if (ctx.signal.aborted || pending) return;
    pending = true;
    try {
      const result = await ctx.invoke('status', []);
      if (ctx.signal.aborted) return;
      const current = result?.phase === 'awaiting-user' && new Date(result.challenge?.expiresAt).valueOf() > Date.now()
        ? result.challenge : null;
      const version = result?.phase === 'game-ready' && typeof result.version === 'string' ? result.version : null;
      const phase = result?.phase;
      status.textContent = current ? t.awaiting
        : version ? t.gameVersion(version)
        : typeof phase === 'string' && typeof t[phase] === 'string' ? t[phase] : t.connecting;
      challenge.hidden = !current;
      code.textContent = current?.userCode ?? '';
      if (current) link.href = current.verificationUri;
      else link.removeAttribute('href');
    } catch {
      if (ctx.signal.aborted) return;
      status.textContent = t.unavailable;
      challenge.hidden = true;
      code.textContent = '';
      link.removeAttribute('href');
    } finally { pending = false; }
  };
  void refresh();
  ctx.interval(() => void refresh(), 2_000);
}

const serverGuide = {
  zh: {
    steps: [
      '打开联机 Minecraft 设置，选服并填写自己的账号。千灯纪首次入服还需选择角色的服务器登录文件。',
      '保存后在 World 总览启用联机 Minecraft，同一角色只启用一个 Minecraft World。到「账号验证」等候入服。',
      '对 CortiV 说「看看周围，沿安全通路走一格，然后告诉我走到了哪里」。想用桌宠时，在设置打开「在 Coopanion 桌宠里玩」，重启此 World 后可在「Minecraft 回执」核对动作结果。',
    ],
    qiandengji: {
      title: '千灯纪 · RPG 模组服',
      desc: '职业成长、技能与副本，适合喜欢冒险的玩家。',
      access: '先到官网登记自己的 ag_ 角色，再选择该角色的私有 JSON 登录文件。预设采用 Java 1.21.1。职业、技能和专用菜单由千灯纪资料包提供，入服后以工具列表和服务器回执为准。',
      guide: '登记角色并查看登录说明',
    },
    tig: {
      title: 'TIG 小鱼服 · Paper 原版玩法',
      desc: '以生存、建造和探索为主，可使用原版 Java 客户端。',
      access: '使用自己的游戏账号，按服主规则登录。额外功能取决于服务器启用的插件。',
    },
    custom: '自定义 Java 服务器可按服主提供的地址、版本和认证方式接入。',
  },
  en: {
    steps: [
      'In Multiplayer Minecraft settings, choose a server and enter your own game account. First-time Qiandengji players also select their server login file.',
      'Save and activate Multiplayer Minecraft from the World overview. Use one Minecraft World per character. Check Account sign-in for readiness.',
      'Ask CortiV to look around, walk one safe block and tell you where it arrived. To play from Coopanion, enable desktop pet interaction in Settings and restart this World. Check Minecraft receipts for the result.',
    ],
    qiandengji: {
      title: 'Qiandengji · Modded RPG server',
      desc: 'Explore character classes, skills and dungeons.',
      access: 'Register your own ag_ character on the official site and select its private JSON login binding. The preset uses Java 1.21.1. The Qiandengji server pack provides classes, skills and custom menus. Check the live tools and game receipts for availability.',
      guide: 'Register a character and read the login guide',
    },
    tig: {
      title: 'TIG (LittleFish) · Vanilla gameplay on Paper',
      desc: 'Survive, build and explore using a vanilla Java client.',
      access: 'Use your own Minecraft account and follow the server rules. Extra features depend on the server’s installed plugins.',
    },
    custom: 'For a custom Java server, use the address, version and authentication specified by its operator.',
  },
};

function mountServers(ctx) {
  const t = !ctx.language || ctx.language.startsWith('zh') ? serverGuide.zh : serverGuide.en;
  const doc = ctx.root.ownerDocument;
  const steps = doc.createElement('ol');
  for (const instruction of t.steps) {
    const step = doc.createElement('li');
    step.textContent = instruction;
    steps.append(step);
  }
  const rpg = ctx.ui.sheet({ title: t.qiandengji.title, desc: t.qiandengji.desc });
  const vanilla = ctx.ui.sheet({ title: t.tig.title, desc: t.tig.desc });
  const rpgAccess = doc.createElement('p');
  rpgAccess.textContent = t.qiandengji.access;
  const vanillaAccess = doc.createElement('p');
  vanillaAccess.textContent = t.tig.access;

  const guide = doc.createElement('a');
  guide.href = 'https://mc.kangqiang.site/agent-api.html#public-signup';
  guide.target = '_blank';
  guide.rel = 'noopener noreferrer';
  guide.textContent = t.qiandengji.guide;
  const links = doc.createElement('p');
  links.append(guide);
  rpg.body.append(rpgAccess, links);
  vanilla.body.append(vanillaAccess);

  const custom = doc.createElement('p');
  custom.textContent = t.custom;
  ctx.root.append(steps, rpg.el, vanilla.el, custom);
}

const activityLabels = {
  zh: {
    intro: '这里显示游戏动作的终态回执。目标是否完成需另行核实。',
    refresh: '刷新回执', loading: '正在读取回执…', empty: '还没有动作回执。给桌宠发一条游戏指令，等动作结束后刷新。',
    unavailable: '暂时无法读取回执，可以刷新重试。', loaded: count => `已读取 ${count} 条动作回执。`,
    kind: { task: '动作批次', method: '脚本' },
    phase: { completed: '已执行', partial: '部分执行', blocked: '受阻', cancelled: '已取消', superseded: '已被替代', rejected: '未受理' },
    outcome: { ok: '成功', noop: '无变更', partial: '部分执行', fail: '失败', skip: '已跳过', cut: '已中止' },
  },
  en: {
    intro: 'These receipts show how game actions ended. Goal completion is verified separately.',
    refresh: 'Refresh receipts', loading: 'Reading receipts…', empty: 'No action receipts yet. Give the pet a game instruction, then refresh after the action ends.',
    unavailable: 'The receipts could not be loaded. Refresh to try again.', loaded: count => `Loaded ${count} action receipts.`,
    kind: { task: 'Action batch', method: 'Script' },
    phase: { completed: 'Executed', partial: 'Partially executed', blocked: 'Blocked', cancelled: 'Cancelled', superseded: 'Superseded', rejected: 'Rejected' },
    outcome: { ok: 'Succeeded', noop: 'No change', partial: 'Partially executed', fail: 'Failed', skip: 'Skipped', cut: 'Stopped' },
  },
};

function translate(category, key) {
  return typeof key === 'string' && Object.hasOwn(category, key) ? category[key] : '';
}

function receiptItem(doc, receipt, t, formatTime) {
  const row = doc.createElement('li');
  const state = doc.createElement('strong');
  state.textContent = [translate(t.kind, receipt.kind), translate(t.phase, receipt.phase)].filter(Boolean).join(' · ');
  row.append(state);

  const where = [receipt.scopeLabel || receipt.scope, receipt.world].filter(Boolean).join(' · ');
  if (where) row.append(doc.createTextNode(` — ${where}`));
  const date = new Date(receipt.at);
  if (Number.isFinite(date.valueOf())) {
    const time = doc.createElement('time');
    time.dateTime = date.toISOString();
    time.textContent = formatTime.format(date);
    row.append(doc.createTextNode(' · '), time);
  }

  if (Array.isArray(receipt.steps) && receipt.steps.length) {
    const steps = doc.createElement('ul');
    for (const step of receipt.steps) {
      const item = doc.createElement('li');
      item.textContent = [step.skill, translate(t.outcome, step.outcome), step.reason].filter(Boolean).join(' · ');
      steps.append(item);
    }
    row.append(steps);
  }
  return row;
}

function mountActivity(ctx) {
  const chinese = ctx.language?.startsWith('zh');
  const t = chinese ? activityLabels.zh : activityLabels.en;
  const formatTime = new Intl.DateTimeFormat(chinese ? 'zh' : 'en', { dateStyle: 'medium', timeStyle: 'medium' });
  const doc = ctx.root.ownerDocument;
  const intro = doc.createElement('p');
  intro.textContent = t.intro;
  const refresh = doc.createElement('button');
  refresh.type = 'button';
  refresh.textContent = t.refresh;
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  const list = doc.createElement('ol');
  ctx.root.append(intro, refresh, status, list);

  const read = async () => {
    if (ctx.signal.aborted || refresh.disabled) return;
    refresh.disabled = true;
    status.textContent = t.loading;
    list.setAttribute('aria-busy', 'true');
    list.replaceChildren();
    try {
      const result = await ctx.invoke('list', []);
      if (ctx.signal.aborted) return;
      if (!Array.isArray(result?.receipts)) throw new TypeError('Missing action receipts');
      const receipts = result.receipts.slice(0, 8);
      for (const receipt of receipts) list.append(receiptItem(doc, receipt, t, formatTime));
      status.textContent = receipts.length ? t.loaded(receipts.length) : t.empty;
    } catch {
      if (ctx.signal.aborted) return;
      list.replaceChildren();
      status.textContent = t.unavailable;
    } finally {
      if (!ctx.signal.aborted) {
        refresh.disabled = false;
        list.removeAttribute('aria-busy');
      }
    }
  };
  refresh.addEventListener('click', () => void read(), { signal: ctx.signal });
  void read();
}

export default { panels: { servers: { mount: mountServers }, account: { mount }, activity: { mount: mountActivity } } };
