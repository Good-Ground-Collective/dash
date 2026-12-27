import { expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';

export const trackerMappingPagePropsSchema = z.object({
  page: z.custom<Page>(),
});

/** A mapping page as a person placing tracker values sees it. */
export class TrackerMappingPage {
  private readonly page: Page;

  constructor(props: z.input<typeof trackerMappingPagePropsSchema>) {
    this.page = trackerMappingPagePropsSchema.parse(props).page;
  }

  /** The rows of the GitHub page's Mappings panel. */
  listed(): Locator {
    return this.page
      .getByRole('list', { name: 'GitHub mappings' })
      .getByRole('listitem');
  }

  tab(name: string): Locator {
    return this.page
      .getByRole('navigation', { name: 'Mapping views' })
      .getByRole('link', { name: new RegExp(`^${name}`, 'u') });
  }

  statuses(): Locator {
    return this.page.getByRole('region', { name: 'Statuses' });
  }

  priority(): Locator {
    return this.page.getByRole('region', { name: 'Priority' });
  }

  field(tracker: 'GitHub' | 'Jira'): Locator {
    return this.page.getByRole('combobox', { name: `${tracker} field` });
  }

  /** Every button that would add a value to a row or remove one from it. */
  editors(): Locator {
    return this.page.getByRole('button', { name: /^(?:Add a value|Remove) /u });
  }

  values(stage: string): Locator {
    return this.page
      .getByRole('list', { name: `${stage} values` })
      .getByRole('listitem');
  }

  add(stage: string): Locator {
    return this.page.getByRole('button', { name: `Add a value to ${stage}` });
  }

  option(value: string): Locator {
    return this.page.getByRole('button', {
      name: new RegExp(`^${value} \\d+ tickets?$`, 'u'),
    });
  }

  remove(stage: string, value: string): Locator {
    return this.page.getByRole('button', {
      name: `Remove ${value} from ${stage}`,
    });
  }

  source(stage: string): Locator {
    return this.page.getByRole('combobox', { name: `${stage} source` });
  }

  async place(stage: string, value: string): Promise<void> {
    await expect(this.add(stage)).toBeEnabled();
    await this.add(stage).click();
    await this.option(value).click();
  }
}
