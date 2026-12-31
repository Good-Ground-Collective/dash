import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import type { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import type { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';
import { PublishingAgentQuestionIngest } from '#src/questions/services/agent-question-ingest/agent-question-ingest.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const fixtures = ArtifactMailboxFixtures;

/** An artifact reported through the mailbox belongs to the workspace of the key that delivered it. */
export class ArtifactWorkspaceCases {
  static define(props: {
    served: () => QuestionsHarness;
    scenario: () => ArtifactScenario;
  }): void {
    const { served, scenario } = props;
    describe('an agent.artifact taken in from the mailbox', () => {
      it('is recorded in the publisher’s workspace', async () => {
        const artifactId = await scenario().sent();

        expect(served().artifactWorld.artifacts.workspaces.of(artifactId)).toBe(
          foundingWorkspaceId,
        );
      });

      it('is taken in under the workspace of the key that delivered it', async () => {
        await ArtifactWorkspaceCases.takenInUnderTheCallersWorkspace();
      });
    });
  }

  private static async takenInUnderTheCallersWorkspace(): Promise<void> {
    const take = vi.fn().mockResolvedValue({
      kind: 'id-in-use',
      message: 'Taken',
    });
    const ingest = new PublishingAgentQuestionIngest({
      intake: { intake: vi.fn(), release: vi.fn() },
      closing: { closeFromTerminal: vi.fn() },
      announcements: { opened: vi.fn(), closed: vi.fn() },
      artifactIntake: { missingContent: async () => [], take },
      artifactGate: { check: vi.fn(), attach: vi.fn(), reconsider: vi.fn() },
      notes: { take: vi.fn() },
      reports: { take: vi.fn() },
      principals: { find: vi.fn() },
      decisions: { keepFromAnswer: vi.fn() },
    });
    const workspaceId = randomUUID();
    const principalId = randomUUID();
    const message = fixtures.artifact({ contents: [fixtures.html('a')] });

    await ingest.ingest({
      caller: {
        principalId,
        workspaceId,
        keyId: 'key',
        scopes: [],
        hue: 'blue',
        account: { kind: 'bench', benchId: 'seth-laptop' },
      },
      reporterName: 'seth-laptop',
      items: [{ valid: true, kind: 'artifact', message }],
    });

    expect(take).toHaveBeenCalledWith({ principalId, workspaceId, message });
  }
}
