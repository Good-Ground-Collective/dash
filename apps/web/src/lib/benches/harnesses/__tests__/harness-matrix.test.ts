import { describe, expect, it } from 'vitest';
import { SampleBenches } from '#lib/benches/__tests__/support/sample-benches.ts';
import { HarnessMatrix } from '#lib/benches/harnesses/harness-matrix.ts';

describe('HarnessMatrix columns and cells', () => {
  it('has a column for each harness any bench has, in order, and a cell on every bench for each', () => {
    const matrix = new HarnessMatrix({
      benches: [
        SampleBenches.withHarnesses('mac', [
          { id: 'codex', version: '0.9.1' },
          { id: 'claude-code', version: '2.1.0' },
        ]),
        SampleBenches.withHarnesses('linux', [
          { id: 'claude-code', version: '2.0.5' },
        ]),
      ],
    });

    expect(matrix.harnesses).toEqual(['claude-code', 'codex']);
    expect(
      matrix.rows.map((row) =>
        row.cells.map((cell) => [cell.harnessId, cell.installedVersion]),
      ),
    ).toEqual([
      [
        ['claude-code', '2.1.0'],
        ['codex', '0.9.1'],
      ],
      [
        ['claude-code', '2.0.5'],
        ['codex', null],
      ],
    ]);
  });

  it('does not know whether a version is old when no latest is given, and says so for no harness it lacks', () => {
    const matrix = new HarnessMatrix({
      benches: [
        SampleBenches.withHarnesses('mac', [{ id: 'codex', version: '0.9.1' }]),
        SampleBenches.withHarnesses('linux', []),
      ],
    });

    expect(
      matrix.rows.flatMap((row) => row.cells.map((c) => c.status)),
    ).toEqual(['unknown', 'missing']);
  });
});

describe('HarnessMatrix against the latest versions', () => {
  it('marks an installed version as current or behind against the latest', () => {
    const matrix = new HarnessMatrix({
      benches: [
        SampleBenches.withHarnesses('mac', [
          { id: 'claude-code', version: '2.1.0' },
        ]),
        SampleBenches.withHarnesses('linux', [
          { id: 'claude-code', version: '2.0.5' },
        ]),
      ],
      latestVersions: { 'claude-code': '2.1.0' },
    });

    expect(matrix.rows.map((row) => row.cells[0]?.status)).toEqual([
      'current',
      'behind',
    ]);
    expect(matrix.rows[1]?.cells[0]?.latestVersion).toBe('2.1.0');
  });

  it.each([
    ['2.3.0', '2.2.0', 'current'],
    ['0.46', '0.46.0', 'current'],
    ['2.2.0', '2.10.0', 'behind'],
    ['2.1.0', '2.2.0', 'behind'],
    ['nightly', '2.2.0', 'unknown'],
  ] as const)(
    'reads %s installed against %s latest as %s',
    (version, latest, status) => {
      const matrix = new HarnessMatrix({
        benches: [
          SampleBenches.withHarnesses('mac', [{ id: 'codex', version }]),
        ],
        latestVersions: { codex: latest },
      });

      expect(matrix.rows[0]?.cells[0]?.status).toBe(status);
    },
  );

  it('adds a column for a harness only the latest versions know, shown as missing everywhere', () => {
    const matrix = new HarnessMatrix({
      benches: [SampleBenches.withHarnesses('mac', [])],
      latestVersions: { codex: '1.0.0' },
    });

    expect(matrix.harnesses).toEqual(['codex']);
    expect(matrix.rows[0]?.cells[0]?.status).toBe('missing');
  });

  it('says a bench that has not reported harnesses has not reported', () => {
    const matrix = new HarnessMatrix({
      benches: [
        SampleBenches.withHarnesses('new', null),
        SampleBenches.withHarnesses('mac', []),
      ],
    });

    expect(matrix.rows.map((row) => row.reported)).toEqual([false, true]);
  });
});

describe('HarnessMatrix installedVersions', () => {
  it('changes when a bench reports a different version and not when the same ones are reported again', () => {
    const versions = (version: string) =>
      new HarnessMatrix({
        benches: [
          SampleBenches.withHarnesses('mac', [{ id: 'codex', version }]),
        ],
      }).installedVersions;

    expect(versions('0.9.1')).toBe(versions('0.9.1'));
    expect(versions('0.9.1')).not.toBe(versions('0.10.0'));
  });
});
