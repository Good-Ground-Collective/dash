import { describe, expect, it } from 'vitest';
import type {
  BenchCommandRecord,
  BenchHarnessMatrix,
} from '#lib/api/benches/harness-updates-contracts.ts';
import { BenchHarnessView } from '#lib/benches/bench-harness-view.ts';

/** Harness matrices as Mission Control sends them, and the first row the view makes of one. */
class Matrices {
  /** Two minutes after the commands below were requested. */
  static readonly NOW = new Date('2026-11-30T12:02:00.000Z');

  static command(overrides: Partial<BenchCommandRecord>): BenchCommandRecord {
    return {
      commandId: '4d2f3f9e-0000-4000-8000-000000000000',
      harnessId: 'claude-code',
      status: 'pending',
      requestedAt: '2026-11-30T12:00:00.000Z',
      completedAt: null,
      exitStatus: null,
      outputTail: null,
      versionAfter: null,
      ...overrides,
    };
  }

  static of(props: {
    canUpdate: boolean;
    latestCommand?: BenchCommandRecord | null;
    updatable?: boolean;
    latestVersion?: string | null;
    behind?: boolean | null;
  }): BenchHarnessMatrix {
    const latestVersion =
      props.latestVersion === undefined ? '2.2.0' : props.latestVersion;
    return {
      benchId: 'studio-mac',
      canUpdate: props.canUpdate,
      harnesses: [
        {
          id: 'claude-code',
          installedVersion: '2.1.0',
          latestVersion,
          behind:
            props.behind === undefined
              ? latestVersion === null
                ? null
                : true
              : props.behind,
          updatable: props.updatable ?? true,
          latestCommand: props.latestCommand ?? null,
        },
      ],
    };
  }

  static firstRow(source: BenchHarnessMatrix, now: Date = Matrices.NOW) {
    const [row] = new BenchHarnessView({ matrix: source, now }).rows;
    if (row === undefined) {
      throw new TypeError('The matrix has no harnesses');
    }
    return row;
  }
}

describe('BenchHarnessView offering Update', () => {
  it('shows a harness that is behind and offers Update on a bench paired for updates', () => {
    expect(Matrices.firstRow(Matrices.of({ canUpdate: true }))).toMatchObject({
      name: 'Claude Code',
      installedVersion: '2.1.0',
      versionSummary: '2.2.0 available',
      behind: true,
      canRequest: true,
      update: null,
    });
  });

  it('offers no Update on a bench paired without the permission', () => {
    const row = Matrices.firstRow(Matrices.of({ canUpdate: false }));

    expect(row.canRequest).toBe(false);
  });

  it('offers no Update for a harness Dash cannot update', () => {
    const row = Matrices.firstRow(
      Matrices.of({ canUpdate: true, updatable: false }),
    );

    expect(row.canRequest).toBe(false);
  });

  it.each(['pending', 'running'] as const)(
    'offers no second Update while one is %s, and says it is unfinished',
    (status) => {
      const row = Matrices.firstRow(
        Matrices.of({
          canUpdate: true,
          latestCommand: Matrices.command({ status }),
        }),
      );

      expect(row.canRequest).toBe(false);
      expect(row.update?.unfinished).toBe(true);
    },
  );
});

describe('BenchHarnessView offering Update by how current the harness is', () => {
  it.each([
    [true, true],
    [false, false],
    [null, true],
  ])('with behind %s, canRequest is %s', (behind, canRequest) => {
    const row = Matrices.firstRow(
      Matrices.of({ canUpdate: true, behind, latestVersion: '2.2.0' }),
    );

    expect(row.canRequest).toBe(canRequest);
  });
});

describe('BenchHarnessView abandoned updates', () => {
  const hoursLater = (hours: number) =>
    new Date(Matrices.NOW.getTime() + hours * 60 * 60 * 1000);

  it.each(['pending', 'running'] as const)(
    'treats a %s update inside the cutoff as unfinished and offers no Update',
    (status) => {
      const row = Matrices.firstRow(
        Matrices.of({
          canUpdate: true,
          latestCommand: Matrices.command({ status }),
        }),
        hoursLater(1),
      );

      expect(row.canRequest).toBe(false);
      expect(row.update?.unfinished).toBe(true);
    },
  );

  it.each(['pending', 'running'] as const)(
    'treats a %s update past the cutoff as unanswered and offers Update again',
    (status) => {
      const source = Matrices.of({
        canUpdate: true,
        latestCommand: Matrices.command({ status }),
      });

      const row = Matrices.firstRow(source, hoursLater(3));

      expect(row.canRequest).toBe(true);
      expect(row.update).toMatchObject({
        label: 'The bench never answered the earlier update request',
        unfinished: false,
      });
      expect(
        new BenchHarnessView({ matrix: source, now: hoursLater(3) })
          .hasUnfinishedUpdate,
      ).toBe(false);
    },
  );

  it('offers no Update past the cutoff on a bench without the permission', () => {
    const row = Matrices.firstRow(
      Matrices.of({
        canUpdate: false,
        latestCommand: Matrices.command({ status: 'pending' }),
      }),
      hoursLater(3),
    );

    expect(row.canRequest).toBe(false);
  });
});

describe('BenchHarnessView finished updates', () => {
  it.each([
    [
      Matrices.command({ status: 'succeeded', versionAfter: '2.2.0' }),
      'Updated to 2.2.0',
    ],
    [
      Matrices.command({ status: 'deferred' }),
      'Deferred: an agent kept using it',
    ],
    [
      Matrices.command({ status: 'failed', outputTail: 'network' }),
      'Update failed',
    ],
  ])(
    'words the update and lets it be asked for again',
    (latestCommand, label) => {
      const row = Matrices.firstRow(
        Matrices.of({ canUpdate: true, latestCommand }),
      );

      expect(row).toMatchObject({
        canRequest: true,
        update: { label, unfinished: false },
      });
    },
  );

  it('shows what a failed update printed as text', () => {
    const row = Matrices.firstRow(
      Matrices.of({
        canUpdate: true,
        latestCommand: Matrices.command({
          status: 'failed',
          outputTail: '<img src=x onerror=alert(1)>',
        }),
      }),
    );

    expect(row.update?.detail).toBe('<img src=x onerror=alert(1)>');
  });

  it('says so when the latest version is unknown', () => {
    const row = Matrices.firstRow(
      Matrices.of({ canUpdate: true, latestVersion: null }),
    );

    expect(row).toMatchObject({
      versionSummary: 'Latest version unknown',
      behind: false,
    });
  });
});

describe('BenchHarnessView hasUnfinishedUpdate', () => {
  it('is true only while an update is pending or running', () => {
    const view = (latestCommand: BenchCommandRecord | null) =>
      new BenchHarnessView({
        matrix: Matrices.of({ canUpdate: true, latestCommand }),
        now: Matrices.NOW,
      });

    expect(
      view(Matrices.command({ status: 'running' })).hasUnfinishedUpdate,
    ).toBe(true);
    expect(
      view(Matrices.command({ status: 'succeeded' })).hasUnfinishedUpdate,
    ).toBe(false);
    expect(view(null).hasUnfinishedUpdate).toBe(false);
  });
});
