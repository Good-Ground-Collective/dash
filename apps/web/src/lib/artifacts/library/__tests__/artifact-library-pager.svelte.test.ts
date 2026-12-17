import { describe, expect, it } from 'vitest';
import type {
  ArtifactLibraryItem,
  ArtifactLibraryList,
} from '#lib/api/artifacts/artifact-library-contracts.ts';
import type { ArtifactLibraryReads } from '#lib/api/artifacts/http-artifact-library.ts';
import { ArtifactLibraryPagerSvelte } from '#lib/artifacts/library/artifact-library-pager.svelte.ts';

class Items {
  static of(n: number): ArtifactLibraryItem {
    return {
      artifactId: `d0000000-0000-4000-8000-00000000000${String(n)}`,
      versionId: `d0000000-0000-4000-8000-00000000001${String(n)}`,
      title: `Artifact ${String(n)}`,
      kind: 'html',
      widths: ['wide'],
      version: 1,
      versions: 1,
      reportedAt: new Date('2026-12-04T12:00:00.000Z'),
      openComments: 0,
      thumbnails: {},
    };
  }
}

type Answer = ArtifactLibraryList | Error;

class ScriptedReads implements ArtifactLibraryReads {
  readonly asked: {
    cursor?: string | undefined;
    kind?: string | undefined;
    query?: string | undefined;
  }[] = [];

  constructor(private readonly answers: Answer[]) {}

  async list(props: {
    cursor?: string | undefined;
    kind?: string | undefined;
    query?: string | undefined;
  }): Promise<ArtifactLibraryList> {
    this.asked.push(props);
    const answer = this.answers.shift();
    if (answer === undefined || answer instanceof Error) {
      return Promise.reject(answer ?? new Error('No more answers'));
    }
    return answer;
  }

  async find(): Promise<never> {
    return Promise.reject(new Error('The pager never reads one artifact'));
  }
}

class Pagers {
  static over(reads: ScriptedReads, next: string | null = 'c1') {
    return new ArtifactLibraryPagerSvelte({
      initial: { artifacts: [Items.of(1)], next },
      filter: { kind: 'document', query: 'login' },
      reads,
    });
  }
}

describe('ArtifactLibraryPagerSvelte', () => {
  it('adds the next page after the cursor of the last, keeping the filter', async () => {
    const reads = new ScriptedReads([{ artifacts: [Items.of(2)], next: null }]);
    const pager = Pagers.over(reads);

    await pager.loadMore();

    expect(reads.asked).toEqual([
      { cursor: 'c1', kind: 'document', query: 'login' },
    ]);
    expect(pager.artifacts.map(({ title }) => title)).toEqual([
      'Artifact 1',
      'Artifact 2',
    ]);
    expect(pager.hasMore).toBe(false);
  });

  it('asks for nothing on the last page', async () => {
    const reads = new ScriptedReads([]);
    const pager = Pagers.over(reads, null);

    await pager.loadMore();

    expect(reads.asked).toEqual([]);
    expect(pager.hasMore).toBe(false);
  });

  it('keeps what it showed when a page fails, and can ask for it again', async () => {
    const reads = new ScriptedReads([
      new Error('down'),
      { artifacts: [Items.of(2)], next: null },
    ]);
    const pager = Pagers.over(reads);

    await pager.loadMore();
    expect(pager.failed).toBe(true);
    expect(pager.artifacts).toHaveLength(1);
    expect(pager.hasMore).toBe(true);

    await pager.loadMore();
    expect(pager.failed).toBe(false);
    expect(pager.artifacts).toHaveLength(2);
  });
});
