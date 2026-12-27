import { describe, expect, it } from 'vitest';

import { InMemoryJiraSiteWebhookRepository } from '#src/connections/__tests__/support/jira-webhooks/jira-webhook-support.ts';
import { SealedJiraWebhookVault } from '#src/connections/services/jira-webhook-vault/jira-webhook-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const secret = 'jira-secret-that-is-at-least-32-characters-long';
const site = 'example-synthetic.atlassian.net';

class Held {
  static vault(
    webhooks = new InMemoryJiraSiteWebhookRepository(),
    cipherSecret = secret,
  ) {
    return new SealedJiraWebhookVault({
      webhooks,
      cipher: new AesGcmTokenCipher({ secret: cipherSecret }),
    });
  }

  static async hold(vault: SealedJiraWebhookVault, webhookSecret = 'first') {
    const held = await vault.hold({
      workspaceId: foundingWorkspaceId,
      site,
      secret: webhookSecret,
    });
    if (held === null) {
      throw new TypeError('Expected the webhook to be held, got null');
    }
    return held.hookId;
  }
}

describe('SealedJiraWebhookVault', () => {
  it('stores the secret sealed and opens it', async () => {
    const webhooks = new InMemoryJiraSiteWebhookRepository();
    const vault = Held.vault(webhooks);

    const hookId = await Held.hold(vault);

    expect(webhooks.rows.get(hookId)?.sealedSecret).not.toContain('first');
    expect(await vault.open({ hookId })).toEqual({
      hookId,
      site,
      secret: 'first',
    });
  });

  it('keeps the hook id when the secret of a site is replaced', async () => {
    const vault = Held.vault();
    const first = await Held.hold(vault);

    const second = await Held.hold(vault, 'second');

    expect(second).toBe(first);
    expect(await vault.open({ hookId: first })).toMatchObject({
      secret: 'second',
    });
  });

  it('reads a secret sealed under another Jira token secret as null', async () => {
    const webhooks = new InMemoryJiraSiteWebhookRepository();
    const hookId = await Held.hold(Held.vault(webhooks));

    const rotated = Held.vault(webhooks, `${secret}-rotated`);

    expect(await rotated.open({ hookId })).toMatchObject({ secret: null });
  });

  it('reads a sealed secret moved to another hook as null', async () => {
    const webhooks = new InMemoryJiraSiteWebhookRepository();
    const vault = Held.vault(webhooks);
    const hookId = await Held.hold(vault);
    const moved = '00000000-0000-4000-8000-0000000000f1';
    webhooks.rows.set(moved, {
      ...webhooks.rows.get(hookId)!,
      hookId: moved,
    });

    expect(await vault.open({ hookId: moved })).toMatchObject({
      secret: null,
    });
  });

  it('opens nothing for an unknown hook', async () => {
    expect(
      await Held.vault().open({
        hookId: '00000000-0000-4000-8000-0000000000f2',
      }),
    ).toBeNull();
  });
});
