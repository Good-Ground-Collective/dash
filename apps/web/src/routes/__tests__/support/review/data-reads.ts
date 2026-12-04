import type { Page, Request } from '@playwright/test';

/** Counts the times the page asked SvelteKit for its data again, which is what `invalidateAll()` does. */
export class DataReads {
  private reads = 0;
  private readonly page: Page;
  private readonly seen: (request: Request) => void;

  constructor(props: { page: Page }) {
    this.page = props.page;
    this.seen = (request) => {
      if (request.url().includes('__data.json')) this.reads += 1;
    };
    this.page.on('request', this.seen);
  }

  count(): number {
    return this.reads;
  }

  stop(): void {
    this.page.off('request', this.seen);
  }
}
