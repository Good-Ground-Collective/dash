import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  agent,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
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
  it('stores an accepted version and answers a duplicate to the same envelope', async () => {
    const content = fixtures.html('a');
    await scenario.requests.upload(content);
    const message = fixtures.artifact({ contents: [content] });

    const first = await served.deliverAsBench([message]);
    const again = await served.deliverAsBench([message]);

    const stored = {
      artifactId: message.payload.artifactId,
      version: 1,
      status: 'accepted',
    };
    expect(first.body).toEqual({
      results: [{ outcome: 'created', ...stored }],
    });
    expect(again.body).toEqual({
      results: [{ outcome: 'duplicate', ...stored }],
    });
    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({ status: 'accepted', problems: null });
  });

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

describe('POST /api/agents/:reporterName/mailbox an artifact sent again after a failure part way', () => {
  it('settles the version it left pending, telling the question once', async () => {
    const { artifactId } = await scenario.asked();
    const contents = [fixtures.html('a', '<p>two</p>')];
    await scenario.requests.uploadAll(contents);
    const second = fixtures.artifact({ artifactId, version: 2, contents });
    vi.spyOn(served.store, 'get').mockRejectedValueOnce(
      new Error('The bucket went away'),
    );

    const first = await served.deliverAsBench([second]);
    expect(first.statusCode).toBe(500);
    expect(
      await served.artifactWorld.artifacts.latest({ artifactId }),
    ).toMatchObject({ version: 2, status: 'pending' });
    expect(served.openedEvents()).toHaveLength(1);

    const again = await served.deliverAsBench([second]);

    expect(again.body).toEqual({
      results: [
        { outcome: 'duplicate', artifactId, version: 2, status: 'accepted' },
      ],
    });
    expect(
      await served.artifactWorld.artifacts.latest({ artifactId }),
    ).toMatchObject({ version: 2, status: 'accepted' });
    expect(served.openedEvents()).toHaveLength(2);

    await served.deliverAsBench([second]);
    expect(served.openedEvents()).toHaveLength(2);
  });

  it('settles a pending version as rejected when its content fails validation', async () => {
    const [rejected] = fixtures.rejectedCases();
    if (rejected === undefined) {
      throw new Error('There is a rejected case');
    }
    await scenario.requests.uploadAll(rejected.contents);
    const message = fixtures.artifact({
      contents: rejected.contents,
      kind: rejected.kind,
    });
    vi.spyOn(served.store, 'get').mockRejectedValueOnce(
      new Error('The bucket went away'),
    );

    expect((await served.deliverAsBench([message])).statusCode).toBe(500);
    const again = await served.deliverAsBench([message]);

    expect(again.body).toMatchObject({
      results: [{ outcome: 'duplicate', status: 'rejected' }],
    });
    expect(
      await served.artifactWorld.artifacts.latest({
        artifactId: message.payload.artifactId,
      }),
    ).toMatchObject({ status: 'rejected' });
  });
});

describe('POST /api/agents/:reporterName/mailbox an artifact sent again after its verdict was lost', () => {
  async function heldQuestion() {
    const contents = fixtures.pair();
    await scenario.requests.uploadAll(contents);
    const message = fixtures.artifact({ contents });
    const { artifactId } = message.payload;
    vi.spyOn(served.store, 'get').mockRejectedValueOnce(
      new Error('The bucket went away'),
    );
    expect((await served.deliverAsBench([message])).statusCode).toBe(500);
    const question = fixtures.question({ artifactIds: [artifactId] });
    await served.deliverAsBench([question]);
    expect(await served.openNeedsYou()).toEqual([]);
    return { message, question };
  }

  it('releases the held question once the retry finds the version settled', async () => {
    const { message, question } = await heldQuestion();
    vi.spyOn(served.questions, 'findForPrincipal').mockRejectedValueOnce(
      new Error('The database went away'),
    );

    expect((await served.deliverAsBench([message])).statusCode).toBe(500);
    expect(await served.openNeedsYou()).toEqual([]);
    const again = await served.deliverAsBench([message]);

    expect(again.body).toMatchObject({
      results: [{ outcome: 'duplicate', status: 'accepted' }],
    });
    expect(await served.openNeedsYou()).toHaveLength(1);
    expect(await served.questions.find(question.id)).toMatchObject({
      status: 'open',
    });
    expect(served.openedEvents()).toHaveLength(1);

    await served.deliverAsBench([message]);
    expect(served.openedEvents()).toHaveLength(1);
  });
});
