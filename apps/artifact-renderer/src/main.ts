import { RendererConfig } from '#src/rendering/definitions/config/renderer-config.ts';
import { RenderingModule } from '#src/rendering/module.ts';

const settings = RendererConfig.fromEnvironment();
const stopping = new AbortController();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    stopping.abort();
  });
}

await RenderingModule.on({ settings }).run(stopping.signal);
