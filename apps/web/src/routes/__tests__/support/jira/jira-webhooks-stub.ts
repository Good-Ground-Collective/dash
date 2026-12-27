const webhookPathPattern =
  /^\/api\/jira\/sites\/(?<id>[\w-]+)\/webhook(?<rotate>\/rotate)?$/u;
const fiveMinutes = 5 * 60 * 1000;

interface StubJson {
  status: number;
  body: object;
}

/**
 * Mission Control's `/api/jira/sites/:id/webhook` routes. Changing the webhook of a site whose
 * token contains `notadmin` is refused as needing a Jira admin, and `stale` as rejected
 * credentials. `deliver` gives every registered webhook a delivery five minutes old, and
 * `changes` lists what browsers asked to be changed.
 */
export class JiraWebhooksStub {
  private readonly registered = new Map<string, string | null>();
  private asked: string[] = [];

  get changes(): readonly string[] {
    return this.asked;
  }

  reset(): void {
    this.registered.clear();
    this.asked = [];
  }

  deliver(): void {
    const at = new Date(Date.now() - fiveMinutes).toISOString();
    for (const id of this.registered.keys()) {
      this.registered.set(id, at);
    }
  }

  /** `token` is the one the site was added with, or `null` when there is no such site. */
  reply(call: {
    method: string;
    pathname: string;
    token: string | null;
  }): StubJson {
    const groups = webhookPathPattern.exec(call.pathname)?.groups;
    const id = groups?.['id'];
    if (id === undefined || call.token === null) {
      return { status: 404, body: { code: 'JIRA_SITE_NOT_FOUND' } };
    }
    if (call.method !== 'POST') {
      return { status: 200, body: this.shown(id) };
    }
    const change = groups?.['rotate'] === undefined ? 'register' : 'rotate';
    this.asked.push(change);
    if (call.token.includes('notadmin')) {
      return { status: 403, body: { code: 'JIRA_ADMIN_REQUIRED' } };
    }
    if (call.token.includes('stale')) {
      return { status: 422, body: { code: 'JIRA_CREDENTIALS_REJECTED' } };
    }
    if (change === 'register') {
      this.registered.set(id, null);
    }
    return { status: change === 'register' ? 201 : 200, body: this.shown(id) };
  }

  private shown(id: string) {
    const lastDeliveryAt = this.registered.get(id);
    if (lastDeliveryAt === undefined) return { registered: false };
    return {
      registered: true,
      lastDeliveryAt,
      lastDeliveryEvent: lastDeliveryAt === null ? null : 'jira:issue_updated',
    };
  }

  static handles(pathname: string): boolean {
    return webhookPathPattern.test(pathname);
  }
}
