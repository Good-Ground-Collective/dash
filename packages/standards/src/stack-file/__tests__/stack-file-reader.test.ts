import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { stackFileMaxBytes } from '#src/contracts/stack-file/stack-file-limits.js';
import { readStackFile } from '#src/stack-file/index.js';

const directory = new URL(
  '../../../fixtures/contracts/stack-file.v1/',
  import.meta.url,
);

const yamlValues = z
  .record(z.string(), z.unknown())
  .parse(
    JSON.parse(readFileSync(new URL('yaml-values.json', directory), 'utf8')),
  );

/** Reads the fixtures the Go reader tests also read, and collects the problems of a refused file. */
class StackFiles {
  static fixtures(validity: 'valid' | 'invalid') {
    return readdirSync(new URL(`${validity}/`, directory))
      .sort()
      .map((name) => ({
        name,
        bytes: readFileSync(new URL(`${validity}/${name}`, directory)),
      }));
  }

  static problems(source: string | Uint8Array) {
    const result = readStackFile(source);

    return result.ok ? [] : result.problems;
  }
}

const service =
  'image: i\nservices:\n  default:\n    - name: s\n      image: i\n      port: 1\n';

describe('readStackFile', () => {
  it.each(StackFiles.fixtures('valid'))('reads $name', ({ name, bytes }) => {
    const expected = name.endsWith('.yaml')
      ? yamlValues[name]
      : JSON.parse(bytes.toString('utf8'));
    const result = readStackFile(bytes);

    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (name.endsWith('.yaml')) {
      expect(result.ok && result.value).toEqual(expected);
    } else {
      expect(expected).toMatchObject(result.ok ? result.value : {});
    }
  });

  it.each(StackFiles.fixtures('invalid'))('refuses $name', ({ bytes }) => {
    expect(StackFiles.problems(bytes).length).toBeGreaterThan(0);
  });

  it('has a value for every valid YAML fixture, and no other', () => {
    expect(Object.keys(yamlValues).sort()).toEqual(
      StackFiles.fixtures('valid')
        .map(({ name }) => name)
        .filter((name) => name.endsWith('.yaml')),
    );
  });

  it('reads a string as it reads its bytes', () => {
    expect(readStackFile('image: node:24\n')).toEqual({
      ok: true,
      value: { image: 'node:24' },
    });
    expect(StackFiles.problems('image: node:24 # \uD800\n')).toHaveLength(1);
  });
});

describe('readStackFile on hostile text', () => {
  it('refuses a file over the size limit before it parses it', () => {
    const start = 'image: node:24\n#';
    const atLimit = start + 'a'.repeat(stackFileMaxBytes - start.length);

    expect(readStackFile(atLimit).ok).toBe(true);
    expect(StackFiles.problems(`${atLimit}a`)).toEqual([
      { path: '', message: 'The file is over 65536 bytes.' },
    ]);
  });

  it.each(['[', '{', '- ', '? ', '{a: '])(
    'refuses 60,000 bytes of nested %j without overflowing the stack',
    (opening) => {
      const nested = opening.repeat(60_000 / opening.length);

      expect(StackFiles.problems(nested).length).toBeGreaterThan(0);
    },
  );

  it('keeps `__proto__` away from every prototype', () => {
    const result = readStackFile(
      'image: node:24\n__proto__: {dockerfile: x}\nservices: {__proto__: {default: 1}}\n',
    );

    expect(result).toEqual({
      ok: true,
      value: { image: 'node:24', services: {} },
    });
  });

  it('never puts a value, or a name that is not an env name, in a problem', () => {
    const problems = StackFiles.problems(
      `${service}      env:\n        TOKEN: 12345\n        "OTHER=hunter2": x\n`,
    );

    expect(problems.map(({ path }) => path).sort()).toEqual([
      'services.default.0.env',
      'services.default.0.env.TOKEN',
    ]);
    expect(JSON.stringify(problems)).not.toMatch(/12345|hunter2/);
    expect(JSON.stringify(StackFiles.problems('a: *hunter2\n'))).not.toContain(
      'hunter2',
    );
  });

  it('bounds the number of problems and the length of a path', () => {
    const env = Array.from({ length: 40 }, (_, i) => `A${i}: 1`).join(', ');
    const repeated = `image: i\n${'k'.repeat(400)}: {a: 1, a: 2}\n`;

    expect(StackFiles.problems(`${service}      env: {${env}}\n`)).toHaveLength(
      20,
    );
    expect(StackFiles.problems(repeated)[0]?.path).toHaveLength(200);
  });
});
