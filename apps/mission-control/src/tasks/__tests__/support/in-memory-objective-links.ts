import { z } from 'zod';

import type {
  ObjectiveLink,
  ObjectiveLinkReader,
} from '#src/objectives/repositories/objective-records/objective-link-reader.ts';

/** The objectives the task tests link research to, by the id `GET /objectives` gives them. */
export const taskObjectives = {
  githubEpic: 'epic-github',
  jiraEpic: 'epic-jira',
  initiative: 'PVT_launch',
  jiraInitiative: 'idea-jira',
  unseen: 'epic-unseen',
  pullRequest: 'epic-pull-request',
} as const;

const sampleObjectives: ReadonlyMap<string, ObjectiveLink> = new Map([
  [
    taskObjectives.githubEpic,
    {
      level: 'epic',
      provider: 'github',
      url: 'https://github.com/acme/app/issues/12',
    },
  ],
  [
    taskObjectives.jiraEpic,
    {
      level: 'epic',
      provider: 'jira',
      url: 'https://acme.atlassian.net/browse/APP-7',
    },
  ],
  [
    taskObjectives.jiraInitiative,
    {
      level: 'initiative',
      provider: 'jira',
      url: 'https://acme.atlassian.net/browse/IDEA-3',
    },
  ],
  [
    taskObjectives.pullRequest,
    {
      level: 'epic',
      provider: 'github',
      url: 'https://github.com/acme/app/pull/3',
    },
  ],
  [
    taskObjectives.initiative,
    {
      level: 'initiative',
      provider: 'github',
      url: 'https://github.com/orgs/acme/projects/2',
    },
  ],
]);

const inMemoryObjectiveLinksPropsSchema = z.object({
  visibleTo: z.custom<() => string>(),
});

/** Two initiatives and three epics, one with no mission scope, held in memory. Only the workspace `visibleTo` names has them, and `unseen` is in none. */
export class InMemoryObjectiveLinks implements ObjectiveLinkReader {
  private readonly visibleTo: () => string;

  constructor(props: z.input<typeof inMemoryObjectiveLinksPropsSchema>) {
    this.visibleTo = inMemoryObjectiveLinksPropsSchema.parse(props).visibleTo;
  }

  async linkFor(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<ObjectiveLink | null> {
    return props.workspaceId === this.visibleTo()
      ? (sampleObjectives.get(props.nodeId) ?? null)
      : null;
  }
}
