/** How the GitHub picker's summary counts what a person follows. */
export class GithubFollowCount {
  /** “(3 followed)”. With nothing followed Dash reads the account's 10 most recently updated Projects, so the summary says that instead of “(0 followed)”. */
  static label(followed: number): string {
    return followed === 0
      ? '(Showing your 10 most recently updated Projects)'
      : `(${followed} followed)`;
  }
}
