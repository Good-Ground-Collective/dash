/** What a repository is asked for, which decides the codes of its refusals. */
export type RepositoryAsker = 'mission' | 'preparation';

/** What the codes of each asker's repository refusals start with. */
export const repositoryAskerCodes = {
  mission: 'MISSION',
  preparation: 'PREPARATION',
} as const satisfies Record<RepositoryAsker, Uppercase<RepositoryAsker>>;
