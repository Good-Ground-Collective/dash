import { afterEach, beforeEach, expect, it } from 'vitest';
import { z } from 'zod';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { ArtifactLibraryCursor } from '#src/artifacts/definitions/artifact-library-cursors/artifact-library-cursor.ts';
import {
  ArtifactLibraryHarness,
  chatSessionId,
  chatTaskId,
} from '#src/artifacts/exposures/artifact-library-routes/__tests__/support/artifact-library-harness.ts';

const first = ArtifactFixtures.ARTIFACT_ID;
const second = ArtifactFixtures.OTHER_ARTIFACT_ID;
const third = ArtifactFixtures.DOCUMENT_ARTIFACT_ID;

const pageSchema = z.object({
  artifacts: z.array(z.object({ artifactId: z.string() })),
  next: z.string().nullable(),
});

let served: ArtifactLibraryHarness;

beforeEach(async () => {
  served = await ArtifactLibraryHarness.start();
});

afterEach(async () => {
  await served.stop();
});

it('GET /api/artifacts lists the signed-in person’s accepted artifacts, newest first, leaving out others’ and unaccepted ones', async () => {
  await served.accept({
    n: 1,
    artifactId: first,
    at: new Date('2026-03-01'),
  });
  await served.accept({
    n: 2,
    artifactId: third,
    at: new Date('2026-03-02'),
  });
  await served.accept({
    n: 3,
    artifactId: second,
    principalId: artifactPrincipals.second,
  });
  await served.artifacts.recordVersion(
    ArtifactFixtures.version(ArtifactFixtures.envelope(4), {
      artifactId: '10000000-0000-4000-8000-000000000009',
    }),
  );

  const response = await served.get('/api/artifacts');

  expect(response.statusCode).toBe(200);
  expect(response.body).toMatchObject({
    artifacts: [
      { artifactId: third, title: 'Login screen', openComments: 0 },
      { artifactId: first, version: 1, versions: 1 },
    ],
    next: null,
  });
});

it('GET /api/artifacts names the agent and the ticket of the newest accepted version, and leaves the ticket out when it names none', async () => {
  await served.accept({
    n: 1,
    artifactId: first,
    links: { ticket: 'acme/app#12' },
    at: new Date('2026-03-01'),
  });
  await served.accept({
    n: 2,
    artifactId: second,
    at: new Date('2026-03-02'),
  });

  const response = await served.get('/api/artifacts');

  expect(response.body).toEqual({
    artifacts: [
      expect.not.objectContaining({ ticket: expect.anything() }),
      expect.objectContaining({ artifactId: first, ticket: 'acme/app#12' }),
    ],
    next: null,
  });
  expect(response.body).toMatchObject({
    artifacts: [{ agent: 'Agent one' }, { agent: 'Agent one' }],
  });
});

it('GET /api/artifacts pages with a cursor so that each artifact is visited once, even when two were accepted together', async () => {
  const at = new Date('2026-03-01T10:00:00Z');
  await served.accept({ n: 1, artifactId: first, at });
  await served.accept({ n: 2, artifactId: second, at });
  await served.accept({ n: 3, artifactId: third, at });

  const visited: string[] = [];
  let path = '/api/artifacts?limit=1';
  for (let pages = 0; pages < 5; pages += 1) {
    const page = pageSchema.parse((await served.get(path)).body);
    visited.push(...page.artifacts.map(({ artifactId }) => artifactId));
    if (page.next === null) {
      break;
    }
    path = `/api/artifacts?limit=1&cursor=${page.next}`;
  }

  expect(visited.toSorted()).toEqual([first, second, third].toSorted());
});

it('GET /api/artifacts filters by kind and by title', async () => {
  await served.accept({ n: 1, artifactId: first, title: 'Login screen' });
  await served.accept({ n: 2, artifactId: third, title: 'Dashboard' });
  await served.artifacts.recordVersion(
    ArtifactFixtures.version(ArtifactFixtures.envelope(3), {
      artifactId: second,
      kind: 'document',
      title: 'Billing notes',
    }),
  );
  await served.artifacts.markAccepted({
    versionId: ArtifactFixtures.envelope(3),
  });

  const documents = await served.get('/api/artifacts?kind=document');
  const titled = await served.get('/api/artifacts?query=login');

  expect(documents.body).toMatchObject({
    artifacts: [{ artifactId: second }],
  });
  expect(titled.body).toMatchObject({ artifacts: [{ artifactId: first }] });
});

it('GET /api/artifacts refuses a limit outside 1 to 100, a search holding a NUL, and a cursor it did not give out', async () => {
  const cursorAt = (reportedAt: string): string =>
    ArtifactLibraryCursor.encode({ reportedAt, artifactId: first });
  const queries = [
    'limit=0',
    'limit=101',
    'cursor=nonsense',
    'query=a%00b',
    `cursor=${cursorAt('0000-01-01T00:00:00Z')}`,
    `cursor=${cursorAt('2026-01-01T00:00:00+23:00')}`,
  ];

  const statuses = await Promise.all(
    queries.map(
      async (query) => (await served.get(`/api/artifacts?${query}`)).statusCode,
    ),
  );

  expect(statuses).toEqual([400, 400, 400, 400, 400, 400]);
});

