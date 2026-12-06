import { mkdirSync, writeFileSync } from 'node:fs';

import { StandardKitPreview } from '#src/serving/services/kit-preview/standard-kit-preview.ts';

const kitDirectory = new URL(
  '../../../plugins/dash-heartbeats/skills/dash-artifacts/kit/',
  import.meta.url,
);

mkdirSync(kitDirectory, { recursive: true });

for (const { name, content } of new StandardKitPreview().files()) {
  writeFileSync(new URL(name, kitDirectory), content);
}
