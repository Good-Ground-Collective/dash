import { describe, expect, it } from 'vitest';
import { E2eReport } from '#support/projects/e2e-report.ts';

describe('E2eReport', () => {
  const spec = (title: string, line: number) => ({
    title,
    file: 'routes/__tests__/home.e2e.test.ts',
    line,
    tests: [{ projectName: 'home' }],
  });

  it('names each test by project, place and nested titles, and counts the ones that ran', () => {
    const report = new E2eReport({
      json: JSON.stringify({
        config: { projects: [{ name: 'home' }] },
        suites: [
          {
            title: 'routes/__tests__/home.e2e.test.ts',
            specs: [spec('opens', 3)],
            suites: [{ title: 'on a phone', specs: [spec('opens', 9)] }],
          },
        ],
        errors: [],
        stats: { expected: 1, unexpected: 1, flaky: 0, skipped: 4 },
      }),
    });

    expect(report.projects).toEqual(['home']);
    expect(report.tests).toEqual([
      '[home] routes/__tests__/home.e2e.test.ts:3 opens',
      '[home] routes/__tests__/home.e2e.test.ts:9 on a phone > opens',
    ]);
    expect(report.ran).toBe(2);
  });
});
