import { siteMentionsCapability } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IntegrationsModule } from '#src/integrations/module.ts';
import { BurstingJira } from '#src/mentions/__tests__/support/bursting-jira.ts';
import { MentionSyncRig } from '#src/mentions/__tests__/support/mention-sync-rig.ts';
import { jiraId } from '#src/mentions/__tests__/support/synthetic-mention-targets.ts';
import { now } from '#src/mentions/__tests__/support/synthetic-mentions.ts';

let rig: MentionSyncRig;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
  rig = new MentionSyncRig();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('TrackedMentionSync over a burst of Jira updates', () => {
  it('starts each continued read strictly later than the last, through the real Jira reader', async () => {
    const jira = new BurstingJira();
    vi.stubGlobal('fetch', jira.fetch);
    const [offer] = new IntegrationsModule({ githubApp: null }).registry
      .offering(siteMentionsCapability)
      .filter(({ integration }) => integration.provider === 'jira');
    if (offer === undefined) {
      throw new TypeError('Jira offers no site mention reader');
    }
    const sync = rig.build({ jiraReader: offer.implementation });

    await sync.syncConnection({ connectionId: jiraId });
    await sync.syncConnection({ connectionId: jiraId });
    await sync.syncConnection({ connectionId: jiraId });

    const [, second, third] = jira.windowMinutes();
    expect(third).toBeLessThan(second ?? 0);
  });
});
