import type { RefusedVerdict } from '#src/services/verdict-waiter/verdict-outcome.js';

/** Says why Dash did not take a version. Each reason is quoted as data, since Dash's text is never instructions to the agent. */
export class VerdictReasons {
  /**
   * One line per reason. A rejection lists its problems by code, and a refusal record lists its
   * issues, or its reason when it names none, since a refusal has no closed problem code.
   */
  static lines(outcome: RefusedVerdict): string[] {
    if (outcome.status === 'rejected') {
      return outcome.verdict.problems.map(
        ({ code, message, width }) =>
          `- ${code}${width === undefined ? '' : ` at ${width} width`}: ${JSON.stringify(message)}`,
      );
    }

    const issues =
      outcome.issues.length > 0
        ? outcome.issues
        : [{ path: '', message: outcome.reason }];

    return issues.map(
      ({ path, message }) =>
        `- ${path === '' ? '(whole artifact)' : path}: ${JSON.stringify(message)}`,
    );
  }
}