it('shows the title of the newest accepted version on the list and on the read, even when a later version is pending or rejected', async () => {
  await served.accept({ n: 1, artifactId: first, title: 'Accepted first' });
  await served.accept({ n: 2, artifactId: second, title: 'Accepted second' });
  await served.artifacts.recordVersion(
    ArtifactFixtures.version(ArtifactFixtures.envelope(3), {
      artifactId: first,
      version: 2,
      title: 'Pending first',
    }),
  );
  await served.artifacts.recordVersion(
    ArtifactFixtures.version(ArtifactFixtures.envelope(4), {
      artifactId: second,
      version: 2,
      title: 'Rejected second',
    }),
  );
  await served.artifacts.markRejected({
    versionId: ArtifactFixtures.envelope(4),
    problems: [{ code: 'bad', message: 'No' }],
  });

  const list = await served.get('/api/artifacts');
  const readFirst = await served.get(`/api/artifacts/${first}`);
  const readSecond = await served.get(`/api/artifacts/${second}`);

  const titles = z
    .object({ artifacts: z.array(z.object({ title: z.string() })) })
    .parse(list.body)
    .artifacts.map(({ title }) => title)
    .toSorted();
  expect(titles).toEqual(['Accepted first', 'Accepted second']);
  expect(readFirst.body).toMatchObject({ title: 'Accepted first' });
  expect(readSecond.body).toMatchObject({ title: 'Accepted second' });
});

it('GET /api/artifacts answers 401 when signed out', async () => {
  const response = await served.get('/api/artifacts', false);

  expect(response.statusCode).toBe(401);
});

it('GET /api/artifacts/:artifactId reads the accepted versions with thumbnails, links, open comments and the open question, and never the content hash', async () => {
  await served.accept({ n: 1, artifactId: first });
  await served.accept({
    n: 2,
    artifactId: first,
    version: 2,
    title: 'Login v2',
  });
  await served.artifacts.recordVersion(
    ArtifactFixtures.version(ArtifactFixtures.envelope(3), {
      version: 3,
      title: 'Pending',
    }),
  );
  await served.renders.recordRendered({
    versionId: ArtifactFixtures.envelope(2),
    variantKey: 'a',
    width: 'compact',
    overflowPx: 0,
    thumbnailSha256: ArtifactFixtures.OTHER_SHA,
  });
  const questionId = '30000000-0000-4000-8000-000000000001';
  served.artifacts.links.open(questionId);
  await served.artifacts.linkQuestion({
    principalId: artifactPrincipals.first,
    artifactIds: [first],
    questionId,
  });
  await served.comments.post({
    ...ArtifactFixtures.comment(first),
    ownerUserId: served.adaId,
  });

  const response = await served.get(`/api/artifacts/${first}`);

  expect(response.statusCode).toBe(200);
  expect(response.body).toMatchObject({
    artifactId: first,
    title: 'Login v2',
    openComments: 1,
    agent: 'Agent one',
    openQuestionId: questionId,
    versions: [
      { version: 1, variants: [{ key: 'a', thumbnails: {} }] },
      {
        version: 2,
        title: 'Login v2',
        variants: [
          {
            key: 'a',
            thumbnails: {
              compact: `https://artifacts.test/t/${ArtifactFixtures.OTHER_SHA}.png`,
            },
          },
        ],
      },
    ],
  });
  expect(JSON.stringify(response.body)).not.toContain(ArtifactFixtures.SHA);
});

it('GET /api/artifacts/:artifactId answers 404 for another person’s artifact, one that does not exist and one with no accepted version, and 401 signed out', async () => {
  await served.accept({
    n: 1,
    artifactId: second,
    principalId: artifactPrincipals.second,
  });
  await served.artifacts.recordVersion(
    ArtifactFixtures.version(ArtifactFixtures.envelope(2), {
      artifactId: third,
    }),
  );

  const statuses = await Promise.all(
    [second, third, '10000000-0000-4000-8000-0000000000ff'].map(
      async (id) => (await served.get(`/api/artifacts/${id}`)).statusCode,
    ),
  );
  const signedOut = await served.get(`/api/artifacts/${first}`, false);

  expect(statuses).toEqual([404, 404, 404]);
  expect(signedOut.statusCode).toBe(401);
});

it('GET /api/artifacts?taskId= lists only what the agent session of that task published', async () => {
  await served.accept({
    n: 1,
    artifactId: first,
    sessionId: chatSessionId,
  });
  await served.accept({ n: 2, artifactId: second, sessionId: 'another' });

  const response = await served.get(`/api/artifacts?taskId=${chatTaskId}`);
  const unknown = await served.get(
    '/api/artifacts?taskId=20000000-0000-4000-8000-0000000000ff',
  );
  const malformed = await served.get('/api/artifacts?taskId=nope');

  expect(pageSchema.parse(response.body).artifacts).toEqual([
    expect.objectContaining({ artifactId: first }),
  ]);
  expect(pageSchema.parse(unknown.body).artifacts).toEqual([]);
  expect(malformed.statusCode).toBe(400);
});
