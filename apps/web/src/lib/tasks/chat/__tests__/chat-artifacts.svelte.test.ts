import { describe, expect, it, vi } from 'vitest';
import { ChatArtifactItems } from '#lib/tasks/chat/__tests__/support/chat-artifact-items.ts';
import { ChatHandStream } from '#lib/tasks/chat/__tests__/support/chat-hand-stream.ts';
import { FakeChatArtifactLibrary } from '#lib/tasks/chat/__tests__/support/fake-chat-artifact-library.ts';
import { ChatArtifactsSvelte } from '#lib/tasks/chat/chat-artifacts.svelte.ts';
import { TaskChatLiveEvents } from '#lib/tasks/chat/task-chat-live-events.ts';

const taskId = 'f0000000-0000-4000-8000-000000000001';
const otherTaskId = 'f0000000-0000-4000-8000-000000000002';
const threadId = 'f0000000-0000-4000-8000-000000000003';
const questionId = 'c0000000-0000-4000-8000-000000000032';

describe('ChatArtifactsSvelte', () => {
  it('makes cards of what Mission Control lists for the chat’s task, each opening where its question or its page is', async () => {
    const library = new FakeChatArtifactLibrary();
    library.items = [
      ChatArtifactItems.of({ n: 1, reportedAt: '2026-12-06T10:00:00Z' }),
      ChatArtifactItems.of({ n: 2, reportedAt: '2026-12-06T09:30:00Z' }),
    ];
    library.asking = questionId;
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
    const library = new FakeChatArtifactLibrary();
    library.items = [
      ChatArtifactItems.of({ n: 1, reportedAt: '2026-12-06T10:00:00Z' }),
    ];
    const artifacts = new ChatArtifactsSvelte({ taskId, library });
    await artifacts.refresh();

    library.down = true;
    await artifacts.refresh();

    expect(artifacts.cards).toHaveLength(1);
  });
});

describe('ChatArtifactsSvelte, listing all of a chat’s artifacts', () => {
  it('lists every artifact of the chat, page after page', async () => {
    const library = new FakeChatArtifactLibrary();
    library.items = Array.from({ length: 65 }, (_, index) =>
      ChatArtifactItems.of({
        n: index + 1,
        reportedAt: '2026-12-06T10:00:00Z',
      }),
    );
    const artifacts = new ChatArtifactsSvelte({ taskId, library });

    await artifacts.refresh();

    expect(artifacts.cards.map(({ id }) => id)).toEqual(
      library.items.map(({ artifactId }) => artifactId),
    );
    expect(library.asked).toEqual([taskId, taskId, taskId]);
  });

  it('places a revised artifact when it was first published, and leaves it there while that cannot be read', async () => {
    const library = new FakeChatArtifactLibrary();
    const item = ChatArtifactItems.of({
      n: 1,
      reportedAt: '2026-12-06T10:00:00Z',
    });
    const first = new Date('2026-12-06T09:00:00Z');
    library.items = [item];
    library.firstReportedAt.set(item.artifactId, first);
    const artifacts = new ChatArtifactsSvelte({ taskId, library });

    await artifacts.refresh();
    expect(artifacts.cards[0]?.publishedAt).toEqual(first);

    library.detailsDown = true;
    await artifacts.refresh();
    expect(artifacts.cards[0]?.publishedAt).toEqual(first);
  });
});

describe('ChatArtifactsSvelte, as questions open and close', () => {
  it('reads the question again when one opens on a published artifact, and when it closes', async () => {
    const library = new FakeChatArtifactLibrary();
    library.items = [
      ChatArtifactItems.of({ n: 1, reportedAt: '2026-12-06T10:00:00Z' }),
    ];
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
    const library = new FakeChatArtifactLibrary();
    const artifacts = new ChatArtifactsSvelte({ taskId, library });

    await artifacts.questionsChanged([questionId]);
    await artifacts.questionsChanged([questionId]);

    expect(library.asked).toEqual([]);
  });

  it('keeps the newer read when an older one answers after it', async () => {
    const library = new FakeChatArtifactLibrary();
    library.items = [
      ChatArtifactItems.of({ n: 1, reportedAt: '2026-12-06T10:00:00Z' }),
    ];
    const artifacts = new ChatArtifactsSvelte({ taskId, library });
    const { promise, resolve } = Promise.withResolvers<void>();
    library.asking = questionId;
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
    const library = new FakeChatArtifactLibrary();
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
