import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';

/**
 * Two workspaces whose clocks are 25 hours apart, so at `atTheTurn` it is already December in
 * `ahead` and still November in `behind`.
 */
export class WorkspacesADayApart {
  static readonly AHEAD = 'f0000000-0000-4000-8000-00000000000a';
  static readonly BEHIND = 'f0000000-0000-4000-8000-00000000000b';
  static readonly AT_THE_TURN = new Date('2026-12-01T04:00:00Z');
  /** Local midnight on 1 November in `ahead`, the start of its previous budget month. */
  static readonly AHEAD_KEEPS_FROM = new Date('2026-10-31T10:00:00Z');
  /** Local midnight on 1 October in `behind`, the start of its previous budget month. */
  static readonly BEHIND_KEEPS_FROM = new Date('2026-10-01T11:00:00Z');

  static deployment() {
    return {
      workspaces: {
        ids: async () => [
          WorkspacesADayApart.AHEAD,
          WorkspacesADayApart.BEHIND,
        ],
      },
      workspaceTimeZones: new FixedWorkspaceTimeZones({
        zones: {
          [WorkspacesADayApart.AHEAD]: 'Pacific/Kiritimati',
          [WorkspacesADayApart.BEHIND]: 'Pacific/Pago_Pago',
        },
      }),
    };
  }
}
