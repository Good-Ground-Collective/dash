import type { ObjectiveMissionMatch } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';

type PreparedScope = Pick<ObjectiveMissionMatch, 'scopeKind' | 'scopeId'>;

/** The first message of a preparation chat, which asks the agent to get an objective ready for a mission. */
export class PreparationPrompt {
  static of(props: {
    scope: PreparedScope;
    url: string;
    /** Repositories of the open epics besides the one the chat works in. */
    otherRepositories: readonly string[];
    notes?: readonly string[];
  }): string {
    const { scope, url, otherRepositories, notes = [] } = props;
    const others =
      otherRepositories.length === 0
        ? []
        : [`Its open epics are also in ${otherRepositories.join(', ')}.`];
    return [
      `Get ${scope.scopeKind} ${scope.scopeId} ready for a mission: ${url}`,
      ...others,
      'Read it and its tickets, then tell me what is missing.',
      "If it isn't clear enough to build, use the flight-rules new skill. If it needs tickets, use the flight-rules break-down-work skill, once for each epic that has none. If tickets block each other in a loop, propose a fix.",
      'Run those skills with allowHumanQuestions: true. Ask me here in the chat, not with ask_human.',
      "Write nothing to the tracker until I agree. Stop when the work is ready, and don't start the mission.",
      ...notes,
    ].join('\n');
  }

  /** The name the chat's thread goes by. */
  static title(scope: PreparedScope): string {
    return `Prepare ${scope.scopeKind} ${scope.scopeId}`;
  }
}
