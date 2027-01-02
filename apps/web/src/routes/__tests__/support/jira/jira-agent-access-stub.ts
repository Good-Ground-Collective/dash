import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';

import { StubRequest } from '#support/stub-request.ts';

const checkedAt = '2026-11-30T12:00:00.000Z';

const permissionsSchema = z.array(z.string()).default([]);

const heldAccessSchema = z.object({
  site: z.string(),
  installed: z.boolean().default(false),
  connection: z
    .object({
      problem: z
        .enum(['app-removed', 'app-broken', 'app-login-expired'])
        .nullable()
        .default(null),
      missingPermissions: permissionsSchema,
    })
    .nullable()
    .default(null),
  account: z
    .object({
      clientId: z.string().default('synthetic-client'),
      missingPermissions: permissionsSchema,
      broken: z
        .enum(['sign-in-refused', 'no-site-access'])
        .nullable()
        .default(null),
      unreadable: z.boolean().default(false),
    })
    .nullable()
    .default(null),
});

const scenarioSchema = z.object({
  older: z.boolean().default(false),
  installUrl: z.string().nullable().default(null),
  notAdmin: z.boolean().default(false),
  sites: z.array(heldAccessSchema).default([]),
});

const credentialsSchema = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
});

type HeldAccess = z.output<typeof heldAccessSchema>;

/** What a test sets the stub to hold. */
export type JiraAgentAccessScenario = z.input<typeof scenarioSchema>;

interface AccessAnswer {
  status: number;
  body: object;
}

const listPath = '/api/jira/agent-access';
const changePathPattern =
  /^\/api\/jira\/agent-access\/(?<site>[^/]+)\/(?<login>app|service-account)(?<check>\/check)?$/u;
const sentPath = '/__stub/jira-agent-access';

export const jiraAgentAccessStubPropsSchema = z.object({
  connected: z
    .custom<() => string[]>((value) => value instanceof Function)
    .describe('The addresses of the sites the workspace has connected.'),
});

/**
 * Mission Control's `/api/jira/agent-access` for the e2e tests, in memory. A client secret
 * containing `refused` is refused by Atlassian and `down` gets no answer from it.
 * `POST /__stub/jira-agent-access` sets what each site holds, whether the list answers 404 as
 * an older Mission Control does, the install link and whether the person is a Jira admin.
 * `GET` on the same path lists the changes asked for and the secrets sent.
 */
export class JiraAgentAccessStub {
  private readonly connected: () => string[];
  private scenario = scenarioSchema.parse({});
  private held = new Map<string, HeldAccess>();
  private requests: string[] = [];
  private secrets: string[] = [];

  constructor(props: z.input<typeof jiraAgentAccessStubPropsSchema>) {
    this.connected = jiraAgentAccessStubPropsSchema.parse(props).connected;
  }

  reset(): void {
    this.arrange(scenarioSchema.parse({}));
    this.requests = [];
    this.secrets = [];
  }

  /** Answers the request when `url` is one of the stub's, and says whether it did. */
  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<boolean> {
    const { pathname } = props.url;
    if (!JiraAgentAccessStub.handles(pathname)) return false;

    const method = props.request.method ?? 'GET';
    const body = await StubRequest.body(props.request);
    StubRequest.respond({
      response: props.response,
      answer: this.reply({ method, pathname, body, signedIn: props.signedIn }),
    });
    return true;
  }

  private reply(props: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): AccessAnswer {
    const { method, pathname, body } = props;
    if (pathname === sentPath) {
      if (method === 'POST') {
        this.arrange(scenarioSchema.parse(JSON.parse(body)));
      }
      return {
        status: 200,
        body: { requests: this.requests, secrets: this.secrets },
      };
    }
    if (!props.signedIn) return JiraAgentAccessStub.refusal(401, 'SIGN_IN');
    if (this.scenario.older) {
      return JiraAgentAccessStub.refusal(404, 'NOT_FOUND');
    }
    if (pathname === listPath) return this.list();
    return this.change({ method, pathname, body });
  }

  private arrange(scenario: z.output<typeof scenarioSchema>): void {
    this.scenario = scenario;
    this.held = new Map(this.scenario.sites.map((held) => [held.site, held]));
  }

