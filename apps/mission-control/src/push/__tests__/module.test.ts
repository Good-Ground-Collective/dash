import { DBOS } from '@dbos-inc/dbos-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PushHarness } from '#src/push/__tests__/support/push-harness.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Which senders switch push delivery on', () => {
  it.each([
    {
      name: 'neither',
      props: { configured: false, apns: false },
      workflows: 0,
    },
    {
      name: 'Web Push only',
      props: { configured: true, apns: false },
      workflows: 1,
    },
    {
      name: 'APNs only',
      props: { configured: false, apns: true },
      workflows: 1,
    },
    { name: 'both', props: { configured: true, apns: true }, workflows: 1 },
  ])(
    'registers $workflows delivery workflows with $name',
    ({ props, workflows }) => {
      const register = vi
        .spyOn(DBOS, 'registerWorkflow')
        .mockImplementation((workflow) => workflow);
      const harness = new PushHarness(props);
      const registeredBefore = register.mock.calls.length;

      harness.module.registerWorkflows();

      expect(register.mock.calls.length - registeredBefore).toBe(workflows);
    },
  );
});
