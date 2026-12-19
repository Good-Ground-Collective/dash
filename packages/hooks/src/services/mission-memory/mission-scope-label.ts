import type { MissionScopeKeyValue } from '@good-ground-collective/agentic-communication-standards';

/** Names an epic or initiative the way people write it. */
export class MissionScopeLabel {
  /** `epic acme/tracker#978` for an epic, `initiative acme/projects/3` for an initiative. */
  static label(scope: MissionScopeKeyValue): string {
    if (scope.repository === '') {
      return `${scope.kind} ${scope.id}`;
    }

    return scope.kind === 'epic'
      ? `epic ${scope.repository}#${scope.id}`
      : `initiative ${scope.repository}/projects/${scope.id}`;
  }
}
