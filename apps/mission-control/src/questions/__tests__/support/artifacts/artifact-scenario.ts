import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { ArtifactVersionInput } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  ArtifactMailboxFixtures,
  type VariantContent,
} from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { ArtifactRequests } from '#src/questions/__tests__/support/artifacts/artifact-requests.ts';
import type { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const artifactScenarioPropsSchema = z.object({
  served: z.custom<QuestionsHarness>(),
});

/** Artifacts in the states the mailbox tests need them in, made through a running `QuestionsHarness`. */
export class ArtifactScenario {
  readonly requests: ArtifactRequests;
  private readonly served: QuestionsHarness;

  constructor(props: z.input<typeof artifactScenarioPropsSchema>) {
    this.served = artifactScenarioPropsSchema.parse(props).served;
    this.requests = new ArtifactRequests({ served: this.served });
  }

  /** Uploads `contents` and sends an artifact of them through the mailbox, and answers the artifact's id. */
  async sent(
    contents: VariantContent[] = ArtifactMailboxFixtures.pair(),
    kind: 'html' | 'image' | 'document' = 'html',
  ): Promise<string> {
    await this.requests.uploadAll(contents);
    const message = ArtifactMailboxFixtures.artifact({ contents, kind });
    const response = await this.served.deliverAsBench([message]);
    if (response.statusCode !== 200) {
      throw new Error(`The artifact was refused: ${response.statusCode}`);
    }
    await this.served.renderer.drain();
    return message.payload.artifactId;
  }

  /** Sends an artifact of `contents` and a question about it that opens its Needs you item, and answers what the tests then need to name. */
  async asked(contents: VariantContent[] = ArtifactMailboxFixtures.pair()) {
    const artifactId = await this.sent(contents);
    const question = ArtifactMailboxFixtures.question({
      artifactIds: [artifactId],
    });
    await this.served.deliverAsBench([question]);
    const [item] = await this.served.openNeedsYou();
    return { contents, artifactId, question, itemId: item?.id };
  }

  /** Records a version the bench's session made that has not been checked yet, with variants `a` and `b`, and answers the artifact's id. */
  async pending(): Promise<string> {
    const artifactId = randomUUID();
    await this.served.artifactWorld.artifacts.recordVersion(
      ArtifactScenario.version({
        principalId: this.served.benchPrincipal(),
        artifactId,
      }),
    );
    return artifactId;
  }

  /** Records an artifact another principal made in the same session, and answers its id. */
  async foreign(): Promise<string> {
    const artifactId = randomUUID();
    await this.served.artifactWorld.artifacts.recordVersion(
      ArtifactScenario.version({ principalId: randomUUID(), artifactId }),
    );
    return artifactId;
  }

  private static version(props: {
    principalId: string;
    artifactId: string;
  }): ArtifactVersionInput {
    return {
      ...props,
      workspaceId: foundingWorkspaceId,
      versionId: randomUUID(),
      sessionId: AgentQuestionFixtures.SESSION,
      agentId: null,
      title: 'Login screen',
      kind: 'html',
      links: null,
      audience: 'record',
      version: 1,
      widths: ['compact'],
      variants: ['a', 'b'].map((key) => ({
        key,
        label: key,
        sha256: key.repeat(64),
        bytes: 10,
        mediaType: 'text/html' as const,
      })),
      addresses: [],
    };
  }
}
