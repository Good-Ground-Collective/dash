/** Where a stored check run's Actions job lives: the repository, and the installation that can read it. */
export interface CheckJobTarget {
  connectionId: string;
  installationId: string;
  repository: string;
}
