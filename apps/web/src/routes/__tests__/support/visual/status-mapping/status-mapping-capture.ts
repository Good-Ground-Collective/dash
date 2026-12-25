import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { FieldMappingSection } from '#support/objectives/field-mapping/field-mapping-section.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/** The Status mapping page with an organization's and a space's mapping open, then on a phone. */
export class StatusMappingCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo } = props;
    await page.request.post(
      `${props.missionControl}/objectives/__stub/scenario?name=with-jira`,
    );

    for (const [view, viewport] of [
      ['desktop', desktop],
      ['390', phone],
    ] as const) {
      await page.setViewportSize(viewport);
      await page.goto('/settings/status-mapping');
      const panel = page.getByRole('region', {
        name: 'Status mapping',
        exact: true,
      });
      for (const scope of ['acme-labs', 'NBND']) {
        const section = new FieldMappingSection(
          panel.getByRole('region', { name: scope, exact: true }),
        );
        await section.open();
        const field = section.select('Priority field');
        await field.selectOption({ index: 1 });
        await expect(section.reset('Priority field')).toBeVisible();
      }
      await ScreenShot.attach({
        page,
        name: `status-mapping-${view}-${props.name}.png`,
        testInfo,
      });
    }
    await page.setViewportSize(desktop);
  }
}
