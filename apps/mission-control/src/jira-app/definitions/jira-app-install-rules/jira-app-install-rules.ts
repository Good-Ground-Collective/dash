import { z } from 'zod';

import type {
  JiraAppInstall,
  JiraAppInstallCall,
  JiraAppRemoval,
} from '#src/jira-app/contracts/jira-app-install.ts';

const jiraAppInstallRulesPropsSchema = z.object({
  settlingMilliseconds: z
    .number()
    .int()
    .nonnegative()
    .default(5 * 60_000)
    .describe(
      'How long after an install Jira may refuse the login because its permissions are not live yet.',
    ),
  uninstallPauseMilliseconds: z
    .number()
    .int()
    .nonnegative()
    .default(60_000)
    .describe(
      'How long after an uninstall a call is still taken for one sent before it: Atlassian pauses an uninstall for up to 55 seconds.',
    ),
});

/**
 * What a call, an uninstall or a refused login does to an install. Each answers the install as
 * it should be, which is the one it was given when nothing changes.
 */
export class JiraAppInstallRules {
  private readonly props: z.output<typeof jiraAppInstallRulesPropsSchema>;

  constructor(props: z.input<typeof jiraAppInstallRulesPropsSchema>) {
    this.props = jiraAppInstallRulesPropsSchema.parse(props);
  }

  get settlingMilliseconds(): number {
    return this.props.settlingMilliseconds;
  }

  afterCall(
    stored: JiraAppInstall | null,
    call: JiraAppInstallCall,
  ): JiraAppInstall {
    if (stored === null) {
      return this.installed(call);
    }
    return stored.removedAt === null
      ? this.refreshed(stored, call)
      : this.reinstalled(stored, call, stored.removedAt);
  }

  /** An uninstall sent before the latest install says nothing about that install. */
  afterUninstall(
    stored: JiraAppInstall | null,
    at: Date,
  ): JiraAppInstall | null {
    if (stored === null || stored.installedAt > at) {
      return stored;
    }
    return {
      ...stored,
      removedAt: at,
      sealedLogin: null,
      loginExpiresAt: null,
    };
  }

  /** A refusal counts only against the stored login, while it is current and the install has settled. */
  afterRefusal(
    stored: JiraAppInstall | null,
    refusal: { loginExpiresAt: Date; at: Date },
  ): JiraAppInstall | null {
    const { loginExpiresAt, at } = refusal;
    if (
      stored === null ||
      stored.sealedLogin === null ||
      stored.loginExpiresAt?.getTime() !== loginExpiresAt.getTime() ||
      loginExpiresAt <= at ||
      this.isSettling(stored, at)
    ) {
      return stored;
    }
    return { ...stored, removedAt: at, sealedLogin: null };
  }

  /**
   * Why an install is out of use, or null while it is in use. An uninstall clears the login's
   * expiry and a refused login keeps it, which is what tells the two apart.
   */
  removal(install: JiraAppInstall): JiraAppRemoval | null {
    if (install.removedAt === null) {
      return null;
    }
    return install.loginExpiresAt === null ? 'uninstalled' : 'refused';
  }

  isSettling(install: JiraAppInstall, at: Date): boolean {
    return (
      at.getTime() - install.installedAt.getTime() <
      this.props.settlingMilliseconds
    );
  }

  private installed(call: JiraAppInstallCall): JiraAppInstall {
    return {
      installationId: call.installationId,
      cloudId: call.cloudId,
      site: call.site,
      baseUrl: call.baseUrl,
      environment: call.environment,
      appVersion: call.appVersion,
      accountId: null,
      missingPermissions: null,
      checkedAt: null,
      sealedLogin: call.login?.sealed ?? null,
      loginExpiresAt: call.login?.expiresAt ?? null,
      installedAt: call.issuedAt,
      lastCallAt: call.issuedAt,
      removedAt: null,
    };
  }

  /** Calls can arrive out of order, so an older one changes no detail, and only a login that expires later replaces the stored one. */
  private refreshed(
    stored: JiraAppInstall,
    call: JiraAppInstallCall,
  ): JiraAppInstall {
    const details =
      call.issuedAt >= stored.lastCallAt
        ? {
            site: call.site,
            baseUrl: call.baseUrl,
            appVersion: call.appVersion,
            lastCallAt: call.issuedAt,
          }
        : {};
    const login = this.newerLogin(stored, call);
    return {
      ...stored,
      ...details,
      ...(login !== null && {
        sealedLogin: login.sealed,
        loginExpiresAt: login.expiresAt,
      }),
    };
  }

  /** A removed install comes back with a newer login, on a call sent after the uninstall's pause. */
  private reinstalled(
    stored: JiraAppInstall,
    call: JiraAppInstallCall,
    removedAt: Date,
  ): JiraAppInstall {
    const login = this.newerLogin(stored, call);
    const sincePause = call.issuedAt.getTime() - removedAt.getTime();
    if (login === null || sincePause <= this.props.uninstallPauseMilliseconds) {
      return stored;
    }
    return {
      ...this.installed(call),
      accountId: stored.accountId,
    };
  }

  private newerLogin(stored: JiraAppInstall, call: JiraAppInstallCall) {
    const { login } = call;
    const storedExpiry = stored.loginExpiresAt?.getTime() ?? 0;
    return login !== null && login.expiresAt.getTime() > storedExpiry
      ? login
      : null;
  }
}
