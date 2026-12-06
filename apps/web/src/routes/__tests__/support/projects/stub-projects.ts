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
  static of(
    name: string,
    port: number,
    stubPort = StubProjects.stubPortOf(port),
  ): Project {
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

  /** The stub port a hundred above a web port, the pairing every named project uses. */
  static stubPortOf(port: number): number {
    return port + 100;
  }

  /** Where a project's web server listens. */
  static webUrl(port: number): string {
    return `http://localhost:${port}`;
  }

  /** Where the Mission Control stub for the project on `port` listens. */
  static stubUrl(port: number): string {
    return StubProjects.webUrl(StubProjects.stubPortOf(port));
  }

  /** The Mission Control stub server for the project on `port`. */
  static stubServer(port: number): WebServer {
    return {
      command: `node src/routes/__tests__/support/serve-mission-control-stub.ts ${StubProjects.stubPortOf(port)} ${StubProjects.webUrl(port)}`,
      url: `${StubProjects.stubUrl(port)}/api/auth/setup/status`,
      reuseExistingServer: false,
    };
  }

  /** Each project's port with its stub port, for the servers that project runs against. */
  static paired(
    projects: { port: number }[],
  ): { port: number; stubPort: number }[] {
    return projects.map(({ port }) => ({
      port,
      stubPort: StubProjects.stubPortOf(port),
    }));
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
          ARTIFACT_ORIGIN: `http://localhost:${stubPort}`,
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
