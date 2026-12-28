import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryAgentGithubApps } from '#src/agent-profiles/__tests__/support/in-memory-agent-github-apps.ts';
import {
  heldAgentApp,
  SealedAgentApps,
} from '#src/agent-profiles/__tests__/support/sealed-agent-apps.ts';
import type { SealedAgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';

describe('SealedAgentAppKeyVault', () => {
  let keys: InMemoryAgentGithubApps;
  let vault: SealedAgentAppKeyVault;
  beforeEach(async () => {
    keys = new InMemoryAgentGithubApps();
    vault = SealedAgentApps.vault(keys);
    await vault.hold(heldAgentApp);
  });

  it('stores the key sealed and opens it again', async () => {
    const stored = await keys.find(heldAgentApp);

    expect(stored?.sealedPrivateKey).not.toContain('first-private-key');
    await expect(vault.open(heldAgentApp)).resolves.toBe('first-private-key');
  });

  it('describes the App without its key', async () => {
    const described = await vault.describe(heldAgentApp);

    expect(described).toMatchObject({ appId: '1234', broken: null });
    expect(JSON.stringify(described)).not.toContain('first-private-key');
  });

  it('opens nothing once the secret has changed', async () => {
    const rotated = SealedAgentApps.rotatedVault(keys);

    await expect(rotated.open(heldAgentApp)).resolves.toBeNull();
  });

  it('does not open a key moved to another profile', async () => {
    const stored = await keys.find(heldAgentApp);
    if (stored === null) {
      expect.unreachable('the key was just held');
    }
    await keys.save({ ...stored, agentProfileId: 'profile-2' });

    await expect(
      vault.open({ ...heldAgentApp, agentProfileId: 'profile-2' }),
    ).resolves.toBeNull();
  });

  it('discards the App once', async () => {
    await expect(vault.discard(heldAgentApp)).resolves.toBe(true);
    await expect(vault.discard(heldAgentApp)).resolves.toBe(false);
    await expect(vault.open(heldAgentApp)).resolves.toBeNull();
  });
});
