import { describe, expect, it } from 'vitest';
import { E2eCoverage } from '#support/projects/e2e-coverage.ts';
import { E2eCoverageError } from '#support/projects/e2e-group-errors.ts';

const home = { projects: ['home'], tests: ['[home] opens'] };
const tasks = { projects: ['tasks'], tests: ['[tasks] lists'] };
const suite = {
  projects: ['home', 'tasks'],
  tests: ['[home] opens', '[tasks] lists'],
};

describe('E2eCoverage', () => {
  const problemsOf = (groups: (typeof home)[]): readonly string[] => {
    try {
      E2eCoverage.verify(suite, groups);
    } catch (error) {
      if (error instanceof E2eCoverageError) {
        return error.problems;
      }

      throw error;
    }

    return [];
  };

  it('accepts groups that run the suite exactly once', () => {
    expect(problemsOf([home, tasks])).toEqual([]);
  });

  it('names the projects and tests no group runs', () => {
    expect(problemsOf([home])).toEqual([
      'project in no group: tasks',
      'test in no group: [tasks] lists',
    ]);
  });

  it('names the projects and tests in more than one group', () => {
    expect(problemsOf([home, tasks, home])).toEqual([
      'project in more than one group: home',
      'test in more than one group: [home] opens',
    ]);
  });

  it('names a test the full suite does not have', () => {
    expect(
      problemsOf([home, tasks, { projects: [], tests: ['[home] extra'] }]),
    ).toEqual(['test not in the full suite: [home] extra']);
  });

  it('rejects a suite that lists no tests', () => {
    expect(() => E2eCoverage.verify({ projects: [], tests: [] }, [])).toThrow(
      E2eCoverageError,
    );
  });
});
