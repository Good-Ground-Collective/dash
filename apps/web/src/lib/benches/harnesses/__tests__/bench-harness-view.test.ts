import { describe, expect, it } from 'vitest';
import type {
  BenchCommandRecord,
  BenchHarnessMatrix,
} from '#lib/api/benches/harness-updates-contracts.ts';
import { BenchHarnessView } from '#lib/benches/harnesses/bench-harness-view.ts';
import type { HarnessCellStatus } from '#lib/benches/harnesses/harness-matrix.ts';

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

  static view(source: BenchHarnessMatrix, now: Date = Matrices.NOW) {
    return new BenchHarnessView({
      matrices: { [source.benchId]: source },
      now,
    });
  }

  /** The control beside Claude Code on Studio Mac, for an installed version that is `status`. */
  static firstRow(
    source: BenchHarnessMatrix,
    now: Date = Matrices.NOW,
    status: HarnessCellStatus = 'behind',
  ) {
    const control = Matrices.view(source, now).control({
      benchId: 'studio-mac',
      harnessId: 'claude-code',
      status,
    });
    if (control === null) {
      throw new TypeError('The matrix has no such harness');
    }
    return control;
  }
}

describe('BenchHarnessView offering Update', () => {
  it('shows a harness that is behind and offers Update on a bench paired for updates', () => {
    expect(Matrices.firstRow(Matrices.of({ canUpdate: true }))).toEqual({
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

describe('BenchHarnessView offering Update by Mission Control behind', () => {
  it('offers no Update when Mission Control says the bench is not behind, whatever the latest version reads', () => {
    const row = Matrices.firstRow(
      Matrices.of({ canUpdate: true, latestVersion: '2.2.0', behind: false }),
    );

    expect(row.canRequest).toBe(false);
  });

  it.each([true, null] as const)(
    'offers Update when Mission Control says behind is %s and the cell is behind',
    (behind) => {
      const row = Matrices.firstRow(Matrices.of({ canUpdate: true, behind }));

      expect(row.canRequest).toBe(true);
    },
  );
});

describe('BenchHarnessView offering Update by how current the harness is', () => {
  it.each([
    ['behind', true],
    ['current', false],
    ['unknown', true],
  ] as const)('on a %s cell, canRequest is %s', (status, canRequest) => {
    const row = Matrices.firstRow(
      Matrices.of({ canUpdate: true }),
      Matrices.NOW,
      status,
    );

    expect(row.canRequest).toBe(canRequest);
  });
});

describe('BenchHarnessView without a bench’s harnesses', () => {
  it('has no control for a harness or bench Mission Control sent nothing for', () => {
    const view = Matrices.view(Matrices.of({ canUpdate: true }));

    expect(
      view.control({
        benchId: 'studio-mac',
        harnessId: 'codex',
        status: 'behind',
      }),
    ).toBeNull();
    expect(
      view.control({
        benchId: 'linux-box',
        harnessId: 'claude-code',
        status: 'behind',
      }),
    ).toBeNull();
    expect(view.canUpdate('linux-box')).toBeNull();
  });

  it('says whether a bench may be updated', () => {
    expect(
      Matrices.view(Matrices.of({ canUpdate: false })).canUpdate('studio-mac'),
    ).toBe(false);
    expect(
      Matrices.view(Matrices.of({ canUpdate: true })).canUpdate('studio-mac'),
    ).toBe(true);
  });
});

describe('BenchHarnessView latest versions', () => {
  it('gathers the latest version of each harness across benches and skips unknown ones', () => {
    const view = new BenchHarnessView({
      matrices: {
        'studio-mac': Matrices.of({ canUpdate: true }),
        'linux-box': Matrices.of({ canUpdate: false, latestVersion: null }),
      },
    });

    expect(view.latestVersions).toEqual({ 'claude-code': '2.2.0' });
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
      expect(Matrices.view(source, hoursLater(3)).hasUnfinishedUpdate).toBe(
        false,
      );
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
});

describe('BenchHarnessView hasUnfinishedUpdate', () => {
  it('is true only while an update is pending or running', () => {
    const view = (latestCommand: BenchCommandRecord | null) =>
      Matrices.view(Matrices.of({ canUpdate: true, latestCommand }));

    expect(
      view(Matrices.command({ status: 'running' })).hasUnfinishedUpdate,
    ).toBe(true);
    expect(
      view(Matrices.command({ status: 'succeeded' })).hasUnfinishedUpdate,
    ).toBe(false);
    expect(view(null).hasUnfinishedUpdate).toBe(false);
  });
});
