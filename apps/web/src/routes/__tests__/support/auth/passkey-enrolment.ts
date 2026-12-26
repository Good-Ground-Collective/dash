import { generateKeyPairSync } from 'node:crypto';
import type { Page } from '@playwright/test';

/** Gives a signed-in person a passkey on a virtual authenticator, so the sign-in page can sign them back in. */
export class PasskeyEnrolment {
  /** Enrols the passkey with the browser and the stub, then forgets the session. Autofill is turned off, so only the sign-in button asks for the passkey. */
  static async thenSignOut(props: {
    page: Page;
    missionControl: string;
  }): Promise<void> {
    const { page, missionControl } = props;
    const credentialId = Buffer.from('linked-workspace-passkey');
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send(
      'WebAuthn.addVirtualAuthenticator',
      {
        options: {
          protocol: 'ctap2',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      },
    );

    await cdp.send('WebAuthn.addCredential', {
      authenticatorId,
      credential: {
        credentialId: credentialId.toString('base64'),
        isResidentCredential: true,
        rpId: 'localhost',
        userHandle: Buffer.from('ada').toString('base64'),
        privateKey: privateKey
          .export({ type: 'pkcs8', format: 'der' })
          .toString('base64'),
        signCount: 0,
      },
    });
    await page.request.post(
      `${missionControl}/api/auth/passkey/verify-registration`,
      { data: { response: { id: credentialId.toString('base64url') } } },
    );
    await page.context().clearCookies();
    await page.addInitScript(() => {
      window.PublicKeyCredential.isConditionalMediationAvailable = async () =>
        false;
    });
  }
}
