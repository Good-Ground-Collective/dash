import { isRedirect } from '@sveltejs/kit';
import { expect } from 'vitest';

export class RedirectCatcher {
  static async location(load: Promise<unknown>): Promise<string | null> {
    try {
      await load;
      return null;
    } catch (thrown) {
      if (!isRedirect(thrown)) throw thrown;
      expect(thrown.status).toBe(303);
      return thrown.location;
    }
  }
}
