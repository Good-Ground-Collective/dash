import type { TaskMission } from '#src/tasks/contracts/task-mission.ts';

/**
 * The first message of a mission chat. Starting from Dash is the owner's go-ahead, so the message
 * hands the orchestrate skill the command that records it, with the run settings as its arguments.
 */
export class MissionPrompt {
  static of(mission: TaskMission, notes: readonly string[] = []): string {
    const { scopeKind, scopeId, settings } = mission;
    const trust = settings.trustedLogins
      .map((login) => `--trust ${MissionPrompt.shellWord(login)}`)
      .join(' ');
    return [
      `Use the flight-rules orchestrate skill to run the ${scopeKind} ${scopeId} mission to the end.`,
      'The owner started it from Dash, and that is the go-ahead. Start it with:',
      `flight-rules mission start ${scopeKind} ${scopeId} ${trust} --base ${settings.baseBranch}`,
      "Don't ask for the go-ahead again. Ask every other question with ask_human.",
      ...notes,
    ].join('\n');
  }

  /** The name the mission's thread goes by. */
  static title(mission: TaskMission): string {
    return `Run the ${mission.scopeKind} ${mission.scopeId} mission`;
  }

  /** A bot's `[bot]` suffix is a glob to a shell, so it is quoted. */
  private static shellWord(login: string): string {
    return login.endsWith('[bot]') ? `'${login}'` : login;
  }
}
