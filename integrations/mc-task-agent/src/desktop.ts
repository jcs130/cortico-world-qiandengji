import type { EventStoreReader, ToolDef } from 'cortico/core/types.ts';
import { findReceipt, listReceipts, validActionId } from './desktop-receipts.ts';

export const desktopGuide = 'For a desktop-pet message requesting an explicit Minecraft action, use the current game tools and reply through pet_say if available. Give a brief acknowledgement if useful. Wait for mc-task-agent.evidence with the original execution ID before reporting the result. The acceptance receipt is only the queue entry. Use mc_desktop_result to recover a missing terminal by exact ID. Do not repeat the action or relay unrelated game chat. Verify the user’s actual goal in the current world before declaring it complete.';

export const desktopResultTool = {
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

export function desktopReceiptQuery(store: EventStoreReader, scope: string, isCurrent: () => boolean): ToolDef {
  return {
    ...desktopResultTool,
    async handler(args) {
      if (!isCurrent()) return { text: 'Minecraft connection changed. Recheck the current scene.', failed: true };
      const { id, cursor } = args;
      if (!validActionId(id) || (cursor !== undefined
        && (typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 1))) {
        return { text: 'Use the exact Minecraft execution ID and, optionally, a positive event cursor.', failed: true };
      }
      return { text: JSON.stringify(findReceipt(store, scope, id, cursor)) };
    },
  };
}

export { listReceipts };
