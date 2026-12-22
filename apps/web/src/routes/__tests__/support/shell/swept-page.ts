import type { Locator, Page } from '@playwright/test';

/** A page the shell is checked against. */
export interface SweptPage {
  name: string;
  path: string;
  /** Stub switches this page needs beyond what `SweptStubs` sets. */
  stubs?: string[];
  /** What the page shows once it is filled, so nothing is measured while it loads. */
  content: (page: Page) => Locator[];
}
