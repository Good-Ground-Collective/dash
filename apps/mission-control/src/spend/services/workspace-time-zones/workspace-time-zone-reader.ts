import { z } from 'zod';

import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const settingsWorkspaceTimeZoneReaderPropsSchema = z.object({
  settings: z.custom<Pick<WorkspaceSettings, 'effective'>>(),
});

/** A workspace's budget month follows the time zone of the workspace. */
export interface WorkspaceTimeZoneReader {
  /** The zone the workspace chose, else the one its settings default to. */
  zone(props: { workspaceId: string }): Promise<string>;
}

export class SettingsWorkspaceTimeZoneReader implements WorkspaceTimeZoneReader {
  private readonly settings: Pick<WorkspaceSettings, 'effective'>;

  constructor(
    props: z.input<typeof settingsWorkspaceTimeZoneReaderPropsSchema>,
  ) {
    this.settings =
      settingsWorkspaceTimeZoneReaderPropsSchema.parse(props).settings;
  }

  async zone(props: { workspaceId: string }): Promise<string> {
    const { effective } = await this.settings.effective(props);
    return effective.timeZone;
  }

  /** Reads each workspace's zone from the settings the workspaces module holds. */
  static on(workspaces: {
    settings(): Pick<WorkspaceSettings, 'effective'>;
  }): SettingsWorkspaceTimeZoneReader {
    return new SettingsWorkspaceTimeZoneReader({
      settings: workspaces.settings(),
    });
  }
}
