import { stubViewer } from '#support/stub-request.ts';

interface StubHarness {
  id: string;
  installedVersion: string;
  latestVersion: string;
}

export interface StubBench {
  benchId: string;
  name: string;
  pairerUserId: string;
  personal: boolean;
  canUpdate: boolean;
  harnesses: StubHarness[];
  os: 'darwin' | 'linux' | null;
  added: string[];
  removed: string[];
  samplingIntervalSeconds: number | null;
}

const colleagueUserId = '10000000-0000-4000-8000-0000000000b0';

/** The benches the stub starts with: `studio-mac`, which the viewer paired and is Shared, `linux-box`, which someone else paired, and `new-bench`, which the viewer paired and is Personal. */
export class StubBenches {
  static seed(): StubBench[] {
    return [
      {
        benchId: 'studio-mac',
        name: 'Studio Mac',
        pairerUserId: stubViewer.id,
        personal: false,
        canUpdate: true,
        harnesses: [
          {
            id: 'claude-code',
            installedVersion: '2.1.0',
            latestVersion: '2.2.0',
          },
          { id: 'codex', installedVersion: '0.9.1', latestVersion: '0.9.1' },
        ],
        os: 'darwin',
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
      {
        benchId: 'linux-box',
        name: 'Linux box',
        pairerUserId: colleagueUserId,
        personal: false,
        canUpdate: false,
        harnesses: [
          {
            id: 'claude-code',
            installedVersion: '2.0.5',
            latestVersion: '2.2.0',
          },
        ],
        os: 'linux',
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
      {
        benchId: 'new-bench',
        name: 'New bench',
        pairerUserId: stubViewer.id,
        personal: true,
        canUpdate: false,
        harnesses: [],
        os: null,
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
    ];
  }
}
