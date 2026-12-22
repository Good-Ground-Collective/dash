import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';

/** The variables of the services production refuses to start without, apart from the GitHub App and the secrets. */
export class ServiceEnvironmentValues {
  static environment() {
    return {
      ...WebPushEnvironmentValues.environment(),
      ...ArtifactStorageEnvironmentValues.environment(),
    };
  }
}
