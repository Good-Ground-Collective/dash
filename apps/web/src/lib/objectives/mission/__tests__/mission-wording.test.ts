import { describe, expect, it } from 'vitest';
import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';

const codes = [
  'policy-never',
  'not-open',
  'draft',
  'hold-label',
  'no-reviewer-verdict',
  'verdict-not-approved',
  'verdict-stale',
  'checks-pending',
  'checks-failed',
  'checks-truncated',
  'unresolved-threads',
  'conflicting',
  'merge-state-unknown',
  'merge-state-blocked',
  'behind',
  'policy-ready',
  'ready-to-start',
  'ticket-done',
  'no-open-pr',
  'in-review-without-pr',
  'external-blocker',
  'epic-not-in-flight',
  'waiting-on-blocker',
  'merged-pending-close',
];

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

describe('MissionWording.stopLabel', () => {
  it('says a stop was asked for or delivered, never that the mission stopped', () => {
    expect(MissionWording.stopLabel('none')).toBe('Stop mission');
    expect(MissionWording.stopLabel('requested')).toBe('Stop requested');
    expect(MissionWording.stopLabel('delivered')).toBe('Stop delivered');
    expect(MissionWording.stopLabel('expired')).toBe('Stop expired');
  });
});
