import { redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import {
  HttpMissionControl,
  missionControlBaseUrlSchema,
  type Passkey,
  type PasskeyReads,
  recoveryCodeStatusSchema,
  type ServiceAccountReads,
  type Viewer,
  viewerSchema,
} from '#lib/api/mission-control.ts';
import type { ServiceAccount } from '#lib/api/service-account-contracts.ts';

export const authPageLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type AuthPageLoaderProps = z.input<typeof authPageLoaderPropsSchema>;

/** The root layout's data, which every page load can read through `parent()`. */
export const shellDataSchema = z.object({
  viewer: viewerSchema.nullable(),
  recoveryCodes: recoveryCodeStatusSchema.nullable().catch(null),
});

export type AuthPageLoadEvent = Pick<ServerLoadEvent, 'fetch' | 'parent'>;

export interface SetupPageData {
  /** `null` when Mission Control couldn't say. */
  open: boolean | null;
}

export interface SignInPageData {
  setupOpen: boolean;
}

export interface SettingsPageData {
  viewer: Viewer;
  /** `null` when Mission Control couldn't list them. */
  passkeys: Passkey[] | null;
}

export interface SecondPasskeyPageData {
  /** `null` when Mission Control couldn't list them. */
  passkeys: Passkey[] | null;
}

export interface ServiceAccountsPageData {
  viewer: Viewer;
  /** `null` when Mission Control couldn't list them. */
  serviceAccounts: ServiceAccount[] | null;
}

export interface PairPageData {
  /** The bench IDs the person has already paired, so approving one can warn that its key is replaced. Empty when Mission Control couldn't list them. */
  pairedBenchIds: string[];
}

/** Loads for the pages around signing in. Signed-in visitors skip setup and sign-in; signed-out ones are sent to sign in from settings and service accounts. */
export interface AuthPageLoader {
  readonly setup: (event: AuthPageLoadEvent) => Promise<SetupPageData>;
  readonly signIn: (event: AuthPageLoadEvent) => Promise<SignInPageData>;
  /** `/recover`. The break-glass page has no load: its enrolment is in the fragment, which a redirect would carry along. */
  readonly recover: (event: AuthPageLoadEvent) => Promise<void>;
  /** `/setup/recovery-codes`, for a signed-in person whose codes aren't confirmed yet. */
  readonly recoveryCodes: (event: AuthPageLoadEvent) => Promise<void>;
  /** `/setup/github`, for a signed-in person. The accounts load in the browser, since listing them calls GitHub. */
  readonly connectGithub: (event: AuthPageLoadEvent) => Promise<void>;
  /** `/setup/second-passkey`, for a signed-in person. Nothing sends anyone here but the codes step during setup. */
  readonly secondPasskey: (
    event: AuthPageLoadEvent,
  ) => Promise<SecondPasskeyPageData>;
  /** `/pair`, for a signed-in person approving a bench that asked to pair. */
  readonly pair: (event: AuthPageLoadEvent) => Promise<PairPageData>;
  readonly settings: (event: AuthPageLoadEvent) => Promise<SettingsPageData>;
  readonly serviceAccounts: (
    event: AuthPageLoadEvent,
  ) => Promise<ServiceAccountsPageData>;
}

export class MissionControlAuthPageLoader implements AuthPageLoader {
  private readonly apiBaseUrl: string;

  constructor(props: AuthPageLoaderProps) {
    this.apiBaseUrl = authPageLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly setup = async (event: AuthPageLoadEvent): Promise<SetupPageData> => {
    if ((await this.viewer(event)) !== null) redirect(303, '/');
    return { open: await this.setupOpen(event) };
  };

  readonly signIn = async (
    event: AuthPageLoadEvent,
  ): Promise<SignInPageData> => {
    if ((await this.viewer(event)) !== null) redirect(303, '/');
    return { setupOpen: (await this.setupOpen(event)) === true };
  };

  readonly recover = async (event: AuthPageLoadEvent): Promise<void> => {
    if ((await this.viewer(event)) !== null) redirect(303, '/');
  };

  readonly recoveryCodes = async (event: AuthPageLoadEvent): Promise<void> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) redirect(303, '/sign-in');
    if (shell.recoveryCodes?.confirmed === true) redirect(303, '/');
  };

  readonly connectGithub = async (event: AuthPageLoadEvent): Promise<void> => {
    if ((await this.viewer(event)) === null) redirect(303, '/sign-in');
  };

  readonly secondPasskey = async (
    event: AuthPageLoadEvent,
  ): Promise<SecondPasskeyPageData> => {
    if ((await this.viewer(event)) === null) redirect(303, '/sign-in');
    return { passkeys: await this.passkeys(event) };
  };

  readonly pair = async (event: AuthPageLoadEvent): Promise<PairPageData> => {
    if ((await this.viewer(event)) === null) redirect(303, '/sign-in');
    try {
      const accounts = await this.reads(event).listServiceAccounts();
      return {
        pairedBenchIds: accounts.flatMap((account) =>
          account.benchId === null ? [] : [account.benchId],
        ),
      };
    } catch (error) {
      console.warn(
        `Mission Control did not list service accounts: ${String(error)}`,
      );
      return { pairedBenchIds: [] };
    }
  };

  readonly settings = async (
    event: AuthPageLoadEvent,
  ): Promise<SettingsPageData> => {
    const viewer = await this.viewer(event);
    if (viewer === null) redirect(303, '/sign-in');
    return { viewer, passkeys: await this.passkeys(event) };
  };

  readonly serviceAccounts = async (
    event: AuthPageLoadEvent,
  ): Promise<ServiceAccountsPageData> => {
    const viewer = await this.viewer(event);
    if (viewer === null) redirect(303, '/sign-in');
    try {
      return {
        viewer,
        serviceAccounts: await this.reads(event).listServiceAccounts(),
      };
    } catch (error) {
      console.warn(
        `Mission Control did not list service accounts: ${String(error)}`,
      );
      return { viewer, serviceAccounts: null };
    }
  };

  private async passkeys(event: AuthPageLoadEvent): Promise<Passkey[] | null> {
    try {
      return await this.reads(event).listPasskeys();
    } catch (error) {
      console.warn(`Mission Control did not list passkeys: ${String(error)}`);
      return null;
    }
  }

  private async viewer(event: AuthPageLoadEvent): Promise<Viewer | null> {
    return shellDataSchema.parse(await event.parent()).viewer;
  }

  private async setupOpen(event: AuthPageLoadEvent): Promise<boolean | null> {
    try {
      return (await this.reads(event).getSetupStatus()).open;
    } catch (error) {
      console.warn(
        `Mission Control did not report setup status: ${String(error)}`,
      );
      return null;
    }
  }

  private reads(event: AuthPageLoadEvent): PasskeyReads & ServiceAccountReads {
    return new HttpMissionControl({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }
}
