/** How the GitHub picker's summary counts what a person follows. */
export class GithubFollowCount {
  /** “(3 followed)”, and “(0 followed)” when nothing is, since Dash reads only what is followed. */
  static label(followed: number): string {
    return `(${followed} followed)`;
  }
}
