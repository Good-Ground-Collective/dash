import { expect, type Locator, type Page } from '@playwright/test';
import { settingsGroups } from '#lib/settings/settings-sections.ts';
import { StubSwitches } from './stub-switches.ts';
import type { SweptPage } from './swept-page.ts';

/** A line each Settings section shows once it is filled. A section missing here is still swept, once its heading shows. */
const settingsContent = new Map<string, (section: Locator) => Locator>([
  ['/settings/profile', (section) => section.getByText('ada@example.com')],
  ['/settings/security', (section) => section.getByText('Spare phone')],
  ['/settings/github', (section) => section.getByText('night-shift').first()],
  [
    '/settings/watched-checks',
    (section) => section.getByRole('row', { name: /acme-labs\/web/u }),
  ],
  [
    '/settings/review-bots',
    (section) => section.getByText('acme-review-bot').first(),
  ],
  [
    '/settings/ticket-links',
    (section) => section.getByText('PLATFORM_').first(),
  ],
  [
    '/settings/jira',
    (section) =>
      section.getByText('acme-synthetic-engineering-platform').first(),
  ],
  [
    '/settings/status-mapping',
    (section) => section.getByRole('combobox').first(),
  ],
  [
    '/settings/agents',
    (section) => section.getByRole('link', { name: /Night shift reviewer/u }),
  ],
  [
    '/settings/service-accounts',
    (section) => section.getByText('on the desk').first(),
  ],
  ['/settings/benches', (section) => section.getByText('studio-mac').first()],
  ['/settings/tasks', (section) => section.getByRole('radio').first()],
  [
    '/settings/summaries',
    (section) => section.getByText('One-line summaries are on.'),
  ],
  [
    '/settings/workspace',
    (section) =>
      section.getByRole('heading', { name: 'Good Ground Collective' }),
  ],
  [
    '/settings/workspace/members',
    (section) => section.getByText('Grace Hopper'),
  ],
  ['/settings/workspace/invites', (section) => section.getByText('No invites')],
  [
    '/settings/claude-tokens',
    (section) => section.getByText('Night shift laptop'),
  ],
  [
    '/settings/filtered-mentions',
    (section) => section.getByText('Could you review the cart change'),
  ],
  [
    '/settings/needs-you-diagnostics',
    (section) => section.getByText('acme-widgets/storefront · ci'),
  ],
  [
    '/settings/briefings',
    (section) => section.getByText('Mentions: $0.42 of $5 this month'),
  ],
]);

/** Every page the shell is checked against, by group. */
export class SweptPages {
  static readonly HOME: SweptPage = {
    name: 'home',
    path: '/',
    content: (page) => [
      page
        .getByRole('region', { name: 'Needs you', exact: true })
        .locator('li.item')
        .first(),
      page
        .getByRole('region', { name: 'Today’s focus', exact: true })
        .getByRole('button')
        .first(),
      page
        .getByRole('region', { name: 'Since yesterday', exact: true })
        .getByRole('button')
        .first(),
      page
        .getByRole('region', { name: 'Agents now', exact: true })
        .getByRole('listitem')
        .first(),
      page
        .getByRole('region', { name: 'Benches', exact: true })
        .getByRole('listitem')
        .first(),
    ],
  };

  static readonly AGENTS: SweptPage = {
    name: 'agents',
    path: '/agents',
    content: (page) => [
      page.locator('li.session').first(),
      page.getByText('Waiting on you').first(),
    ],
  };

  static readonly OBJECTIVE: SweptPage = {
    name: 'objective-initiative',
    path: '/objectives/PVT_launch?tab=mission',
    content: (page) => [
      page.getByRole('heading', { level: 1, name: 'Public launch' }),
      page
        .getByRole('region', { name: 'Mission', exact: true })
        .getByRole('list', { name: 'Wave 1 tickets' }),
    ],
  };

  static readonly GITHUB_REVIEW: SweptPage = {
    name: 'github',
    path: '/github',
    content: (page) => [page.locator('.queue[data-ready] li').first()],
  };

  static readonly GITHUB_MINE: SweptPage = {
    name: 'github-mine',
    path: '/github?tab=mine',
    content: (page) => [page.locator('.group-panel').nth(1)],
  };

