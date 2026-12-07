import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import { FakeRenderer } from '#src/renderer/__tests__/support/fake-renderer.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

const fixtures = ArtifactMailboxFixtures;

let served: QuestionsHarness;
let scenario: ArtifactScenario;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
  scenario = new ArtifactScenario({ served });
});

afterEach(async () => {
  await served.stop();
});

class PlanningFixtures {
  static async wideImage() {
    return sharp({
      create: {
        width: 1600,
        height: 900,
        channels: 3,
        background: { r: 20, g: 60, b: 160 },
      },
    })
      .png()
      .toBuffer();
  }
}

describe.each([
  {
    kind: 'markdown',
    mediaType: 'text/markdown',
    source: '# Notes\n\nA line.',
  },
  {
    kind: 'document',
    mediaType: 'text/markdown',
    source: '# Design\n\nA long line.',
  },
  { kind: 'mermaid', mediaType: 'text/vnd.mermaid', source: 'graph TD; A-->B' },
] as const)('an artifact of $kind', ({ kind, mediaType, source }) => {
  it('waits for a renderer to draw each variant at each width, and is accepted when none overflows', async () => {
    const contents = [{ key: 'a', bytes: Buffer.from(source), mediaType }];
    await scenario.requests.uploadAll(contents);
    const message = fixtures.artifact({ contents, kind });

    const response = await served.deliverAsBench([message]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'created', status: 'pending' }],
    });
    const jobs = [];
    for (let job = await served.renderer.claim(); job !== null;) {
      jobs.push(job);
      await served.renderer.report({
        id: job.id,
        result: FakeRenderer.FITS,
      });
      job = await served.renderer.claim();
    }
    expect(jobs).toMatchObject([
      { variantKey: 'a', width: 'compact', mediaType },
      { variantKey: 'a', width: 'wide', mediaType },
    ]);
    expect(Buffer.from(jobs[0]?.content ?? '', 'base64').toString()).toBe(
      source,
    );
    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({ status: 'accepted', problems: null });
  });

  it('is rejected as overflow when a render finds the document wider than the viewport', async () => {
    const contents = [{ key: 'a', bytes: Buffer.from(source), mediaType }];
    await scenario.requests.uploadAll(contents);
    const message = fixtures.artifact({ contents, kind });
    await served.deliverAsBench([message]);

    await served.renderer.drain((job) =>
      job.width === 'compact'
        ? { outcome: 'rendered', overflowPx: 90, png: FakeRenderer.PNG }
        : FakeRenderer.FITS,
    );

    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({
      status: 'rejected',
      problems: [{ code: 'overflow', width: 'compact' }],
    });
  });
});

describe('an artifact of images that can be read', () => {
  it('is accepted without a renderer, with a thumbnail made for each width', async () => {
    const bytes = await PlanningFixtures.wideImage();
    const contents = [{ key: 'a', bytes, mediaType: 'image/png' as const }];
    await scenario.requests.uploadAll(contents);
    const message = fixtures.artifact({ contents, kind: 'image' });

    const response = await served.deliverAsBench([message]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'created', status: 'accepted' }],
    });
    expect(await served.renderer.claim()).toBeNull();
    const renders = await served.artifactWorld.renders.forVersion({
      versionId: message.id,
    });
    expect(renders).toMatchObject([
      { width: 'compact', status: 'ok', overflowPx: 0 },
      { width: 'wide', status: 'ok', overflowPx: 0 },
    ]);
    const [compact, wide] = renders;
    const widths = await Promise.all(
      [compact, wide].map(async (render) => {
        const stored = served.store.objects.get(
          `thumbnails/${render?.thumbnailSha256}.png`,
        );
        return (await sharp(stored?.bytes).metadata()).width;
      }),
    );
    expect(widths).toEqual([420, 1280]);
  });
});

describe('a question about an artifact of images', () => {
  it('carries the thumbnail URLs in its first announcement', async () => {
    const contents = [
      {
        key: 'a',
        bytes: await PlanningFixtures.wideImage(),
        mediaType: 'image/png' as const,
      },
    ];
    const artifactId = await scenario.sent(contents, 'image');
    const question = fixtures.question({
      artifactIds: [artifactId],
      picks: [
        { artifactId, key: 'a' },
        { artifactId, key: 'a' },
      ],
    });

    await served.deliverAsBench([question]);

    expect(served.openedEvents()).toHaveLength(1);
    expect(served.openedEvents()[0]?.data).toMatchObject({
      asks: [
        {
          artifacts: [
            {
              variants: [
                {
                  thumbnails: {
                    compact: expect.stringMatching(
                      /^https:\/\/artifacts\.test\/t\/[0-9a-f]{64}\.png$/u,
                    ),
                    wide: expect.stringMatching(/\/t\/[0-9a-f]{64}\.png$/u),
                  },
                },
              ],
            },
          ],
        },
      ],
    });
  });
});

describe('an artifact of images that cannot be read', () => {
  it('is rejected as render-failed when the bytes are not an image', async () => {
    const contents = [
      {
        key: 'a',
        bytes: Buffer.from('definitely not a png'),
        mediaType: 'image/png' as const,
      },
    ];
    await scenario.requests.uploadAll(contents);
    const message = fixtures.artifact({ contents, kind: 'image' });

    const response = await served.deliverAsBench([message]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'created', status: 'rejected' }],
    });
    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({
      problems: [
        {
          code: 'render-failed',
          message: 'Variant “a” is not an image Dash can read.',
        },
        { code: 'render-failed', width: 'wide' },
      ],
    });
  });
});
