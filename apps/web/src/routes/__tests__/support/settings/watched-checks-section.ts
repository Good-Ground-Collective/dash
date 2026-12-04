import { expect, type Page } from '@playwright/test';

let boundPage: Page;
let boundMissionControl = '';

/** Finds the pieces of Settings → Watched checks and drives the stub's feed. */
export class Section {
  static use(props: { page: Page; missionControl: string }): void {
    boundPage = props.page;
    boundMissionControl = props.missionControl;
  }

  static async open(scenario = 'populated'): Promise<void> {
    await boundPage.request.post(
      `${boundMissionControl}/api/auth/__stub/reset`,
    );
    await boundPage.request.post(
      `${boundMissionControl}/api/auth/__stub/sign-in`,
    );
    await boundPage.request.post(
      `${boundMissionControl}/integrations/github/__stub/feed?name=${scenario}`,
    );
    await boundPage.goto('/settings/watched-checks');
  }

  static rules() {
    return boundPage.getByRole('region', { name: 'Watch rules' });
  }

  static repos() {
    return boundPage.getByRole('region', { name: 'Repos', exact: true });
  }

  static row(repository: string) {
    return Section.repos().getByRole('row', {
      name: new RegExp(repository, 'u'),
    });
  }

  static filter(name: string) {
    return Section.repos().getByRole('button', {
      name: new RegExp(`^${name}`, 'u'),
    });
  }

  static notice() {
    return Section.repos().getByRole('status');
  }

  static dialog() {
    return boundPage.getByRole('dialog');
  }

  static choice(props: {
    check: string;
    answer: 'Rules' | 'Watch' | 'Ignore';
  }) {
    return Section.dialog()
      .getByRole('group', { name: `Watching ${props.check}` })
      .getByRole('radio', { name: props.answer });
  }

  static async edit(repository: string): Promise<void> {
    await Section.row(repository)
      .getByRole('button', { name: `Edit ${repository}` })
      .click();
    await expect(Section.dialog()).toBeVisible();
  }

  static async overflow(): Promise<number> {
    return boundPage.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}
