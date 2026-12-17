import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';

const { envelope, version } = ArtifactFixtures;
const owner = artifactPrincipals.owner;
const first = ArtifactFixtures.ARTIFACT_ID;
const second = ArtifactFixtures.OTHER_ARTIFACT_ID;
const third = ArtifactFixtures.DOCUMENT_ARTIFACT_ID;

/** Listing and reading the artifacts a person was handed. */
export class ArtifactLibraryCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactLibraryCases.listing(world);
    ArtifactLibraryCases.unnamedReporter(world);
    ArtifactLibraryCases.shownVersion(world);
    ArtifactLibraryCases.paging(world);
    ArtifactLibraryCases.filtering(world);
    ArtifactLibraryCases.reading(world);
  }

  private static async record(
    world: ArtifactWorld,
    n: number,
    overrides: Parameters<typeof version>[1] = {},
  ): Promise<void> {
    await world.artifacts.recordVersion(version(envelope(n), overrides));
  }

  private static async accept(
    world: ArtifactWorld,
    n: number,
    overrides: Parameters<typeof version>[1] = {},
  ): Promise<void> {
    await ArtifactLibraryCases.record(world, n, overrides);
    await world.artifacts.markAccepted({ versionId: envelope(n) });
  }

  private static async idsOf(world: ArtifactWorld): Promise<string[]> {
    const page = await world.library.list({ ownerUserId: owner, limit: 100 });
    return page.entries.map(({ history }) => history.artifact.id);
  }

  private static listing(world: () => ArtifactWorld): void {
    it('lists an artifact with no question and no ticket, newest accepted version first', async () => {
      await ArtifactLibraryCases.accept(world(), 1, { artifactId: first });
      await ArtifactLibraryCases.accept(world(), 2, { artifactId: second });
      await world().stampVersion(envelope(1), new Date('2026-01-01T10:00:00Z'));
      await world().stampVersion(envelope(2), new Date('2026-01-02T10:00:00Z'));

      const page = await world().library.list({
        ownerUserId: owner,
        limit: 30,
      });

      expect(page.entries.map(({ history }) => history.artifact.id)).toEqual([
        second,
        first,
      ]);
      expect(page.entries[1]).toMatchObject({
        history: { questionIds: [], versions: [{ status: 'accepted' }] },
      });
      expect(Date.parse(page.entries[1]?.reportedAt ?? '')).toBe(
        Date.parse('2026-01-01T10:00:00Z'),
      );
      expect(page.next).toBeNull();
    });

    it('leaves out an artifact with only a pending or only a rejected version', async () => {
      await ArtifactLibraryCases.accept(world(), 1, { artifactId: first });
      await ArtifactLibraryCases.record(world(), 2, { artifactId: second });
      await ArtifactLibraryCases.record(world(), 3, { artifactId: third });
      await world().artifacts.markRejected({
        versionId: envelope(3),
        problems: [{ code: 'bad', message: 'No' }],
      });

      expect(await ArtifactLibraryCases.idsOf(world())).toEqual([first]);
    });

    it('names the account that reported each artifact', async () => {
      await ArtifactLibraryCases.accept(world(), 1, { artifactId: first });

      const page = await world().library.list({
        ownerUserId: owner,
        limit: 30,
      });

      expect(page.entries[0]?.reporterName).toBe('Agent one');
    });

    it('lists only the artifacts of accounts the person owns', async () => {
      await ArtifactLibraryCases.accept(world(), 1);

      const page = await world().library.list({
        ownerUserId: randomUUID(),
        limit: 30,
      });

      expect(page.entries).toEqual([]);
    });
  }

  private static unnamedReporter(world: () => ArtifactWorld): void {
    it('lists an artifact whose reporting account has no name, with no name', async () => {
      await ArtifactLibraryCases.accept(world(), 1, {
        artifactId: first,
        principalId: artifactPrincipals.unnamed,
      });

      const page = await world().library.list({
        ownerUserId: owner,
        limit: 30,
      });
      const found = await world().library.find({
        ownerUserId: owner,
        artifactId: first,
      });

      expect(page.entries.map(({ history }) => history.artifact.id)).toEqual([
        first,
      ]);
      expect(page.entries[0]?.reporterName).toBe('');
      expect(found?.reporterName).toBe('');
    });
  }

  private static shownVersion(world: () => ArtifactWorld): void {
    it('orders by the newest accepted version, not by a later pending or rejected one', async () => {
      await ArtifactLibraryCases.accept(world(), 1, { artifactId: first });
      await ArtifactLibraryCases.accept(world(), 2, { artifactId: second });
      await ArtifactLibraryCases.accept(world(), 3, {
        artifactId: third,
        version: 1,
      });
      await ArtifactLibraryCases.record(world(), 4, {
        artifactId: first,
        version: 2,
        title: 'Pending title',
      });
      await ArtifactLibraryCases.record(world(), 5, {
        artifactId: second,
        version: 2,
        title: 'Rejected title',
      });
      await world().artifacts.markRejected({
        versionId: envelope(5),
        problems: [{ code: 'bad', message: 'No' }],
      });
      for (const [n, day] of [
        [1, 1],
        [2, 2],
        [3, 3],
        [4, 9],
        [5, 9],
      ] as const) {
        await world().stampVersion(
          envelope(n),
          new Date(Date.UTC(2026, 0, day, 10)),
        );
      }

      const page = await world().library.list({
        ownerUserId: owner,
        limit: 30,
      });

      expect(page.entries.map(({ history }) => history.artifact.id)).toEqual([
        third,
        second,
        first,
      ]);
    });
  }

  private static paging(world: () => ArtifactWorld): void {
    it('visits each artifact once when two were accepted at the same moment', async () => {
      const at = new Date('2026-02-01T10:00:00Z');
      const ids = [first, second, third];
      for (const [index, artifactId] of ids.entries()) {
        await ArtifactLibraryCases.accept(world(), index + 1, { artifactId });
        await world().stampVersion(envelope(index + 1), at);
      }

      const visited: string[] = [];
      let before;
      do {
        const page = await world().library.list({
          ownerUserId: owner,
          limit: 1,
          before,
        });
        visited.push(...page.entries.map(({ history }) => history.artifact.id));
        before = page.next ?? undefined;
      } while (before !== undefined);

      expect(visited.toSorted()).toEqual(ids.toSorted());
      expect(new Set(visited).size).toBe(3);
    });

    it('answers the last page with no next', async () => {
      await ArtifactLibraryCases.accept(world(), 1, { artifactId: first });
      await ArtifactLibraryCases.accept(world(), 2, { artifactId: second });

      const page = await world().library.list({ ownerUserId: owner, limit: 2 });

      expect(page.entries).toHaveLength(2);
      expect(page.next).toBeNull();
    });
  }

  private static filtering(world: () => ArtifactWorld): void {
    it('filters by the kind and the title of the newest accepted version', async () => {
      await ArtifactLibraryCases.accept(world(), 1, {
        artifactId: first,
        title: 'Login screen',
      });
      await ArtifactLibraryCases.accept(world(), 2, {
        artifactId: second,
        title: 'Billing notes',
        kind: 'document',
      });
      await ArtifactLibraryCases.accept(world(), 3, {
        artifactId: second,
        version: 2,
        title: 'Invoice notes',
        kind: 'document',
      });

      const documents = await world().library.list({
        ownerUserId: owner,
        limit: 30,
        kind: 'document',
      });
      const login = await world().library.list({
        ownerUserId: owner,
        limit: 30,
        query: 'LOGIN',
      });
      const stale = await world().library.list({
        ownerUserId: owner,
        limit: 30,
        query: 'billing',
      });

      expect(
        documents.entries.map(({ history }) => history.artifact.id),
      ).toEqual([second]);
      expect(login.entries.map(({ history }) => history.artifact.id)).toEqual([
        first,
      ]);
      expect(stale.entries).toEqual([]);
    });

    it('takes percent signs and underscores in a search as plain text', async () => {
      await ArtifactLibraryCases.accept(world(), 1, { title: 'Plan A' });

      const page = await world().library.list({
        ownerUserId: owner,
        limit: 30,
        query: '%',
      });

      expect(page.entries).toEqual([]);
    });
  }

  private static reading(world: () => ArtifactWorld): void {
    it('reads an artifact with its versions and the open question that shows it', async () => {
      await ArtifactLibraryCases.accept(world(), 1);
      await ArtifactLibraryCases.accept(world(), 2, { version: 2 });
      const questionId = await world().question();
      await world().artifacts.linkQuestion({
        principalId: artifactPrincipals.first,
        artifactIds: [first],
        questionId,
      });

      const found = await world().library.find({
        ownerUserId: owner,
        artifactId: first,
      });

      expect(found).toMatchObject({
        openQuestionId: questionId,
        history: {
          artifact: { id: first },
          versions: [{ version: 1 }, { version: 2 }],
        },
      });
    });

    it('names no question when none is open, or when there is none', async () => {
      await ArtifactLibraryCases.accept(world(), 1);
      const closed = await world().question();
      await world().artifacts.linkQuestion({
        principalId: artifactPrincipals.first,
        artifactIds: [first],
        questionId: closed,
      });
      await world().closeQuestion(closed);

      const found = await world().library.find({
        ownerUserId: owner,
        artifactId: first,
      });

      expect(found?.openQuestionId).toBeNull();
    });

    it('finds nothing for an artifact that is not theirs, does not exist or has no accepted version', async () => {
      await ArtifactLibraryCases.accept(world(), 1, { artifactId: first });
      await ArtifactLibraryCases.record(world(), 2, { artifactId: second });

      const notTheirs = await world().library.find({
        ownerUserId: randomUUID(),
        artifactId: first,
      });
      const missing = await world().library.find({
        ownerUserId: owner,
        artifactId: randomUUID(),
      });
      const unaccepted = await world().library.find({
        ownerUserId: owner,
        artifactId: second,
      });

      expect([notTheirs, missing, unaccepted]).toEqual([null, null, null]);
    });
  }
}