  static readonly WATCHED_CHECKS: SweptPage = SweptPages.section(
    '/settings/watched-checks',
  );

  static readonly MAIN: SweptPage[] = [
    SweptPages.HOME,
    {
      name: 'objectives',
      path: '/objectives',
      content: (page) => [
        page.getByRole('link', { name: 'Public launch' }).first(),
      ],
    },
    SweptPages.OBJECTIVE,
    {
      name: 'objective-epic',
      path: '/objectives/E_passkeys?tab=mission',
      stubs: ['/objectives/__stub/mission?name=waiting'],
      content: (page) => [
        page.getByRole('heading', { level: 1, name: 'Sign-in with passkeys' }),
        page.getByRole('region', { name: 'Mission', exact: true }),
      ],
    },
    {
      name: 'tasks',
      path: '/tasks',
      content: (page) => [
        page
          .getByRole('list', { name: 'Research threads' })
          .getByRole('listitem')
          .first(),
      ],
    },
    {
      name: 'task-thread',
      path: '/tasks/20000000-0000-4000-8000-000000000001',
      content: (page) => [page.getByRole('article').first()],
    },
    SweptPages.AGENTS,
    {
      name: 'artifacts',
      path: '/artifacts',
      content: (page) => [
        page.getByRole('link', { name: /Settings page/u }).first(),
      ],
    },
    {
      name: 'artifact-compare',
      path: '/artifacts/d0000000-0000-4000-8000-000000000051',
      content: (page) => [
        page.locator('[data-part="studio-frame"]').nth(1),
        page.frameLocator('iframe').first().locator('body'),
      ],
    },
  ];

  static readonly GITHUB: SweptPage[] = [
    SweptPages.GITHUB_REVIEW,
    SweptPages.GITHUB_MINE,
    {
      name: 'github-assigned',
      path: '/github?tab=assigned',
      content: (page) => [page.locator('.group-panel a').first()],
    },
    {
      name: 'github-ci',
      path: '/github?tab=ci',
      stubs: ['/integrations/github/__stub/feed?name=ci-states'],
      content: (page) => [
        page.getByRole('button', {
          name: 'acme-labs/web: Deploy to Staging failing',
        }),
      ],
    },
    {
      name: 'pull-request',
      path: `/github/pulls/${encodeURIComponent('acme-labs/api/pull/405')}`,
      stubs: [
        '/integrations/github/__stub/feed?name=populated',
        '/integrations/github/__stub/pull-details?name=normal',
      ],
      content: (page) => [page.getByRole('group', { name: 'Review' })],
    },
  ];

  static readonly BENCHES: SweptPage[] = [
    {
      name: 'benches',
      path: '/benches',
      content: (page) => [
        page.getByRole('article').first(),
        page.getByRole('table').first(),
      ],
    },
    {
      name: 'bench',
      path: '/benches/studio-mac',
      content: (page) => [
        page.getByRole('heading', { level: 1, name: 'Studio Mac' }),
        page.getByRole('region', { name: 'Right now' }),
      ],
    },
  ];

  static settings(): SweptPage[] {
    return settingsGroups
      .flatMap((group) => group.sections)
      .map(({ href }) => SweptPages.section(href));
  }

  /** Opens `swept` and waits until it shows its content. */
  static async open(props: {
    page: Page;
    missionControl: string;
    swept: SweptPage;
  }): Promise<void> {
    const { page, swept } = props;
    for (const path of swept.stubs ?? []) {
      await StubSwitches.post({ ...props, path });
    }
    await page.goto(swept.path);
    for (const content of swept.content(page)) {
      await expect(content, swept.name).toBeVisible();
    }
    await page.evaluate(async () => document.fonts.ready);
  }

  private static section(href: string): SweptPage {
    const swept: SweptPage = {
      name: href.slice(1).replaceAll('/', '-'),
      path: href,
      content: (page) => {
        const section = page.locator('.settings > .section');
        const filled = settingsContent.get(href)?.(section);
        return [section.getByRole('heading').first(), filled ?? section];
      },
    };
    if (href === '/settings/status-mapping') {
      swept.stubs = ['/objectives/__stub/scenario?name=with-jira'];
    }
    return swept;
  }
}
