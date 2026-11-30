import type { InspectedProjectsToken } from '#src/contracts/projects-token/projects-token-records.ts';

/**
 * Asks the provider what a personal token may do, so Dash can check it before storing it.
 * Rejects with `ProjectsTokenRejectedError` when the provider refuses the token.
 */
export interface ProjectsTokenInspector {
  inspect(props: { token: string }): Promise<InspectedProjectsToken>;
}
