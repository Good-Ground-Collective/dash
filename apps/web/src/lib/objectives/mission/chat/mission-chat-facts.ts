import { z } from 'zod';
import type { MissionChat } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { CharacterHue } from '#lib/theme/character-hue.ts';

const missionChatFactsPropsSchema = z.object({
  chat: z.custom<MissionChat>().nullable(),
});

/**
 * Who runs a mission, on what, what it has cost and whose reviews it trusts, as its chat tells it.
 * All `null` or empty without a chat.
 */
export class MissionChatFacts {
  /** `null` also once the agent was removed. */
  readonly agent: {
    id: string;
    name: string | null;
    hue: CharacterHue;
  } | null;
  /** `id` is `null` once the bench was removed; `name` is the one it had at the start. */
  readonly bench: { id: string | null; name: string } | null;
  /** `null` also for anyone but the person who started the mission, since tokens are personal. */
  readonly token: { id: string; label: string | null } | null;
  readonly spendUsd: number | null;
  readonly localNetwork: boolean;
  /** The logins whose reviews the mission trusts. */
  readonly reviewers: string[];
  readonly pausedAt: Date | null;

  constructor(props: z.input<typeof missionChatFactsPropsSchema>) {
    const { chat } = missionChatFactsPropsSchema.parse(props);
    const agentId = chat?.agentId ?? null;
    const tokenId = chat?.claudeTokenId ?? null;

    this.agent =
      chat === null || agentId === null
        ? null
        : { id: agentId, name: chat.agentName, hue: chat.agentHue };
    this.bench =
      chat === null ? null : { id: chat.benchId, name: chat.benchName };
    this.token =
      chat === null || tokenId === null
        ? null
        : { id: tokenId, label: chat.claudeTokenLabel };
    this.spendUsd = chat?.spendUsd ?? null;
    this.localNetwork = chat?.network === 'local';
    this.reviewers = chat?.trustedLogins ?? [];
    this.pausedAt = chat?.pausedAt ?? null;
  }
}
