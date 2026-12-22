import { describe, expect, it } from 'vitest';

import { MissionFilingRepository } from '#src/services/running-mission/mission-filing-repository.js';

describe('MissionFilingRepository.preferTracker', () => {
  it('prefers the tracker over a different origin', () => {
    expect(
      MissionFilingRepository.preferTracker({
        tracker: 'Acme/tracker',
        origin: 'Acme/clone',
      }),
    ).toBe('Acme/tracker');
  });

  it('keeps the origin casing when both name the same repository', () => {
    expect(
      MissionFilingRepository.preferTracker({
        tracker: 'acme/repo',
        origin: 'Acme/Repo',
      }),
    ).toBe('Acme/Repo');
  });

  it('uses the origin when there is no tracker', () => {
    expect(
      MissionFilingRepository.preferTracker({
        tracker: undefined,
        origin: 'Acme/clone',
      }),
    ).toBe('Acme/clone');
  });

  it('uses the tracker when there is no origin', () => {
    expect(
      MissionFilingRepository.preferTracker({
        tracker: 'Acme/tracker',
        origin: undefined,
      }),
    ).toBe('Acme/tracker');
  });

  it('names nothing when neither is known', () => {
    expect(
      MissionFilingRepository.preferTracker({
        tracker: undefined,
        origin: undefined,
      }),
    ).toBeUndefined();
  });
});
