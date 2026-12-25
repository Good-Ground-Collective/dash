import { describe, expect, it } from 'vitest';
import { LinkInviteFlow } from '#lib/auth/invite/invite-flow.ts';
import {
  InviteHarness,
  newPersonStep,
  offered,
  refusals,
  signedInStep,
  Viewer,
} from './support/invite-harness.ts';

describe('LinkInviteFlow opening a link', () => {
  it('starts by checking', () => {
    expect(LinkInviteFlow.start()).toEqual({ step: 'checking' });
  });

  it('offers a new person the invite in the fragment', async () => {
    const { flow, invites } = new InviteHarness();

    const next = await flow.open({
      hash: `#${offered.token}`,
      viewer: Viewer.nobody,
    });

    expect(invites.previewed).toEqual([offered.token]);
    expect(next).toEqual(newPersonStep);
  });

  it('offers a signed-in person the invite', async () => {
    const { flow } = new InviteHarness();

    await expect(
      flow.open({ hash: `#${offered.token}`, viewer: Viewer.ada }),
    ).resolves.toEqual(signedInStep);
  });

  it.each(['', '#', `#${'x'.repeat(201)}`])(
    'knows nothing of the link %j, and asks nothing',
    async (hash) => {
      const { flow, invites } = new InviteHarness();

      await expect(flow.open({ hash, viewer: Viewer.nobody })).resolves.toEqual(
        {
          step: 'unknown',
        },
      );
      expect(invites.previewed).toEqual([]);
    },
  );
});

describe('LinkInviteFlow refusing a link', () => {
  it.each(refusals)('shows %i %s as %s', async (status, code, step) => {
    const { flow, invites } = new InviteHarness();
    invites.previewFails = InviteHarness.refused(status, code);

    await expect(
      flow.open({ hash: '#made-up-token', viewer: Viewer.unreadable }),
    ).resolves.toEqual({ step });
  });

  it.each([new TypeError('offline'), InviteHarness.refused(503, 'DOWN')])(
    'keeps the token to try again after %s',
    async (failure) => {
      const { flow, invites } = new InviteHarness();
      invites.previewFails = failure;
      const unavailable = { step: 'unavailable', token: offered.token };

      await expect(
        flow.open({ hash: `#${offered.token}`, viewer: Viewer.nobody }),
      ).resolves.toEqual(unavailable);

      invites.previewFails = null;
      await expect(
        flow.retry(
          { step: 'unavailable', token: offered.token },
          { viewer: Viewer.nobody },
        ),
      ).resolves.toEqual(newPersonStep);
    },
  );
});

describe('LinkInviteFlow unable to read who is signed in', () => {
  const unread = 'Couldn’t check who is signed in';
  const viewer = Viewer.unreadable;

  it('offers nobody the invite on opening, and does once it can', async () => {
    const { flow } = new InviteHarness();
    const unavailable = { step: 'unavailable', token: offered.token } as const;

    await expect(
      flow.open({ hash: `#${offered.token}`, viewer }),
    ).resolves.toEqual(unavailable);
    await expect(flow.retry(unavailable, { viewer })).resolves.toEqual(
      unavailable,
    );
    await expect(
      flow.retry(unavailable, { viewer: Viewer.ada }),
    ).resolves.toEqual(signedInStep);
  });

  it('says so instead of registering, and after signing in', async () => {
    const { flow, auth } = new InviteHarness();
    const details = { name: 'Grace', email: 'grace@example.com', viewer };
    const said = { ...newPersonStep, error: unread };

    await expect(flow.register(newPersonStep, details)).resolves.toEqual(said);
    expect(auth.calls).toEqual([]);

    await expect(flow.signIn(newPersonStep, { viewer })).resolves.toEqual(said);
    expect(auth.calls).toEqual([{ at: 'signIn', autofill: false }]);
  });
});

