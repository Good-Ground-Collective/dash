import type { JsonBody } from '#src/workspaces/__tests__/support/isolation/json-body.ts';

export interface JsonObject {
  readonly [name: string]: JsonBody;
}
