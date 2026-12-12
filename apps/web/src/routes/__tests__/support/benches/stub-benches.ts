interface StubHarness {
  id: string;
  installedVersion: string;
  latestVersion: string;
}

export interface StubBench {
  benchId: string;
  name: string;
  canUpdate: boolean;
  harnesses: StubHarness[];
  os: 'darwin' | 'linux' | null;
  added: string[];
  removed: string[];
  samplingIntervalSeconds: number | null;
}

/** The benches the stub starts with: `studio-mac`, `linux-box` and `new-bench`. */
export class StubBenches {
  static seed(): StubBench[] {
    return [
      {
        benchId: 'studio-mac',
        name: 'Studio Mac',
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
