import { layeredBody } from '#src/bodies/layered-body.js';

/** Every body format with its current schema and version. The JSON Schema generator walks this list. */
export const bodyFormatRegistry = [layeredBody] as const;

export type RegisteredBodyFormat = (typeof bodyFormatRegistry)[number];
