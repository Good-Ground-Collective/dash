import { expect, type Locator, type Page } from '@playwright/test';

const minimumTapTarget = 44;

const pageControls =
  'main a, main button, main input, main select, header a, header button';

/** Drives the stub's objectives and finds things on the Objectives page. */
export class ObjectivesPageDriver {
  constructor(private readonly props: { page: Page; missionControl: string }) {}

  private get page(): Page {
    return this.props.page;
  }

  /** Asserts the collapsed description body shows six lines of text, give or take one, once the gaps between its blocks are set aside. */
  async expectSixLinesShown(description: Locator): Promise<void> {
    const measured = await description
      .locator(':scope > div')
      .evaluate((body) => {
        const bottom = body.getBoundingClientRect().bottom;
        const blocks = body.querySelector('[data-part="question-context"] > *');
        const shown = [...(blocks?.children ?? [])].filter(
          (block) => block.getBoundingClientRect().top < bottom - 1,
        );
        const gap =
          Number.parseFloat(getComputedStyle(blocks ?? body).rowGap) || 0;
        return {
          textHeight:
            body.getBoundingClientRect().height - gap * (shown.length - 1),
          lineHeight: Number.parseFloat(getComputedStyle(body).lineHeight),
        };
      });
    expect(
      Math.abs(measured.textHeight - 6 * measured.lineHeight),
    ).toBeLessThanOrEqual(measured.lineHeight);
  }

  async scenario(name: string): Promise<void> {
    await this.page.request.post(
      `${this.props.missionControl}/objectives/__stub/scenario?name=${name}`,
    );
  }

  async connectGithub(): Promise<void> {
    for (const stub of ['scenario?name=linked', 'feed?name=populated']) {
      await this.page.request.post(
        `${this.props.missionControl}/integrations/github/__stub/${stub}`,
      );
    }
  }

  /** Opens `/objectives`, first forgetting any filter an earlier test left saved. */
  async open(query = ''): Promise<void> {
    await this.page.request.post(
      `${this.props.missionControl}/objectives/__stub/clear-filter`,
    );
    await this.page.goto(`/objectives${query}`);
    await expect(
      this.page.getByRole('heading', { level: 1, name: 'Objectives' }),
    ).toBeVisible();
  }

  main(): Locator {
    return this.page.getByRole('region', { name: 'Objectives', exact: true });
  }

  initiativeTitles(): Locator {
    return this.main()
      .getByRole('region', { name: 'Initiatives' })
      .getByRole('heading', { level: 3 });
  }

  epics(initiative: string): Locator {
    return this.page.getByRole('list', { name: `Epics in ${initiative}` });
  }

  epicToggle(title: string): Locator {
    return this.main().getByRole('button').filter({ hasText: title });
  }

  /** The whole epic row: its title link, pills and toggle. */
  epicRow(title: string): Locator {
    return this.main().locator('li.epic').filter({ hasText: title });
  }

  filterButton(): Locator {
    return this.main().getByRole('button', { name: /^Filter/u });
  }

  filterPopover(): Locator {
    return this.page.getByRole('dialog', { name: 'Filter objectives' });
  }

  filterSheet(): Locator {
    return this.page.getByRole('dialog', { name: 'Filter', exact: true });
  }

  removeButtons(): Locator {
    return this.main().getByRole('button', { name: /^Remove /u });
  }

  syncLine(): Locator {
    return this.main().getByRole('button', { name: /^GitHub · / });
  }

  /** Ticks or unticks one checkbox in the Filter popover, opening it first when it is shut. */
  async toggle(group: string, option: string): Promise<void> {
    const popover = this.filterPopover();
    if (!(await popover.isVisible())) {
      await this.filterButton().click();
    }
    await popover
      .getByRole('group', { name: group })
      .getByRole('checkbox', { name: option })
      .click();
  }

  async openMenu(title: string): Promise<Locator> {
    await this.page.getByRole('button', { name: `Change ${title}` }).click();
    return this.page.getByRole('dialog');
  }

  /** Visible matching controls shorter than a finger's tap target, named by their text. */
  async smallControls(selector = pageControls): Promise<string[]> {
    return this.page.evaluate(
      ({ minimum, scope }) => {
        const controls = document.querySelectorAll<HTMLElement>(scope);
        return [...controls].flatMap((control) => {
          const box = control.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) return [];
          if (control.closest('.visually-hidden') !== null) return [];
          return box.height + 0.5 >= minimum
            ? []
            : [
                `${control.tagName.toLowerCase()} "${(control.textContent ?? '').trim().slice(0, 40)}" ${String(Math.round(box.height))}px`,
              ];
        });
      },
      { minimum: minimumTapTarget, scope: selector },
    );
  }
}
