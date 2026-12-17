import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { ClaudeProcessConfig } from '#src/config/claude-process-config.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { AwayWatcher } from '#src/services/away-watcher/away-watcher.js';
import { FileHookLog, type HookLog } from '#src/services/hook-log/hook-log.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { PresenceFile } from '#src/services/presence-cache/presence-file.js';
import {
  FlightRulesRunningMissionFinder,
  type RunningMissionFinder,
} from '#src/services/running-mission/running-mission-finder.js';
import { SessionRole } from '#src/services/session-role/session-role.js';
import {
  FileToolServerRegistry,
  type ToolServerRegistry,
} from '#src/services/tool-server-registry/tool-server-registry.js';

const dashSessionRulePropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  claude: z.instanceof(ClaudeProcessConfig).optional(),
  registry: z.custom<ToolServerRegistry>().optional(),
  missions: z.custom<RunningMissionFinder>().optional(),
  log: z.custom<HookLog>().optional(),
});

export type DashSessionRuleProps = z.input<typeof dashSessionRulePropsSchema>;

/**
 * Which Claude Code sessions have their questions taken in Dash rather than the terminal.
 * Orchestrator sessions and sessions while the owner is away always count. A session running a
 * mission counts only while the Dash tool server is running. `asksInDashGivenToolServer` takes the
 * tool server to be running and leaves that check to its caller, and `runsMissionInDash` makes it
 * itself.
 */
export class DashSessionRule {
  private readonly config: HooksConfig;
  private readonly claude: ClaudeProcessConfig;
  private readonly registry: ToolServerRegistry;
  private readonly missions: RunningMissionFinder;
  private readonly away: AwayWatcher;
  private readonly log: HookLog;

  constructor(props: DashSessionRuleProps) {
    const valid = dashSessionRulePropsSchema.parse(props);

    this.config = valid.config;
    this.claude = valid.claude ?? ClaudeProcessConfig.fromEnvironment();
    this.registry =
      valid.registry ?? new FileToolServerRegistry({ config: valid.config });
    this.log = valid.log ?? new FileHookLog({ logPath: valid.config.logPath });
    this.missions =
      valid.missions ??
      new FlightRulesRunningMissionFinder({
        config: valid.config,
        dashRecords: new FileMissionScopeStore({ config: valid.config }),
        log: this.log,
      });
    this.away = new AwayWatcher({
      presence: new PresenceFile({ config: valid.config }),
      intervalMs: 1_000,
    });
  }

  /** Whether the Dash tool server of the Claude Code process running this hook is running. */
  toolServerRunning(): boolean {
    return this.registry.isRunning(this.claude.claudePid);
  }

  /** Whether the session is an orchestrator or the owner is away. */
  async asksByRoleOrAway(sessionId: string): Promise<boolean> {
    return (
      (await SessionRole.isOrchestrator(this.mailbox(sessionId))) ||
      (await this.away.isAway())
    );
  }

  /**
   * Whether the session is an orchestrator, runs a mission, or the owner is away, given a running tool server, which
   * the caller has already checked and this does not look at. A failing check rejects.
   */
  async asksInDashGivenToolServer(sessionId: string): Promise<boolean> {
    return (
      (await this.asksByRoleOrAway(sessionId)) ||
      (await this.missions.find(sessionId)) !== undefined
    );
  }

  /**
   * Whether the session runs a mission whose questions go to Dash, which needs the tool server to
   * be running. A failing check is logged and counts as "no", so it never changes what an
   * orchestrator or away session does.
   */
  async runsMissionInDash(sessionId: string): Promise<boolean> {
    try {
      return (
        this.toolServerRunning() &&
        (await this.missions.find(sessionId)) !== undefined
      );
    } catch (cause) {
      this.log.failure({ event: 'running-mission', cause, now: new Date() });
      return false;
    }
  }

  private mailbox(sessionId: string): SessionMailbox {
    return new SessionMailbox({
      root: this.config.mailboxRoot,
      sessionId,
    });
  }
}
