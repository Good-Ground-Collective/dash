import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { ArtifactRetryCases } from '#src/artifacts/services/artifact-intake/__tests__/support/artifact-retry-cases.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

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

const fixtures = ArtifactMailboxFixtures;
const readOnly: NewServiceAccount = {
  kind: 'bench',
  name: 'Telemetry Mac',
  benchId: 'telemetry-mac',
  description: 'Reports usage only',
  scopes: ['telemetry:write'],
};

describe('POST /api/agents/:reporterName/mailbox artifact access', () => {
  const artifact = () => fixtures.artifact({ contents: [fixtures.html('a')] });

  it('refuses a request without a key', async () => {
    const response = await served.mailbox({
      reporterName: 'seth-laptop',
      body: { messages: [artifact()] },
    });

    expect(response.statusCode).toBe(401);
  });

  it('refuses a key without the heartbeat:write scope', async () => {
    const response = await served.deliver({
      reporterName: 'seth-laptop',
      authorization: await served.authorizationFor(readOnly),
      messages: [artifact()],
    });

    expect(response.statusCode).toBe(403);
  });

  it('refuses an agent key delivering as another name', async () => {
    const response = await served.deliver({
      reporterName: 'someone-else',
      authorization: await served.authorizationFor(agent),
      messages: [artifact()],
    });

    expect(response.statusCode).toBe(403);
    expect(served.questions.size()).toBe(0);
  });
});

describe('POST /api/agents/:reporterName/mailbox an agent.artifact', () => {
  it('keeps a version pending until its renders settle, then answers a duplicate to the same envelope as accepted', async () => {
    const content = fixtures.html('a');
    await scenario.requests.upload(content);
    const message = fixtures.artifact({ contents: [content] });
    const stored = {
      artifactId: message.payload.artifactId,
      version: 1,
    };

    const first = await served.deliverAsBench([message]);
    expect(first.body).toEqual({
      results: [{ outcome: 'created', ...stored, status: 'pending' }],
    });
    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({ status: 'pending' });

    await served.renderer.drain();
    const again = await served.deliverAsBench([message]);

    expect(again.body).toEqual({
      results: [{ outcome: 'duplicate', ...stored, status: 'accepted' }],
    });
    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({ status: 'accepted', problems: null });
  });
});

describe('POST /api/agents/:reporterName/mailbox an agent.artifact of html', () => {
  it('queues one render for each variant and width the version declares', async () => {
    const contents = fixtures.pair();
    await scenario.requests.uploadAll(contents);
    const message = fixtures.artifact({ contents });

    await served.deliverAsBench([message]);

    const renders = await served.artifactWorld.renders.forVersion({
      versionId: message.id,
    });
    expect(
      renders.map(({ variantKey, width, status }) => ({
        variantKey,
        width,
        status,
      })),
    ).toEqual([
      { variantKey: 'a', width: 'compact', status: 'pending' },
      { variantKey: 'a', width: 'wide', status: 'pending' },
      { variantKey: 'b', width: 'compact', status: 'pending' },
      { variantKey: 'b', width: 'wide', status: 'pending' },
    ]);
  });
});

describe('POST /api/agents/:reporterName/mailbox an agent.artifact that is malformed', () => {
  it('answers invalid for variant keys that repeat', async () => {
    const content = fixtures.html('a');
    await scenario.requests.upload(content);

    const response = await served.deliverAsBench([
      fixtures.artifact({
        contents: [content, fixtures.html('a', '<p>2</p>')],
      }),
    ]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'malformed' }],
    });
  });

  it('answers invalid for an artifact id another key holds', async () => {
    const content = fixtures.html('a');
    await scenario.requests.upload(content);
    const foreign = await scenario.foreign();

    const response = await served.deliverAsBench([
      fixtures.artifact({ artifactId: foreign, contents: [content] }),
    ]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'id-in-use' }],
    });
  });
});

