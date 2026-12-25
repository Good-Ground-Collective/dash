import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { AgentScenarios } from './agent-scenarios.ts';
import { BenchAgentScenarios } from './bench-agent-scenarios.ts';
import { FinishedAgentScenarios } from './finished-agent-scenarios.ts';
import {
  AgentSessionRows,
  type StubAgentRow,
  type StubUsage,
} from './agent-session-rows.ts';

const scenarioSchema = z.enum(AgentScenarios.SCENARIOS);
const changeSchema = z.enum(AgentScenarios.CHANGES);
const usageChangeSchema = z.enum(AgentScenarios.USAGE_CHANGES);

/** The shared event stream the stub publishes on. */
interface AgentEvents {
  publish(frame: { type: string; data: object }): void;
}

interface StubJson {
  status: number;
  body: object;
}

/**
 * Mission Control's `GET /api/agents/sessions` for `MissionControlStub`, with
 * `agent.session.updated` and `agent.session.usage.updated` on the shared event stream. `POST
 * /api/agents/__stub/scenario?name=` sets the sessions to `empty`, `several`, `ended` (every session finished), `finished` (sessions that completed within and beyond the last day beside ones that failed, errored or went silent), `on-benches` (sessions on the benches Mission Control reports), `unreadable` (the read fails) or `no-active-workspace` (the read answers 409 `NO_ACTIVE_WORKSPACE`)
 * without any event, and `POST /api/agents/__stub/change?name=` sends one named
 * change as a heartbeat would; `POST /api/agents/__stub/usage?name=` sends one
 * session's usage totals. Sessions another stub reports, such as the ones
 * behind open Needs you items, are listed too.
 */
export class AgentsStub {
  private rows = new Map<string, StubAgentRow>();
  private usages = new Map<string, StubUsage>();
  private unreadable = false;
  private inNoWorkspace = false;
  private readonly events: AgentEvents;
  private readonly alsoReported: () => StubAgentRow[];

  constructor(props: {
    events: AgentEvents;
    alsoReported: () => StubAgentRow[];
  }) {
    this.events = props.events;
    this.alsoReported = props.alsoReported;
  }

  reset(): void {
    this.rows = new Map();
    this.usages = new Map();
    this.unreadable = false;
    this.inNoWorkspace = false;
  }

  serve(props: {
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): void {
    const reply = this.route(props);
    props.response.writeHead(reply.status, {
      'content-type': 'application/json',
    });
    props.response.end(JSON.stringify(reply.body));
  }

  private route(props: { url: URL; signedIn: boolean }): StubJson {
    const { pathname, searchParams } = props.url;

    if (pathname === '/api/agents/__stub/scenario') {
      const name = scenarioSchema.parse(searchParams.get('name'));
      const rows = AgentsStub.rowsFor(name);
      this.unreadable = name === 'unreadable';
      this.inNoWorkspace = name === 'no-active-workspace';
      this.rows = new Map(rows.map((row) => [AgentSessionRows.key(row), row]));
      this.usages = name === 'several' ? AgentScenarios.usages() : new Map();
      return { status: 200, body: { scenario: name } };
    }

    if (pathname === '/api/agents/__stub/change') {
      const name = changeSchema.parse(searchParams.get('name'));
      const row = AgentScenarios.change(name);
      this.rows.set(AgentSessionRows.key(row), row);
      this.events.publish({ type: 'agent.session.updated', data: row });
      return { status: 200, body: { changed: name } };
    }

    if (pathname === '/api/agents/__stub/usage') {
      const name = usageChangeSchema.parse(searchParams.get('name'));
      const totals = AgentScenarios.usageChange(name);
      this.usages.set(AgentSessionRows.sessionKey(totals), totals.usage);
      this.events.publish({
        type: 'agent.session.usage.updated',
        data: totals,
      });
      return { status: 200, body: { changed: name } };
    }

    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }

    if (this.inNoWorkspace) {
      return { status: 409, body: { code: 'NO_ACTIVE_WORKSPACE' } };
    }

    if (this.unreadable) {
      return { status: 500, body: { code: 'AGENT_SESSIONS_UNAVAILABLE' } };
    }

    return { status: 200, body: { sessions: this.sessions() } };
  }

  private sessions(): object[] {
    const held = new Set([...this.rows.keys()]);
    const others = this.alsoReported().filter(
      (row) => !held.has(AgentSessionRows.key(row)),
    );
    return AgentSessionRows.sessions(
      [...this.rows.values(), ...others],
      this.usages,
    );
  }

  private static rowsFor(name: z.infer<typeof scenarioSchema>): StubAgentRow[] {
    if (name === 'several') return AgentScenarios.several();
    if (name === 'finished') return FinishedAgentScenarios.rows();
    if (name === 'on-benches') return BenchAgentScenarios.onBenches();
    return name === 'ended' ? AgentScenarios.ended() : [];
  }
}