describe('LinkInviteFlow as a new person', () => {
  const details = {
    name: ' Grace ',
    email: ' grace@example.com ',
    viewer: Viewer.nobody,
  };

  it('begins, registers a passkey and leaves for the codes step', async () => {
    const { flow, auth } = new InviteHarness();

    await expect(flow.register(newPersonStep, details)).resolves.toEqual({
      step: 'enrolled',
    });
    expect(auth.calls).toEqual([
      {
        at: 'begin',
        token: offered.token,
        name: 'Grace',
        email: 'grace@example.com',
      },
      { at: 'prepare', enrolment: 'enrolment' },
      { at: 'enrol' },
    ]);
  });

  it.each([
    [
      'NotAllowedError',
      'The passkey prompt was closed or timed out. Try again.',
    ],
    ['ERROR_CEREMONY_ABORTED', 'The passkey prompt was cancelled.'],
    ['PASSKEY_ENROLMENT_REJECTED', 'Couldn’t register the passkey. Try again.'],
  ])(
    'stays on the form after %s, and the next try begins afresh',
    async (code, error) => {
      const { flow, auth } = new InviteHarness();
      auth.failing = { at: 'enrol', with: InviteHarness.passkeyFailure(code) };

      const failed = await flow.register(newPersonStep, details);
      expect(failed).toEqual({ ...newPersonStep, error });

      auth.failing = null;
      await expect(flow.register(newPersonStep, details)).resolves.toEqual({
        step: 'enrolled',
      });
      expect(auth.calls.filter((call) => call.at === 'begin')).toHaveLength(2);
    },
  );
});

describe('LinkInviteFlow registering after the form was shown', () => {
  const details = {
    name: 'Grace',
    email: 'grace@example.com',
    viewer: Viewer.nobody,
  };

  it('registers an email typed in another case than the account’s', async () => {
    const { flow } = new InviteHarness();

    await expect(
      flow.register(newPersonStep, {
        ...details,
        email: ' Grace@Example.com ',
      }),
    ).resolves.toEqual({ step: 'enrolled' });
  });

  it.each(['grace@example.com', ' ADA@example.com '])(
    'offers someone who has since signed in the invite, registering nothing for %j',
    async (email) => {
      const { flow, auth } = new InviteHarness();

      await expect(
        flow.register(newPersonStep, {
          ...details,
          email,
          viewer: Viewer.ada,
        }),
      ).resolves.toEqual(signedInStep);
      expect(auth.calls).toEqual([]);
    },
  );
});

describe('LinkInviteFlow refusing a new person', () => {
  const details = {
    name: 'Grace',
    email: 'grace@example.com',
    viewer: Viewer.nobody,
  };

  it('marks a taken email', async () => {
    const { flow, auth } = new InviteHarness();
    auth.failing = {
      at: 'begin',
      with: InviteHarness.passkeyFailure('INVITE_EMAIL_TAKEN'),
    };

    await expect(flow.register(newPersonStep, details)).resolves.toEqual({
      ...newPersonStep,
      error: 'That email already has an account',
      emailTaken: true,
    });
  });

  it.each(
    refusals.flatMap(([, code, step]) =>
      (['begin', 'prepare', 'enrol'] as const).map(
        (at) => [code, at, step] as const,
      ),
    ),
  )('shows %s from %s as %s', async (code, at, step) => {
    const { flow, auth } = new InviteHarness();
    auth.failing = { at, with: InviteHarness.passkeyFailure(code) };

    await expect(flow.register(newPersonStep, details)).resolves.toEqual({
      step,
    });
  });
});

