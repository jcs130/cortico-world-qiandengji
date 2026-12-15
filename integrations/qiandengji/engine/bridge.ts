import type { MinecraftBot as Bot } from 'agent-mc-world/extension';
import { Bridge, type BridgeOptions } from 'agent-mc-world/extension';
import type { ProtectReply } from 'agent-mc-world/extension';
import { AgentFriendProtection } from './agentfriend-protection.ts';
import { BREAK_ACL_CHANNEL } from 'agent-mc-world/extension';
import { parseSkillsPayload, VIEWER_STATE_CHANNEL, serverViewerProtocol } from './viewer-state.ts';
import { advertiseAgentIdentity } from './server-identity.ts';
export class QiandengjiBridge extends Bridge {
  constructor(options: BridgeOptions) {
    super({ ...options, protectionChannel: BREAK_ACL_CHANNEL, onServerReady(bot, reconnect) {
      if (!advertiseAgentIdentity(bot._client, reconnect)) options.log.warn('Qiandengji identity announcement failed');
      options.onServerReady?.(bot, reconnect);
    } });
  }
  private liveGuard?: {bot:Bot;guard:AgentFriendProtection};
  protected override createProtectionPort(bot: Bot, reply: (reply: ProtectReply) => void) {
    const guard=new AgentFriendProtection(bot,reply);
    this.liveGuard={bot,guard};
    return guard;
  }
  learnDenial(bot:Bot,incident:Parameters<AgentFriendProtection['learnDenial']>[0]){
    return this.liveGuard?.bot===bot&&this.bot===bot&&this.liveGuard.guard.learnDenial(incident);
  }
  protected override attachServerProtocols(bot: Bot, gen: number) {     this.agentMana = undefined;
    const onAgentState = (packet: { channel?: unknown; data?: unknown }) => {
      if (packet.channel !== VIEWER_STATE_CHANNEL || this._bot !== bot || this.generation !== gen) return;
      const state = parseSkillsPayload(packet.channel, packet.data);
      if (state) this.agentMana = state.mana;
    };
    bot._client.on('custom_payload', onAgentState);
    this.bagFor(gen).register('agent-state', () => { bot._client.off('custom_payload', onAgentState); });
    bot.on('death', () => { if (this._bot === bot && this.generation === gen) this.agentMana = null; });
 }
  protected override viewerServerProtocol() { return serverViewerProtocol; }
}
