import { describe, expect, it } from 'vitest';
import { HttpJiraAgentAccess } from '#lib/api/jira-agent-access/jira-agent-access.ts';
import { JiraAgentAccessFlow } from '#lib/connections/agent-access/jira-agent-access-flow.ts';
import { JiraAgentAccessListingSvelte } from '#lib/connections/agent-access/jira-agent-access-listing.svelte.ts';
import { DeferredAnswers } from './support/deferred-answers.ts';

const older = { sites: [], installUrl: 'https://older.example.test' };
const changed = { sites: [], installUrl: 'https://changed.example.test' };
const newer = { sites: [], installUrl: 'https://newer.example.test' };

/** A listing over a Mission Control that answers when the test says so. */
class ListingScene {
  readonly answers = new DeferredAnswers();
  readonly listing = new JiraAgentAccessListingSvelte({
    flow: new JiraAgentAccessFlow({
      access: new HttpJiraAgentAccess({
        baseUrl: 'https://api.example.test',
        fetch: async () => this.answers.next(),
      }),
    }),
  });
}

describe('JiraAgentAccessListingSvelte', () => {
  it('reads again after a change made during a read, and drops that read’s answer', async () => {
    const { listing, answers } = new ListingScene();
    const first = listing.read();

    const change = listing.showChanged(changed);
    expect(answers.asked).toBe(2);
    answers.answer(0, Response.json(older));
    await first;
    expect(listing.shown).toEqual({ kind: 'listed', list: changed });

    answers.answer(1, Response.json(newer));
    await change;
    expect(listing.shown).toEqual({ kind: 'listed', list: newer });
  });

  it('reads nothing after a change made with no read under way', async () => {
    const { listing, answers } = new ListingScene();

    await listing.showChanged(changed);

    expect(answers.asked).toBe(0);
  });

  it('drops an older answer that arrives after a newer one', async () => {
    const { listing, answers } = new ListingScene();
    const first = listing.read();
    const second = listing.read();

    answers.answer(1, Response.json(newer));
    await second;
    answers.answer(0, Response.json(older));
    await first;

    expect(listing.shown).toEqual({ kind: 'listed', list: newer });
  });

  it('shows answers that arrive in the order asked', async () => {
    const { listing, answers } = new ListingScene();
    const first = listing.read();
    const second = listing.read();

    answers.answer(0, Response.json(older));
    await first;
    expect(listing.shown).toEqual({ kind: 'listed', list: older });

    answers.answer(1, Response.json(newer));
    await second;
    expect(listing.shown).toEqual({ kind: 'listed', list: newer });
  });

  it('leaves a shown list as it is when a read fails', async () => {
    const { listing, answers } = new ListingScene();
    await listing.showChanged(changed);
    const read = listing.read();

    answers.answer(0, Response.json({ code: 'X' }, { status: 500 }));
    await read;

    expect(listing.shown).toEqual({ kind: 'listed', list: changed });
  });

  it('says a failed first read', async () => {
    const { listing, answers } = new ListingScene();
    const read = listing.read();

    answers.answer(0, Response.json({ code: 'X' }, { status: 500 }));
    await read;

    expect(listing.shown).toMatchObject({ kind: 'problem' });
  });
});
