import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
import { NavItems } from '#lib/shell/nav-items.ts';
import { ActiveWorkspace } from '#lib/workspaces/active-workspace.ts';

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

/** GitHub's integration page, where its round trip from "Add another account" comes back to. */
export const githubIntegrationSection: SettingsSection = {
  label: 'GitHub',
  href: '/settings/integrations/github',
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
      { label: 'General', href: '/settings/workspace' },
      { label: 'Members', href: '/settings/workspace/members' },
      {
        label: 'Invites',
        href: '/settings/workspace/invites',
        permission: 'invites:manage',
      },
    ],
  },
  {
    label: 'Integrations',
    sections: [
      githubIntegrationSection,
      { label: 'Jira', href: '/settings/integrations/jira' },
    ],
  },
  {
    label: 'GitHub feed',
    sections: [
      { label: 'Watched checks', href: '/settings/watched-checks' },
      { label: 'Review bots', href: '/settings/review-bots' },
      { label: 'Ticket links', href: '/settings/ticket-links' },
    ],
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
    return settingsGroups
      .map(({ label, sections }) => ({
        label,
        sections: sections.filter(
          ({ permission }) =>
            permission === undefined ||
            ActiveWorkspace.permits(workspaces, permission),
        ),
      }))
      .filter((group) => group.sections.length > 0);
  }

  /** Whether `pathname` is the section at `href` or a page under it, as `NavItems.isCurrent` reads it. */
  static isCurrent(props: { pathname: string; href: string }): boolean {
    return NavItems.isCurrent(props);
  }

  /** The section `pathname` falls in, the deepest when one section's pages hold another's, or `undefined` for a path that is none of them. */
  static current(pathname: string): SettingsSection | undefined {
    return settingsGroups
      .flatMap((group) => group.sections)
      .filter((section) =>
        SettingsSections.isCurrent({ pathname, href: section.href }),
      )
      .toSorted((a, b) => b.href.length - a.href.length)[0];
  }
}