describe('LinkInviteFlow signing in on the page', () => {
  it('signs in without autofill and offers the same invite', async () => {
    const { flow, auth } = new InviteHarness();

    await expect(
      flow.signIn(newPersonStep, { viewer: Viewer.ada }),
    ).resolves.toEqual(signedInStep);
    expect(auth.calls).toEqual([{ at: 'signIn', autofill: false }]);
  });

  it('stays quiet when the prompt is dismissed', async () => {
    const { flow, auth } = new InviteHarness();
    auth.failing = {
      at: 'signIn',
      with: InviteHarness.passkeyFailure('ERROR_CEREMONY_ABORTED'),
    };

    await expect(
      flow.signIn(newPersonStep, { viewer: Viewer.ada }),
    ).resolves.toEqual(newPersonStep);
  });

  it('says why a sign-in failed', async () => {
    const { flow, auth } = new InviteHarness();
    auth.failing = {
      at: 'signIn',
      with: InviteHarness.passkeyFailure('NotAllowedError'),
    };

    await expect(
      flow.signIn(newPersonStep, { viewer: Viewer.ada }),
    ).resolves.toEqual({
      ...newPersonStep,
      error: 'The passkey prompt was closed or timed out. Try again.',
    });
  });

  it('doesn’t offer Join when nobody turns out to be signed in', async () => {
    const { flow } = new InviteHarness();

    await expect(
      flow.signIn(newPersonStep, { viewer: async () => null }),
    ).resolves.toEqual({ ...newPersonStep, error: 'Couldn’t sign in' });
  });

  it('signs out to the new-person step, keeping the token', async () => {
    const { flow } = new InviteHarness();

    await expect(flow.signOut(signedInStep)).resolves.toEqual(newPersonStep);
  });

  it('stays signed in when signing out fails', async () => {
    const { flow, auth } = new InviteHarness();
    auth.failing = { at: 'signOut', with: new TypeError('offline') };

    await expect(flow.signOut(signedInStep)).resolves.toEqual({
      ...signedInStep,
      error: 'Couldn’t sign out',
    });
  });
});

describe('LinkInviteFlow joining', () => {
  it('leaves for the workspace once joined and switched, as an existing member does too', async () => {
    const { flow, invites, workspaces } = new InviteHarness();

    await expect(flow.join(signedInStep)).resolves.toEqual({ step: 'entered' });
    expect(invites.joined).toEqual([offered.token]);
    expect(workspaces.switches).toEqual([]);
  });

  it('switches itself when joining didn’t', async () => {
    const { flow, invites, workspaces } = new InviteHarness();
    invites.switched = false;

    await expect(flow.join(signedInStep)).resolves.toEqual({ step: 'entered' });
    expect(workspaces.switches).toEqual(['w2']);
  });

  it('retries only the switch after it fails', async () => {
    const { flow, invites, workspaces } = new InviteHarness();
    invites.switched = false;
    workspaces.fails = true;
    const joined = {
      step: 'joined',
      workspaceId: 'w2',
      workspaceName: offered.workspaceName,
      error: 'Couldn’t open the workspace',
    } as const;

    await expect(flow.join(signedInStep)).resolves.toEqual(joined);

    workspaces.fails = false;
    await expect(flow.enter(joined)).resolves.toEqual({ step: 'entered' });
    expect(invites.joined).toHaveLength(1);
    expect(workspaces.switches).toEqual(['w2', 'w2']);
  });

  it.each(refusals)('shows %i %s as %s', async (status, code, step) => {
    const { flow, invites } = new InviteHarness();
    invites.joinFails = InviteHarness.refused(status, code);

    await expect(flow.join(signedInStep)).resolves.toEqual({ step });
  });

  it('goes to the new-person step when the session has ended', async () => {
    const { flow, invites } = new InviteHarness();
    invites.joinFails = InviteHarness.refused(401, 'UNAUTHORIZED');

    await expect(flow.join(signedInStep)).resolves.toEqual(newPersonStep);
  });

  it('stays on Join with an error otherwise', async () => {
    const { flow, invites } = new InviteHarness();
    invites.joinFails = new TypeError('offline');

    await expect(flow.join(signedInStep)).resolves.toEqual({
      ...signedInStep,
      error: 'Couldn’t join',
    });
  });
});
