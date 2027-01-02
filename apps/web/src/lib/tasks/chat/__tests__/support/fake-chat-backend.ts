import type {
  TaskChatReads,
  TaskChatWrites,
} from '#lib/api/tasks/http-task-chat.ts';
import type {
  ChatMessageSettings,
  ChatTask,
  SlashCommand,
  TranscriptEntry,
} from '#lib/api/tasks/task-chat-contracts.ts';
import { ChatSamples } from '#lib/tasks/chat/__tests__/support/chat-samples.ts';

/** A chat backend the test fills by hand: what it has stored, and whether it refuses. */
export class FakeChatBackend implements TaskChatReads, TaskChatWrites {
  stored: TranscriptEntry[] = [];
  failing = false;
  refused: Error | null = null;
  uploadRefused: Error | null = null;
  /** When set, every upload answers this id, as Mission Control does for images with the same bytes. */
  uploadsAs: string | null = null;
  readonly uploaded: Blob[] = [];
  readonly sentWith: string[][] = [];
  readonly sentNow: (boolean | undefined)[] = [];
  readonly readsAfter: number[] = [];
  editRefused: Error | null = null;
  readonly edited: { seq: number; text: string; sendNow?: boolean }[] = [];
  /** The settings each taken message carried, `undefined` for one with none. */
  readonly sentSettings: (ChatMessageSettings | undefined)[] = [];
  /** What the next reads of the commands answer. */
  offered: SlashCommand[] = [];
  commandReads = 0;
  /** When set, a read waits for it before answering. */
  holdReads: Promise<void> | null = null;

  chat(): Promise<ChatTask> {
    return Promise.reject(new Error('The page loader reads the chat view'));
  }

  async transcriptAfter(props: {
    taskId: string;
    afterSeq: number;
  }): Promise<TranscriptEntry[]> {
    this.readsAfter.push(props.afterSeq);
    if (this.holdReads !== null) await this.holdReads;
    if (this.failing) throw new Error('down');
    return this.stored.filter(({ seq }) => seq > props.afterSeq);
  }

  commands(): Promise<SlashCommand[]> {
    this.commandReads += 1;
    return this.failing
      ? Promise.reject(new Error('down'))
      : Promise.resolve(this.offered);
  }

  line(props: {
    taskId: string;
    seq: number;
  }): Promise<TranscriptEntry | null> {
    if (this.failing) return Promise.reject(new Error('down'));
    return Promise.resolve(
      this.stored.find(({ seq }) => seq === props.seq) ?? null,
    );
  }

  edit(props: {
    taskId: string;
    seq: number;
    text: string;
    sendNow?: boolean;
  }): Promise<TranscriptEntry> {
    this.edited.push({
      seq: props.seq,
      text: props.text,
      ...(props.sendNow !== undefined && { sendNow: props.sendNow }),
    });
    if (this.editRefused !== null) return Promise.reject(this.editRefused);
    const changed = {
      ...ChatSamples.entry(props.seq, 'owner'),
      text: props.text,
    };
    this.stored = this.stored.map((line) =>
      line.seq === props.seq ? changed : line,
    );
    return Promise.resolve(changed);
  }

  imageUrl(props: { imageId: string }): string {
    return `https://mc.test/images/${props.imageId}`;
  }

  uploadImage(props: { taskId: string; file: Blob }): Promise<string> {
    if (this.uploadRefused !== null) return Promise.reject(this.uploadRefused);
    this.uploaded.push(props.file);
    return Promise.resolve(
      this.uploadsAs ?? `image-${String(this.uploaded.length)}`,
    );
  }

  send(props: {
    taskId: string;
    text: string;
    imageIds?: readonly string[];
    sendNow?: boolean;
    settings?: ChatMessageSettings;
  }): Promise<TranscriptEntry> {
    if (this.refused !== null) return Promise.reject(this.refused);
    this.sentWith.push([...(props.imageIds ?? [])]);
    this.sentNow.push(props.sendNow);
    this.sentSettings.push(props.settings);
    const stored = {
      ...ChatSamples.entry(this.stored.length + 1, 'owner'),
      text: props.text,
      imageIds: [...(props.imageIds ?? [])],
    };
    this.stored.push(stored);
    return Promise.resolve(stored);
  }
}
