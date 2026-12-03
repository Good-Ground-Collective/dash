import type { Page, TestInfo } from '@playwright/test';

/** What a visual capture needs to drive the app and attach its screenshots. */
export interface CaptureProps {
  page: Page;
  missionControl: string;
  name: string;
  testInfo: TestInfo;
}
