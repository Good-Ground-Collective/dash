/** A project needs a server at a URL where the config starts none. */
export class E2eUnmatchedServerError extends Error {
  override name = 'E2eUnmatchedServerError';

  constructor(props: { project: string; url: string }) {
    super(
      `No web server matches ${props.url}, which project ${props.project} runs against`,
    );
  }
}

/** A server no project points at, which no group would start. */
export class E2eUnclaimedServerError extends Error {
  override name = 'E2eUnclaimedServerError';

  constructor(url: string) {
    super(
      `No project's baseURL or missionControlUrl matches the web server at ${url}`,
    );
  }
}

/** A group names a project the config does not have. */
export class E2eUnknownProjectError extends Error {
  override name = 'E2eUnknownProjectError';

  constructor(projects: readonly string[]) {
    super(`Unknown Playwright projects: ${projects.join(', ')}`);
  }
}

/** Playwright could not list the tests, so the groups cannot be checked. */
export class E2eListError extends Error {
  override name = 'E2eListError';

  constructor(reason: string) {
    super(`Could not list the e2e tests: ${reason}`);
  }
}

/** The groups do not run each project and test of the full suite exactly once. */
export class E2eCoverageError extends Error {
  override name = 'E2eCoverageError';
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(
      `The e2e groups do not cover the suite exactly once:\n${problems.join('\n')}`,
    );
    this.problems = problems;
  }
}
