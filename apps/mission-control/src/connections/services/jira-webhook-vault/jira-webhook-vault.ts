import { z } from 'zod';

import { SealedTokenError } from '#src/connections/errors.ts';
import type {
  JiraSiteWebhookRepository,
  StoredJiraSiteWebhook,
} from '#src/connections/repositories/jira-site-webhooks/jira-site-webhook-repository.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

/** A site's webhook with its secret in the clear, for checking deliveries. */
export interface OpenedJiraWebhook {
  hookId: string;
  site: string;
  /** Null when the stored secret no longer opens, as after the Jira token secret changed. */
  secret: string | null;
}

/** What may be said of a site's webhook without opening its secret. */
export type JiraWebhookRegistration = Pick<
  StoredJiraSiteWebhook,
  'hookId' | 'jiraWebhookId' | 'lastDeliveryAt' | 'lastDeliveryEvent'
>;

/** Keeps each Jira site webhook's secret sealed at rest. */
export interface JiraWebhookVault {
  /**
   * Seals and stores the secret for the workspace's webhook on the site, keeping the id the
   * site's webhook already has. Null when another first save for the site won.
   */
  hold(props: {
    workspaceId: string;
    site: string;
    secret: string;
  }): Promise<{ hookId: string } | null>;
  /**
   * The id of the workspace's webhook on the site, storing one with this secret when there is
   * none. A stored secret is never replaced, and `secretStored` says whether this one was kept.
   * Null when another first save for the site won.
   */
  claim(props: {
    workspaceId: string;
    site: string;
    secret: string;
  }): Promise<{ hookId: string; secretStored: boolean } | null>;
  /** Null when the workspace has no webhook for the site. */
  registration(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraWebhookRegistration | null>;
  /** Records the webhook Jira holds for this one, and the connection that registered it. */
  setRegistration(props: {
    workspaceId: string;
    hookId: string;
    jiraWebhookId: string;
    registeredBy: string;
    at: Date;
  }): Promise<void>;
  /** Null when no webhook has the id. */
  open(props: { hookId: string }): Promise<OpenedJiraWebhook | null>;
  markDelivered(props: {
    hookId: string;
    at: Date;
    event: string;
  }): Promise<void>;
}

const sealedJiraWebhookVaultPropsSchema = z.object({
  webhooks: z.custom<JiraSiteWebhookRepository>(),
  cipher: z.custom<TokenCipher>(),
});

/**
 * Jira webhook secrets sealed with the Jira token secret, bound to their hook so a sealed value
 * can't be moved to another.
 */
export class SealedJiraWebhookVault implements JiraWebhookVault {
  private readonly webhooks: JiraSiteWebhookRepository;
  private readonly cipher: TokenCipher;

  constructor(props: z.input<typeof sealedJiraWebhookVaultPropsSchema>) {
    const parsed = sealedJiraWebhookVaultPropsSchema.parse(props);
    this.webhooks = parsed.webhooks;
    this.cipher = parsed.cipher;
  }

  async hold(props: {
    workspaceId: string;
    site: string;
    secret: string;
  }): Promise<{ hookId: string } | null> {
    const existing = await this.webhooks.findBySite(props);
    const hookId = existing?.hookId ?? crypto.randomUUID();
    const stored = await this.webhooks.save({
      hookId,
      workspaceId: props.workspaceId,
      site: props.site,
      sealedSecret: this.cipher.seal({
        plaintext: props.secret,
        context: SealedJiraWebhookVault.context(hookId),
      }),
    });
    return stored === null ? null : { hookId };
  }

  async claim(props: {
    workspaceId: string;
    site: string;
    secret: string;
  }): Promise<{ hookId: string; secretStored: boolean } | null> {
    const existing = await this.webhooks.findBySite(props);
    if (existing !== null) {
      return { hookId: existing.hookId, secretStored: false };
    }
    const held = await this.hold(props);
    return held === null ? null : { ...held, secretStored: true };
  }

  async registration(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraWebhookRegistration | null> {
    const stored = await this.webhooks.findBySite(props);
    if (stored === null) {
      return null;
    }
    const { hookId, jiraWebhookId, lastDeliveryAt, lastDeliveryEvent } = stored;
    return { hookId, jiraWebhookId, lastDeliveryAt, lastDeliveryEvent };
  }

  async setRegistration(props: {
    workspaceId: string;
    hookId: string;
    jiraWebhookId: string;
    registeredBy: string;
    at: Date;
  }): Promise<void> {
    await this.webhooks.setRegistration(props);
  }

  async open(props: { hookId: string }): Promise<OpenedJiraWebhook | null> {
    const stored = await this.webhooks.findByHook(props);
    if (stored === null) {
      return null;
    }
    return {
      hookId: stored.hookId,
      site: stored.site,
      secret: this.secretOf(stored),
    };
  }

  async markDelivered(props: {
    hookId: string;
    at: Date;
    event: string;
  }): Promise<void> {
    await this.webhooks.markDelivered(props);
  }

  private secretOf(stored: StoredJiraSiteWebhook): string | null {
    try {
      return this.cipher.open({
        sealed: stored.sealedSecret,
        context: SealedJiraWebhookVault.context(stored.hookId),
      });
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return null;
      }
      throw error;
    }
  }

  private static context(hookId: string): string {
    return `${hookId}:jira-webhook`;
  }
}
