import { z } from 'zod';

const tokenBodySchema = z.object({ token: z.string().min(1) });

interface HeldToken {
  lastFour: string;
  scopes: string[];
}

interface ProjectsTokenAnswer {
  status: number;
  body: object;
}

const notSet = { set: false, lastFour: null, scopes: [] };
const tokenPathPattern = /^\/api\/connections\/(?<id>[\w-]+)\/projects-token$/u;
const sentPath = '/__stub/projects-tokens';

/**
 * Mission Control's `/api/connections/:id/projects-token` for the e2e tests, in memory. A token
 * containing `fine` is refused as fine-grained, one containing `other` as another account's,
 * and one containing `broad` is kept with a warning. Any other token is kept as
 * `read:project` only. `GET /__stub/projects-tokens` lists the tokens browsers sent, so a test
 * can prove what reached Mission Control.
 */
export class ProjectsTokenStub {
  private held = new Map<string, HeldToken>();
  private puts: string[] = [];

  reset(): void {
    this.held = new Map();
    this.puts = [];
  }

  /** The answer to a request for a path the stub handles, or null for any other. */
  reply(props: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): ProjectsTokenAnswer | null {
    if (props.pathname === sentPath) {
      return { status: 200, body: { tokens: this.puts } };
    }
    const connectionId = tokenPathPattern.exec(props.pathname)?.groups?.['id'];
    if (connectionId === undefined) {
      return null;
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.method === 'DELETE') {
      this.held.delete(connectionId);
      return { status: 200, body: notSet };
    }
    return props.method === 'PUT'
      ? this.save({ connectionId, body: props.body })
      : { status: 200, body: this.status(connectionId) };
  }

  private save(props: {
    connectionId: string;
    body: string;
  }): ProjectsTokenAnswer {
    const parsed = tokenBodySchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) {
      return { status: 400, body: { code: 'VALIDATION' } };
    }
    const { token } = parsed.data;
    this.puts.push(token);
    if (token.includes('fine')) {
      return ProjectsTokenStub.refusal(
        'That is a fine-grained token, and GitHub only lets a classic token read a personal account’s Projects. Create a classic token instead.',
      );
    }
    if (token.includes('other')) {
      return ProjectsTokenStub.refusal(
        'That token belongs to grace, not ada. Create it while signed in as ada.',
      );
    }

    const broad = token.includes('broad');
    this.held.set(props.connectionId, {
      lastFour: token.slice(-4),
      scopes: broad ? ['repo', 'read:project'] : ['read:project'],
    });
    return {
      status: 200,
      body: {
        ...this.status(props.connectionId),
        warning: broad
          ? 'This token can also use repo. Dash only reads Projects with it, so a token with just read:project is safer; consider replacing it.'
          : null,
      },
    };
  }

  private status(connectionId: string): object {
    const held = this.held.get(connectionId);
    return held === undefined ? notSet : { set: true, ...held };
  }

  /** Whether the stub answers `pathname`. */
  static handles(pathname: string): boolean {
    return tokenPathPattern.test(pathname) || pathname === sentPath;
  }

  private static refusal(message: string): ProjectsTokenAnswer {
    return {
      status: 422,
      body: { code: 'PROJECTS_TOKEN_REFUSED', message },
    };
  }
}
