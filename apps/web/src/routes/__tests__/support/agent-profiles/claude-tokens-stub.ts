import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const paths = /^\/api\/claude-tokens(\/|$)/u;
const loanPath = /^\/api\/agent-profiles\/(?<id>[0-9a-f-]+)\/claude-tokens$/u;
const hour = 60 * 60 * 1000;
const tokenPath =
  /^\/api\/claude-tokens\/(?<id>[0-9a-f-]+)(?<value>\/value)?$/u;

const tokenValueSchema = z.string().min(20).regex(/^\S+$/u);
const newTokenSchema = z.object({
  label: z.string().trim().min(1),
  token: tokenValueSchema,
});

const loansSchema = z.object({
  tokens: z.array(z.object({ claudeTokenId: z.string(), pinned: z.boolean() })),
});

interface StubFiveHour {
  utilization: number | null;
  resetsAt: string | null;
  status: 'allowed' | 'allowed_warning' | 'rejected';
  observedAt: string;
}

interface StubClaudeToken {
  id: string;
  label: string;
  lastFour: string;
  broken: boolean;
  fiveHour: StubFiveHour | null;
  lastUsedAt: string | null;
  lentTo: { agentProfileId: string; pinned: boolean }[];
}

interface StubAnswer {
  status: number;
  body: object | null;
}

export const claudeTokensStubPropsSchema = z.object({
  addAgents: z.custom<(agents: { id: string; name: string }[]) => void>(
    (value) => value instanceof Function,
  ),
  publish: z.custom<(frame: { type: string; data: object }) => void>(
    (value) => value instanceof Function,
  ),
});

export type ClaudeTokensStubProps = z.input<typeof claudeTokensStubPropsSchema>;

/**
 * Mission Control's `/api/claude-tokens`. It keeps only the last four characters of a token.
 * `POST /api/claude-tokens/__stub/scenario?name=lent` holds two tokens, the first broken and lent
 * to two agents it adds to the agent profiles, `name=unavailable` refuses every change as a server
 * without a secret does, any other name is refused, and
 * `POST /api/claude-tokens/__stub/break?lastFour=` marks one broken.
 *
 * `name=readings&agentProfileId=` adds one token per meter state, lent to that agent, and a broken
 * one lent to nobody, pinning the one whose last four characters `&pinned=` names.
 * `POST /api/claude-tokens/__stub/reading?lastFour=&utilization=` gives a token a new reading and
 * announces it on `/events`. `PUT /api/agent-profiles/:id/claude-tokens` replaces the loans of the
 * one person's tokens to the agent.
 */
export class ClaudeTokensStub {
  private tokens: StubClaudeToken[] = [];
  private unavailable = false;
  private readonly agents = [
    { id: '30000000-0000-4000-8000-000000000001', name: 'Release captain' },
    { id: '30000000-0000-4000-8000-000000000002', name: 'Night reviewer' },
  ];
  private readonly addAgents: (agents: { id: string; name: string }[]) => void;
  private readonly publish: (frame: { type: string; data: object }) => void;

  /**
   * `addAgents` puts the agents the `lent` tokens are lent to where `/api/agent-profiles` lists
   * them.
   */
  constructor(props: ClaudeTokensStubProps) {
    const valid = claudeTokensStubPropsSchema.parse(props);
    this.addAgents = valid.addAgents;
    this.publish = valid.publish;
  }

  reset(): void {
    this.tokens = [];
    this.unavailable = false;
  }

  serve(props: {
    method: string;
    pathname: string;
    query: URLSearchParams;
    body: string;
    signedIn: boolean;
  }): StubAnswer {
    if (props.pathname.startsWith('/api/claude-tokens/__stub/')) {
      return this.arrange(props);
    }
    if (!props.signedIn) return ClaudeTokensStub.fail(401, 'SIGN_IN_REQUIRED');
    if (props.method === 'GET') {
      return { status: 200, body: { tokens: this.tokens } };
    }
    if (this.unavailable) {
      return ClaudeTokensStub.fail(503, 'CLAUDE_TOKENS_UNAVAILABLE');
    }
    const agentProfileId = loanPath.exec(props.pathname)?.groups?.['id'];
    if (agentProfileId !== undefined) {
      return this.lend({ agentProfileId, body: props.body });
    }
    return props.pathname === '/api/claude-tokens'
      ? this.add(props.body)
      : this.change(props);
  }

  private arrange(props: {
    pathname: string;
    query: URLSearchParams;
  }): StubAnswer {
    if (props.pathname.endsWith('/break')) {
      const lastFour = props.query.get('lastFour');
      for (const token of this.tokens) {
        token.broken ||= token.lastFour === lastFour;
      }
    } else if (props.pathname.endsWith('/reading')) {
      this.read(props.query);
    } else if (props.query.get('name') === 'readings') {
      this.tokens.push(...this.readingTokens(props.query));
    } else if (props.query.get('name') === 'unavailable') {
      this.unavailable = true;
    } else if (props.query.get('name') === 'lent') {
      this.tokens = this.lentTokens();
      this.addAgents(this.agents);
    } else {
      return ClaudeTokensStub.fail(400, 'UNKNOWN_SCENARIO');
    }
    return { status: 204, body: null };
  }

