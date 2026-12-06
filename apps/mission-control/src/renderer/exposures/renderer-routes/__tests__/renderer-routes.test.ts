import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';
import { FakeRenderer } from '#src/renderer/__tests__/support/fake-renderer.ts';
import type { RenderResult } from '#src/renderer/contracts/render-job.ts';

const fixtures = ArtifactMailboxFixtures;

let served: QuestionsHarness;
let scenario: ArtifactScenario;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  scenario = new ArtifactScenario({ served });
});

afterEach(async () => {
  await served.stop();
  vi.useRealTimers();
});

class RendererScenarios {
  /** Sends an artifact of the usual pair and a question about it, which stay with the renders. */
  static async askedAboutPair() {
    const contents = fixtures.pair();
    await scenario.requests.uploadAll(contents);
    const message = fixtures.artifact({ contents });
    await served.deliverAsBench([message]);
    const question = fixtures.question({
      artifactIds: [message.payload.artifactId],
    });
    await served.deliverAsBench([question]);
    return { contents, message, question };
  }

  static overflowing(overflowPx: number): RenderResult {
    return { outcome: 'rendered', overflowPx, png: FakeRenderer.PNG };
  }
}

const { askedAboutPair, overflowing } = RendererScenarios;

const failure: RenderResult = {
  outcome: 'failed',
  message: 'The page threw: boom',
};

describe('the renderer routes', () => {
  it('refuse a request without a key', async () => {
    const response = await served.renderer.claimResponse('');

    expect(response.statusCode).toBe(401);
  });

  it('refuse a key without artifact:render', async () => {
    const response = await served.renderer.claimResponse(served.benchKey());

    expect(response.statusCode).toBe(403);
  });

  it('answer no job while none is waiting', async () => {
    expect(await served.renderer.claim()).toBeNull();
  });

  it('claim the oldest render with the variant’s bytes and its width', async () => {
    const { contents } = await askedAboutPair();

    const job = await served.renderer.claim();

    expect(job).toMatchObject({ variantKey: 'a', width: 'compact' });
    expect(Buffer.from(job?.content ?? '', 'base64')).toEqual(
      contents[0]?.bytes,
    );
  });

  it('do not hand a claimed render out again, until two minutes have passed', async () => {
    await askedAboutPair();
    const claimed = [];
    for (let job = await served.renderer.claim(); job !== null;) {
      claimed.push(job);
      job = await served.renderer.claim();
    }

    vi.advanceTimersByTime(119_000);
    const early = await served.renderer.claim();
    vi.advanceTimersByTime(2_000);
    const late = await served.renderer.claim();

    expect(new Set(claimed.map(({ id }) => id)).size).toBe(4);
    expect(early).toBeNull();
    expect(late).toMatchObject({ variantKey: 'a', width: 'compact' });
  });

  it('answer 404 for a job that is no render', async () => {
    const response = await served.renderer.report({
      id: '00000000-0000-4000-8000-00000000dead',
      result: FakeRenderer.FITS,
    });

    expect(response.statusCode).toBe(404);
  });

  it('refuse a thumbnail that is not a PNG', async () => {
    await askedAboutPair();
    const job = await served.renderer.claim();

    const response = await served.renderer.report({
      id: job?.id ?? '',
      result: {
        outcome: 'rendered',
        overflowPx: 0,
        png: Buffer.from('not a png').toString('base64'),
      },
    });

    expect(response).toMatchObject({
      statusCode: 422,
      body: { code: 'RENDER_THUMBNAIL_INVALID' },
    });
  });
});

describe('the renderer routes for a service account', () => {
  it('admit a service account’s key with artifact:render', async () => {
    const authorization = await served.authorizationFor({
      kind: 'service',
      name: 'Artifact origin',
      description: 'Serves and draws artifacts',
      scopes: ['artifact:serve', 'artifact:render'],
    });

    const response = await served.renderer.claimResponse(authorization);

    expect(response.statusCode).toBe(200);
  });
});

