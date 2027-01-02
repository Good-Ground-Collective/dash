import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';

import { JiraAgentAccessStub } from '#support/jira/jira-agent-access-stub.ts';
import { JiraFollowsStub } from '#support/jira/jira-follows-stub.ts';
import { JiraWebhooksStub } from '#support/jira/jira-webhooks-stub.ts';
import { StubRequest } from '#support/stub-request.ts';

const siteBodySchema = z.object({
  site: z.string().min(1),
  email: z.string().min(1),
  token: z.string().min(1),
});

interface HeldSite {
  id: string;
  site: string;
  accountName: string;
  lastFour: string;
  checkedAt: string;
  connectedAt: string;
}

interface JiraSitesAnswer {
  status: number;
  body: object;
}

const sitesPath = '/api/jira/sites';
const sitePathPattern = /^\/api\/jira\/sites\/(?<id>[\w-]+)$/u;
const sentPath = '/__stub/jira-sites';
const webhookChangesPath = '/__stub/jira-webhooks';
const webhookDeliverPath = '/__stub/jira-webhooks/deliver';

/**
 * Mission Control's `/api/jira/sites` for the e2e tests, in memory. A token containing
 * `revoked` is refused as rejected credentials, `nosite` as no such site, `nojira` as an
 * account with no Jira access, and `down` as Atlassian not answering. Any other token is
 * kept for the site named, on a synthetic account. The sites' follows and searches are answered by `JiraFollowsStub`. `GET /__stub/jira-sites` lists the tokens
 * browsers sent, so a test can prove what reached Mission Control. What agents use on the sites
 * is `JiraAgentAccessStub`. The sites' webhooks are
 * `JiraWebhooksStub`: `GET /__stub/jira-webhooks` lists the changes asked for, and
 * `POST /__stub/jira-webhooks/deliver` delivers to the registered ones.
 */
export class JiraSitesStub {
  private held: HeldSite[] = [];
  private posts: string[] = [];
  private readonly follows = new JiraFollowsStub();
  private readonly webhooks = new JiraWebhooksStub();
  private readonly agentAccess = new JiraAgentAccessStub({
    connected: () => this.held.map(({ site }) => site),
  });
  private readonly tokens = new Map<string, string>();

  reset(): void {
    this.held = [];
    this.posts = [];
    this.follows.reset();
    this.webhooks.reset();
    this.agentAccess.reset();
    this.tokens.clear();
  }

  /** Answers the request when `url` is one of the stub's, and says whether it did. */
  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<boolean> {
    if (
      (await this.follows.serve(props)) ||
      (await this.agentAccess.serve(props))
    ) {
      return true;
    }
    if (!JiraSitesStub.handles(props.url.pathname)) {
      return false;
    }
    StubRequest.respond({
      response: props.response,
      answer: this.reply({
        method: props.request.method ?? 'GET',
        pathname: props.url.pathname,
        body: await StubRequest.body(props.request),
        signedIn: props.signedIn,
      }),
    });
    return true;
  }

  private reply(props: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): JiraSitesAnswer {
    if (props.pathname === sentPath) {
      return { status: 200, body: { tokens: this.posts } };
    }
    if (props.pathname === webhookChangesPath) {
      return { status: 200, body: { changes: this.webhooks.changes } };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.pathname === webhookDeliverPath) {
      this.webhooks.deliver();
      return { status: 200, body: {} };
    }
    if (JiraWebhooksStub.handles(props.pathname)) {
      const id = props.pathname.split('/')[4] ?? '';
      return this.webhooks.reply({
        ...props,
        token: this.tokens.get(id) ?? null,
      });
    }
    if (props.method === 'POST') {
      return this.add(props.body);
    }
    if (props.method === 'DELETE') {
      const id = sitePathPattern.exec(props.pathname)?.groups?.['id'];
      this.held = this.held.filter((site) => site.id !== id);
    }
    return { status: 200, body: { sites: this.held.map(JiraSitesStub.shown) } };
  }

  private add(body: string): JiraSitesAnswer {
    const parsed = siteBodySchema.safeParse(JSON.parse(body || '{}'));
    if (!parsed.success) {
      return { status: 400, body: { code: 'VALIDATION' } };
    }
    const { site, token } = parsed.data;
    this.posts.push(token);
    if (token.includes('revoked')) {
      return JiraSitesStub.refusal(
        'Atlassian rejected that email and token. Dash needs a classic API token: tokens created with “Create API token with scopes” aren’t supported, so create one with “Create API token”. Also check that the email is the one you sign in with, that you copied all of the token, and that it hasn’t expired or been revoked.',
      );
    }
    if (token.includes('nosite')) {
      return JiraSitesStub.refusal(
        'Dash couldn’t find an Atlassian site at that address. Use the address you sign in at, such as example.atlassian.net.',
      );
    }
    if (token.includes('nojira')) {
      return JiraSitesStub.refusal(
        'That account has no Jira access on this site. Ask a site admin to give it access to Jira, or use another account.',
      );
    }
    if (token.includes('down')) {
      return {
        status: 502,
        body: {
          code: 'JIRA_SITE_UNAVAILABLE',
          message:
            'Atlassian didn’t answer. Nothing was saved; try again in a moment.',
        },
      };
    }

    const address = site.includes('.') ? site : `${site}.atlassian.net`;
    const now = new Date().toISOString();
    const added: HeldSite = {
      id: randomUUID(),
      site: address,
      accountName: 'Dev Example',
      lastFour: token.slice(-4),
      checkedAt: now,
      connectedAt: now,
    };
    this.held.push(added);
    this.tokens.set(added.id, token);
    return { status: 201, body: JiraSitesStub.shown(added) };
  }

  /** Whether the stub answers `pathname`. */
  static handles(pathname: string): boolean {
    return (
      pathname === sitesPath ||
      sitePathPattern.test(pathname) ||
      JiraWebhooksStub.handles(pathname) ||
      pathname === sentPath ||
      pathname === webhookChangesPath ||
      pathname === webhookDeliverPath
    );
  }

  private static shown(site: HeldSite) {
    return {
      id: site.id,
      site: site.site,
      accountName: site.accountName,
      token: { set: true, lastFour: site.lastFour },
      checkedAt: site.checkedAt,
      connectedAt: site.connectedAt,
    };
  }

  private static refusal(message: string): JiraSitesAnswer {
    return { status: 422, body: { code: 'JIRA_SITE_REFUSED', message } };
  }
}
