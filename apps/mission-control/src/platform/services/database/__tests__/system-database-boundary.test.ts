import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const packageRoot = fileURLToPath(new URL('../../../../..', import.meta.url));
const eslint = new ESLint({ cwd: packageRoot });

class SystemDatabaseBoundary {
  static async violations(props: {
    file: string;
    source: string;
  }): Promise<string[]> {
    const [result] = await eslint.lintText(props.source, {
      filePath: `${packageRoot}${props.file}`,
    });
    return (result?.messages ?? [])
      .filter((message) => message.ruleId === 'no-restricted-syntax')
      .map((message) => message.message);
  }
}

const serviceFile = 'src/health/services/health-check/health-check.ts';
const allowedFile =
  'src/workspaces/repositories/workspaces/workspace-repository.ts';
const propertyAccess =
  'export const read = (props: { database: { system: unknown } }) =>\n  props.database.system;\n';
const providerImport =
  "export const load = () => import('@dash/integrations-github');\n";

describe('system database boundary', () => {
  it.each([
    { access: '<x>.database.system', source: propertyAccess },
    {
      access: 'database.system',
      source:
        'export const read = (database: { system: unknown }) => database.system;\n',
    },
  ])('fails a service that reads $access', async ({ source }) => {
    await expect(
      SystemDatabaseBoundary.violations({ file: serviceFile, source }),
    ).resolves.toEqual([expect.stringContaining('inWorkspace')]);
  });

  it.each([allowedFile, 'src/health/__tests__/module.test.ts'])(
    'allows %s to read database.system',
    async (file) => {
      await expect(
        SystemDatabaseBoundary.violations({ file, source: propertyAccess }),
      ).resolves.toEqual([]);
    },
  );

  it('still holds the wiring module, which may import providers, to the boundary', async () => {
    await expect(
      SystemDatabaseBoundary.violations({
        file: 'src/integrations/module.ts',
        source: propertyAccess,
      }),
    ).resolves.toEqual([expect.stringContaining('inWorkspace')]);
  });

  it.each([serviceFile, allowedFile])(
    'still fails a dynamic provider import in %s',
    async (file) => {
      await expect(
        SystemDatabaseBoundary.violations({ file, source: providerImport }),
      ).resolves.toEqual([
        expect.stringContaining('Depend on @dash/integrations-core'),
      ]);
    },
  );
});
