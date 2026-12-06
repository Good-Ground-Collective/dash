import { readFileSync } from 'node:fs';

import { OriginConfig } from '#src/serving/definitions/config/origin-config.ts';
import { ServingModule } from '#src/serving/module.ts';

const settings = OriginConfig.fromEnvironment();
const kitCss = readFileSync(
  new URL('../dist/dash-artifact.css', import.meta.url),
  'utf8',
);

const mermaidSource = readFileSync(
  new URL('../dist/mermaid.min.js', import.meta.url),
  'utf8',
);

const app = await ServingModule.on({
  settings,
  kitCss,
  mermaidSource,
}).build();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close().then(
      () => process.exit(0),
      (cause: unknown) => {
        console.error(cause);
        process.exit(1);
      },
    );
  });
}

await app.listen({ host: settings.host, port: settings.port });
