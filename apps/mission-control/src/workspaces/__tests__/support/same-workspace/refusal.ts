import { expect } from 'vitest';

/** The error drizzle wraps around what Postgres said when it refused a write. */
export class Refusal {
  static saying(message: string) {
    return { cause: { message: expect.stringContaining(message) } };
  }
}
