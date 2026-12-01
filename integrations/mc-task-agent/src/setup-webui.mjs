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

export default { panels: { account: { mount } } };
