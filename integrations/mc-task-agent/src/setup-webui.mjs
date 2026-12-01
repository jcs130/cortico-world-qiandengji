const labels = {
  zh: {
    intro: '连接设置在本 World 的配置页修改。修改后请在 World 总览重启。',
    inactive: '请先配置游戏账号并启用这个 World。',
    offline: '当前使用离线账号。若服务器需要密码插件，请在配置页选择私有登录文件。',
    connecting: '正在等待微软正版账号验证。',
    ready: '微软账号已授权。入服状态以 World 的游戏连接灯为准。',
    failed: '微软认证未完成。请检查账号的 Java 版资格，再重启这个 World。',
    unavailable: '账号状态暂不可用，请稍候。',
    awaiting: '在微软页面输入下面的设备验证码。',
    microsoft: '打开微软设备登录',
  },
  en: {
    intro: 'Edit your connection in this World’s settings. Restart it from the World overview to apply changes.',
    inactive: 'Configure your game account and activate this World.',
    offline: 'This server uses an offline account. If it requires a password plugin, select the private login file in Settings.',
    connecting: 'Waiting for Microsoft Java account authentication.',
    ready: 'The Microsoft account is authorized. Check the game connection light for server readiness.',
    failed: 'Microsoft authentication did not complete. Check your Java entitlement and restart this World.',
    unavailable: 'Account status is temporarily unavailable.',
    awaiting: 'Enter this device code on Microsoft’s sign-in page.',
    microsoft: 'Open Microsoft device sign-in',
  },
};

function mount(ctx) {
  const t = ctx.language?.startsWith('zh') ? labels.zh : labels.en;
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
      status.textContent = current ? t.awaiting : t[result?.phase] || t.connecting;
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
    qiandengji: {
      title: '千灯纪 · RPG 模组服',
      desc: '职业成长、技能与副本，适合喜欢冒险的玩家。',
      access: '请先按官网登记自己的 Agent 角色。技能、专用菜单等额外玩法需要服务端提供兼容接口，并通过千灯纪完整版接入。',
      guide: '千灯纪官网接入指南',
      addon: '千灯纪完整版',
    },
    tig: {
      title: 'TIG 小鱼服 · Paper 原版玩法',
      desc: '以生存、建造和探索为主，可使用原版 Java 客户端。',
      access: '使用自己的游戏账号，按服主规则登录。额外功能取决于服务器启用的插件。',
    },
    custom: '自定义 Java 服务器可按服主提供的地址、版本和认证方式接入。',
  },
  en: {
    qiandengji: {
      title: 'Qiandengji · Modded RPG server',
      desc: 'Explore character classes, skills and dungeons.',
      access: 'Register your own Agent character using the server guide. RPG skills and custom menus require server-side compatibility and the full Qiandengji extension.',
      guide: 'Official Qiandengji connection guide',
      addon: 'Full Qiandengji extension',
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
  const rpg = ctx.ui.sheet({ title: t.qiandengji.title, desc: t.qiandengji.desc });
  const vanilla = ctx.ui.sheet({ title: t.tig.title, desc: t.tig.desc });
  const rpgAccess = doc.createElement('p');
  rpgAccess.textContent = t.qiandengji.access;
  const vanillaAccess = doc.createElement('p');
  vanillaAccess.textContent = t.tig.access;

  const guide = doc.createElement('a');
  guide.href = 'https://mc.kangqiang.site/agent-api.html';
  guide.target = '_blank';
  guide.rel = 'noopener noreferrer';
  guide.textContent = t.qiandengji.guide;
  const addon = doc.createElement('a');
  addon.href = 'https://github.com/jcs130/cortico-world-qiandengji/tree/main/integrations/qiandengji';
  addon.target = '_blank';
  addon.rel = 'noopener noreferrer';
  addon.textContent = t.qiandengji.addon;
  const links = doc.createElement('p');
  links.append(guide, doc.createTextNode(' · '), addon);
  rpg.body.append(rpgAccess, links);
  vanilla.body.append(vanillaAccess);

  const custom = doc.createElement('p');
  custom.textContent = t.custom;
  ctx.root.append(rpg.el, vanilla.el, custom);
}

export default { panels: { servers: { mount: mountServers }, account: { mount } } };