  private lentTokens(): StubClaudeToken[] {
    return [
      {
        id: randomUUID(),
        label: 'Night shift laptop',
        lastFour: 'q7Zd',
        broken: true,
        fiveHour: null,
        lastUsedAt: null,
        lentTo: this.agents.map(({ id }) => ({
          agentProfileId: id,
          pinned: false,
        })),
      },
      {
        id: randomUUID(),
        label: 'Personal subscription',
        lastFour: 'm2Kp',
        broken: false,
        fiveHour: null,
        lastUsedAt: null,
        lentTo: [],
      },
    ];
  }

  private readingTokens(query: URLSearchParams): StubClaudeToken[] {
    const agentProfileId = query.get('agentProfileId') ?? '';
    const seeds = [
      { label: 'Forty', lastFour: 'aa40', utilization: 0.4 },
      { label: 'Eighty', lastFour: 'bb80', utilization: 0.8 },
      { label: 'Ninety five', lastFour: 'cc95', utilization: 0.95 },
      {
        label: 'Rejected',
        lastFour: 'ddrj',
        utilization: 0.5,
        status: 'rejected' as const,
      },
      { label: 'Unread', lastFour: 'eeno', utilization: null },
      {
        label: 'Reset',
        lastFour: 'ffrs',
        utilization: 0.9,
        resetsInMs: -hour,
      },
    ];
    const lent = seeds.map(({ label, lastFour, utilization, ...seed }) => ({
      id: randomUUID(),
      label,
      lastFour,
      broken: false,
      fiveHour:
        utilization === null
          ? null
          : ClaudeTokensStub.reading({ utilization, ...seed }),
      lastUsedAt: null,
      lentTo: [{ agentProfileId, pinned: lastFour === query.get('pinned') }],
    }));
    const broken = {
      id: randomUUID(),
      label: 'Revoked',
      lastFour: 'ggbk',
      broken: true,
      fiveHour: null,
      lastUsedAt: null,
      lentTo: [],
    };
    return [...lent, broken];
  }

  private read(query: URLSearchParams): void {
    const token = this.tokens.find(
      ({ lastFour }) => lastFour === query.get('lastFour'),
    );
    if (token === undefined) return;
    token.fiveHour = ClaudeTokensStub.reading({
      utilization: Number(query.get('utilization')),
    });
    this.publish({ type: 'claude-tokens.updated', data: { id: token.id } });
  }

  private lend(props: { agentProfileId: string; body: string }): StubAnswer {
    const input = loansSchema.safeParse(JSON.parse(props.body || '{}'));
    if (!input.success) return ClaudeTokensStub.fail(400, 'FST_ERR_VALIDATION');
    const loans = input.data.tokens;
    const listedOnce =
      new Set(loans.map(({ claudeTokenId }) => claudeTokenId)).size ===
      loans.length;
    if (!listedOnce || loans.filter(({ pinned }) => pinned).length > 1) {
      return ClaudeTokensStub.fail(400, 'FST_ERR_VALIDATION');
    }
    if (
      loans.some(
        ({ claudeTokenId }) =>
          !this.tokens.some(({ id }) => id === claudeTokenId),
      )
    ) {
      return ClaudeTokensStub.fail(404, 'CLAUDE_TOKEN_NOT_FOUND');
    }

    const { agentProfileId } = props;
    for (const token of this.tokens) {
      const loan = loans.find(
        ({ claudeTokenId }) => claudeTokenId === token.id,
      );
      token.lentTo = token.lentTo.filter(
        (held) => held.agentProfileId !== agentProfileId,
      );
      if (loan !== undefined) {
        token.lentTo.push({ agentProfileId, pinned: loan.pinned });
      }
    }
    return { status: 200, body: input.data };
  }

  private add(body: string): StubAnswer {
    const input = newTokenSchema.safeParse(JSON.parse(body || '{}'));
    if (!input.success) return ClaudeTokensStub.fail(400, 'VALIDATION');
    const token = {
      id: randomUUID(),
      label: input.data.label,
      lastFour: input.data.token.slice(-4),
      broken: false,
      fiveHour: null,
      lastUsedAt: null,
      lentTo: [],
    };
    this.tokens.push(token);
    return { status: 201, body: token };
  }

  private change(props: {
    method: string;
    pathname: string;
    body: string;
  }): StubAnswer {
    const named = tokenPath.exec(props.pathname)?.groups;
    const token = this.tokens.find(({ id }) => id === named?.['id']);
    if (token === undefined) {
      return ClaudeTokensStub.fail(404, 'CLAUDE_TOKEN_NOT_FOUND');
    }
    if (props.method === 'DELETE') {
      this.tokens = this.tokens.filter((held) => held !== token);
      return { status: 204, body: null };
    }

    const input: unknown = JSON.parse(props.body || '{}');
    if (named?.['value'] === undefined) {
      token.label = z.object({ label: z.string() }).parse(input).label;
    } else {
      const { token: value } = z
        .object({ token: tokenValueSchema })
        .parse(input);
      token.lastFour = value.slice(-4);
      token.broken = false;
    }
    return { status: 200, body: token };
  }

  static handles(pathname: string): boolean {
    return paths.test(pathname) || loanPath.test(pathname);
  }

  private static reading(props: {
    utilization: number;
    status?: StubFiveHour['status'];
    resetsInMs?: number;
  }): StubFiveHour {
    const now = Date.now();
    return {
      utilization: props.utilization,
      resetsAt: new Date(now + (props.resetsInMs ?? 2 * hour)).toISOString(),
      status: props.status ?? 'allowed',
      observedAt: new Date(now).toISOString(),
    };
  }

  private static fail(status: number, code: string): StubAnswer {
    return { status, body: { code, message: code } };
  }
}