describe('a version whose renders all fit', () => {
  it('is accepted, and only then is its question announced, with thumbnails in the first announcement', async () => {
    const { message, question } = await askedAboutPair();
    expect(await served.openNeedsYou()).toEqual([]);

    await served.renderer.drain();

    const latest = await served.artifactWorld.artifacts.latest({
      artifactId: message.payload.artifactId,
    });
    expect(latest).toMatchObject({ status: 'accepted', problems: null });
    expect(served.openedEvents()).toHaveLength(1);
    const thumbnails = served.openedEvents()[0]?.data;
    expect(thumbnails).toMatchObject({
      asks: [
        {
          questionId: question.id,
          artifacts: [
            {
              variants: [
                {
                  key: 'a',
                  thumbnails: {
                    compact: expect.stringMatching(
                      /^https:\/\/artifacts\.test\/t\/[0-9a-f]{64}\.png$/u,
                    ),
                    wide: expect.stringMatching(/\/t\/[0-9a-f]{64}\.png$/u),
                  },
                },
                { key: 'b' },
              ],
            },
          ],
        },
      ],
    });
  });

  it('keeps each thumbnail under its content hash in the object store', async () => {
    await askedAboutPair();

    await served.renderer.drain();

    const keys = [...served.store.objects.keys()].filter((key) =>
      key.startsWith('thumbnails/'),
    );
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^thumbnails\/[0-9a-f]{64}\.png$/u);
    expect(served.store.objects.get(keys[0] ?? '')?.contentType).toBe(
      'image/png',
    );
  });

  it('tolerates one pixel of overflow', async () => {
    const { message } = await askedAboutPair();

    await served.renderer.drain(() => overflowing(1));

    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({ status: 'accepted' });
  });
});

describe('a version with a render that does not fit', () => {
  it('is rejected with an overflow problem naming the width, and its question is withdrawn', async () => {
    const { message, question } = await askedAboutPair();

    await served.renderer.drain((job) =>
      job.variantKey === 'b' && job.width === 'compact'
        ? overflowing(12)
        : FakeRenderer.FITS,
    );

    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({
      status: 'rejected',
      problems: [
        {
          code: 'overflow',
          width: 'compact',
          message: 'Variant “b” is 12 px wider than the 420 px viewport.',
        },
      ],
    });
    expect(served.openedEvents()).toEqual([]);
    expect(served.eventsOf('question.closed')).toMatchObject([
      { data: { questionId: question.id, outcome: 'withdrawn' } },
    ]);
  });

  it('waits for every render before it is judged', async () => {
    const { message } = await askedAboutPair();
    const first = await served.renderer.claim();

    await served.renderer.report({
      id: first?.id ?? '',
      result: overflowing(30),
    });

    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({ status: 'pending' });
  });
});

describe('a render that fails', () => {
  it('is tried again, and a page that draws on the second try is accepted', async () => {
    const { message } = await askedAboutPair();
    const first = await served.renderer.claim();
    await served.renderer.report({ id: first?.id ?? '', result: failure });

    const retry = await served.renderer.claim();

    expect(retry).toMatchObject({
      versionId: first?.versionId,
      variantKey: first?.variantKey,
      width: first?.width,
    });
    await served.renderer.report({
      id: retry?.id ?? '',
      result: FakeRenderer.FITS,
    });
    await served.renderer.drain();
    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({ status: 'accepted' });
  });

  it('fails the job on the third failure, and the version is rejected with render-failed', async () => {
    const { message } = await askedAboutPair();

    await served.renderer.drain((job) =>
      job.variantKey === 'a' && job.width === 'wide'
        ? failure
        : FakeRenderer.FITS,
    );

    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({
      status: 'rejected',
      problems: [
        {
          code: 'render-failed',
          width: 'wide',
          message:
            'Variant “a” could not be rendered at 1280 px: The page threw: boom',
        },
      ],
    });
  });
});
