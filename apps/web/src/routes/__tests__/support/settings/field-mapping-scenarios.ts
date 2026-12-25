import { expect, type Page, type Request } from '@playwright/test';
import { z } from 'zod';
import { phone } from '#support/layout/tap-targets.ts';
import { FieldMappingSection } from '#support/settings/field-mapping-section.ts';
import { StatusMappingPage } from '#support/settings/status-mapping-page.ts';

export const fieldMappingScenariosPropsSchema = z.object({
  page: z.custom<Page>(),
  missionControl: z.url(),
});

/** What a person does with the Priority and due date sections, the same at every width. */
export class FieldMappingScenarios {
  private readonly page: Page;
  private readonly missionControl: string;
  private readonly statusMapping: StatusMappingPage;

  constructor(props: z.input<typeof fieldMappingScenariosPropsSchema>) {
    const parsed = fieldMappingScenariosPropsSchema.parse(props);
    this.page = parsed.page;
    this.missionControl = parsed.missionControl;
    this.statusMapping = new StatusMappingPage({ page: parsed.page });
  }

  async readsFieldsOnOpen(): Promise<void> {
    const reads: string[] = [];
    const record = (request: Request) => {
      if (request.url().includes('/field-mapping/fields')) {
        reads.push(request.url());
      }
    };
    this.page.on('request', record);
    await this.statusMapping.open();

    for (const scope of ['acme-labs', 'FRT', 'NBND']) {
      await expect(this.statusMapping.tracker(scope)).toContainText(
        'Priority and due date',
      );
    }
    await expect(
      this.statusMapping.tracker('acme.atlassian.net'),
    ).not.toContainText('Priority and due date');
    expect(reads).toHaveLength(0);

    await this.section('acme-labs').open();

    expect(reads).toHaveLength(1);
    this.page.off('request', record);
  }

  async mapsOrganizationPriority(): Promise<void> {
    await this.statusMapping.open();
    const section = this.section('acme-labs');
    await section.open();

    await section.select('Priority field').selectOption({ label: 'Severity' });

    await expect(section.select('Urgent')).toHaveValue('P1');
    await expect(section.select('Medium')).toHaveValue('P2');
    await expect(section.select('Someday')).toHaveValue('none');
    await expect(section.reset('Someday')).toHaveCount(0);

    await section.choose('Someday', 'P3');
    await section.expectStacked('Someday');
    await this.statusMapping.open();
    await section.open();
    await expect(section.select('Someday')).toHaveValue('P3');

    await section.clear('Someday');

    await expect(section.select('Someday')).toHaveValue('none');
  }

  async resetsDueDate(): Promise<void> {
    await this.statusMapping.open();
    const section = this.section('acme-labs');
    await section.open();
    const due = section.select('Date field');
    await expect(due.locator('option').first()).toHaveText('None');
    await expect(due).toHaveValue('');

    await section.choose('Date field', 'Ship by');
    await section.clear('Date field');

    await expect(due).toHaveValue('');
  }

  async keepsSpacesApart(): Promise<void> {
    await this.statusMapping.open();
    const nbnd = this.section('NBND');
    const frt = this.section('FRT');
    await nbnd.open();
    await frt.open();

    await nbnd.select('Priority field').selectOption({ label: 'Priority' });
    await expect(nbnd.select('Highest')).toBeEnabled();
    await frt
      .select('Priority field')
      .selectOption({ label: 'Customer impact' });
    await expect(frt.select('P2 soon')).toHaveValue('P2');
    await frt.select('Date field').selectOption({ label: 'Committed date' });
    await expect(frt.reset('Date field')).toBeVisible();

    await this.statusMapping.open();
    await nbnd.open();
    await frt.open();
    await expect(nbnd.select('Priority field')).toHaveValue('priority');
    await expect(nbnd.select('Date field')).toHaveValue('');
    await expect(nbnd.select('P2 soon')).toHaveCount(0);
    await expect(frt.select('Priority field')).toHaveValue('customfield_10001');
    await expect(frt.select('Date field')).toHaveValue('customfield_10002');
  }

  async showsRefusedSave(): Promise<void> {
    await this.statusMapping.open();
    const section = this.section('NBND');
    await section.open();
    await section.select('Priority field').selectOption({ label: 'Priority' });
    await expect(
      this.statusMapping
        .panel()
        .getByRole('status')
        .filter({ hasText: 'Saved the mapping for NBND' }),
    ).toBeVisible();
    await expect(section.select('Highest')).toHaveValue('P1');
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/fail-field-mapping-change`,
    );

    await section.select('Highest').selectOption('P3');

    await expect(section.row('Highest').getByRole('alert')).toContainText(
      'couldn’t save that',
    );
    await expect(section.select('Highest')).toHaveValue('P1');
    await expect(section.reset('Highest')).toHaveCount(0);
  }

  async resetsWhileFieldsUnavailable(): Promise<void> {
    await this.statusMapping.open();
    const section = this.section('acme-labs');
    await section.open();
    await section.choose('Date field', 'Ship by');
    await section.choose('Priority field', 'Severity');
    await this.statusMapping.open();
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/fail-field-mapping-fields`,
    );

    await section.expand();

    const due = section.select('Date field');
    await expect(section.row('Date field').getByRole('alert')).toContainText(
      'Add a Projects token',
    );
    await expect(due).toBeDisabled();
    const priority = section.select('Priority field');
    await expect(priority).toBeDisabled();
    await expect(priority.locator('option:checked')).toHaveText('Severity');
    await expect(section.retry('Priority field')).toBeVisible();
    if (this.page.viewportSize()?.width === phone.width) {
      await section.expectButtonsBelow('Priority field');
    }
    await section.clear('Date field');
    await expect(due).toHaveValue('');
  }

  async keepsSectionsWithoutStatusLists(): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/fail-status-list`,
    );

    await this.page.goto('/settings/status-mapping');

    const panel = this.statusMapping.panel();
    await expect(panel.getByRole('alert')).toContainText(
      'couldn’t list your statuses',
    );
    for (const scope of ['acme-labs', 'FRT', 'NBND']) {
      await expect(this.statusMapping.tracker(scope)).toContainText(
        'Priority and due date',
      );
    }
    await expect(this.statusMapping.tracker('Public launch')).toHaveCount(0);
    await expect(panel).not.toContainText('No statuses yet');
  }

  private section(scope: string): FieldMappingSection {
    return new FieldMappingSection({
      region: this.statusMapping.tracker(scope),
    });
  }
}
