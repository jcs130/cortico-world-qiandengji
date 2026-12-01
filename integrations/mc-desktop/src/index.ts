import { fileURLToPath } from 'node:url';
import type { ToolDef, World, WorldHost } from 'cortico/core/types.ts';
import type { WorldDefinition } from 'cortico/world.ts';
import { findReceipt, listReceipts, validActionId } from './receipts.ts';

const promptPath = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
const resultTool = {
  name: 'mc_desktop_result',
  description: 'Read a native Minecraft terminal receipt by the exact execution ID returned by a game tool. An optional event cursor selects one exact receipt. Unknown means no matching terminal has been verified. This does not poll, move, or verify the whole goal.',
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', minLength: 1, maxLength: 128 },
      cursor: { type: 'integer', minimum: 1 },
    },
    required: ['id'],
    additionalProperties: false,
  },
  tags: ['read'] as const,
};

const definition: WorldDefinition<{ enabled: boolean }> = {
  id: 'mc-desktop',
  label: '桌宠联机助手',
  defaults: () => ({ enabled: false }),
  describe: { tools: [resultTool], events: [] },
  create(context): World {
    let host: WorldHost | undefined;

    return {
      id: context.id,
      envPromptVars: () => ({}),
      tools: () => [{
        ...resultTool,
        async handler(args) {
          const id = args.id;
          const cursor = args.cursor;
          if (!validActionId(id) || (cursor !== undefined
            && (typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 1))) {
            return { text: 'Use the exact Minecraft execution ID and, optionally, a positive event cursor.', failed: true };
          }
          if (!host) return { text: 'Minecraft receipt store is unavailable.', failed: true };
          return { text: JSON.stringify(findReceipt(host.store, id, cursor)) };
        },
      } satisfies ToolDef],
      webUi(language) {
        const zh = !language || language.startsWith('zh');
        return {
          label: zh ? '桌宠联机助手' : 'Desktop Minecraft companion',
          panels: [{ id: 'activity', title: zh ? 'Minecraft 回执' : 'Minecraft receipts' }],
          promptDocs: [{
            key: 'worlds.mc-desktop.envPrompt', title: 'Desktop Minecraft companion',
            description: 'Use the desktop pet and Minecraft in the same conversation.', role: 'envPrompt', path: promptPath,
          }],
          async invoke(panel, method, args) {
            if (panel !== 'activity' || method !== 'list' || args.length !== 0) throw new Error('Unknown Minecraft receipt panel method.');
            return { receipts: host ? listReceipts(host.store) : [] };
          },
        };
      },
      async start(worldHost) { host = worldHost; },
      async stop() { host = undefined; },
    };
  },
};

export default definition;
