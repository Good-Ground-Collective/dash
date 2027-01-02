import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { SessionFacts } from '#src/run/definitions/session-facts/session-facts.ts';
import type { ChatSession } from '#src/run/services/chat-session/chat-session.ts';
import type { MissionControls } from '#src/run/services/mission-controls/mission-controls.ts';

/** A chat run's session, with the owner's controls when it is a mission chat. */
export interface BuiltChat {
  chat: ChatSession;
  controls: MissionControls | null;
}

export interface ChatBuilder {
  /** The chat a `chat` start line asks for; `facts` are read later, as the session fills them. */
  build(start: StartLine, facts: SessionFacts): BuiltChat;
}
