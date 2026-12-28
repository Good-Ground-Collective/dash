import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const claimId = randomUUID();
const laterClaimId = randomUUID();

/** The transcript of a chat: the owner's lines, the bench's lines and how they are read. */
export class TranscriptCases {
  static define(world: () => TaskWorld): void {
    TranscriptCases.numbersOwnerLinesAfterTheLastLine(world);
    TranscriptCases.storesBenchLinesOnceBySeq(world);
    TranscriptCases.keepsBenchLinesThatShareAnOwnerLinesNumber(world);
    TranscriptCases.keepsLinesOfEachClaimOfAResumedChat(world);
    TranscriptCases.pagesInSeqOrder(world);
  }

  private static async chat(world: TaskWorld) {
    return TaskQueueing.queue(world, { kind: 'chat' });
  }

  private static numbersOwnerLinesAfterTheLastLine(
    world: () => TaskWorld,
  ): void {
    it("numbers the owner's line after the last line of the task, whoever wrote it", async () => {
      const chat = await TranscriptCases.chat(world());
      const other = await TranscriptCases.chat(world());
      await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        claimId,
        entries: [{ seq: 4, role: 'agent', text: 'Looking.' }],
        now: TaskFixtures.after(1),
      });

      const first = await world().chatMessages.recordMessage({
        workspaceId: foundingWorkspaceId,
        authorUserId: taskIds.ada,
        taskId: chat.id,
        text: 'And the tests?',
        imageIds: ['image-1'],
        sendNow: false,
        now: TaskFixtures.after(2),
      });
      const alone = await world().chatMessages.recordMessage({
        workspaceId: foundingWorkspaceId,
        authorUserId: taskIds.ada,
        taskId: other.id,
        text: 'Hello',
        imageIds: [],
        sendNow: false,
        now: TaskFixtures.after(2),
      });

      expect(first.entry).toMatchObject({
        seq: 2,
        role: 'owner',
        text: 'And the tests?',
        imageIds: ['image-1'],
        toolName: null,
      });
      expect(alone.entry.seq).toBe(1);
    });
  }

  private static keepsBenchLinesThatShareAnOwnerLinesNumber(
    world: () => TaskWorld,
  ): void {
    it("keeps a bench line numbered like an owner's line, and stores a re-posted bench line once", async () => {
      const chat = await TranscriptCases.chat(world());
      await world().chatMessages.recordMessage({
        workspaceId: foundingWorkspaceId,
        authorUserId: taskIds.ada,
        taskId: chat.id,
        text: 'Question',
        imageIds: [],
        sendNow: false,
        now: TaskFixtures.after(1),
      });
      const line = { seq: 1, role: 'agent' as const, text: 'Answer' };

      const first = await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        claimId,
        entries: [line],
        now: TaskFixtures.after(2),
      });
      const again = await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        claimId,
        entries: [line],
        now: TaskFixtures.after(3),
      });

      expect(first).toMatchObject([{ seq: 2, role: 'agent', text: 'Answer' }]);
      expect(again).toEqual([]);
      const stored = await world().transcript.page({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        afterSeq: 0,
        limit: 10,
      });
      expect(
        stored.map((entry) => [entry.seq, entry.role, entry.text]),
      ).toEqual([
        [1, 'owner', 'Question'],
        [2, 'agent', 'Answer'],
      ]);
    });
  }

  private static storesBenchLinesOnceBySeq(world: () => TaskWorld): void {
    it('stores each line the bench numbered once and answers only the lines that were new', async () => {
      const chat = await TranscriptCases.chat(world());
      const batch = [
        { seq: 1, role: 'agent' as const, text: 'Reading the build.' },
        {
          seq: 2,
          role: 'tool' as const,
          text: '{"command":"ls"}',
          toolName: 'Bash',
        },
      ];

      const first = await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        claimId,
        entries: batch,
        now: TaskFixtures.after(1),
      });
      const again = await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        claimId,
        entries: [...batch, { seq: 3, role: 'agent' as const, text: 'Done.' }],
        now: TaskFixtures.after(2),
      });

      expect(first.map((line) => line.seq)).toEqual([1, 2]);
      expect(first[1]).toMatchObject({ role: 'tool', toolName: 'Bash' });
      expect(again.map((line) => line.seq)).toEqual([3]);
      const stored = await world().transcript.page({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        afterSeq: 0,
        limit: 10,
      });
      expect(stored.map((line) => line.text)).toEqual([
        'Reading the build.',
        '{"command":"ls"}',
        'Done.',
      ]);
    });
  }

  private static keepsLinesOfEachClaimOfAResumedChat(
    world: () => TaskWorld,
  ): void {
    it('keeps the lines of a later claim that numbers its own lines from 1 again, and stores a re-sent batch once', async () => {
      const chat = await TranscriptCases.chat(world());
      const lines = (prefix: string) => [
        { seq: 1, role: 'agent' as const, text: `${prefix} one` },
        { seq: 2, role: 'agent' as const, text: `${prefix} two` },
      ];

      const first = await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        claimId,
        entries: lines('A'),
        now: TaskFixtures.after(1),
      });
      const resumed = await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        claimId: laterClaimId,
        entries: lines('B'),
        now: TaskFixtures.after(2),
      });
      const again = await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        claimId,
        entries: lines('A'),
        now: TaskFixtures.after(3),
      });

      expect(first).toHaveLength(2);
      expect(resumed.map((line) => line.seq)).toEqual([3, 4]);
      expect(again).toEqual([]);
      const stored = await world().transcript.page({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        afterSeq: 0,
        limit: 10,
      });
      expect(stored.map((line) => [line.seq, line.text])).toEqual([
        [1, 'A one'],
        [2, 'A two'],
        [3, 'B one'],
        [4, 'B two'],
      ]);
    });
  }

  private static pagesInSeqOrder(world: () => TaskWorld): void {
    it("reads a task's lines a page at a time, in seq order, after the last seq seen", async () => {
      const chat = await TranscriptCases.chat(world());
      await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        claimId,
        entries: [3, 1, 2, 4].map((seq) => ({
          seq,
          role: 'agent' as const,
          text: `line ${seq}`,
        })),
        now: TaskFixtures.after(1),
      });

      const page = await world().transcript.page({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        afterSeq: 0,
        limit: 2,
      });
      const rest = await world().transcript.page({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        afterSeq: 2,
        limit: 10,
      });

      expect(page.map((line) => line.seq)).toEqual([1, 2]);
      expect(rest.map((line) => line.seq)).toEqual([3, 4]);
      expect(page.map((line) => line.text)).toEqual(['line 1', 'line 2']);
      expect(rest.map((line) => line.text)).toEqual(['line 3', 'line 4']);
    });
  }
}
