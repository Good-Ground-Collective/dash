import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type {
  ProjectsTokenSaved,
  ProjectsTokenStatus,
} from '#lib/api/projects-tokens/projects-token-contracts.ts';
import type { ProjectsTokenChanges } from '#lib/api/projects-tokens/projects-tokens.ts';

/**
 * What reading, saving or removing the token gave. `stored` carries what to show now, and a
 * warning when the token can do more than Dash needs. `problem` is a message to show beside
 * the field. `signed-out` means the session is gone.
 */
export type ProjectsTokenOutcome =
  | { kind: 'stored'; status: ProjectsTokenStatus; warning: string | null }
  | { kind: 'problem'; message: string }
  | { kind: 'signed-out' };

export const projectsTokenFlowPropsSchema = z.object({
  tokens: z.custom<ProjectsTokenChanges>(),
  connectionId: z.uuid(),
});

export type ProjectsTokenFlowProps = z.input<
  typeof projectsTokenFlowPropsSchema
>;

const refusalCodes = new Set([
  'PROJECTS_TOKEN_REFUSED',
  'PROJECTS_TOKEN_RATE_LIMITED',
]);

/** One personal-account connection's Projects token, as the Settings panel changes it. */
export class ProjectsTokenFlow {
  private readonly tokens: ProjectsTokenChanges;
  private readonly connectionId: string;

  constructor(props: ProjectsTokenFlowProps) {
    const valid = projectsTokenFlowPropsSchema.parse(props);
    this.tokens = valid.tokens;
    this.connectionId = valid.connectionId;
  }

  async load(): Promise<ProjectsTokenOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t read your Projects token. Reload to try again.',
      run: async () => ({
        ...(await this.tokens.read({ connectionId: this.connectionId })),
        warning: null,
      }),
    });
  }

  /** Mission Control checks the token with GitHub first, so a refusal arrives as a message that says what is wrong with it. */
  async save(token: string): Promise<ProjectsTokenOutcome> {
    const trimmed = token.trim();
    if (trimmed.length === 0) {
      return {
        kind: 'problem',
        message: 'Paste the token GitHub showed you.',
      };
    }
    return this.attempt({
      failure: 'Dash couldn’t save that token. Try again.',
      run: async () =>
        this.tokens.save({ connectionId: this.connectionId, token: trimmed }),
    });
  }

  async remove(): Promise<ProjectsTokenOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t remove the token. Try again.',
      run: async () => ({
        ...(await this.tokens.remove({ connectionId: this.connectionId })),
        warning: null,
      }),
    });
  }

  private async attempt(props: {
    failure: string;
    run: () => Promise<ProjectsTokenSaved>;
  }): Promise<ProjectsTokenOutcome> {
    try {
      const { warning, ...rest } = await props.run();
      return {
        kind: 'stored',
        status: {
          set: rest.set,
          lastFour: rest.lastFour,
          scopes: rest.scopes,
        },
        warning,
      };
    } catch (cause) {
      if (cause instanceof MissionControlError && cause.status === 401) {
        return { kind: 'signed-out' };
      }
      return {
        kind: 'problem',
        message:
          cause instanceof MissionControlError && refusalCodes.has(cause.code)
            ? cause.message
            : props.failure,
      };
    }
  }
}
