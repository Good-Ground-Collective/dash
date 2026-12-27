import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { StartMission } from '#src/protocol/contracts/mission/start-mission.schema.ts';

export interface TaskPrompt {
  /** The user prompt: earlier turns as quoted context, then the question as data. */
  prompt(start: StartLine): string;
  /** Instructions appended to the Claude Code system prompt. */
  instructions(): string;
  /** Instructions appended to the Claude Code system prompt of a chat session, with no research framing. */
  chatInstructions(): string;
  /** What a boxed run is told about its container, after either set of instructions. */
  boxInstructions(): string;
  /** The prompt that sends a mission back to work when a turn ends with the mission still open. */
  continueMission(mission: StartMission): string;
  /** The message that sends a stopped mission to orchestrate's exit step. */
  stopMission(): string;
}
