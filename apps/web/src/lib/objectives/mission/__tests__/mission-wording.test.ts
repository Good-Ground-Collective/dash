import {
  missionActions,
  missionReasonCodes,
} from '@good-ground-collective/agentic-communication-standards';
import { describe, expect, it } from 'vitest';
import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';

const codes: readonly string[] = missionReasonCodes;

const labelled = missionActions.filter((action) => action !== 'none');

describe('MissionWording.reason', () => {
  it.each(codes)('says %s in words rather than as its code', (code) => {
    expect(MissionWording.reason(code)).not.toBe(code);
  });

  it('gives every code its own words', () => {
    const words = new Set(codes.map((code) => MissionWording.reason(code)));

    expect(words.size).toBe(codes.length);
  });

  it('shows a code it does not know as itself', () => {
    expect(MissionWording.reason('stale-branch')).toBe('stale-branch');
  });
});

describe('MissionWording.actionLabel', () => {
  it.each(labelled)('says %s as a verb rather than as itself', (action) => {
    expect(MissionWording.actionLabel(action)).not.toBe(action);
  });

  it('shows an action it does not know as itself', () => {
    expect(MissionWording.actionLabel('abandon')).toBe('abandon');
  });
});

describe('MissionWording.reference', () => {
  it.each([
    ['412', null, '#412'],
    [412, null, '#412'],
    ['DL-11', 'orchard/sync', 'DL-11'],
    ['orchard/sync#842', 'orchard/sync', '#842'],
    ['Orchard/Sync#842', 'orchard/sync', '#842'],
    ['acme/api#9', 'orchard/sync', 'api#9'],
    ['acme/api#9', null, 'api#9'],
    ['orchard/sync-tools#9', 'orchard/sync', 'sync-tools#9'],
  ])('shows %j in %j as %j', (id, repository, expected) => {
    expect(MissionWording.reference(id, repository)).toBe(expected);
  });
});

describe('MissionWording.stopLabel', () => {
  it('says a stop was asked for or delivered, never that the mission stopped', () => {
    expect(MissionWording.stopLabel('none')).toBe('Stop mission');
    expect(MissionWording.stopLabel('requested')).toBe('Stop requested');
    expect(MissionWording.stopLabel('delivered')).toBe('Stop delivered');
    expect(MissionWording.stopLabel('expired')).toBe('Stop expired');
  });
});

describe('MissionWording.waitingReason', () => {
  it('says what to do for an unapproved review', () => {
    expect(
      MissionWording.waitingReason({
        code: 'verdict-not-approved',
        detail: 'A person has to pick.',
      }),
    ).toBe('Approve the merge');
  });

  it('adds when a reviewer usage limit resets', () => {
    expect(
      MissionWording.waitingReason({
        code: 'reviewer-usage-limit',
        detail: 'resets 07:00 UTC',
      }),
    ).toBe('Review bot usage limit, resets 07:00 UTC');
  });

  it('leaves a usage limit without detail as the plain words', () => {
    expect(
      MissionWording.waitingReason({
        code: 'reviewer-usage-limit',
        detail: ' ',
      }),
    ).toBe('Review bot usage limit');
  });

  it('shows a code flight-rules has not documented as itself', () => {
    expect(
      MissionWording.waitingReason({ code: 'brand-new', detail: '' }),
    ).toBe('brand-new');
  });
});
