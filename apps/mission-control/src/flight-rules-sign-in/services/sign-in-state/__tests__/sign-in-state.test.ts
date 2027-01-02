import { beforeEach, describe, expect, it } from 'vitest';

import { Refusal } from '#src/flight-rules-sign-in/__tests__/support/refusal/refusal.ts';
import { SignInValues } from '#src/flight-rules-sign-in/__tests__/support/sign-in-values/sign-in-values.ts';
import { Tampering } from '#src/flight-rules-sign-in/__tests__/support/tampering/tampering.ts';

let values: SignInValues;

beforeEach(() => {
  values = new SignInValues();
});

describe('SignedSignInState', () => {
  it('reads back what it was issued with and the nonce it returned', () => {
    const { state, nonce } = values.states.issue(values.request());

    expect(values.states.read(state)).toStrictEqual({
      ...values.request(),
      nonce,
    });
  });

  it('gives each state its own nonce', () => {
    expect(values.states.issue(values.request()).nonce).not.toBe(
      values.states.issue(values.request()).nonce,
    );
  });

  it.each([
    { name: 'the lowest port and shortest state', port: 1024, length: 22 },
    { name: 'the highest port and longest state', port: 65_535, length: 128 },
  ])('reads a state with $name', ({ port, length }) => {
    const edge = {
      ...values.request(),
      port,
      callerState: 's'.repeat(length),
    };

    expect(values.states.read(values.states.issue(edge).state)).toMatchObject(
      edge,
    );
  });

  it('is still accepted a second before ten minutes have passed', () => {
    const state = values.state();
    values.advance(599_000);

    expect(values.states.read(state).port).toBe(values.request().port);
  });
});

describe('SignedSignInState given a changed state', () => {
  it('refuses a change of one character at any position', () => {
    const changed = Tampering.oneCharacterChanges(values.state());

    expect(
      Tampering.accepted(changed, (state) => values.states.read(state)),
    ).toStrictEqual([]);
  });

  it('refuses a change that only touches the unused bits of a part', () => {
    const changed = Tampering.unusedBitChanges(values.state());

    expect(changed).not.toHaveLength(0);
    expect(
      Tampering.accepted(changed, (state) => values.states.read(state)),
    ).toStrictEqual([]);
  });
});

describe('SignedSignInState refusals', () => {
  it.each([
    {
      name: 'an expired state',
      read: () => {
        const state = values.state();
        values.advance(600_000);
        values.states.read(state);
      },
    },
    {
      name: 'a state signed with another secret',
      read: () => {
        const other = new SignInValues({ secret: values.otherSecret });
        values.states.read(other.state());
      },
    },
    {
      name: 'a ticket given as a state',
      read: () => values.states.read(values.ticket()),
    },
    {
      name: 'a login given as a state',
      read: () => values.states.read(values.login()),
    },
    { name: 'an empty state', read: () => values.states.read('') },
  ])('refuses $name without saying why', ({ read }) => {
    expect(Refusal.of(read)).toStrictEqual(Refusal.unexplained());
  });
});
