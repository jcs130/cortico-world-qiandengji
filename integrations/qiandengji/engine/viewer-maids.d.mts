import type { ViewerMaidBridge, ViewerServerProtocol } from 'agent-mc-world/extension';
import type { MaidReply } from './maid-port.mjs';

type ViewerBot = Parameters<NonNullable<ViewerServerProtocol['createMaids']>>[0];

export function seedMaidReply(bot: ViewerBot | null | undefined, reply: MaidReply): void;

export function createViewerMaidBridge(
  bot: ViewerBot,
  options?: {
    assetsDir?: string;
    onChat?: (msg: { kind: string; sender?: string; body?: string; text: string; senderKind?: string }) => void;
    now?: () => number;
  },
): ViewerMaidBridge;
