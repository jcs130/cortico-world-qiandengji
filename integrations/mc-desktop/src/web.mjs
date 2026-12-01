const labels = {
  zh: {
    intro: '这里显示游戏动作的终态回执。目标是否完成需另行核实。',
    refresh: '刷新回执', loading: '正在读取回执…', empty: '还没有动作回执。',
    unavailable: '暂时无法读取回执，可以刷新重试。', loaded: count => `已读取 ${count} 条动作回执。`,
    kind: { task: '动作批次', method: '脚本' },
    phase: { completed: '已执行', partial: '部分执行', blocked: '受阻', cancelled: '已取消', superseded: '已被替代', rejected: '未受理' },
    outcome: { ok: '成功', noop: '无变更', partial: '部分执行', fail: '失败', skip: '已跳过', cut: '已中止' },
  },
  en: {
    intro: 'These receipts show how game actions ended. Goal completion is verified separately.',
    refresh: 'Refresh receipts', loading: 'Reading receipts…', empty: 'No action receipts yet.',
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

function mount(ctx) {
  const chinese = ctx.language?.startsWith('zh');
  const t = chinese ? labels.zh : labels.en;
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

export default { panels: { activity: { mount } } };
