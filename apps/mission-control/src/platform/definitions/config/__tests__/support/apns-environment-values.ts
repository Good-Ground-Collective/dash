import { generateKeyPairSync } from 'node:crypto';

const signingKey = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
})
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();

/** An APNs signing key generated for this test run, never a real one, with the identity production uses. */
export class ApnsEnvironmentValues {
  static readonly PRIVATE_KEY = signingKey;
  static readonly KEY_ID = 'GF42JVJCXZ';
  static readonly TEAM_ID = 'H3AZ4H57FZ';
  static readonly BUNDLE_ID = 'studio.doublel.dash';

  /** The four APNs variables a production environment sets, with the key's newlines as Kamal stores them. */
  static environment() {
    return {
      APNS_KEY_ID: ApnsEnvironmentValues.KEY_ID,
      APNS_TEAM_ID: ApnsEnvironmentValues.TEAM_ID,
      APNS_BUNDLE_ID: ApnsEnvironmentValues.BUNDLE_ID,
      APNS_PRIVATE_KEY: signingKey.trim().replaceAll('\n', String.raw`\n`),
    };
  }
}
