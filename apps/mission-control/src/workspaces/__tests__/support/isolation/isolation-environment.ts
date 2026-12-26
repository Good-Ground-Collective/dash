import { generateKeyPairSync } from 'node:crypto';

import { inventoryEnvironment } from '#src/platform/exposures/http/__tests__/support/inventory-environment.ts';

/** The fake object storage the artifact settings point at; `FakedOutsideServices` answers it. */
export const objectStorageHost = 'objects.invalid';

/** An environment with every optional setting filled, so every route Mission Control can serve is served. Nothing in it reaches a real service. */
export class IsolationEnvironment {
  static on(props: { databaseUrl: string }): NodeJS.ProcessEnv {
    const curve = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const vapid = curve.privateKey.export({ format: 'jwk' });

    return {
      ...inventoryEnvironment,
      DATABASE_URL: props.databaseUrl,
      PROJECTS_TOKEN_SECRET: 'projects-token-secret-of-the-isolation-suite',
      JIRA_TOKEN_SECRET: 'jira-token-secret-of-the-isolation-suite',
      GITHUB_GUEST_TOKEN_SECRET: 'guest-token-secret-of-the-isolation-suite',
      AGENT_APP_KEY_SECRET: 'agent-app-key-secret-of-the-isolation-suite',
      CLAUDE_TOKEN_SECRET: 'claude-token-secret-of-the-isolation-suite',
      ARTIFACT_S3_ENDPOINT: `http://${objectStorageHost}`,
      ARTIFACT_S3_REGION: 'test',
      ARTIFACT_S3_BUCKET: 'artifacts',
      ARTIFACT_S3_ACCESS_KEY_ID: 'isolation',
      ARTIFACT_S3_SECRET_ACCESS_KEY: 'isolation',
      ARTIFACT_ORIGIN: 'http://artifacts.invalid',
      OPENAI_API_KEY: 'isolation-openai-key',
      WEB_PUSH_VAPID_PUBLIC_KEY: Buffer.concat([
        Buffer.from([4]),
        Buffer.from(vapid.x ?? '', 'base64url'),
        Buffer.from(vapid.y ?? '', 'base64url'),
      ]).toString('base64url'),
      WEB_PUSH_VAPID_PRIVATE_KEY: vapid.d ?? '',
      WEB_PUSH_SUBJECT: 'mailto:isolation@example.invalid',
      APNS_KEY_ID: 'ABCDE12345',
      APNS_TEAM_ID: 'ABCDE12345',
      APNS_BUNDLE_ID: 'invalid.example.dash',
      APNS_PRIVATE_KEY: curve.privateKey
        .export({ type: 'pkcs8', format: 'pem' })
        .toString(),
    };
  }
}
