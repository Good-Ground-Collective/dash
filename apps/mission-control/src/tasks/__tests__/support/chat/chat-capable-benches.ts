import type { BenchChatSupport } from '#src/tasks/chat/services/bench-chat-support/bench-chat-support.ts';

/** Benches whose daemon a test says runs chats, by the id of their service account. */
export class ChatCapableBenches implements BenchChatSupport {
  private readonly allowed = new Set<string>();

  allow(benchId: string): void {
    this.allowed.add(benchId);
  }

  revoke(benchId: string): void {
    this.allowed.delete(benchId);
  }

  async supports(props: { benchId: string }): Promise<boolean> {
    return this.allowed.has(props.benchId);
  }
}
