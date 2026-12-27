import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { ReportedCapabilities } from '#src/tasks/services/bench-capabilities/reported-capabilities.ts';

/** Benches whose daemon a test says runs chats, agents or personal work, by the id of their service account. */
export class CapableBenches implements BenchCapabilities {
  private readonly chat = new Set<string>();
  private readonly agents = new Set<string>();
  private readonly personal = new Set<string>();

  allowChat(benchId: string): void {
    this.chat.add(benchId);
  }

  revokeChat(benchId: string): void {
    this.chat.delete(benchId);
  }

  allowAgents(benchId: string): void {
    this.agents.add(benchId);
  }

  allowPersonal(...benchIds: string[]): void {
    for (const benchId of benchIds) {
      this.personal.add(benchId);
    }
  }

  revokePersonal(benchId: string): void {
    this.personal.delete(benchId);
  }

  async of(props: { benchId: string }): Promise<ReportedCapabilities> {
    return {
      chat: this.chat.has(props.benchId),
      agents: this.agents.has(props.benchId),
      personal: this.personal.has(props.benchId),
    };
  }
}
