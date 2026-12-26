import type { Locator } from '@playwright/test';

/** One tracker's part of the panel that lists what Dash follows. */
export class FollowPanel {
  static githubAccount(panel: Locator, account: string): Locator {
    return panel
      .getByRole('list', { name: 'GitHub connections to follow from' })
      .getByRole('listitem')
      .filter({ has: panel.page().getByText(account, { exact: true }) });
  }

  static jira(panel: Locator): Locator {
    return panel.getByRole('group', { name: 'Jira', exact: true });
  }
}
