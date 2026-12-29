import { describe, expect, it } from 'vitest';
import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
import {
  settingsGroups,
  settingsSection,
  SettingsSections,
} from '#lib/settings/settings-sections.ts';

describe('settingsGroups', () => {
  it('lists the groups and sections the sidebar shows', () => {
    expect(
      settingsGroups.map((group) => [
        group.label,
        group.sections.map((section) => section.label),
      ]),
    ).toEqual([
      ['Account', ['Profile', 'Security']],
      ['Workspace', ['General', 'Members', 'Invites', 'Budgets']],
      ['Integrations', ['GitHub', 'Jira']],
      ['GitHub feed', ['Watched checks', 'Review bots', 'Ticket links']],
      [
        'Agents',
        [
          'Agents',
          'Service accounts',
          'Benches',
          'Tasks',
          'Session summaries',
          'Claude tokens',
        ],
      ],
      ['Mentions', ['Filtered mentions']],
      ['Diagnostics', ['Needs you diagnostics']],
      ['Briefings', ['Spend']],
    ]);
  });

  it('gives every section its own URL under /settings', () => {
    const hrefs = settingsGroups.flatMap((group) =>
      group.sections.map((section) => section.href),
    );

    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(hrefs.every((href) => href.startsWith('/settings/'))).toBe(true);
  });
});

describe('SettingsSections', () => {
  it('opens on the first section', () => {
    expect(SettingsSections.first().href).toBe('/settings/profile');
  });

  it('declares the Settings href the account menu links to', () => {
    expect(settingsSection.href).toBe('/settings');
  });

  it('marks a section current on a page beneath it, as the nav does', () => {
    expect(
      SettingsSections.isCurrent({
        pathname: '/settings/watched-checks/acme-labs/web',
        href: '/settings/watched-checks',
      }),
    ).toBe(true);
    expect(
      SettingsSections.isCurrent({
        pathname: '/settings/watched-checksum',
        href: '/settings/watched-checks',
      }),
    ).toBe(false);
  });

  it('names the section a URL falls in, and none for a path outside them', () => {
    expect(SettingsSections.current('/settings/watched-checks')?.label).toBe(
      'Watched checks',
    );
    expect(SettingsSections.current('/elsewhere')).toBeUndefined();
  });

  it.each([
    ['/settings/workspace', 'General'],
    ['/settings/workspace/new', 'General'],
    ['/settings/workspace/members', 'Members'],
    ['/settings/workspace/invites', 'Invites'],
    ['/settings/workspace/budgets', 'Budgets'],
    ['/settings/integrations/github', 'GitHub'],
    ['/settings/integrations/github/acme-labs', 'GitHub'],
    ['/settings/integrations/jira', 'Jira'],
  ])('puts %s under %s', (pathname, label) => {
    expect(SettingsSections.current(pathname)?.label).toBe(label);
  });

  it('recognises a section by its URL, trailing slash aside', () => {
    expect(
      SettingsSections.isCurrent({
        pathname: '/settings/security/',
        href: '/settings/security',
      }),
    ).toBe(true);
    expect(
      SettingsSections.isCurrent({
        pathname: '/settings/security',
        href: '/settings/profile',
      }),
    ).toBe(false);
  });
});

describe('SettingsSections.visible', () => {
  const acting = (permissions: string[], activeWorkspaceId = 'w1') => ({
    workspaces: [{ id: 'w1', name: 'Engines', role: 'member', permissions }],
    activeWorkspaceId,
  });
  const listed = (workspaces: MyWorkspaces | null) =>
    SettingsSections.visible(workspaces)
      .find((group) => group.label === 'Workspace')
      ?.sections.map((section) => section.label);

  it('shows Invites when the active workspace grants managing them', () => {
    expect(listed(acting(['invites:manage']))).toEqual([
      'General',
      'Members',
      'Invites',
      'Budgets',
    ]);
  });

  it.each([
    ['the permission is missing', acting(['settings:edit'])],
    ['another workspace is active', acting(['invites:manage'], 'w2')],
    ['the workspaces are unknown', null],
  ])('leaves Invites out when %s', (_why, workspaces) => {
    expect(listed(workspaces)).toEqual(['General', 'Members', 'Budgets']);
  });
});