describe('POST /api/agents/:reporterName/mailbox artifact content that has not arrived', () => {
  it('answers a retryable 409 with the missing hashes and records nothing from the batch', async () => {
    const held = fixtures.html('a');
    const lacking = fixtures.html('b', '<p>never uploaded</p>');
    await scenario.requests.upload(held);
    const complete = fixtures.artifact({ contents: [held] });
    const incomplete = fixtures.artifact({ contents: [held, lacking] });

    const response = await served.deliverAsBench([complete, incomplete]);

    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({
      statusCode: 409,
      code: 'ARTIFACT_CONTENT_MISSING',
      hashes: [fixtures.sha256(lacking.bytes)],
      artifactIds: [],
    });
    expect(
      await served.artifactWorld.artifacts.find({
        artifactId: complete.payload.artifactId,
      }),
    ).toBeNull();
    await scenario.requests.upload(lacking);
    expect(
      (await served.deliverAsBench([complete, incomplete])).statusCode,
    ).toBe(200);
  });

  it('keeps one principal’s uploads from satisfying another’s artifact', async () => {
    const content = fixtures.html('a');
    await served.artifactWorld.objects.record({
      principalId: randomUUID(),
      sha256: fixtures.sha256(content.bytes),
      bytes: content.bytes.byteLength,
      mediaType: 'text/html',
    });

    const response = await served.deliverAsBench([
      fixtures.artifact({ contents: [content] }),
    ]);

    expect(response.statusCode).toBe(409);
  });
});

describe('POST /api/agents/:reporterName/mailbox an artifact that fails validation', () => {
  it.each(fixtures.rejectedCases())(
    'rejects a version with $name and records why',
    async ({ kind, contents, code }) => {
      await scenario.requests.uploadAll(contents);
      const message = fixtures.artifact({ contents, kind });

      const response = await served.deliverAsBench([message]);

      expect(response.body).toEqual({
        results: [
          {
            outcome: 'created',
            artifactId: message.payload.artifactId,
            version: 1,
            status: 'rejected',
          },
        ],
      });
      expect(
        await served.artifactWorld.artifacts.latest({
          artifactId: message.payload.artifactId,
        }),
      ).toMatchObject({ status: 'rejected', problems: [{ code }] });
    },
  );
});

describe('POST /api/agents/:reporterName/mailbox an artifact uploaded as another media type than it declares', () => {
  const scripted = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  );

  it('rejects the version rather than accepting content it never scanned', async () => {
    await scenario.requests.put({ body: scripted, mediaType: 'image/svg+xml' });
    const message = fixtures.artifact({
      kind: 'image',
      contents: [{ key: 'a', bytes: scripted, mediaType: 'image/png' }],
    });

    const response = await served.deliverAsBench([message]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'created', status: 'rejected' }],
    });
    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({
      status: 'rejected',
      problems: [{ code: 'hash-mismatch' }],
    });
  });

  it('rejects a variant declaring another size than was uploaded', async () => {
    const content = fixtures.html('a');
    await scenario.requests.upload(content);
    const message = fixtures.artifact({ contents: [content] });
    const [variant] = message.payload.variants;
    if (variant === undefined) {
      throw new Error('The artifact has a variant');
    }
    variant.content.bytes += 1;

    const response = await served.deliverAsBench([message]);

    expect(response.body).toMatchObject({
      results: [{ status: 'rejected' }],
    });
  });
});

ArtifactRetryCases.define({
  served: () => served,
  scenario: () => scenario,
});

describe('POST /api/agents/:reporterName/mailbox an agent.artifact with an audience', () => {
  async function storedAudience(audience: string | undefined) {
    const content = fixtures.html('a');
    await scenario.requests.upload(content);
    const message = fixtures.artifact({ contents: [content], audience });

    const response = await served.deliverAsBench([message]);

    expect(response.statusCode).toBe(200);
    return (
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      })
    )?.audience;
  }

  it('stores owner as owner', async () => {
    expect(await storedAudience('owner')).toBe('owner');
  });

  it('stores record as record', async () => {
    expect(await storedAudience('record')).toBe('record');
  });

  it('stores a version without an audience as record', async () => {
    expect(await storedAudience(undefined)).toBe('record');
  });

  it('stores a value Dash does not know as record', async () => {
    expect(await storedAudience('review-board')).toBe('record');
  });

  it('keeps the epic and initiative links of the version', async () => {
    const content = fixtures.html('a');
    await scenario.requests.upload(content);
    const links = { epic: 'acme/widgets#978', initiative: 'acme/widgets#900' };
    const message = fixtures.artifact({ contents: [content], links });

    await served.deliverAsBench([message]);

    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({ links });
  });
});
