/** What a provider's site says about one webhook. It never says the secret. */
export interface SiteWebhookRegistration {
  webhookId: string;
  name: string;
  url: string;
  events: string[];
}

/** A webhook as Dash wants the site to hold it: where it delivers and what signs a delivery. */
export interface SiteWebhookDefinition {
  name: string;
  url: string;
  secret: string;
}

/**
 * The webhooks of one site, managed with one person's own credentials. Every method rejects
 * with `SiteCredentialsRejectedError` when the site refuses the email and token,
 * `JiraAdminRequiredError` when the account may not administer the site, `SiteNotFoundError`
 * when the site or the webhook isn't there, and `SiteUnavailableError` when the site gives no
 * usable answer.
 */
export interface SiteWebhookAdmin {
  register(props: SiteWebhookDefinition): Promise<{ webhookId: string }>;
  get(props: { webhookId: string }): Promise<SiteWebhookRegistration>;
  /** Replaces the whole webhook, secret included. */
  rotate(props: SiteWebhookDefinition & { webhookId: string }): Promise<void>;
  remove(props: { webhookId: string }): Promise<void>;
}

export interface SiteWebhookAdministration {
  signedIn(props: {
    site: string;
    email: string;
    token: string;
  }): SiteWebhookAdmin;
}
