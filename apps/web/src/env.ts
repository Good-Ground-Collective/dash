import { defineEnvVars } from '@sveltejs/kit/env';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { artifactOriginSchema } from '#lib/artifacts/artifact-frame-url.ts';

/** Accepts an unset variable; `EnvironmentBuildStamp` decides what blank or malformed values show. */
const optionalValidator = (value: string | undefined): string | undefined =>
  value;

export const variables = defineEnvVars({
  API_BASE_URL: {
    public: true,
    schema: missionControlBaseUrlSchema.default(
      'https://dash.doublel.studio/mc',
    ),
    description:
      "Base URL of Mission Control, which the proxy serves under `/mc` on the web app's host so the host-only session cookie reaches it. The browser and server-side rendering both call it.",
  },
  ARTIFACT_ORIGIN: {
    public: true,
    schema: artifactOriginSchema.default('https://artifacts.doublel.studio'),
    description:
      'The origin that serves artifacts in sandboxed frames, which is neither this app nor Mission Control. A frame loads from it, so a browser gives the artifact an origin of its own.',
  },
  APP_VERSION: {
    schema: optionalValidator,
    description:
      'The release tag the image was built for, such as v1.1.1. `bin/image` bakes it in; unset shows `dev`.',
  },
  APP_COMMIT: {
    schema: optionalValidator,
    description:
      'The full commit SHA the image was built from. `bin/image` bakes it in; unset hides the commit.',
  },
  APPLE_APP_IDS: {
    schema: optionalValidator,
    description:
      'Comma-separated iOS App IDs (<TeamID>.<bundleId>) listed under webcredentials in /.well-known/apple-app-site-association. Unset answers 404.',
  },
});
