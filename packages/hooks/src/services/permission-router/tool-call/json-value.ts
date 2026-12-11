import type { z } from 'zod';

/** Taken from `z.json()`, so the type is exactly what that schema parses and cannot drift from it. */
export type JsonValue = z.output<ReturnType<typeof z.json>>;
