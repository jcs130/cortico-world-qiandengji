import { describe, expect, it } from 'vitest';
import { MINECRAFT_TOOL_DECLS } from 'agent-mc-world/extension';
import { MYMC_GUIDE_TOPICS, readServerGuide } from '../src/server-guide.ts';
import { QIANDENGJI_SERVER_QUERIES } from '../integrations/qiandengji/engine/server-query.ts';

// Resolve references against the SDK used by this consumer. Keep the server's
// names and command semantics out of the generic Minecraft action catalog.
const actions = MINECRAFT_TOOL_DECLS.find(d => d.name === 'mc_do')!.parameters as {
  properties: { steps: { items: {properties: {skill: {enum: string[]}}} } };
};
const step = actions.properties.steps.items;
const skills = new Set<string>(step.properties.skill.enum);
const queries = new Set<string>(QIANDENGJI_SERVER_QUERIES.map(d => d.id));
const topics = new Set<string>(MYMC_GUIDE_TOPICS.map(t => t.id));

describe('executable references in the mounted server manuals', () => {
  it('keeps literal actions, read IDs and guide topics on their respective surfaces', () => {
    const seen = new Set<string>(), broken: string[] = [];
    for (const topic of topics) {
      const guide = readServerGuide(topic);
      expect(guide.failed).not.toBe(true);
      for (const [, key, value] of guide.text.matchAll(/"(skill|query|topic)"\s*:\s*"([a-z0-9_.-]+)"/gi)) {
        seen.add(key);
        const catalog = key === 'skill' ? skills : key === 'query' ? queries : topics;
        if (!catalog.has(value)) broken.push([topic,key,value].join('/'));
      }
    }
    expect([...seen].sort()).toEqual(['query','skill','topic']);
    expect(broken).toEqual([]);
  });

  it('separates the directory, visible offers and explicit purchases', () => {
    const text = readServerGuide('trade').text;
    expect(text).toContain('mymc_command {"action":"run","command":"/mycli trade list"}');
    expect(text).toContain('mymc_help {"skill":"use"}');
    expect(text).toContain('mymc_do {"steps":[{"skill":"use","target":"villager"}]}');
    expect(text).toContain('wandering_trader');
    expect(text).toContain('name_tag');
    expect(text).toContain('entityId');
    expect(text).toContain('从 1 开始');
    expect(text).toContain('插件菜单');
    for (const key of ['target','times','entityId','index']) expect(step.properties).toHaveProperty(key);
  });
});
