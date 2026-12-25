import { expect } from '@playwright/test';
import { FieldMappingSection } from '#support/objectives/field-mapping/field-mapping-section.ts';
import { StatusMappingPage } from '#support/settings/status-mapping-page.ts';

/** What a person does with the Priority and due date sections, the same at every width. */
export class FieldMappingScenarios {
  static async readsFieldsOnOpen(): Promise<void> {
    const reads: string[] = [];
    StatusMappingPage.PAGE.on('request', (request) => {
      if (request.url().includes('/field-mapping/fields')) {
        reads.push(request.url());
      }
    });
    await StatusMappingPage.open();

    for (const scope of ['acme-labs', 'FRT', 'NBND']) {
      await expect(StatusMappingPage.tracker(scope)).toContainText(
        'Priority and due date',
      );
    }
    await expect(
      StatusMappingPage.tracker('acme.atlassian.net'),
    ).not.toContainText('Priority and due date');
    expect(reads).toHaveLength(0);

    await FieldMappingScenarios.section('acme-labs').open();

    expect(reads).toHaveLength(1);
  }

  static async mapsOrganizationPriority(): Promise<void> {
    await StatusMappingPage.open();
    const section = FieldMappingScenarios.section('acme-labs');
    await section.open();

    await section.select('Priority field').selectOption({ label: 'Severity' });

    await expect(section.select('Urgent')).toHaveValue('P1');
    await expect(section.select('Medium')).toHaveValue('P2');
    await expect(section.select('Someday')).toHaveValue('none');
    await expect(section.reset('Someday')).toHaveCount(0);

    await section.choose('Someday', 'P3');
    await section.expectStacked('Someday');
    await StatusMappingPage.open();
    await section.open();
    await expect(section.select('Someday')).toHaveValue('P3');

    await section.clear('Someday');

    await expect(section.select('Someday')).toHaveValue('none');
  }

  static async resetsDueDate(): Promise<void> {
    await StatusMappingPage.open();
    const section = FieldMappingScenarios.section('acme-labs');
    await section.open();
    const due = section.select('Date field');
    await expect(due.locator('option').first()).toHaveText('None');
    await expect(due).toHaveValue('');

    await section.choose('Date field', 'Ship by');
    await section.clear('Date field');

    await expect(due).toHaveValue('');
  }

  static async keepsSpacesApart(): Promise<void> {
    await StatusMappingPage.open();
    const nbnd = FieldMappingScenarios.section('NBND');
    const frt = FieldMappingScenarios.section('FRT');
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

    await StatusMappingPage.open();
    await nbnd.open();
    await frt.open();
    await expect(nbnd.select('Priority field')).toHaveValue('priority');
    await expect(nbnd.select('Date field')).toHaveValue('');
    await expect(nbnd.select('P2 soon')).toHaveCount(0);
    await expect(frt.select('Priority field')).toHaveValue('customfield_10001');
    await expect(frt.select('Date field')).toHaveValue('customfield_10002');
  }

  /** Needs a priority field already chosen for `NBND`. */
  static async showsRefusedSave(missionControl: string): Promise<void> {
    await StatusMappingPage.open();
    const section = FieldMappingScenarios.section('NBND');
    await section.open();
    await expect(section.select('Highest')).toHaveValue('P1');
    await StatusMappingPage.PAGE.request.post(
      `${missionControl}/objectives/__stub/fail-field-mapping-change`,
    );

    await section.select('Highest').selectOption('P3');

    await expect(section.row('Highest').getByRole('alert')).toContainText(
      'couldn’t save that',
    );
    await expect(section.select('Highest')).toHaveValue('P1');
    await expect(section.reset('Highest')).toHaveCount(0);
  }

  private static section(scope: string): FieldMappingSection {
    return new FieldMappingSection(StatusMappingPage.tracker(scope));
  }
}
