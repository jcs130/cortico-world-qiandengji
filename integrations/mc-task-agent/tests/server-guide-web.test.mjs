import assert from 'node:assert/strict';
import test from 'node:test';
import extension from '../src/setup-webui.mjs';

function node(tag, text = '') {
  return {
    tag,
    children: [],
    textContent: text,
    append(...children) { this.children.push(...children); },
  };
}

function preview(language) {
  const root = node('root');
  root.ownerDocument = { createElement: node, createTextNode: value => node('text', value) };
  const ctx = {
    language,
    root,
    ui: {
      sheet({ title, desc }) {
        const el = node('card');
        const body = node('body');
        el.append(node('h3', title), node('description', desc), body);
        return { el, body };
      },
    },
    invoke() { assert.fail('The server guide is static'); },
    interval() { assert.fail('The server guide does not schedule updates'); },
    setConfig() { assert.fail('Opening introductions must not change the server'); },
  };
  extension.panels.servers.mount(ctx);
  return root.children;
}

test('the static server guide explains the first game action and compares both presets before configuration', () => {
  const [steps, rpg, vanilla, custom] = preview('zh');
  assert.deepEqual([steps.tag, rpg.tag, vanilla.tag, custom.tag], ['ol', 'card', 'card', 'p']);
  assert.equal(steps.children.length, 3);
  assert.match(steps.children[2].textContent, /沿安全通路走一格.*Minecraft 回执/u);
  assert.match(rpg.children[0].textContent, /千灯纪.*RPG 模组服/u);
  assert.match(rpg.children[2].children[0].textContent, /私有 JSON 登录文件.*Java 1\.21\.1/u);
  assert.match(vanilla.children[0].textContent, /TIG.*Paper 原版玩法/u);
  assert.match(vanilla.children[1].textContent, /原版 Java 客户端/u);
  assert.match(custom.textContent, /自定义 Java 服务器/u);
});

test('the guide links to the first-party Qiandengji registration page and preserves the account panel', () => {
  const [, rpg, vanilla, custom] = preview('en');
  assert.match(rpg.children[0].textContent, /Modded RPG server/u);
  assert.match(vanilla.children[0].textContent, /Vanilla gameplay on Paper/u);
  assert.match(custom.textContent, /custom Java server/u);
  const links = rpg.children[2].children[1].children.filter(child => child.tag === 'a');
  assert.deepEqual(links.map(({ href, target, rel }) => ({ href, target, rel })), [
    { href: 'https://mc.kangqiang.site/agent-api.html#public-signup', target: '_blank', rel: 'noopener noreferrer' },
  ]);
  assert.equal(typeof extension.panels.account.mount, 'function');
});
