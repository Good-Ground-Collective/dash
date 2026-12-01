export const stubReportedBy = '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099';

export interface StubAgentRow {
  reportedBy: string;
  sessionId: string;
  agentId: string | null;
  reporterName: string;
  benchId: string | null;
  harness: string;
  hue: string;
  status: string;
  liveness: 'live' | 'stale' | 'lost';
  summary: string | null;
  shortSummary: string | null;
  question: {
    text: string;
    options?: { label: string; description?: string }[];
  } | null;
  error: { kind: string; message: string } | null;
  taskId: string | null;
  workspace: {
    directory?: string;
    repository?: string;
    branch?: string;
  } | null;
  machine: string | null;
  agent: { type?: string; model?: string } | null;
  livenessChangedAt: string;
  highestSeq: number;
  startedAt: string;
  reportedAt: string;
  updatedAt: string;
}

export interface StubUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
  models: string[];
}

export interface StubUsageTotals {
  reportedBy: string;
  sessionId: string;
  usage: StubUsage;
}

export interface StubAgentSessionRow {
  reportedBy: string;
  sessionId: string;
  reporterName: string;
  benchId: string | null;
  harness: string;
  hue: string;
  parent: Omit<
    StubAgentRow,
    | 'reportedBy'
    | 'sessionId'
    | 'agentId'
    | 'reporterName'
    | 'benchId'
    | 'harness'
    | 'hue'
  > | null;
  subagents: (Omit<
    StubAgentRow,
    'reportedBy' | 'sessionId' | 'reporterName' | 'benchId' | 'harness' | 'hue'
  > & { agentId: string })[];
  usage: StubUsage | null;
}

/** Rows of session state as Mission Control keeps them, and the sessions they roll up into. */
export class AgentSessionRows {
  static minutesAgo(minutes: number, from: number = Date.now()): string {
    return new Date(from - minutes * 60_000).toISOString();
  }

  static row(props: {
    sessionId: string;
    agentId: string | null;
    status: string;
    minutesAgo: number;
    /** When liveness last changed, which is `minutesAgo` unless a test needs it to differ. */
    livenessChangedMinutesAgo?: number;
    reportedBy?: string;
    reporterName?: string;
    benchId?: string | null;
    harness?: string;
    hue?: string;
    liveness?: StubAgentRow['liveness'];
    summary?: string | null;
    shortSummary?: string | null;
    question?: StubAgentRow['question'];
    error?: StubAgentRow['error'];
    machine?: string | null;
    workspace?: StubAgentRow['workspace'];
    highestSeq?: number;
  }): StubAgentRow {
    const clock = Date.now();
    const at = AgentSessionRows.minutesAgo(props.minutesAgo, clock);
    const harness = props.harness ?? 'claude-code';
    return {
      reportedBy: props.reportedBy ?? stubReportedBy,
      sessionId: props.sessionId,
      agentId: props.agentId,
      reporterName: props.reporterName ?? 'studio-hooks',
      benchId: props.benchId === undefined ? 'studio-mini' : props.benchId,
      harness,
      hue: props.hue ?? (harness === 'codex' ? 'violet' : 'blue'),
      status: props.status,
      liveness: props.liveness ?? 'live',
      summary: props.summary ?? null,
      shortSummary: props.shortSummary ?? null,
      question: props.question ?? null,
      error: props.error ?? null,
      taskId: null,
      workspace: props.workspace ?? null,
      machine: props.machine ?? null,
      agent: null,
      livenessChangedAt: AgentSessionRows.minutesAgo(
        props.livenessChangedMinutesAgo ?? props.minutesAgo,
        clock,
      ),
      highestSeq: props.highestSeq ?? 1,
      startedAt: AgentSessionRows.minutesAgo(props.minutesAgo + 30, clock),
      reportedAt: at,
      updatedAt: at,
    };
  }

  static sessionKey(session: {
    reportedBy: string;
    sessionId: string;
  }): string {
    return `${session.reportedBy}/${session.sessionId}`;
  }

  static key(row: StubAgentRow): string {
    return `${row.reportedBy}/${row.sessionId}/${row.agentId ?? ''}`;
  }

  /** Rolls rows up under their sessions, most recently updated first, as `GET /api/agents/sessions` does. */
  static sessions(
    rows: readonly StubAgentRow[],
    usages: ReadonlyMap<string, StubUsage> = new Map(),
  ): StubAgentSessionRow[] {
    const sessions = new Map<string, StubAgentSessionRow>();

    for (const row of rows) {
      const key = `${row.reportedBy}/${row.sessionId}`;

      const session = sessions.get(key) ?? {
        reportedBy: row.reportedBy,
        sessionId: row.sessionId,
        reporterName: row.reporterName,
        benchId: row.benchId,
        harness: row.harness,
        hue: row.hue,
        parent: null,
        subagents: [],
        usage: usages.get(key) ?? null,
      };

      const {
        reportedBy: _reportedBy,
        sessionId: _sessionId,
        reporterName: _reporterName,
        benchId: _benchId,
        harness: _harness,
        hue: _hue,
        agentId,
        ...activity
      } = row;

      if (agentId === null) session.parent = activity;
      else session.subagents.push({ ...activity, agentId });
      sessions.set(key, session);
    }

    return [...sessions.values()].toSorted(
      (left, right) =>
        AgentSessionRows.latest(right) - AgentSessionRows.latest(left),
    );
  }

  private static latest(session: StubAgentSessionRow): number {
    return Math.max(
      ...[session.parent ?? [], session.subagents]
        .flat()
        .map((activity) => Date.parse(activity.updatedAt)),
    );
  }
}
