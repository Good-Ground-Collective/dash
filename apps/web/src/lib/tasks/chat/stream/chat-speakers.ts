import type { CharacterHue } from '#lib/theme/character-hue.ts';

/** Who the agent's side of a chat is shown as. */
export interface ChatSpeaker {
  name: string;
  hue: CharacterHue;
}

/** Names the agent of a chat. */
export class ChatSpeakers {
  /**
   * The agent by its own name and hue, or the bench it runs on, in `neutral`, when it has no
   * name.
   */
  static of(props: {
    agentName: string | null;
    agentHue?: CharacterHue;
    benchName: string;
  }): ChatSpeaker {
    if (props.agentName === null) {
      return { name: props.benchName, hue: 'neutral' };
    }
    return { name: props.agentName, hue: props.agentHue ?? 'neutral' };
  }
}
