import { beforeEach, describe, expect, it } from 'vitest';

import { Refusal } from '#src/flight-rules-sign-in/__tests__/support/refusal/refusal.ts';
import { SignInValues } from '#src/flight-rules-sign-in/__tests__/support/sign-in-values/sign-in-values.ts';
import { Tampering } from '#src/flight-rules-sign-in/__tests__/support/tampering/tampering.ts';

let values: SignInValues;

beforeEach(() => {
  values = new SignInValues();
});

describe('SealedSignInTicket', () => {
  it('opens with the code, challenge and nonce it was issued with', () => {
    expect(
      values.tickets.open({
        ticket: values.ticket(),
        verifier: values.verifier,
      }),
    ).toStrictEqual({
      code: values.code,
      challenge: values.request().challenge,
      nonce: values.nonce,
    });
  });

  it('carries the nonce of a state as read back', () => {
    const issued = values.states.issue(values.request());
    const ticket = values.tickets.issue({
      code: values.code,
      state: values.states.read(issued.state),
    });

    expect(
      values.tickets.open({ ticket, verifier: values.verifier }).nonce,
    ).toBe(issued.nonce);
  });

  it('holds neither the code nor the challenge in readable form', () => {
    const decoded = values
      .ticket()
      .split('.')
      .map((part) => Buffer.from(part, 'base64url').toString('utf8'))
      .join('\n');

    expect(decoded).not.toContain(values.code);
    expect(decoded).not.toContain(values.request().challenge);
  });

  it('is still accepted a second before two minutes have passed', () => {
    const ticket = values.ticket();
    values.advance(119_000);

    expect(
      values.tickets.open({ ticket, verifier: values.verifier }).code,
    ).toBe(values.code);
  });
});

describe('SealedSignInTicket given a changed ticket', () => {
  it('refuses a change of one character at any position', () => {
    const changed = Tampering.oneCharacterChanges(values.ticket());

    expect(
      Tampering.accepted(changed, (ticket) =>
        values.tickets.open({ ticket, verifier: values.verifier }),
      ),
    ).toStrictEqual([]);
  });

  it('refuses a change that only touches the unused bits of a part', () => {
    const changed = Tampering.unusedBitChanges(values.ticket());

    expect(changed).not.toHaveLength(0);
    expect(
      Tampering.accepted(changed, (ticket) =>
        values.tickets.open({ ticket, verifier: values.verifier }),
      ),
    ).toStrictEqual([]);
  });
});

describe('SealedSignInTicket given another value', () => {
  it.each([
    {
      name: 'a state given as a ticket',
      open: () =>
        values.tickets.open({
          ticket: values.state(),
          verifier: values.verifier,
        }),
    },
    {
      name: 'a login given as a ticket',
      open: () =>
        values.tickets.open({
          ticket: values.login(),
          verifier: values.verifier,
        }),
    },
  ])('refuses $name without saying why', ({ open }) => {
    expect(Refusal.of(open)).toStrictEqual(Refusal.unexplained());
  });
});

describe('SealedSignInTicket refusals', () => {
  it.each([
    {
      name: 'an expired ticket',
      open: () => {
        const ticket = values.ticket();
        values.advance(120_000);
        values.tickets.open({ ticket, verifier: values.verifier });
      },
    },
    {
      name: 'a ticket sealed with another secret',
      open: () => {
        const other = new SignInValues({ secret: values.otherSecret });
        values.tickets.open({
          ticket: other.ticket(),
          verifier: values.verifier,
        });
      },
    },
    {
      name: 'another verifier',
      open: () =>
        values.tickets.open({
          ticket: values.ticket(),
          verifier: 'w'.repeat(43),
        }),
    },
    {
      name: 'the challenge given as the verifier',
      open: () =>
        values.tickets.open({
          ticket: values.ticket(),
          verifier: values.request().challenge,
        }),
    },
    {
      name: 'text that is no ticket',
      open: () =>
        values.tickets.open({ ticket: 'junk', verifier: values.verifier }),
    },
  ])('refuses $name without saying why', ({ open }) => {
    expect(Refusal.of(open)).toStrictEqual(Refusal.unexplained());
  });
});

describe('SealedSignInTicket given a malformed verifier', () => {
  it.each([
    { name: 'shorter than 43 characters', malformed: 'v'.repeat(42) },
    { name: 'longer than 128 characters', malformed: 'v'.repeat(129) },
    { name: 'with a reserved character', malformed: `${'v'.repeat(43)}+` },
  ])(
    'refuses a verifier $name, though it hashes to the challenge',
    ({ malformed }) => {
      const ticket = values.ticket(values.challengeOf(malformed));

      expect(
        Refusal.of(() => values.tickets.open({ ticket, verifier: malformed })),
      ).toStrictEqual(Refusal.unexplained());
    },
  );
});
