import { beforeEach, describe } from 'vitest';

import { InMemoryTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mappings.ts';
import { TrackerFieldCases } from '#src/objectives/repositories/tracker-mappings/__tests__/support/tracker-field-cases.ts';
import { TrackerMappingCases } from '#src/objectives/repositories/tracker-mappings/__tests__/support/tracker-mapping-cases.ts';

let mappings: InMemoryTrackerMappings;

beforeEach(() => {
  mappings = new InMemoryTrackerMappings();
});

describe('the in-memory tracker mappings', () => {
  TrackerMappingCases.define(() => mappings);
  TrackerFieldCases.define(() => mappings);
});
