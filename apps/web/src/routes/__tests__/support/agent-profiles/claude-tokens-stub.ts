import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const paths = /^\/api\/claude-tokens(\/|$)/u;
const tokenPath =
  /^\/api\/claude-tokens\/(?<id>[0-9a-f-]+)(?<value>\/value)?$/u;

const tokenValueSchema = z.string().min(20).regex(/^\S+$/u);
const newTokenSchema = z.object({
  label: z.string().trim().min(1),
  token: tokenValueSchema,
});

interface StubClaudeToken {
  id: string;
  label: string;
  lastFour: string;
  broken: boolean;
  lentTo: { agentProfileId: string; pinned: boolean }[];
}

interface StubAnswer {
  status: number;
  body: object | null;
}

/**
 * Mission Control's `/api/claude-tokens`. It keeps only the last four characters of a token.
 * `POST /api/claude-tokens/__stub/scenario?name=lent` holds two tokens, the first broken and lent
 * to two agents it adds to the agent profiles, `name=unavailable` refuses every change as a server
 * without a secret does, any other name is refused, and
 * `POST /api/claude-tokens/__stub/break?lastFour=` marks one broken.
 */
export class ClaudeTokensStub {
  private tokens: StubClaudeToken[] = [];
  private unavailable = false;
  private readonly agents = [
    { id: '30000000-0000-4000-8000-000000000001', name: 'Release captain' },
    { id: '30000000-0000-4000-8000-000000000002', name: 'Night reviewer' },
  ];
  private readonly addAgents: (agents: { id: string; name: string }[]) => void;

  /**
   * `addAgents` puts the agents the `lent` tokens are lent to where `/api/agent-profiles` lists
   * them.
   */
  constructor(props: {
    addAgents: (agents: { id: string; name: string }[]) => void;
  }) {
    this.addAgents = props.addAgents;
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
        lentTo: [],
      },
    ];
  }

  private add(body: string): StubAnswer {
    const input = newTokenSchema.safeParse(JSON.parse(body || '{}'));
    if (!input.success) return ClaudeTokensStub.fail(400, 'VALIDATION');
    const token = {
      id: randomUUID(),
      label: input.data.label,
      lastFour: input.data.token.slice(-4),
      broken: false,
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
    return paths.test(pathname);
  }

  private static fail(status: number, code: string): StubAnswer {
    return { status, body: { code, message: code } };
  }
}
