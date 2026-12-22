import { describe, expect, it, vi } from 'vitest';
import type {
  ArtifactLibraryDetail,
  ArtifactLibraryItem,
} from '#lib/api/artifacts/artifact-library-contracts.ts';
import type { ArtifactLibraryReads } from '#lib/api/artifacts/http-artifact-library.ts';
import { ChatHandStream } from '#lib/tasks/chat/__tests__/support/chat-hand-stream.ts';
import { ChatArtifactsSvelte } from '#lib/tasks/chat/chat-artifacts.svelte.ts';
import { TaskChatLiveEvents } from '#lib/tasks/chat/task-chat-live-events.ts';

const taskId = 'f0000000-0000-4000-8000-000000000001';
const otherTaskId = 'f0000000-0000-4000-8000-000000000002';
const threadId = 'f0000000-0000-4000-8000-000000000003';
const questionId = 'c0000000-0000-4000-8000-000000000032';

class Items {
  static of(props: { n: number; reportedAt: string }): ArtifactLibraryItem {
    return {
      artifactId: `d0000000-0000-4000-8000-00000000000${String(props.n)}`,
      versionId: `e0000000-0000-4000-8000-00000000000${String(props.n)}`,
      title: `Artifact ${String(props.n)}`,
      kind: 'html',
      widths: ['compact'],
      version: 2,
      versions: 2,
      reportedAt: new Date(props.reportedAt),
      openComments: 0,
      agent: 'juniper',
      thumbnails: { compact: 'https://thumbs.test/a.png' },
    };
  }
}

class FakeLibrary implements ArtifactLibraryReads {
  items: ArtifactLibraryItem[] = [];
  down = false;
  /** The open question that shows `Artifact 1`, `null` while none does. */
  asking: string | null = questionId;
  /** Held reads wait here until the test lets them answer. */
  hold: Promise<void> | null = null;
  readonly asked: (string | undefined)[] = [];

  list(props: {
    taskId?: string | undefined;
  }): Promise<{ artifacts: ArtifactLibraryItem[]; next: null }> {
    this.asked.push(props.taskId);
    if (this.down) return Promise.reject(new Error('down'));
    return Promise.resolve({ artifacts: this.items, next: null });
  }

  find(props: { artifactId: string }): Promise<ArtifactLibraryDetail> {
    const found = this.items.find(
      ({ artifactId }) => artifactId === props.artifactId,
    )!;
    const asking = found.title === 'Artifact 1' ? this.asking : null;
    const held = this.hold ?? Promise.resolve();
    return held.then(() => ({
      artifactId: found.artifactId,
      title: found.title,
      kind: 'html',
      openComments: 0,
      openQuestionId: asking,
      versions: [
        {
          versionId: found.versionId,
          version: 2,
          title: found.title,
          kind: 'html',
          widths: ['compact'],
          links: null,
          reportedAt: found.reportedAt,
          variants: [{ key: 'b', label: 'B', thumbnails: {} }],
        },
      ],
    }));
  }
}

describe('ChatArtifactsSvelte', () => {
  it('makes cards of what Mission Control lists for the chat’s task, each opening where its question or its page is', async () => {
    const library = new FakeLibrary();
    library.items = [
      Items.of({ n: 1, reportedAt: '2026-12-06T10:00:00Z' }),
      Items.of({ n: 2, reportedAt: '2026-12-06T09:30:00Z' }),
    ];
    const artifacts = new ChatArtifactsSvelte({ taskId, library });

    await artifacts.refresh();

    expect(artifacts.cards.map(({ title }) => title)).toEqual([
      'Artifact 1',
      'Artifact 2',
    ]);
    expect(artifacts.cards[0]).toMatchObject({
      meta: 'juniper · v2',
      questionId,
      variantKey: 'b',
      href: `/questions/${questionId}?artifact=${library.items[0]!.artifactId}`,
    });
    expect(library.asked).toEqual([taskId]);
    expect(artifacts.cards[1]?.href).toBe(
      `/artifacts/${library.items[1]!.artifactId}`,
    );
  });

  it('keeps its cards when a read fails', async () => {
    const library = new FakeLibrary();
    library.items = [Items.of({ n: 1, reportedAt: '2026-12-06T10:00:00Z' })];
    const artifacts = new ChatArtifactsSvelte({ taskId, library });
    await artifacts.refresh();

    library.down = true;
    await artifacts.refresh();

    expect(artifacts.cards).toHaveLength(1);
  });
});

describe('ChatArtifactsSvelte, as questions open and close', () => {
  it('reads the question again when one opens on a published artifact, and when it closes', async () => {
    const library = new FakeLibrary();
    library.items = [Items.of({ n: 1, reportedAt: '2026-12-06T10:00:00Z' })];
    library.asking = null;
    const page = `/artifacts/${library.items[0]!.artifactId}`;
    const artifacts = new ChatArtifactsSvelte({ taskId, library });
    await artifacts.questionsChanged([]);
    await artifacts.refresh();
    expect(artifacts.cards[0]).toMatchObject({ questionId: null, href: page });

    library.asking = questionId;
    await artifacts.questionsChanged([questionId]);
    expect(artifacts.cards[0]).toMatchObject({
      questionId,
      href: `/questions/${questionId}?artifact=${library.items[0]!.artifactId}`,
    });

    library.asking = null;
    await artifacts.questionsChanged([]);
    expect(artifacts.cards[0]).toMatchObject({ questionId: null, href: page });
  });

  it('reads nothing while the open questions stay the same', async () => {
    const library = new FakeLibrary();
    const artifacts = new ChatArtifactsSvelte({ taskId, library });

    await artifacts.questionsChanged([questionId]);
    await artifacts.questionsChanged([questionId]);

    expect(library.asked).toEqual([]);
  });

  it('keeps the newer read when an older one answers after it', async () => {
    const library = new FakeLibrary();
    library.items = [Items.of({ n: 1, reportedAt: '2026-12-06T10:00:00Z' })];
    const artifacts = new ChatArtifactsSvelte({ taskId, library });
    const { promise, resolve } = Promise.withResolvers<void>();
    library.hold = promise;
    const older = artifacts.refresh();
    await vi.waitFor(() => expect(library.asked).toHaveLength(1));
    await Promise.resolve();

    library.hold = null;
    library.asking = null;
    await artifacts.refresh();
    resolve();
    await older;

    expect(artifacts.cards[0]?.questionId).toBeNull();
  });
});

describe('ChatArtifactsSvelte, following the chat’s stream', () => {
  it('reads for a line stored in its own chat, not in another, and whenever the stream opens', () => {
    const library = new FakeLibrary();
    const stream = new ChatHandStream();
    new ChatArtifactsSvelte({ taskId, library }).follow(stream);
    const { name } = TaskChatLiveEvents.TRANSCRIPT_UPDATED;

    stream.publish(name, { taskId: otherTaskId, threadId, seq: 1 });
    expect(library.asked).toEqual([]);

    stream.publish(name, { taskId, threadId, seq: 2 });
    expect(library.asked).toEqual([taskId]);

    stream.open(false);
    expect(library.asked).toEqual([taskId, taskId]);
  });
});
