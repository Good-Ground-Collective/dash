import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import {
  githubMappingId,
  jiraMappingId,
} from '#support/objectives/tracker-mappings/stub-mappings.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

const widths = [
  { suffix: '', viewport: desktop },
  { suffix: '-390', viewport: phone },
];

const screens = [
  { name: 'mappings-list-github', path: '/settings/integrations/github' },
  { name: 'mappings-list-jira', path: '/settings/integrations/jira' },
  {
    name: 'mapping-statuses-github',
    path: '/settings/integrations/github/acme-labs',
  },
  {
    name: 'mapping-statuses-jira',
    path: '/settings/integrations/jira/acme.atlassian.net/NBND',
  },
];

/**
 * The Mappings panels and the Statuses tabs at desktop and phone width, then back to the desktop
 * viewport.
 */
export class TrackerMappingsCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo, missionControl } = props;
    await page.request.post(
      `${missionControl}/objectives/__stub/scenario?name=with-jira`,
    );
    for (const id of [githubMappingId, jiraMappingId]) {
      const claimed = await page.request.post(
        `${missionControl}/objectives/__stub/claim-value?id=${id}&stage=review&source=${id === githubMappingId ? 'label&value=status:in-review' : 'status&value=Code+Review'}`,
      );
      expect(claimed.status()).toBe(200);
    }

    for (const { suffix, viewport } of widths) {
      await page.setViewportSize(viewport);
      for (const screen of screens) {
        await page.goto(screen.path);
        await expect(page.getByText(/\d+ unmapped/u).first()).toBeVisible();
        await ScreenShot.attach({
          page,
          name: `${screen.name}${suffix}-${props.name}.png`,
          testInfo,
        });
      }
    }
    await page.setViewportSize(desktop);
  }
}
