import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { PostcssKitBuilder } from '#src/serving/services/kit-building/postcss-kit-builder.ts';

const themeFiles = ['disciplined.css', 'characters.css'].map((name) =>
  readFileSync(
    new URL(`../../web/src/lib/theme/themes/${name}`, import.meta.url),
    'utf8',
  ),
);

const output = new URL('../dist/dash-artifact.css', import.meta.url);
mkdirSync(new URL('./', output), { recursive: true });
writeFileSync(output, new PostcssKitBuilder().build({ themeFiles }));
