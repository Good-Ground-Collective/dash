/** Answers Apple's fetch of the file that lets the iOS app use this site's passkeys. */
export interface AppSiteAssociation {
  readonly respond: () => Response;
}

const appIdPattern = /^[A-Z0-9]{10}\.[A-Za-z0-9.-]+$/u;

/** Lists the App IDs from a comma-separated value and answers 404 when none are valid. */
export class EnvironmentAppSiteAssociation implements AppSiteAssociation {
  private constructor(private readonly appIds: readonly string[]) {}

  readonly respond = (): Response => {
    if (this.appIds.length === 0) {
      return new Response('Not found', {
        status: 404,
        headers: {
          'cache-control': 'no-store',
          'content-type': 'text/plain; charset=utf-8',
        },
      });
    }
    return new Response(
      JSON.stringify({ webcredentials: { apps: this.appIds } }),
      {
        headers: {
          'cache-control': 'public, max-age=3600',
          'content-type': 'application/json',
        },
      },
    );
  };

  static from(raw: string | undefined): EnvironmentAppSiteAssociation {
    const appIds = (raw ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => appIdPattern.test(entry));
    return new EnvironmentAppSiteAssociation(appIds);
  }
}
