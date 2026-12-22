import { describe, expect, it } from 'vitest';

import { TrackerRepositoryPreference } from '#src/services/running-mission/tracker-repository-preference.js';

describe('TrackerRepositoryPreference.preferTracker', () => {
  it('prefers the tracker over a different origin', () => {
    expect(
      TrackerRepositoryPreference.preferTracker({
        tracker: 'Acme/tracker',
        origin: 'Acme/clone',
      }),
    ).toBe('Acme/tracker');
  });

  it('keeps the origin casing when both name the same repository', () => {
    expect(
      TrackerRepositoryPreference.preferTracker({
        tracker: 'acme/repo',
        origin: 'Acme/Repo',
      }),
    ).toBe('Acme/Repo');
  });

  it('uses the origin when there is no tracker', () => {
    expect(
      TrackerRepositoryPreference.preferTracker({
        tracker: undefined,
        origin: 'Acme/clone',
      }),
    ).toBe('Acme/clone');
  });

  it('uses the tracker when there is no origin', () => {
    expect(
      TrackerRepositoryPreference.preferTracker({
        tracker: 'Acme/tracker',
        origin: undefined,
      }),
    ).toBe('Acme/tracker');
  });

  it('names nothing when neither is known', () => {
    expect(
      TrackerRepositoryPreference.preferTracker({
        tracker: undefined,
        origin: undefined,
      }),
    ).toBeUndefined();
  });
});
