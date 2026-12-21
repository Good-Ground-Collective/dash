import { appIdListSchema } from '#lib/server/app-site-association/app-id-list.ts';
import {
  type AppSiteAssociationProps,
  appSiteAssociationPropsSchema,
} from '#lib/server/app-site-association/app-site-association-props.ts';

/** Answers Apple's fetch of the file that lets the iOS app use this site's passkeys. */
export interface AppSiteAssociation {
  readonly respond: () => Response;
}

/** Lists the App IDs from a comma-separated value and answers 404 when none are valid. */
export class EnvironmentAppSiteAssociation implements AppSiteAssociation {
  private readonly appIds: readonly string[];

  private constructor(props: AppSiteAssociationProps) {
    this.appIds = appSiteAssociationPropsSchema.parse(props).appIds;
  }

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

  /** Warns once about malformed entries so a typo in `APPLE_APP_IDS` is visible, and never throws. */
  static from(raw: string | undefined): EnvironmentAppSiteAssociation {
    const { appIds, rejected } = appIdListSchema.parse(raw ?? '');
    if (rejected.length > 0) {
      console.warn(
        `APPLE_APP_IDS had malformed values, ignored: ${rejected.join(', ')}`,
      );
    }

    return new EnvironmentAppSiteAssociation({ appIds });
  }
}
