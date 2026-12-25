import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
import { NavItems } from '#lib/shell/nav-items.ts';

export interface SettingsSection {
  label: string;
  href: string;
  /** What the active workspace must let the person do for the section to show. Absent for one everybody sees. */
  permission?: string;
}

/** A list that always has a first member, so "the first section" needs no fallback. */
type NonEmpty<T> = readonly [T, ...T[]];

export interface SettingsGroup {
  label: string;
  sections: NonEmpty<SettingsSection>;
}

/** Settings itself, which the account menu links to. `/settings` opens the first section. */
export const settingsSection: SettingsSection = {
  label: 'Settings',
  href: '/settings',
};

/** Service accounts, which the account menu also links to. */
export const serviceAccountsSection: SettingsSection = {
  label: 'Service accounts',
  href: '/settings/service-accounts',
};

/** Connections, where GitHub's round trip from "Add another account" comes back to. */
export const githubConnectionsSection: SettingsSection = {
  label: 'Connections',
  href: '/settings/github',
};

export const settingsGroups: NonEmpty<SettingsGroup> = [
  {
    label: 'Account',
    sections: [
      { label: 'Profile', href: '/settings/profile' },
      { label: 'Security', href: '/settings/security' },
    ],
  },
  {
    label: 'Workspace',
    sections: [
      {
        label: 'Invites',
        href: '/settings/workspace/invites',
        permission: 'invites:manage',
      },
    ],
  },
  {
    label: 'GitHub',
    sections: [
      githubConnectionsSection,
      { label: 'Watched checks', href: '/settings/watched-checks' },
      { label: 'Review bots', href: '/settings/review-bots' },
      { label: 'Ticket links', href: '/settings/ticket-links' },
    ],
  },
  {
    label: 'Jira',
    sections: [{ label: 'Sites', href: '/settings/jira' }],
  },
  {
    label: 'Objectives',
    sections: [{ label: 'Status mapping', href: '/settings/status-mapping' }],
  },
  {
    label: 'Agents',
    sections: [
      { label: 'Agents', href: '/settings/agents' },
      serviceAccountsSection,
      { label: 'Benches', href: '/settings/benches' },
      { label: 'Tasks', href: '/settings/tasks' },
      { label: 'Session summaries', href: '/settings/summaries' },
      { label: 'Claude tokens', href: '/settings/claude-tokens' },
    ],
  },
  {
    label: 'Mentions',
    sections: [
      { label: 'Filtered mentions', href: '/settings/filtered-mentions' },
    ],
  },
  {
    label: 'Diagnostics',
    sections: [
      {
        label: 'Needs you diagnostics',
        href: '/settings/needs-you-diagnostics',
      },
    ],
  },
  {
    label: 'Briefings',
    sections: [{ label: 'Spend', href: '/settings/briefings' }],
  },
];

/** Where the sections sit and which one a URL falls in. */
export class SettingsSections {
  /** The section `/settings` opens on. */
  static first(): SettingsSection {
    return settingsGroups[0].sections[0];
  }

  /** The groups the sidebar and the phone's section list show: a section needing a permission shows only when the active workspace grants it, and a group left empty is left out. */
  static visible(
    workspaces: MyWorkspaces | null,
  ): { label: string; sections: SettingsSection[] }[] {
    const granted =
      workspaces?.workspaces.find(
        ({ id }) => id === workspaces.activeWorkspaceId,
      )?.permissions ?? [];

    return settingsGroups
      .map(({ label, sections }) => ({
        label,
        sections: sections.filter(
          ({ permission }) =>
            permission === undefined || granted.includes(permission),
        ),
      }))
      .filter((group) => group.sections.length > 0);
  }

  /** Whether `pathname` is the section at `href` or a page under it, as `NavItems.isCurrent` reads it. */
  static isCurrent(props: { pathname: string; href: string }): boolean {
    return NavItems.isCurrent(props);
  }

  /** The section `pathname` falls in, or `undefined` for a path that is none of them. */
  static current(pathname: string): SettingsSection | undefined {
    return settingsGroups
      .flatMap((group) => group.sections)
      .find((section) =>
        SettingsSections.isCurrent({ pathname, href: section.href }),
      );
  }
}
