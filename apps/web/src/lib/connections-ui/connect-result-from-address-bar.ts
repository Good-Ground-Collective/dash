import { tick } from 'svelte';
import { replaceState } from '$app/navigation';
import { page } from '$app/state';
import {
  type ConnectResult,
  ConnectResults,
} from '#lib/connections/connect-results.ts';

/** What the round trip to GitHub did, as it arrives in the address bar. */
export class ConnectResultFromAddressBar {
  /**
   * Hands the result to `show` once the page has mounted, so the banner's live region fills
   * after it exists and is read out. The result leaves the URL so a reload doesn't show it again.
   */
  static show(show: (result: ConnectResult | null) => void): void {
    const url = new URL(page.url.href);
    const found = ConnectResults.fromUrl(url);
    const clean = ConnectResults.withoutResult(url);
    if (clean !== null) replaceState(clean, page.state);
    void tick().then(() => {
      show(found);
    });
  }
}
