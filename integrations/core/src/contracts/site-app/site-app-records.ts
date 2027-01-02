import { z } from 'zod';

/** Which of the app's deployments a site installed, as the provider names them. */
export const siteAppEnvironments = [
  'DEVELOPMENT',
  'STAGING',
  'PRODUCTION',
] as const;

export const siteAppEnvironmentSchema = z.enum(siteAppEnvironments);

export type SiteAppEnvironment = z.infer<typeof siteAppEnvironmentSchema>;

/** The app's own login on a site, which the provider sends with a call. */
export interface SiteAppLogin {
  readonly token: string;
  readonly expiresAt: Date;
}

/** A call from an installed app, holding what the provider's signature vouches for, and the app's login. */
export interface SiteAppCall {
  readonly installationId: string;
  readonly cloudId: string;
  /** The site's host, such as `example.atlassian.net`. */
  readonly site: string;
  /** Where the login is used. */
  readonly baseUrl: string;
  readonly environment: SiteAppEnvironment;
  readonly appVersion: string;
  /** When the provider signed the call, by its clock. */
  readonly issuedAt: Date;
  /** Null unless the call brought a login that can be read, has not expired and claims to last no longer than the provider's logins do. */
  readonly login: SiteAppLogin | null;
}
