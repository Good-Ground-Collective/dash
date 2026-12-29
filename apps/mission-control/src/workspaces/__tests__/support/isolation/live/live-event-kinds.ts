/**
 * Who each event kind is for. `workspace` goes to every member acting in one workspace,
 * `person-in-workspace` to one person's streams opened in it, and `person` to all of one person's
 * streams, which only an event about nothing of a workspace's may do.
 */
export const liveEventKinds = {
  'agent.session.updated': 'workspace',
  'agent.session.usage.updated': 'workspace',
  'agent-profiles.updated': 'workspace',
  'artifact.comments-changed': 'workspace',
  'artifact.version-accepted': 'workspace',
  'bench.updated': 'workspace',
  'mission.updated': 'workspace',
  'mission.notes-changed': 'workspace',
  'objectives.synced': 'workspace',
  'objectives.overlay-changed': 'workspace',
  'objectives.sync.finished': 'workspace',
  'task.updated': 'workspace',
  'task.thread-updated': 'workspace',
  'task.transcript-updated': 'workspace',
  'task.message-delivered': 'workspace',
  'task.message-edited': 'workspace',
  'task.text-delta': 'workspace',
  'workspace.settings-changed': 'workspace',
  'briefing.progress': 'person-in-workspace',
  'briefing.ready': 'person-in-workspace',
  'github.feed.synced': 'person-in-workspace',
  'github.pull-request.reviewed': 'person-in-workspace',
  'github.review-request.snoozed': 'person-in-workspace',
  'needs-you.opened': 'person-in-workspace',
  'needs-you.resolved': 'person-in-workspace',
  'question.closed': 'person-in-workspace',
  'review-picks.ready': 'person-in-workspace',
  /** Whether the person is away. */
  'presence.updated': 'person',
  /** The person's own Claude tokens, which belong to no workspace. */
  'claude-tokens.updated': 'person',
} satisfies Readonly<
  Record<string, 'workspace' | 'person-in-workspace' | 'person'>
>;

/** The files that publish to a person without naming a workspace: only those of the `person` kinds. */
export const unnamedWorkspacePublishers: readonly string[] = [
  'agent-profiles/services/claude-token-updates/claude-token-updates.ts',
  'presence/services/presence-keeping/presence-keeping.ts',
];
