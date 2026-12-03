/** Whether a GitHub account is automation rather than a person, decided from the account type and the `[bot]` login suffix. */
export class GithubAuthorKind {
  static isBot(props: {
    login: string | null | undefined;
    type: string | null | undefined;
  }): boolean {
    return props.type === 'Bot' || (props.login ?? '').endsWith('[bot]');
  }
}
