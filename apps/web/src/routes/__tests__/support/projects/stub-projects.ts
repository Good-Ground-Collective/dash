import {
  devices,
  type PlaywrightTestConfig,
  type Project,
} from '@playwright/test';

type WebServer = Extract<
  NonNullable<PlaywrightTestConfig['webServer']>,
  readonly unknown[]
>[number];

/** A project that owns one spec file, its own web server and its own Mission Control stub. */
export class StubProjects {
  static of(name: string, port: number, stubPort: number): Project {
    return {
      name,
      testMatch: `**/${name}.e2e.test.ts`,
      metadata: { missionControlUrl: `http://localhost:${stubPort}` },
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${port}`,
      },
    };
  }

  /** Each port with its stub on the port a hundred above it, the pairing the named projects use. */
  static paired(ports: number[]): { port: number; stubPort: number }[] {
    return ports.map((port) => ({ port, stubPort: port + 100 }));
  }

  /** The web server and the Mission Control stub each project in `ports` runs against. */
  static servers(ports: { port: number; stubPort: number }[]): WebServer[] {
    return ports.flatMap(({ port, stubPort }) => [
      {
        command: 'node build',
        url: `http://localhost:${port}`,
        reuseExistingServer: false,
        env: {
          HOST: 'localhost',
          PORT: String(port),
          ORIGIN: `http://localhost:${port}`,
          API_BASE_URL: `http://localhost:${stubPort}`,
        },
      },
      {
        command: `node src/routes/__tests__/support/serve-mission-control-stub.ts ${stubPort} http://localhost:${port}`,
        url: `http://localhost:${stubPort}/api/auth/setup/status`,
        reuseExistingServer: false,
      },
    ]);
  }
}
