import { randomUUID } from 'node:crypto';

import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { expect } from 'vitest';

import {
  adaId,
  agentId as juniperId,
  fixedNow,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';
import { objectiveActivitySchema } from '#src/objectives/contracts/objective-activity.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const record = {
  state: 'open',
  statusName: 'To do',
  stage: 'todo',
  priority: null,
  lastActivityAt: '2026-11-25T09:00:00.000Z',
  scopeKey: null,
  statusLabels: null,
  projectStatus: null,
  statusCategory: null,
} as const;

/**
 * Launch holds the epics 1 (GitHub issues 11 and 12) and 2 (a Jira epic with DL-13). Docs holds
 * epic 9 (issue 91), which the Launch work never touches.
 */
export class ObjectiveActivityWorld {
  static readonly LAUNCH = 'PVT_launch';
  static readonly DOCS = 'PVT_docs';
  static readonly FIRST_EPIC = 'E1';
  static readonly TICKET_URL = 'https://github.com/acme/app/issues/11';
  static readonly JIRA_TICKET_URL = 'https://acme.atlassian.net/browse/DL-13';
  static readonly DOCS_TICKET_URL = 'https://github.com/acme/app/issues/91';

  static records(): ObjectiveRecords {
    const initiative = (nodeId: string, title: string) => ({
      ...record,
      nodeId,
      title,
      url: `https://github.com/orgs/acme/projects/${nodeId}`,
      dueDate: null,
    });
    const epic = (nodeId: string, url: string) => ({
      ...record,
      nodeId,
      title: `Epic ${nodeId}`,
      url,
      dueDate: null,
    });
    const ticket = (nodeId: string, epicNodeId: string, url: string) => ({
      ...record,
      nodeId,
      title: `Ticket ${nodeId}`,
      url,
      epicNodeId,
      position: 0,
      assignees: [],
      dueDate: null,
      priorityRaw: null,
      priorityFieldId: null,
      sandbox: null,
    });
    return {
      initiatives: [
        initiative(ObjectiveActivityWorld.LAUNCH, 'Launch'),
        initiative(ObjectiveActivityWorld.DOCS, 'Docs'),
      ],
      epics: [
        epic('E1', 'https://github.com/acme/app/issues/10'),
        epic('E2', 'https://acme.atlassian.net/browse/DL-12'),
        epic('E9', 'https://github.com/acme/app/issues/90'),
      ],
      placements: [
        { initiativeNodeId: ObjectiveActivityWorld.LAUNCH, epicNodeId: 'E1' },
        { initiativeNodeId: ObjectiveActivityWorld.LAUNCH, epicNodeId: 'E2' },
        { initiativeNodeId: ObjectiveActivityWorld.DOCS, epicNodeId: 'E9' },
      ],
      tickets: [
        ticket('T11', 'E1', ObjectiveActivityWorld.TICKET_URL),
        ticket('T12', 'E1', 'https://github.com/acme/app/issues/12'),
        ticket('T13', 'E2', ObjectiveActivityWorld.JIRA_TICKET_URL),
        ticket('T91', 'E9', ObjectiveActivityWorld.DOCS_TICKET_URL),
      ],
      dependencies: [],
      activity: [],
      details: [],
    };
  }

