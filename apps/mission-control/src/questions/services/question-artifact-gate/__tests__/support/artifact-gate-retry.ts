import { vi } from 'vitest';

import type { MailboxResult } from '#src/questions/contracts/mailbox-batch.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { PublishingAgentQuestionIngest } from '#src/questions/services/agent-question-ingest/agent-question-ingest.ts';
import type {
  ArtifactGateWorld,
  PendingArtifact,
} from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** A question whose first delivery was taken in and held but stopped before it was tied to its artifacts, and the mailbox that takes its retries. */
export class ArtifactGateRetry {
  private readonly world: ArtifactGateWorld;

  constructor(world: ArtifactGateWorld) {
    this.world = world;
  }

  /** Takes in a question about `pending` and holds it, stopping before it is tied to the artifact, as a first try that failed part way does. Answers its id. */
  async stopPartWay(pending: PendingArtifact): Promise<string> {
    const { principalId } = this.world;
    const message = ArtifactMailboxFixtures.question({
      artifactIds: [pending.artifactId],
    });
    const checked = await this.world.gate.check({
      workspaceId: foundingWorkspaceId,
      principalId,
      message,
    });
    if (checked.kind !== 'checked') {
      throw new TypeError(`The question was not checked: ${checked.kind}`);
    }
    await this.world.intake.intake({
      workspaceId: foundingWorkspaceId,
      principalId,
      message,
      hold: true,
    });
    return message.id;
  }

  /** Delivers a question under `questionId` about `pending` instead, through the mailbox ingest. */
  async redeliverAbout(
    questionId: string,
    pending: PendingArtifact,
  ): Promise<MailboxResult[]> {
    const message = {
      ...ArtifactMailboxFixtures.question({
        artifactIds: [pending.artifactId],
      }),
      id: questionId,
    };
    const ingest = new PublishingAgentQuestionIngest({
      intake: this.world.intake,
      closing: { closeFromTerminal: vi.fn() },
      announcements: { opened: vi.fn(), closed: vi.fn() },
      artifactIntake: { missingContent: async () => [], take: vi.fn() },
      artifactGate: this.world.gate,
      notes: { take: vi.fn() },
      reports: { take: vi.fn() },
      principals: { find: vi.fn() },
      decisions: { keepFromAnswer: vi.fn() },
    });
    return ingest.ingest({
      caller: {
        principalId: this.world.principalId,
        workspaceId: foundingWorkspaceId,
        keyId: 'retry-key',
        scopes: [],
        hue: 'blue',
        account: { kind: 'bench', benchId: 'retry-bench' },
      },
      reporterName: 'retry-bench',
      items: [{ valid: true, kind: 'question', message }],
    });
  }
}