  private change(props: {
    method: string;
    pathname: string;
    body: string;
  }): AccessAnswer {
    const groups = changePathPattern.exec(props.pathname)?.groups ?? {};
    const site = decodeURIComponent(groups['site'] ?? '');
    const check = groups['check'] ?? '';
    this.requests.push(`${props.method} ${groups['login']}${check}`);

    const held = this.held.get(site) ?? heldAccessSchema.parse({ site });
    this.held.set(site, held);
    if (groups['login'] === 'app') {
      return this.changeApp({ method: props.method, held });
    }
    return check === ''
      ? this.changeAccount({ ...props, held })
      : this.checkAccount(held);
  }

  private changeApp(props: { method: string; held: HeldAccess }): AccessAnswer {
    const { method, held } = props;
    if (method === 'DELETE') {
      held.connection = null;
      return this.list();
    }
    if (this.scenario.notAdmin) {
      return JiraAgentAccessStub.refusal(
        403,
        'JIRA_SITE_ADMIN_REQUIRED',
        'Your Jira login isn’t an admin of this site. Ask a Jira admin to connect the app.',
      );
    }
    held.connection = { problem: null, missingPermissions: [] };
    return this.list();
  }

  private changeAccount(props: {
    method: string;
    body: string;
    held: HeldAccess;
  }): AccessAnswer {
    const { held } = props;
    if (props.method === 'DELETE') {
      held.account = null;
      return { status: 200, body: { account: null } };
    }
    const { clientId, clientSecret } = credentialsSchema.parse(
      JSON.parse(props.body),
    );
    this.secrets.push(clientSecret);
    if (clientSecret.includes('refused')) {
      return JiraAgentAccessStub.refusal(
        422,
        'JIRA_SERVICE_ACCOUNT_REFUSED',
        'Atlassian refused that client ID and secret.',
      );
    }
    if (clientSecret.includes('down')) {
      return JiraAgentAccessStub.refusal(
        502,
        'JIRA_SERVICE_ACCOUNT_UNAVAILABLE',
        'Atlassian didn’t answer. Try again in a moment.',
      );
    }
    held.account = {
      clientId,
      missingPermissions: [],
      broken: null,
      unreadable: false,
    };
    return { status: 200, body: { account: JiraAgentAccessStub.shown(held) } };
  }

  private checkAccount(held: HeldAccess): AccessAnswer {
    if (held.account !== null) {
      held.account.broken = null;
      held.account.missingPermissions = [];
    }
    return { status: 200, body: { account: JiraAgentAccessStub.shown(held) } };
  }

  private list(): AccessAnswer {
    const connected = this.connected();
    const kept = [...this.held.values()]
      .filter((held) => held.connection !== null || held.account !== null)
      .map(({ site }) => site);
    const sites = [...new Set([...connected, ...kept])].sort().map((site) =>
      JiraAgentAccessStub.site({
        held: this.held.get(site) ?? heldAccessSchema.parse({ site }),
        siteConnected: connected.includes(site),
      }),
    );
    return {
      status: 200,
      body: { sites, installUrl: this.scenario.installUrl },
    };
  }

  static handles(pathname: string): boolean {
    return (
      pathname === listPath ||
      pathname === sentPath ||
      changePathPattern.test(pathname)
    );
  }

  /** The list's entry, with the access Mission Control would work out. */
  private static site(props: { held: HeldAccess; siteConnected: boolean }) {
    const { held, siteConnected } = props;
    const { connection, account } = held;
    const appWorks = connection !== null && connection.problem === null;
    const accountWorks =
      account !== null && account.broken === null && !account.unreadable;

    let access = 'none';
    if (appWorks) access = 'app';
    else if (accountWorks) access = 'service-account';
    else if (connection !== null) access = 'app';
    else if (account !== null) access = 'service-account';

    return {
      site: held.site,
      siteConnected,
      access,
      working: siteConnected && (appWorks || accountWorks),
      app: {
        installed: held.installed,
        connection:
          connection === null
            ? null
            : { ...connection, connectedAt: checkedAt, checkedAt },
      },
      serviceAccount: JiraAgentAccessStub.shown(held),
    };
  }

  private static shown({ account }: HeldAccess) {
    if (account === null) return null;
    return {
      clientId: account.clientId,
      accountName: 'Dash Bot',
      missingPermissions: account.missingPermissions,
      checkedAt,
      addedAt: checkedAt,
      broken:
        account.broken === null
          ? null
          : { since: checkedAt, reason: account.broken },
    };
  }

  private static refusal(
    status: number,
    code: string,
    message = code,
  ): AccessAnswer {
    return { status, body: { code, message } };
  }
}
