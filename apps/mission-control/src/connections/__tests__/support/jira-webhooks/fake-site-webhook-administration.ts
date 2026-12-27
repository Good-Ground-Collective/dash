import type {
  SiteWebhookAdmin,
  SiteWebhookAdministration,
  SiteWebhookDefinition,
  SiteWebhookRegistration,
} from '@dash/integrations-core';
import { SiteNotFoundError } from '@dash/integrations-core';

/** A change the fake site took, with the token that signed it. */
export interface RecordedWebhookChange {
  method: 'register' | 'rotate' | 'remove';
  token: string;
  webhookId: string;
  url: string;
  secret: string;
}

/** A change the site has taken and not yet answered. */
export interface DelayedWebhookAnswer {
  /** Resolves once the site has taken the change. */
  taken: Promise<void>;
  answer: () => void;
}

/**
 * A Jira site's webhooks in memory, shared by everyone signed in to it. It refuses every
 * change with `failure` while one is set, and knows only the webhooks it holds.
 * `delayNextAnswer` lets a second change arrive while the first still awaits its answer.
 */
export class FakeSiteWebhookAdministration implements SiteWebhookAdministration {
  failure: Error | undefined;
  readonly changes: RecordedWebhookChange[] = [];
  readonly held = new Map<string, SiteWebhookDefinition>();
  private registered = 0;
  private delayed: { taken: () => void; answered: Promise<void> } | undefined;

  /** Makes the next register or rotate take effect at once but answer only when told to. */
  delayNextAnswer(): DelayedWebhookAnswer {
    const taken = Promise.withResolvers<void>();
    const answered = Promise.withResolvers<void>();
    this.delayed = { taken: taken.resolve, answered: answered.promise };
    return { taken: taken.promise, answer: answered.resolve };
  }

  signedIn(props: { site: string; token: string }): SiteWebhookAdmin {
    const { site, token } = props;
    return {
      register: async (webhook) => {
        this.refuse();
        this.registered += 1;
        const webhookId = String(this.registered);
        this.keep({ method: 'register', token, webhookId, webhook });
        await this.answering();
        return { webhookId };
      },
      get: async ({ webhookId }): Promise<SiteWebhookRegistration> => {
        const { name, url } = this.found({ site, webhookId });
        return { webhookId, name, url, events: [] };
      },
      rotate: async ({ webhookId, ...webhook }) => {
        this.refuse();
        this.found({ site, webhookId });
        this.keep({ method: 'rotate', token, webhookId, webhook });
        await this.answering();
      },
      remove: async ({ webhookId }) => {
        this.refuse();
        this.found({ site, webhookId });
        this.held.delete(webhookId);
      },
    };
  }

  private keep(props: {
    method: RecordedWebhookChange['method'];
    token: string;
    webhookId: string;
    webhook: SiteWebhookDefinition;
  }): void {
    const { method, token, webhookId, webhook } = props;
    this.held.set(webhookId, webhook);
    this.changes.push({
      method,
      token,
      webhookId,
      url: webhook.url,
      secret: webhook.secret,
    });
  }

  private async answering(): Promise<void> {
    const delayed = this.delayed;
    this.delayed = undefined;
    delayed?.taken();
    await delayed?.answered;
  }

  private refuse(): void {
    if (this.failure !== undefined) {
      throw this.failure;
    }
  }

  private found(props: {
    site: string;
    webhookId: string;
  }): SiteWebhookDefinition {
    const webhook = this.held.get(props.webhookId);
    if (webhook === undefined) {
      throw new SiteNotFoundError({ provider: 'jira', site: props.site });
    }
    return webhook;
  }
}
