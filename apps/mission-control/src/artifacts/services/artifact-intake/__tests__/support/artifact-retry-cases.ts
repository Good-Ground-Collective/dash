import { describe, expect, it, vi } from 'vitest';

import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import type { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import type { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

const fixtures = ArtifactMailboxFixtures;

interface Ctx {
  served: () => QuestionsHarness;
  scenario: () => ArtifactScenario;
}

/** An artifact delivered again after the first delivery stopped part way. */
export class ArtifactRetryCases {
  static define(props: Ctx): void {
    ArtifactRetryCases.afterFailure(props);
    ArtifactRetryCases.withAnotherKind(props);
    ArtifactRetryCases.afterLostVerdict(props);
  }

  private static afterFailure(props: Ctx): void {
    const { served, scenario } = props;
    describe('POST /api/agents/:reporterName/mailbox an artifact sent again after a failure part way', () => {
      it('settles the version it left pending, telling the question once', async () => {
        const { artifactId } = await scenario().asked();
        const contents = [fixtures.html('a', '<p>two</p>')];
        await scenario().requests.uploadAll(contents);
        const second = fixtures.artifact({ artifactId, version: 2, contents });
        vi.spyOn(served().store, 'get').mockRejectedValueOnce(
          new Error('The bucket went away'),
        );

        const first = await served().deliverAsBench([second]);
        expect(first.statusCode).toBe(500);
        expect(
          await served().artifactWorld.artifacts.latest({ artifactId }),
        ).toMatchObject({ version: 2, status: 'pending' });
        expect(served().openedEvents()).toHaveLength(1);

        const again = await served().deliverAsBench([second]);

        expect(again.body).toMatchObject({
          results: [{ outcome: 'duplicate', artifactId, status: 'pending' }],
        });
        expect(served().openedEvents()).toHaveLength(1);

        await served().renderer.drain();
        expect(
          await served().artifactWorld.artifacts.latest({ artifactId }),
        ).toMatchObject({ version: 2, status: 'accepted' });
        expect(served().openedEvents()).toHaveLength(2);

        await served().deliverAsBench([second]);
        expect(served().openedEvents()).toHaveLength(2);
      });

      it('settles a pending version as rejected when its content fails validation', async () => {
        const [rejected] = fixtures.rejectedCases();
        if (rejected === undefined) {
          throw new Error('There is a rejected case');
        }
        await scenario().requests.uploadAll(rejected.contents);
        const message = fixtures.artifact({
          contents: rejected.contents,
          kind: rejected.kind,
        });
        vi.spyOn(served().store, 'get').mockRejectedValueOnce(
          new Error('The bucket went away'),
        );

        expect((await served().deliverAsBench([message])).statusCode).toBe(500);
        const again = await served().deliverAsBench([message]);

        expect(again.body).toMatchObject({
          results: [{ outcome: 'duplicate', status: 'rejected' }],
        });
        expect(
          await served().artifactWorld.artifacts.latest({
            artifactId: message.payload.artifactId,
          }),
        ).toMatchObject({ status: 'rejected' });
      });
    });
  }

  private static withAnotherKind(props: Ctx): void {
    const { served, scenario } = props;
    describe('POST /api/agents/:reporterName/mailbox a pending artifact sent again with another kind', () => {
      async function settledOnRetry(props: {
        caseName: string;
        retryKind: 'html' | 'image';
      }) {
        const rejected = fixtures
          .rejectedCases()
          .find(({ name }) => name === props.caseName);
        if (rejected === undefined) {
          throw new Error('There is such a rejected case');
        }
        await scenario().requests.uploadAll(rejected.contents);
        const first = fixtures.artifact({
          contents: rejected.contents,
          kind: rejected.kind,
        });
        vi.spyOn(served().store, 'get').mockRejectedValueOnce(
          new Error('The bucket went away'),
        );
        expect((await served().deliverAsBench([first])).statusCode).toBe(500);

        const retry = {
          ...first,
          payload: { ...first.payload, kind: props.retryKind },
        };
        await served().deliverAsBench([retry]);
        return {
          rejected,
          latest: await served().artifactWorld.artifacts.latest({
            artifactId: first.payload.artifactId,
          }),
        };
      }

      it('validates with the recorded html kind, not the retried image kind', async () => {
        const { rejected, latest } = await settledOnRetry({
          caseName: 'an external image',
          retryKind: 'image',
        });

        expect(latest).toMatchObject({
          kind: rejected.kind,
          status: 'rejected',
          problems: [{ code: rejected.code }],
        });
      });

      it('does not accept a recorded image with a script by retrying it as html', async () => {
        const { rejected, latest } = await settledOnRetry({
          caseName: 'a script in an SVG',
          retryKind: 'html',
        });

        expect(latest).toMatchObject({
          kind: 'image',
          status: 'rejected',
          problems: [{ code: rejected.code }],
        });
      });
    });
  }

  private static afterLostVerdict(props: Ctx): void {
    const { served, scenario } = props;
    describe('POST /api/agents/:reporterName/mailbox an artifact sent again after its verdict was lost', () => {
      async function heldQuestion() {
        const contents = fixtures.pair();
        await scenario().requests.uploadAll(contents);
        const message = fixtures.artifact({ contents });
        const { artifactId } = message.payload;
        vi.spyOn(served().store, 'get').mockRejectedValueOnce(
          new Error('The bucket went away'),
        );
        expect((await served().deliverAsBench([message])).statusCode).toBe(500);
        const question = fixtures.question({ artifactIds: [artifactId] });
        await served().deliverAsBench([question]);
        expect(await served().openNeedsYou()).toEqual([]);
        return { message, question };
      }

      it('releases the held question once the retry finds the version settled', async () => {
        const { message, question } = await heldQuestion();
        await served().deliverAsBench([message]);
        vi.spyOn(served().questions, 'findForPrincipal').mockRejectedValueOnce(
          new Error('The database went away'),
        );

        await served().renderer.drain();
        expect(await served().openNeedsYou()).toEqual([]);
        expect(
          await served().artifactWorld.artifacts.latest({
            artifactId: message.payload.artifactId,
          }),
        ).toMatchObject({ status: 'accepted' });
        const again = await served().deliverAsBench([message]);

        expect(again.body).toMatchObject({
          results: [{ outcome: 'duplicate', status: 'accepted' }],
        });
        expect(await served().openNeedsYou()).toHaveLength(1);
        expect(await served().questions.find(question.id)).toMatchObject({
          status: 'open',
        });
        expect(served().openedEvents()).toHaveLength(1);

        await served().deliverAsBench([message]);
        expect(served().openedEvents()).toHaveLength(1);
      });
    });
  }
}
