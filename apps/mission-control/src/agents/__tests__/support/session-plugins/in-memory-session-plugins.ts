import type { AgentSessionPlugin } from '#src/agents/contracts/agent-session-plugin.ts';
import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { InMemoryRollbackParticipant } from '#src/agents/__tests__/support/in-memory-agent-records.ts';

/** The plugin version each in-memory session row last reported, by the row's key. */
export class InMemorySessionPlugins implements InMemoryRollbackParticipant {
  private versions = new Map<string, AgentSessionPlugin['plugin']>();

  snapshot(): () => void {
    const before = new Map(this.versions);
    return () => {
      this.versions = before;
    };
  }

  remember(
    key: string,
    plugin: AgentSessionPlugin['plugin'] | undefined,
  ): void {
    if (plugin !== undefined) {
      this.versions.set(key, plugin);
    }
  }

  /** The workspace's sessions' own rows on `benchId` that reported a version, were heard from at or after `since` and are not lost, most recent first. */
  onBench(props: {
    states: Map<string, AgentSessionState>;
    workspaceId: string;
    benchId: string;
    since: Date;
  }): AgentSessionPlugin[] {
    return [...props.states.entries()]
      .flatMap(([key, state]) => {
        const plugin = this.versions.get(key);
        const open =
          state.agentId === null &&
          state.workspaceId === props.workspaceId &&
          state.benchId === props.benchId &&
          state.liveness !== 'lost' &&
          Date.parse(state.updatedAt) >= props.since.getTime();
        return plugin !== undefined && open
          ? [
              {
                reportedBy: state.reportedBy,
                sessionId: state.sessionId,
                reporterName: state.reporterName,
                harness: state.harness,
                status: state.status,
                workspace: state.workspace,
                plugin,
                updatedAt: state.updatedAt,
              },
            ]
          : [];
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }
}