  /** Ada's acme connection holding `records`, as the last reconcile stored them. */
  static async seed(
    harness: ObjectivesHarness,
    records = ObjectiveActivityWorld.records(),
  ): Promise<void> {
    await harness.records.replace({
      connectionId: ownedId,
      records,
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
  }

  /** An accepted artifact of Ada's agent pointing at `ticket`, with a finished compact render when `rendered`. */
  static async publish(
    harness: ObjectivesHarness,
    props: {
      ticket?: string | undefined;
      title?: string;
      version?: number;
      questionId?: string | null;
      principalId?: string;
      workspaceId?: string;
      agentId?: string | null;
      rendered?: boolean;
      accepted?: boolean;
      widths?: ('compact' | 'wide')[];
    },
  ): Promise<string> {
    const artifactId = randomUUID();
    const versionId = randomUUID();
    const sha256 = randomUUID().replaceAll('-', '').padEnd(64, '0');
    const recorded = await harness.artifacts.recordVersion({
      principalId: props.principalId ?? juniperId,
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      versionId,
      artifactId,
      sessionId: 'session-1',
      agentId: props.agentId ?? null,
      title: props.title ?? 'Settings page',
      kind: 'html',
      links: props.ticket === undefined ? null : { ticket: props.ticket },
      audience: 'record',
      version: props.version ?? 1,
      widths: props.widths ?? ['compact', 'wide'],
      variants: [
        {
          key: 'a',
          label: 'Option A',
          sha256,
          bytes: 1000,
          mediaType: 'text/html',
        },
      ],
      addresses: [],
    });
    expect(recorded.outcome).toBe('recorded');
    await ObjectiveActivityWorld.attach(harness, { ...props, artifactId });
    if (props.accepted !== false) {
      await harness.artifacts.markAccepted({ versionId });
    }
    if (props.rendered === true) {
      await harness.renders.recordRendered({
        versionId,
        variantKey: 'a',
        width: 'compact',
        overflowPx: 0,
        thumbnailSha256: sha256,
      });
    }
    return artifactId;
  }

  /** A question of Ada's agent about `ticket`, open and linked to a Needs you item unless `needsYouItemId` is null, which holds it. */
  static async ask(
    harness: ObjectivesHarness,
    props: {
      ticket: string | undefined;
      question?: string;
      principalId?: string;
      agentId?: string | null;
      needsYouItemId?: string | null;
    },
  ): Promise<string> {
    const id = randomUUID();
    const message: AgentQuestion = {
      schemaVersion: '1.0',
      kind: 'agent.question',
      id,
      emittedAt: '2026-11-26T11:00:00Z',
      payload: {
        sessionId: 'session-1',
        harness: 'claude-code',
        context: 'I am building the settings page.',
        questions: [
          {
            question: props.question ?? 'Which layout should settings use?',
            header: 'Layout',
            multiSelect: false,
            options: [{ label: 'Tabs' }, { label: 'Sections' }],
          },
        ],
        blocking: true,
      },
    };
    if (props.ticket !== undefined) {
      message.payload.links = { ticket: props.ticket };
    }
    await harness.agentQuestions.record({
      id,
      principalId: props.principalId ?? juniperId,
      sessionId: 'session-1',
      agentId: props.agentId ?? null,
      needsYouItemId:
        props.needsYouItemId === undefined
          ? randomUUID()
          : props.needsYouItemId,
      message,
    });
    return id;
  }

  /** `GET /objectives/:id/activity` as Ada, or as `userId`. */
  static async get(harness: ObjectivesHarness, id: string, userId = adaId) {
    return (await harness.start()).inject({
      url: `/objectives/${id}/activity`,
      headers: ObjectivesHarness.cookie(userId),
    });
  }

  /** What `GET /objectives/:id/activity` answered, which it must have answered with 200. */
  static async read(harness: ObjectivesHarness, id: string, userId = adaId) {
    const response = await ObjectiveActivityWorld.get(harness, id, userId);
    expect(response.statusCode).toBe(200);
    return objectiveActivitySchema.parse(response.json());
  }

  /** Attaches the artifact to `questionId`, when one is given. */
  private static async attach(
    harness: ObjectivesHarness,
    props: {
      artifactId: string;
      questionId?: string | null;
      principalId?: string;
    },
  ): Promise<void> {
    if (props.questionId === undefined || props.questionId === null) {
      return;
    }
    await harness.artifacts.linkQuestion({
      principalId: props.principalId ?? juniperId,
      artifactIds: [props.artifactId],
      questionId: props.questionId,
    });
  }
}
