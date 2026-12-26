import { z } from 'zod';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const membershipCheckedDeliveryPropsSchema = z.object({
  userId: z.uuid().describe('Whose stream the events go to'),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  format: z
    .custom<(event: LiveEvent) => string>()
    .describe('The frame an event is written as'),
  write: z.custom<(frame: string) => void>(),
  unreadBytes: z
    .custom<() => number>()
    .describe('How much of what was written the client has yet to read'),
  maxBufferedBytes: z.int().positive(),
  overflow: z
    .custom<() => void>()
    .describe('Called once, when the client is too far behind to keep'),
  fail: z
    .custom<(error: Error) => void>()
    .describe('Called once, when a membership could not be read'),
});

/**
 * Writes one stream's events in the order they were published. A person event that names a
 * workspace is written only if the person is a member of it when its turn comes, so nothing of a
 * workspace reaches someone who has left it. Every other event is written without a check, at once
 * unless an earlier one is still waiting. When a membership can't be read, nothing more is written
 * and `fail` is called, so the stream can end and the client read again. Frames that wait count,
 * with the unread ones, towards `maxBufferedBytes`, so a slow membership read can't hold events
 * without limit: past it nothing more is written and `overflow` is called.
 */
export class MembershipCheckedDelivery {
  private readonly props: z.output<typeof membershipCheckedDeliveryPropsSchema>;
  private turn = Promise.resolve();
  private waitingBytes = 0;
  private stopped = false;

  constructor(props: z.input<typeof membershipCheckedDeliveryPropsSchema>) {
    this.props = membershipCheckedDeliveryPropsSchema.parse(props);
  }

  deliver(event: LiveEvent): void {
    if (this.stopped) {
      return;
    }

    const workspaceId =
      event.audience.kind === 'person' ? event.audience.workspaceId : undefined;
    const frame = this.props.format(event);
    if (workspaceId === undefined && this.waitingBytes === 0) {
      this.write(frame);
      return;
    }

    this.wait({ frame, workspaceId });
  }

  /** Nothing is written after this, not even an event whose check is under way. */
  stop(): void {
    this.stopped = true;
  }

  private wait(props: {
    frame: string;
    workspaceId: string | undefined;
  }): void {
    const bytes = Buffer.byteLength(props.frame);
    this.waitingBytes += bytes;
    if (
      this.waitingBytes + this.props.unreadBytes() >
      this.props.maxBufferedBytes
    ) {
      this.stop();
      this.props.overflow();
      return;
    }

    this.turn = this.turn.then(() => this.writeInTurn({ ...props, bytes }));
  }

  private async writeInTurn(props: {
    frame: string;
    bytes: number;
    workspaceId: string | undefined;
  }): Promise<void> {
    try {
      if (!this.stopped && (await this.reaches(props.workspaceId))) {
        this.write(props.frame);
      }
    } catch (error) {
      if (!this.stopped) {
        this.stop();
        this.props.fail(
          error instanceof Error
            ? error
            : new Error('A membership read failed', { cause: error }),
        );
      }
    } finally {
      this.waitingBytes -= props.bytes;
    }
  }

  private async reaches(workspaceId: string | undefined): Promise<boolean> {
    if (workspaceId === undefined) {
      return true;
    }
    const { userId } = this.props;
    const membership = await this.props.workspaces.membership({
      userId,
      workspaceId,
    });
    return membership !== null;
  }

  private write(frame: string): void {
    if (!this.stopped) {
      this.props.write(frame);
    }
  }
}
