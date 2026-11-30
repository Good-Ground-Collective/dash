import { devices, type Project } from '@playwright/test';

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
}
