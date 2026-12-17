import { appendFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const recordPath = new URL(import.meta.url).searchParams.get('log') ?? '';

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    appendFileSync(recordPath, `${resolved.url}\n`);

    return resolved;
  },
});
