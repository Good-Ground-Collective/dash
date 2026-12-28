import { gibibyte, hour, minute } from '#support/benches/bench-measurements.ts';

export interface StubReporting {
  benchId: string;
  name: string;
  hue: string;
  info: object | null;
  processes: { processes: object[] } | null;
  harnesses: { harnesses: { id: string; version: string }[] } | null;
  /** How long before each request the bench last reported, or `null` for one that never has. */
  reportedAgoMs: number | null;
  cpuOverride: number | null;
}

/** The benches a stub person starts with: `studio-mac` reported a minute ago, `linux-box` three hours ago, and `new-bench` never has. */
export class BenchReportingSeed {
  static benches(): StubReporting[] {
    return [
      BenchReportingSeed.studioMac(),
      BenchReportingSeed.linuxBox(),
      BenchReportingSeed.newBench(),
    ];
  }

  /** A bench just paired, which has not reported yet. */
  static paired(benchId: string): StubReporting {
    return { ...BenchReportingSeed.newBench(), benchId, name: benchId };
  }

  /** What a bench called `hostname` says it is. */
  static pairedInfo(hostname: string): object {
    return BenchReportingSeed.info({
      hostname,
      os: { name: 'darwin', version: '15.1' },
      architecture: 'arm64',
      model: 'Apple M3 Max',
      cores: 16,
    });
  }

  private static studioMac(): StubReporting {
    return {
      benchId: 'studio-mac',
      name: 'Studio Mac',
      hue: 'blue',
      info: BenchReportingSeed.info({
        hostname: 'studio-mac.local',
        os: { name: 'darwin', version: '15.1' },
        architecture: 'arm64',
        model: 'Apple M3 Max',
        cores: 16,
      }),
      processes: {
        processes: [
          BenchReportingSeed.process({
            name: 'herdr',
            instances: 1,
            cpuPercent: 3.2,
            memoryBytes: 200 * 1024 ** 2,
          }),
          BenchReportingSeed.process({
            name: 'claude',
            instances: 2,
            cpuPercent: 41.5,
            memoryBytes: 1.2 * gibibyte,
          }),
          BenchReportingSeed.process({ name: 'codex', instances: 0 }),
          BenchReportingSeed.process({ name: 'docker', instances: 0 }),
        ],
      },
      harnesses: {
        harnesses: [
          { id: 'claude-code', version: '2.1.0' },
          { id: 'codex', version: '0.9.1' },
        ],
      },
      reportedAgoMs: minute,
      cpuOverride: null,
    };
  }

  private static linuxBox(): StubReporting {
    return {
      benchId: 'linux-box',
      name: 'Linux box',
      hue: 'teal',
      info: BenchReportingSeed.info({
        hostname: 'linux-box',
        os: { name: 'linux', version: '6.8' },
        architecture: 'amd64',
        model: 'AMD Ryzen 9 7950X',
        cores: 32,
      }),
      processes: {
        processes: [
          BenchReportingSeed.process({ name: 'claude', instances: 0 }),
        ],
      },
      harnesses: { harnesses: [{ id: 'claude-code', version: '2.0.5' }] },
      reportedAgoMs: 3 * hour,
      cpuOverride: null,
    };
  }

  private static newBench(): StubReporting {
    return {
      benchId: 'new-bench',
      name: 'New bench',
      hue: 'rose',
      info: null,
      processes: null,
      harnesses: null,
      reportedAgoMs: null,
      cpuOverride: null,
    };
  }

  private static info(props: {
    hostname: string;
    os: { name: string; version: string };
    architecture: string;
    model: string;
    cores: number;
  }) {
    return {
      hostname: props.hostname,
      os: props.os,
      architecture: props.architecture,
      cpu: { model: props.model, cores: props.cores },
      memoryTotalBytes: 64 * gibibyte,
      daemonVersion: '0.3.0',
    };
  }

  private static process(props: {
    name: string;
    instances: number;
    cpuPercent?: number;
    memoryBytes?: number;
  }) {
    return {
      name: props.name,
      running: props.instances > 0,
      instances: props.instances,
      cpuPercent: props.cpuPercent ?? 0,
      memoryBytes: props.memoryBytes ?? 0,
    };
  }
}
