import { vi } from 'vitest';
import { z } from 'zod';

import { FakeConnectFlow } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import {
  InMemoryConnectionRepository,
  InMemoryLinkedAccountRepository,
} from '#src/connections/__tests__/support/in-memory-connections.ts';
import { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

export const adaId = '00000000-0000-4000-8000-00000000000a';
export const redirectUrl = 'http://localhost:3000/integrations/github/callback';

const ownedConnectionsSubjectPropsSchema = z.object({ now: z.string() });

/** One provider’s owned connections over an in-memory flow and store, at a time the test sets. */
export class OwnedConnectionsSubject {
  readonly flow = new FakeConnectFlow();
  readonly linkedAccounts = new InMemoryLinkedAccountRepository();
  readonly owned: OwnedConnections;

  constructor(props: z.input<typeof ownedConnectionsSubjectPropsSchema>) {
    const parsed = ownedConnectionsSubjectPropsSchema.parse(props);
    OwnedConnectionsSubject.setClock(parsed.now);
    this.owned = this.build();
  }

  build(props: { secret?: string } = {}): OwnedConnections {
    return new OwnedConnections({
      provider: 'github',
      flow: this.flow,
      connections: new InMemoryConnectionRepository(),
      linkedAccounts: this.linkedAccounts,
      cipher: new AesGcmTokenCipher({
        secret: props.secret ?? 'test-secret-that-is-at-least-32-characters',
      }),
    });
  }

  /** Ada linked at noon, her access token good until eight. */
  static async linked(
    changes: Partial<FakeConnectFlow['grant']> = {},
  ): Promise<OwnedConnectionsSubject> {
    const subject = new OwnedConnectionsSubject({
      now: '2026-11-26T12:00:00Z',
    });
    subject.flow.grant = { ...subject.flow.grant, ...changes };
    await subject.owned.link({ userId: adaId, code: 'good', redirectUrl });
    return subject;
  }

  /** Ten minutes of the stored access token are left. */
  static async endingSoon(): Promise<OwnedConnectionsSubject> {
    const subject = await OwnedConnectionsSubject.linked();
    OwnedConnectionsSubject.setClock('2026-11-26T19:50:00Z');
    return subject;
  }

  static setClock(now: string): void {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
  }
}
