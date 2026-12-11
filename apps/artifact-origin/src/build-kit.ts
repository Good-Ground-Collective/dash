import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostcssKitBuilder } from '#src/serving/services/kit-building/postcss-kit-builder.ts';

const themeFiles = ['disciplined.css', 'characters.css'].map((name) =>
  readFileSync(
    new URL(`../../web/src/lib/theme/themes/${name}`, import.meta.url),
    'utf8',
  ),
);

const proseCss = readFileSync(
  new URL('./serving/resources/prose/prose.css', import.meta.url),
  'utf8',
);

const output = new URL('../dist/dash-artifact.css', import.meta.url);
mkdirSync(new URL('./', output), { recursive: true });
writeFileSync(output, new PostcssKitBuilder().build({ themeFiles, proseCss }));

copyFileSync(
  fileURLToPath(import.meta.resolve('mermaid/dist/mermaid.min.js')),
  fileURLToPath(new URL('../dist/mermaid.min.js', import.meta.url)),
);

cpSync(
  new URL('./serving/resources/', import.meta.url),
  new URL('../dist/serving/resources/', import.meta.url),
  { recursive: true, filter: (source) => basename(source) !== '__tests__' },
);
