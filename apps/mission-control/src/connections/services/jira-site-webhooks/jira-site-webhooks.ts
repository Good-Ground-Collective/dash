import { randomBytes } from 'node:crypto';

import {
  JiraAdminRequiredError,
  SiteCredentialsRejectedError,
  SiteNotFoundError,
  SiteUnavailableError,
  type SiteWebhookAdmin,
  type SiteWebhookAdministration,
  type SiteWebhookDefinition,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { JiraSiteWebhook } from '#src/connections/contracts/jira-site-webhooks/jira-site-webhooks.ts';
import {
  JiraCredentialsRejectedError,
  JiraSiteNotFoundError,
  JiraSiteRefusedError,
  JiraSiteUnavailableError,
  JiraWebhookAdminRequiredError,
  JiraWebhookBusyError,
  JiraWebhookNotRegisteredError,
} from '#src/connections/errors.ts';
import type { ConnectPaths } from '#src/connections/services/connect-paths/connect-paths.ts';
import type { JiraSiteThrottle } from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type {
  HeldJiraSite,
  JiraSiteVault,
} from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { JiraWebhookVault } from '#src/connections/services/jira-webhook-vault/jira-webhook-vault.ts';

const webhookName = 'Dash';
const secretBytes = 32;

/** A person's own Jira site, named by its connection, in their active workspace. */
export interface JiraSiteWebhookOwner {
  userId: string;
  workspaceId: string;
  connectionId: string;
}

/**
 * The webhooks a workspace's Jira sites send Dash, one for each site, registered and rotated
 * with the person's own email and API token. Every method throws `JiraSiteNotFoundError`
 * unless the site is one the person added to that workspace. The changes count against the
 * person's site rate limit, and throw `JiraWebhookAdminRequiredError` when their account is
 * no Jira admin there, `JiraCredentialsRejectedError` when Atlassian refuses the token,
 * `JiraSiteRefusedError` when it finds no site or webhook, and `JiraSiteUnavailableError` when
 * it gives no usable answer. A workspace changes one site's webhook at a time: a change made
 * during another of the same site throws `JiraWebhookBusyError`.
 */
export interface JiraSiteWebhooks {
  state(props: JiraSiteWebhookOwner): Promise<JiraSiteWebhook>;
  /**
   * Registers the site's webhook under a new secret. One already registered is replaced in
   * place, so the site never holds two, and registered afresh when Jira no longer has it.
   */
  register(props: JiraSiteWebhookOwner): Promise<JiraSiteWebhook>;
  /** Gives the webhook a new secret. Throws `JiraWebhookNotRegisteredError` when there is none. */
  rotate(props: JiraSiteWebhookOwner): Promise<JiraSiteWebhook>;
}

const vaultedJiraSiteWebhooksPropsSchema = z.object({
  sites: z.custom<JiraSiteVault>(),
  webhooks: z.custom<JiraWebhookVault>(),
  administration: z.custom<SiteWebhookAdministration>(),
  throttle: z.custom<JiraSiteThrottle>(),
  paths: z.custom<ConnectPaths>(),
});

/**
 * A new secret replaces the stored one only once Jira has accepted it, so a refused change
 * leaves a working webhook verifying. The changes in progress are held in memory, so one
 * instance must serve every request.
 */
export class VaultedJiraSiteWebhooks implements JiraSiteWebhooks {
  private readonly sites: JiraSiteVault;
  private readonly webhooks: JiraWebhookVault;
  private readonly administration: SiteWebhookAdministration;
  private readonly throttle: JiraSiteThrottle;
  private readonly paths: ConnectPaths;
  private readonly changing = new Set<string>();

  constructor(props: z.input<typeof vaultedJiraSiteWebhooksPropsSchema>) {
    const parsed = vaultedJiraSiteWebhooksPropsSchema.parse(props);
    this.sites = parsed.sites;
    this.webhooks = parsed.webhooks;
    this.administration = parsed.administration;
    this.throttle = parsed.throttle;
    this.paths = parsed.paths;
  }

  async state(props: JiraSiteWebhookOwner): Promise<JiraSiteWebhook> {
    const { site } = await this.owned(props);
    return this.shown({ workspaceId: props.workspaceId, site });
  }

  async register(props: JiraSiteWebhookOwner): Promise<JiraSiteWebhook> {
    this.throttle.attempt({ userId: props.userId });
    const { site } = await this.owned(props);
    return this.alone({ workspaceId: props.workspaceId, site }, () =>
      this.registerOwned({ ...props, site }),
    );
  }

  async rotate(props: JiraSiteWebhookOwner): Promise<JiraSiteWebhook> {
    this.throttle.attempt({ userId: props.userId });
    const { site } = await this.owned(props);
    return this.alone({ workspaceId: props.workspaceId, site }, () =>
      this.rotateOwned({ ...props, site }),
    );
  }

  /** Runs the change unless another of the same workspace's webhook on the site is running. */
  private async alone<Answer>(
    held: { workspaceId: string; site: string },
    change: () => Promise<Answer>,
  ): Promise<Answer> {
    const key = JSON.stringify([held.workspaceId, held.site]);
    if (this.changing.has(key)) {
      throw new JiraWebhookBusyError({ site: held.site });
    }
    this.changing.add(key);
    try {
      return await change();
    } finally {
      this.changing.delete(key);
    }
  }

  private async registerOwned(
    props: JiraSiteWebhookOwner & { site: string },
  ): Promise<JiraSiteWebhook> {
    const { site } = props;
    const admin = await this.signedIn(props);

    const held = { workspaceId: props.workspaceId, site };
    const secret = VaultedJiraSiteWebhooks.newSecret();
    const claim = await this.webhooks.claim({ ...held, secret });
    if (claim === null) {
      throw new JiraWebhookBusyError({ site });
    }
    const registration = await this.webhooks.registration(held);
    const jiraWebhookId = await this.asked(site, () =>
      this.placed({
        admin,
        jiraWebhookId: registration?.jiraWebhookId ?? null,
        webhook: this.definition({ hookId: claim.hookId, secret }),
      }),
    );

    if (!claim.secretStored) {
      await this.webhooks.hold({ ...held, secret });
    }
    await this.webhooks.setRegistration({
      workspaceId: held.workspaceId,
      hookId: claim.hookId,
      jiraWebhookId,
      registeredBy: props.connectionId,
      at: new Date(),
    });
    return this.shown(held);
  }

  private async rotateOwned(
    props: JiraSiteWebhookOwner & { site: string },
  ): Promise<JiraSiteWebhook> {
    const { site } = props;
    const held = { workspaceId: props.workspaceId, site };
    const registration = await this.webhooks.registration(held);
    const webhookId = registration?.jiraWebhookId ?? null;
    if (registration === null || webhookId === null) {
      throw new JiraWebhookNotRegisteredError({ site });
    }

    const admin = await this.signedIn(props);
    const secret = VaultedJiraSiteWebhooks.newSecret();
    const webhook = this.definition({ hookId: registration.hookId, secret });
    await this.asked(site, () => admin.rotate({ ...webhook, webhookId }));

    await this.webhooks.hold({ ...held, secret });
    return this.shown(held);
  }

  private async owned(props: JiraSiteWebhookOwner): Promise<HeldJiraSite> {
    const sites = await this.sites.list({ workspaceId: props.workspaceId });
    const site = sites.find(
      ({ connectionId, connectedBy }) =>
        connectionId === props.connectionId && connectedBy === props.userId,
    );
    if (site === undefined) {
      throw new JiraSiteNotFoundError({ connectionId: props.connectionId });
    }
    return site;
  }

  private async signedIn(props: {
    connectionId: string;
    site: string;
  }): Promise<SiteWebhookAdmin> {
    const opened = await this.sites.open({ connectionId: props.connectionId });
    if (opened === null) {
      throw new JiraCredentialsRejectedError(
        `Dash can’t read the stored token for ${props.site} any more. Remove the site and add it again.`,
      );
    }
    return this.administration.signedIn(opened);
  }

  /** The id of the webhook Jira now holds with this definition. */
  private async placed(props: {
    admin: SiteWebhookAdmin;
    jiraWebhookId: string | null;
    webhook: SiteWebhookDefinition;
  }): Promise<string> {
    const { admin, jiraWebhookId: webhookId, webhook } = props;
    if (webhookId !== null) {
      try {
        await admin.rotate({ ...webhook, webhookId });
        return webhookId;
      } catch (error) {
        if (!(error instanceof SiteNotFoundError)) {
          throw error;
        }
      }
    }
    return (await admin.register(webhook)).webhookId;
  }

  private async asked<Answer>(
    site: string,
    ask: () => Promise<Answer>,
  ): Promise<Answer> {
    try {
      return await ask();
    } catch (error) {
      if (error instanceof JiraAdminRequiredError) {
        throw new JiraWebhookAdminRequiredError({ site, cause: error });
      }
      if (error instanceof SiteCredentialsRejectedError) {
        throw new JiraCredentialsRejectedError(
          `Atlassian rejected the token for ${site}. Remove the site and add it again with a new token.`,
        );
      }
      if (error instanceof SiteNotFoundError) {
        throw new JiraSiteRefusedError({
          reason: 'wrong-site',
          message: `Atlassian found no site or webhook at ${site} for this change.`,
        });
      }
      if (error instanceof SiteUnavailableError) {
        throw new JiraSiteUnavailableError({ cause: error });
      }
      throw error;
    }
  }

  private definition(props: {
    hookId: string;
    secret: string;
  }): SiteWebhookDefinition {
    return {
      name: webhookName,
      url: this.paths.siteWebhookUrl(props.hookId),
      secret: props.secret,
    };
  }

  private async shown(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraSiteWebhook> {
    const registration = await this.webhooks.registration(props);
    if (registration === null || registration.jiraWebhookId === null) {
      return { registered: false };
    }
    return {
      registered: true,
      lastDeliveryAt: registration.lastDeliveryAt,
      lastDeliveryEvent: registration.lastDeliveryEvent,
    };
  }

  private static newSecret(): string {
    return randomBytes(secretBytes).toString('base64url');
  }
}
