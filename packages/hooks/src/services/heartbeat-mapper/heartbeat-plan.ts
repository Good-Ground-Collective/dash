import type { AgentHeartbeat } from '@good-ground-collective/agentic-communication-standards';

export type HeartbeatPayload = AgentHeartbeat['payload'];

/** A heartbeat payload before the session ledger numbers it. */
export type HeartbeatDraft = Omit<HeartbeatPayload, 'seq'>;

/**
 * When the ledger writes a planned heartbeat: `always`; `liveness`, a `working` heartbeat from a
 * finished tool call that the ledger throttles; `answer`, only while the agent is still waiting
 * on the question tool with the plan's `toolUseId`, so a late answer can't overwrite a newer
 * question or a finished turn; or `known-subagent`, only for a subagent whose start was
 * recorded, so Claude Code's internal agents don't appear as finished subagents; or
 * `unless-awaiting-prompt`, not while the agent has a deferred question open that only the
 * person's next prompt answers, so ending the turn can't clear it. A deferred question stays
 * open through later permission requests, blocking questions and tool results until a plan with
 * `clearsAwaitingPrompt` arrives.
 */
export type HeartbeatCondition =
  | 'always'
  | 'liveness'
  | 'answer'
  | 'known-subagent'
  | 'unless-awaiting-prompt';

export interface HeartbeatPlan {
  draft: HeartbeatDraft;
  condition: HeartbeatCondition;
  /** A model to remember for the session's later heartbeats. */
  sessionModel?: string | undefined;
  /**
   * The heartbeat asks through a harness question tool, so liveness heartbeats are held back
   * while it is open. A blocking tool is answered by its own tool result or the end of the turn;
   * for a deferred tool the flag only holds back liveness, and `awaitsPrompt` decides when it is answered.
   */
  awaitsAnswer?: boolean | undefined;
  /** The question is deferred: the agent keeps working and the person's next prompt answers it. It outlives later tool results, permission requests and blocking questions, and the turn's end raises it again, until `clearsAwaitingPrompt` ends it: a prompt, a new session's start, a session end, a failed turn, or the end of the subagent that asked. */
  awaitsPrompt?: boolean | undefined;
  /** The call of the harness question tool, blocking or deferred, that this heartbeat asks or answers. */
  toolUseId?: string | undefined;
  /** A `complete` heartbeat is sent as `waiting` while the agent's recorded background children are still running. Set on every `SubagentStop`, and on a main-agent `Stop` only when Claude Code reported no `background_tasks` list; a reported list decides the status instead. */
  waitsOnRecordedChildren?: boolean | undefined;
  /** How many background tasks Claude Code reported in flight on a main-agent `Stop`; absent when it sent no list, so only the ledger's recorded children can say. An empty list means nothing is running, whatever the ledger recorded. */
  reportedBackgroundTasks?: number | undefined;
  /** The ID of a subagent this agent just launched in the background. */
  launchedChild?: string | undefined;
  /** The heartbeat begins or ends a session or turn, so it answers a deferred question the agent still has open: a new prompt, a new session's start (`startup` or `clear`, not `resume` or `compact`), a session end, a failed turn, or the end of a subagent whose own question it was. */
  clearsAwaitingPrompt?: boolean | undefined;
  /** A resumed session's start: if the agent still has a deferred question open, this heartbeat reports that question instead of `complete`, since the person's next prompt is yet to answer it. A `compact` start doesn't set it: a turn is running, and its end raises the question. */
  raisesDeferredQuestion?: boolean | undefined;
  /** The heartbeat is not written when a permission ask routed to Dash from its session absorbs it, since that ask opens the Needs you item and a heartbeat as well would push the one prompt twice. Each ask absorbs at most one notification. */
  yieldsToRoutedAsk?: boolean | undefined;
  /** The session's last heartbeat, after which the relay may delete its outbox once it is delivered. */
  endsSession?: boolean | undefined;
}
