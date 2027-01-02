/** The client id and secret a service account signs in with. */
export interface ClientCredentials {
  readonly clientId: string;
  readonly clientSecret: string;
}

export interface ServiceAccountGrant {
  readonly accessToken: string;
  /** An ISO date and time. */
  readonly expiresAt: string;
}

/** A site as the provider's cloud knows it. */
export interface SiteCloud {
  readonly cloudId: string;
  /** Where requests that carry a service account's access token go. */
  readonly baseUrl: string;
}
