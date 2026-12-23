import type {
  AgentGithubApp,
  AgentGithubAppRepository,
  NewAgentGithubApp,
} from '#src/agent-profiles/repositories/agent-github-apps/agent-github-app-repository.ts';

/** Agents' GitHub Apps held in memory, one per profile, as the database keeps them. */
export class InMemoryAgentGithubApps implements AgentGithubAppRepository {
  private readonly rows = new Map<string, AgentGithubApp>();
  private saves = 0;

  /** Every save gets a later `updatedAt` than the one before, even within a millisecond. */
  async save(app: NewAgentGithubApp): Promise<void> {
    this.saves += 1;
    const updatedAt = new Date(Date.now() + this.saves);
    this.rows.set(app.agentProfileId, {
      ...app,
      botUserId: null,
      brokenAt: null,
      brokenReason: null,
      createdAt: this.rows.get(app.agentProfileId)?.createdAt ?? updatedAt,
      updatedAt,
    });
  }

  async find(props: {
    agentProfileId: string;
  }): Promise<AgentGithubApp | null> {
    const row = this.rows.get(props.agentProfileId);
    return row === undefined ? null : structuredClone(row);
  }

  async listFor(props: {
    agentProfileIds: readonly string[];
  }): Promise<AgentGithubApp[]> {
    return [...this.rows.values()]
      .filter((row) => props.agentProfileIds.includes(row.agentProfileId))
      .map((row) => structuredClone(row));
  }

  async markBroken(props: {
    agentProfileId: string;
    updatedAt: Date;
    reason: string;
  }): Promise<void> {
    const row = this.rows.get(props.agentProfileId);
    if (row?.updatedAt.getTime() !== props.updatedAt.getTime()) {
      return;
    }
    row.brokenAt ??= new Date();
    row.brokenReason = props.reason;
  }

  async remove(props: { agentProfileId: string }): Promise<boolean> {
    return this.rows.delete(props.agentProfileId);
  }
}
