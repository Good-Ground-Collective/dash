import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { z } from 'zod';

import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import { ServedDatabaseArtifacts } from '#src/artifacts/__tests__/support/members/served-database-artifacts.ts';

const artifact = `/api/artifacts/${ArtifactFixtures.ARTIFACT_ID}`;
const comments = `${artifact}/comments`;
const commentSchema = z.object({ id: z.uuid() });

/** What the artifacts module over Postgres answers to the members of the artifact's workspace and of another. */
export class ArtifactMemberDatabaseCases {
  private database: ArtifactsDatabase | undefined;
  private served: ServedDatabaseArtifacts | undefined;
  private commentId = '';

  private constructor() {}

  private get running(): ServedDatabaseArtifacts {
    if (this.served === undefined) {
      throw new TypeError('The artifacts module did not start');
    }
    return this.served;
  }

  /** Starts the module over an emptied database, with one open comment by Ada. */
  private async arrange(): Promise<void> {
    if (this.database === undefined) {
      throw new TypeError('The test database did not open');
    }
    await this.database.reset();
    this.served = await ServedDatabaseArtifacts.start(this.database);

    const posted = await this.served.send({
      cookie: this.served.cookies.ada,
      path: comments,
      payload: { version: 1, body: 'Tighten the spacing' },
    });
    this.commentId = commentSchema.parse(posted.body).id;
    this.served.published.length = 0;
  }

  private async refusesAnotherWorkspace(): Promise<void> {
    const served = this.running;
    const cookie = served.cookies.grace;

    const list = await served.send({ cookie, path: '/api/artifacts' });
    const refused = await Promise.all([
      served.send({ cookie, path: artifact }),
      served.send({ cookie, path: comments }),
      served.send({
        cookie,
        path: comments,
        payload: { version: 1, body: 'Hello' },
      }),
      served.send({
        cookie,
        path: `${comments}/${this.commentId}/resolve`,
        payload: {},
      }),
    ]);

    expect(list.body).toMatchObject({ artifacts: [] });
    expect(refused.map(({ statusCode }) => statusCode)).toEqual([
      404, 404, 404, 404,
    ]);
    await expect(
      served.send({ cookie: served.cookies.ada, path: comments }),
    ).resolves.toMatchObject({
      body: { comments: [{ id: this.commentId, status: 'open' }] },
    });
    expect(served.published).toEqual([]);
  }

  private async servesASecondMember(): Promise<void> {
    const served = this.running;
    const cookie = served.cookies.linus;

    const list = await served.send({ cookie, path: '/api/artifacts' });
    const detail = await served.send({ cookie, path: artifact });
    const read = await served.send({ cookie, path: comments });
    const posted = await served.send({
      cookie,
      path: comments,
      payload: { version: 1, body: 'Agreed' },
    });
    const resolved = await served.send({
      cookie,
      path: `${comments}/${this.commentId}/resolve`,
      payload: {},
    });

    expect(list.body).toMatchObject({
      artifacts: [{ artifactId: ArtifactFixtures.ARTIFACT_ID }],
    });
    expect(detail.statusCode).toBe(200);
    expect(read.body).toMatchObject({ comments: [{ id: this.commentId }] });
    expect(posted).toMatchObject({
      statusCode: 201,
      body: { authorUserId: served.personId('linus') },
    });
    expect(resolved).toMatchObject({
      statusCode: 200,
      body: { status: 'resolved' },
    });
    this.expectEachMemberToldTwice();
  }

  private expectEachMemberToldTwice(): void {
    const served = this.running;
    const told = served.published.map(({ audience }) => audience);

    expect(told).toHaveLength(4);
    for (const name of ['ada', 'linus'] as const) {
      const audience = { kind: 'person', userId: served.personId(name) };
      expect(
        told.filter(
          (each) => JSON.stringify(each) === JSON.stringify(audience),
        ),
      ).toHaveLength(2);
    }
  }

  /** Registers the cases against the server at `databaseUrl`, skipping them when it is null. */
  static define(databaseUrl: string | null): void {
    describe.skipIf(databaseUrl === null)(
      'the artifacts of two workspaces in Postgres',
      () => {
        const cases = new ArtifactMemberDatabaseCases();
        beforeAll(async () => {
          cases.database = await ArtifactsDatabase.open({
            serverUrl: databaseUrl ?? '',
            name: 'dash_test_artifacts_module',
          });
        });
        beforeEach(async () => {
          await cases.arrange();
        });
        afterEach(async () => {
          await cases.served?.stop();
        });
        afterAll(async () => {
          await cases.database?.close();
        });

        it('shows another workspace’s member nothing and lets them change nothing', async () => {
          await cases.refusesAnotherWorkspace();
        });
        it('lets a second member list, open, read, comment and resolve, telling each member', async () => {
          await cases.servesASecondMember();
        });
      },
    );
  }
}
