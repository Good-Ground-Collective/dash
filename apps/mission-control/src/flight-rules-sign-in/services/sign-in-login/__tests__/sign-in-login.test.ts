import { beforeEach, describe, expect, it } from 'vitest';

import { Refusal } from '#src/flight-rules-sign-in/__tests__/support/refusal/refusal.ts';
import { SignInValues } from '#src/flight-rules-sign-in/__tests__/support/sign-in-values/sign-in-values.ts';
import { Tampering } from '#src/flight-rules-sign-in/__tests__/support/tampering/tampering.ts';

let values: SignInValues;

beforeEach(() => {
  values = new SignInValues();
});

describe('SealedSignInLogin', () => {
  it('opens with what it was issued with and the time of issue', () => {
    expect(
      values.logins.open({ login: values.login(), verifier: values.verifier }),
    ).toStrictEqual({ ...values.grant(), issuedAt: values.startedAt / 1000 });
  });

  it('stamps a login renewed from an opened one with the new time', () => {
    const opened = values.logins.open({
      login: values.login(),
      verifier: values.verifier,
    });
    values.advance(3_600_000);
    const login = values.logins.issue(opened);

    expect(
      values.logins.open({ login, verifier: values.verifier }),
    ).toStrictEqual({
      ...values.grant(),
      issuedAt: values.startedAt / 1000 + 3600,
    });
  });

  it('is still accepted ten years later', () => {
    const login = values.login();
    values.advance(10 * 365 * 86_400_000);

    expect(
      values.logins.open({ login, verifier: values.verifier }).loginId,
    ).toBe(values.grant().loginId);
  });

  it('holds neither the refresh token nor the app id in readable form', () => {
    const decoded = values
      .login()
      .split('.')
      .map((part) => Buffer.from(part, 'base64url').toString('utf8'))
      .join('\n');

    expect(decoded).not.toContain(values.grant().refreshToken);
    expect(decoded).not.toContain(values.grant().appId);
  });
});

describe('SealedSignInLogin given a changed login', () => {
  it('refuses a change of one character at any position', () => {
    const changed = Tampering.oneCharacterChanges(values.login());

    expect(
      Tampering.accepted(changed, (login) =>
        values.logins.open({ login, verifier: values.verifier }),
      ),
    ).toStrictEqual([]);
  });

  it('refuses a change that only touches the unused bits of a part', () => {
    const changed = Tampering.unusedBitChanges(values.login());

    expect(changed).not.toHaveLength(0);
    expect(
      Tampering.accepted(changed, (login) =>
        values.logins.open({ login, verifier: values.verifier }),
      ),
    ).toStrictEqual([]);
  });
});

describe('SealedSignInLogin refusals', () => {
  it.each([
    {
      name: 'a login sealed with another secret',
      open: () => {
        const other = new SignInValues({ secret: values.otherSecret });
        values.logins.open({ login: other.login(), verifier: values.verifier });
      },
    },
    {
      name: 'a state given as a login',
      open: () =>
        values.logins.open({
          login: values.state(),
          verifier: values.verifier,
        }),
    },
    {
      name: 'a ticket given as a login',
      open: () =>
        values.logins.open({
          login: values.ticket(),
          verifier: values.verifier,
        }),
    },
    {
      name: 'another verifier',
      open: () =>
        values.logins.open({
          login: values.login(),
          verifier: 'w'.repeat(43),
        }),
    },
    {
      name: 'an empty verifier',
      open: () => values.logins.open({ login: values.login(), verifier: '' }),
    },
  ])('refuses $name without saying why', ({ open }) => {
    expect(Refusal.of(open)).toStrictEqual(Refusal.unexplained());
  });
});
