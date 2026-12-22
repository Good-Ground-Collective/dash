import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';

/** The variables production refuses to start without for its services and the secrets that seal what agents work with, apart from the GitHub App and the other secrets. */
export class ServiceEnvironmentValues {
  static environment() {
    return {
      ...WebPushEnvironmentValues.environment(),
      ...ArtifactStorageEnvironmentValues.environment(),
      AGENT_APP_KEY_SECRET: 'agent-app-key-secret-that-is-long-enough',
      CLAUDE_TOKEN_SECRET: 'claude-token-secret-that-is-long-enough',
    };
  }
}
