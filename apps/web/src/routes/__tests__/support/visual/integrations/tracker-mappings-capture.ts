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
  {
    name: 'mapping-priority-github',
    path: '/settings/integrations/github/acme-labs?tab=priority',
  },
  {
    name: 'mapping-priority-jira',
    path: '/settings/integrations/jira/acme.atlassian.net/NBND?tab=priority',
  },
  {
    name: 'mapping-due-date-github',
    path: '/settings/integrations/github/acme-labs?tab=due-date',
  },
  {
    name: 'mapping-due-date-jira',
    path: '/settings/integrations/jira/acme.atlassian.net/NBND?tab=due-date',
  },
];

/** The GitHub Priority tab before any field is chosen, where labels follow a fixed rule. */
const labelScreens = [
  {
    name: 'mapping-priority-github-labels',
    path: '/settings/integrations/github/acme-labs?tab=priority',
  },
];

/** A priority value placed on each mapping, so both Priority tables show a chip. */
const placed = [
  {
    mapping: githubMappingId,
    changes: [
      {
        path: 'priority',
        data: { field: { id: 'Severity', name: 'Severity' } },
      },
      { path: 'priority/P1', data: { values: ['Sev 1'] } },
      {
        path: 'due-date',
        data: { field: { id: 'Ship date', name: 'Ship date' } },
      },
    ],
  },
  {
    mapping: jiraMappingId,
    changes: [{ path: 'priority/P1', data: { values: ['High'] } }],
  },
];

/**
 * The Mappings panels and each mapping tab at desktop and phone width, the GitHub Priority tab
 * reading both labels and a field, then back to the desktop viewport.
 */
export class TrackerMappingsCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, missionControl } = props;
    await page.request.post(
      `${missionControl}/objectives/__stub/scenario?name=with-jira`,
    );
    for (const id of [githubMappingId, jiraMappingId]) {
      const claimed = await page.request.post(
        `${missionControl}/objectives/__stub/claim-value?id=${id}&stage=review&source=${id === githubMappingId ? 'label&value=status:in-review' : 'status&value=Code+Review'}`,
      );
      expect(claimed.status()).toBe(200);
    }
    const unchosen = await page.request.put(
      `${missionControl}/objectives/mappings/${githubMappingId}/priority`,
      { data: { field: null } },
    );
    expect(unchosen.status()).toBe(200);
    await TrackerMappingsCapture.shoot(props, labelScreens);

    for (const { mapping, changes } of placed) {
      for (const { path, data } of changes) {
        const changed = await page.request.put(
          `${missionControl}/objectives/mappings/${mapping}/${path}`,
          { data },
        );
        expect(changed.status()).toBe(200);
      }
    }

    await TrackerMappingsCapture.shoot(props, screens);
    await page.setViewportSize(desktop);
  }

  private static async shoot(
    props: CaptureProps,
    shown: typeof screens,
  ): Promise<void> {
    const { page, testInfo } = props;
    for (const { suffix, viewport } of widths) {
      await page.setViewportSize(viewport);
      for (const screen of shown) {
        await page.goto(screen.path);
        const unmapped = page.getByText(/\d+ unmapped/u);
        const field = page.getByRole('combobox', { name: / field$/u });
        await expect(unmapped.or(field).first()).toBeVisible();
        await ScreenShot.attach({
          page,
          name: `${screen.name}${suffix}-${props.name}.png`,
          testInfo,
        });
      }
    }
  }
}
