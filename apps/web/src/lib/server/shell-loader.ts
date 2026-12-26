import { type Cookies, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import {
  HttpMissionControl,
  missionControlBaseUrlSchema,
  type RecoveryCodeStatus,
  type Viewer,
} from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import {
  type NeedsYouLoader,
  MissionControlNeedsYouLoader,
} from '#lib/server/needs-you/needs-you-loader.ts';
import {
  type LinkedWorkspace,
  type LinkedWorkspaceLoadEvent,
  MissionControlLinkedWorkspace,
} from '#lib/server/workspaces/linked-workspace.ts';
import {
  MissionControlWorkspacesLoader,
  type WorkspacesLoader,
} from '#lib/server/workspaces/workspaces-loader.ts';
import { type BuildStamp, buildStampSchema } from '#lib/build/build-stamp.ts';
import {
  type RecoveryCodeGate,
  recoveryCodeGate,
} from '#lib/server/recovery-code-gate.ts';
import {
  type SidebarChoice,
  type SidebarChoiceCookie,
  sidebarChoiceCookie,
} from '#lib/shell/sidebar/sidebar-choice-cookie.ts';
import {
  type ThemeCookieMirror,
  themeCookieMirror,
} from '#lib/theme/theme-cookie-mirror.ts';
import type { ThemePreference } from '#lib/theme/theme-preference-reader.ts';

export const shellLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
  build: buildStampSchema,
});

export type ShellLoaderProps = z.input<typeof shellLoaderPropsSchema>;

export interface ShellData {
  viewer: Viewer | null;
  /** The viewer's recovery codes, or `null` when signed out or Mission Control couldn't say. */
  recoveryCodes: RecoveryCodeStatus | null;
  /** The viewer's workspaces, or `null` when signed out or Mission Control couldn't say. */
  workspaces: MyWorkspaces | null;
  /** What is waiting on the viewer, newest first. Empty when signed out or Mission Control couldn't say. `null` on a client navigation, where the live client keeps its own list. */
  needsYou: NeedsYouItem[] | null;
  /** The theme and mode the page rendered in. */
  appearance: ThemePreference;
  /** Whether the person keeps the desktop sidebar collapsed or expanded. */
  sidebar: SidebarChoice;
  build: BuildStamp;
}

/** Runs for every route through the root layout, so it must stay cheap for anonymous visitors. */
export interface ShellLoader {
  readonly load: (event: ShellLoadEvent) => Promise<ShellData>;
}

export type ShellLoadEvent = LinkedWorkspaceLoadEvent &
  Pick<ServerLoadEvent, 'locals'> & {
    cookies: Pick<Cookies, 'get' | 'set'>;
  };

/** Asks Mission Control for the viewer, their workspaces and what is waiting on them, opens the workspace the address names, sends them to the codes step until they've saved recovery codes, renders in their saved appearance and adds the build stamp. The shell still renders when Mission Control is unreachable. */
export class MissionControlShellLoader implements ShellLoader {
  private readonly apiBaseUrl: string;
  private readonly build: BuildStamp;
  private readonly cookieMirror: ThemeCookieMirror = themeCookieMirror;
  private readonly gate: RecoveryCodeGate = recoveryCodeGate;
  private readonly linkedWorkspace: LinkedWorkspace;
  private readonly needsYou: NeedsYouLoader;
  private readonly sidebarCookie: SidebarChoiceCookie = sidebarChoiceCookie;
  private readonly workspaces: WorkspacesLoader;

  constructor(props: ShellLoaderProps) {
    const valid = shellLoaderPropsSchema.parse(props);
    this.apiBaseUrl = valid.apiBaseUrl;
    this.build = valid.build;
    this.linkedWorkspace = new MissionControlLinkedWorkspace({
      apiBaseUrl: valid.apiBaseUrl,
    });
    this.needsYou = new MissionControlNeedsYouLoader({
      apiBaseUrl: valid.apiBaseUrl,
    });
    this.workspaces = new MissionControlWorkspacesLoader({
      apiBaseUrl: valid.apiBaseUrl,
    });
  }

  readonly load = async (event: ShellLoadEvent): Promise<ShellData> => {
    const [viewer, mine, codes, waiting] = await Promise.all([
      this.viewer(event),
      event.locals.hasSessionCookie ? this.workspaces.read(event) : null,
      event.locals.hasSessionCookie ? this.recoveryCodes(event) : null,
      event.locals.hasSessionCookie && !event.isDataRequest
        ? this.needsYou.read(event)
        : [],
    ]);
    const workspaces = viewer === null ? null : mine;
    const recoveryCodes = viewer === null ? null : codes;
    await this.linkedWorkspace.open({ event, workspaces });

    const location = this.gate.redirectFor({
      pathname: event.url.pathname,
      status: recoveryCodes,
    });
    if (location !== null) redirect(303, location);

    event.locals.themePreference = this.cookieMirror.resolve({
      cookies: event.cookies,
      requested: event.locals.themePreference,
      saved: viewer,
    });

    return {
      viewer,
      workspaces,
      recoveryCodes,
      needsYou: this.needsYouFor({ viewer, waiting, event }),
      appearance: event.locals.themePreference,
      sidebar: this.sidebarCookie.parse(
        event.cookies.get(this.sidebarCookie.name),
      ),
      build: this.build,
    };
  };

  /** `null` on a data request for a signed-in viewer, whose live client already holds the list. */
  private needsYouFor(props: {
    viewer: Viewer | null;
    waiting: NeedsYouItem[];
    event: ShellLoadEvent;
  }): NeedsYouItem[] | null {
    if (props.viewer === null) return [];
    return props.event.isDataRequest ? null : props.waiting;
  }

  private async viewer(event: ShellLoadEvent): Promise<Viewer | null> {
    if (!event.locals.hasSessionCookie) return null;

    try {
      return await this.missionControl(event).getViewer();
    } catch (error) {
      console.warn(
        `Mission Control did not return the viewer: ${String(error)}`,
      );
      return null;
    }
  }

  private async recoveryCodes(
    event: ShellLoadEvent,
  ): Promise<RecoveryCodeStatus | null> {
    try {
      return await this.missionControl(event).getRecoveryCodeStatus();
    } catch (error) {
      if (error instanceof MissionControlError && error.status === 401) {
        return null;
      }
      console.warn(
        `Mission Control did not report recovery codes: ${String(error)}`,
      );
      return null;
    }
  }

  private missionControl(event: ShellLoadEvent): HttpMissionControl {
    return new HttpMissionControl({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }
}
