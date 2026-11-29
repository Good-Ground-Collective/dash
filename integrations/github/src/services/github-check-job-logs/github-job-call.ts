/** What every read of a job on one repository carries: the installation's token, and whose repository it is. */
export interface GithubJobCall {
  headers: { authorization: string };
  owner: string;
  repo: string;
}
