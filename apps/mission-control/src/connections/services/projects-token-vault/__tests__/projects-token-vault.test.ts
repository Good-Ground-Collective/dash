import { describe, expect, it } from 'vitest';

import {
  fakeToken,
  InMemoryProjectsTokenRepository,
} from '#src/connections/__tests__/support/projects-token-support.ts';
import { SealedProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const secret = 'projects-secret-that-is-at-least-32-characters';
const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';

const held = {
  workspaceId: foundingWorkspaceId,
  connectionId: first,
};

class Held {
  static vault(props: {
    tokens?: InMemoryProjectsTokenRepository;
    secret?: string;
  }) {
    return new SealedProjectsTokenVault({
      tokens: props.tokens ?? new InMemoryProjectsTokenRepository(),
      cipher: new AesGcmTokenCipher({ secret: props.secret ?? secret }),
    });
  }
}

describe('SealedProjectsTokenVault', () => {
  it('opens the token it holds and says only its last four characters and scopes without opening it', async () => {
    const vault = Held.vault({});

    await vault.hold({ ...held, token: fakeToken, scopes: ['read:project'] });

    expect(await vault.open({ connectionId: first })).toBe(fakeToken);
    expect(await vault.describe(held)).toEqual({
      lastFour: '6789',
      scopes: ['read:project'],
    });
  });

  it('keeps no readable copy of the token at rest', async () => {
    const tokens = new InMemoryProjectsTokenRepository();

    await Held.vault({ tokens }).hold({
      ...held,
      token: fakeToken,
      scopes: [],
    });

    expect(JSON.stringify([...tokens.rows.values()])).not.toContain(fakeToken);
  });

  it('holds nothing for a connection that has no token', async () => {
    const vault = Held.vault({});

    expect(await vault.open({ connectionId: first })).toBeNull();
    expect(await vault.describe(held)).toBeNull();
    expect(await vault.discard(held)).toBe(false);
  });

  it('discards the token', async () => {
    const vault = Held.vault({});
    await vault.hold({ ...held, token: fakeToken, scopes: [] });

    expect(await vault.discard(held)).toBe(true);
    expect(await vault.open({ connectionId: first })).toBeNull();
  });
});

describe('SealedProjectsTokenVault tampering', () => {
  it('refuses a sealed value moved to another connection', async () => {
    const tokens = new InMemoryProjectsTokenRepository();
    const vault = Held.vault({ tokens });
    await vault.hold({ ...held, token: fakeToken, scopes: [] });
    const stored = tokens.rows.get(first);
    if (stored === undefined) {
      throw new Error('Expected the token to be stored');
    }
    tokens.rows.set(second, { ...stored, connectionId: second });

    expect(await vault.open({ connectionId: second })).toBeNull();
  });

  it('refuses a tampered value', async () => {
    const tokens = new InMemoryProjectsTokenRepository();
    const vault = Held.vault({ tokens });
    await vault.hold({ ...held, token: fakeToken, scopes: [] });
    const stored = tokens.rows.get(first);
    if (stored === undefined) {
      throw new Error('Expected the token to be stored');
    }
    const [version, iv, body = '', tag] = stored.sealedToken.split('.');
    const flipped = `${body.startsWith('A') ? 'B' : 'A'}${body.slice(1)}`;
    tokens.rows.set(first, {
      ...stored,
      sealedToken: [version, iv, flipped, tag].join('.'),
    });

    expect(await vault.open({ connectionId: first })).toBeNull();
  });

  it('cannot open tokens sealed under another secret, as after the secret is replaced', async () => {
    const tokens = new InMemoryProjectsTokenRepository();
    await Held.vault({ tokens }).hold({
      ...held,
      token: fakeToken,
      scopes: [],
    });

    const replaced = Held.vault({
      tokens,
      secret: 'another-secret-that-is-at-least-32-characters',
    });

    expect(await replaced.open({ connectionId: first })).toBeNull();
  });
});
