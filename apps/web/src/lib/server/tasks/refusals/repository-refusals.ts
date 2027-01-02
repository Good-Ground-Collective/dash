/** How a refusal over the repository or the agent’s GitHub identity reads, whatever was asked. */
export class RepositoryRefusals {
  static readonly REQUIRED = 'Choose a repository.';
  static readonly UNAVAILABLE = 'That repository isn’t available.';
  static readonly NOT_COVERED =
    'The agent’s GitHub identity doesn’t cover that repository.';
  static readonly NO_IDENTITY = 'That agent has no GitHub identity.';
  static readonly IDENTITY_REFUSED = 'GitHub refused the agent’s identity.';
  static readonly GITHUB_SILENT = 'GitHub didn’t answer. Try again.';
}
