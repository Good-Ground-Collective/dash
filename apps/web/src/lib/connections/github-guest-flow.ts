import { z } from 'zod';
import type { GithubGuestList } from '#lib/api/github-guests/github-guest-contracts.ts';
import type { GithubGuestChanges } from '#lib/api/github-guests/github-guests.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

/**
 * What reading, adding or removing a guest connection gave. `guests` carries every guest
 * connection to show now, `added` names the organization just added and `warning` says what
 * to know about the token that was. `problem` is a message
 * to show beside the form, and `aboutInput` says whether it faults the values entered, so the
 * form marks its fields invalid. `signed-out` means the session is gone.
 */
export type GithubGuestOutcome =
  | {
      kind: 'guests';
      guests: GithubGuestList['guests'];
      added: string | null;
      warning: string | null;
    }
  | { kind: 'problem'; message: string; aboutInput: boolean }
  | { kind: 'signed-out' };

export const githubGuestFlowPropsSchema = z.object({
  guests: z.custom<GithubGuestChanges>(),
});

export type GithubGuestFlowProps = z.input<typeof githubGuestFlowPropsSchema>;

const refusalCodes = new Set([
  'GITHUB_GUEST_REFUSED',
  'GITHUB_GUEST_UNAVAILABLE',
  'GITHUB_GUEST_RATE_LIMITED',
]);

/** The person's GitHub guest connections: Settings › GitHub adds and removes them. */
export class GithubGuestFlow {
  private readonly guests: GithubGuestChanges;

  constructor(props: GithubGuestFlowProps) {
    this.guests = githubGuestFlowPropsSchema.parse(props).guests;
  }

  async load(): Promise<GithubGuestOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t list your guest tokens. Reload to try again.',
      run: async () => ({
        ...(await this.guests.list()),
        added: null,
        warning: null,
      }),
    });
  }

  /** Mission Control checks the token with GitHub first, so a refusal arrives as a message that says what is wrong. */
  async add(props: {
    organization: string;
    token: string;
  }): Promise<GithubGuestOutcome> {
    const organization = props.organization.trim();
    const token = props.token.trim();
    if (organization.length === 0 || token.length === 0) {
      return {
        kind: 'problem',
        message: 'Fill in the organization and the token.',
        aboutInput: true,
      };
    }
    return this.attempt({
      failure: 'Dash couldn’t add that token. Try again.',
      run: async () => {
        const added = await this.guests.add({ organization, token });
        return {
          ...(await this.guests.list()),
          added: added.organization,
          warning: added.warning,
        };
      },
    });
  }

  async remove(props: { id: string }): Promise<GithubGuestOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t remove that token. Try again.',
      run: async () => ({
        ...(await this.guests.remove(props)),
        added: null,
        warning: null,
      }),
    });
  }

  private async attempt(props: {
    failure: string;
    run: () => Promise<
      GithubGuestList & { added: string | null; warning: string | null }
    >;
  }): Promise<GithubGuestOutcome> {
    try {
      const { guests, added, warning } = await props.run();
      return { kind: 'guests', guests, added, warning };
    } catch (cause) {
      if (cause instanceof MissionControlError && cause.status === 401) {
        return { kind: 'signed-out' };
      }
      const shown =
        cause instanceof MissionControlError && refusalCodes.has(cause.code);
      return {
        kind: 'problem',
        message: shown ? cause.message : props.failure,
        aboutInput: shown && cause.code === 'GITHUB_GUEST_REFUSED',
      };
    }
  }
}
