import preflight from '@good-ground-collective/preflight';

const providerBoundaryMessage =
  "Only Mission Control's src/integrations/module.ts may import a provider package. Depend on @dash/integrations-core and ask an integration for a capability instead.";

/**
 * The provider import boundary. Flat config replaces rule options rather than merging them,
 * so a package that configures either rule must re-include these entries.
 */
export const providerBoundaryImportPatterns = [
  {
    regex: '^@dash/integrations-(?!core$)',
    message: providerBoundaryMessage,
  },
];

/** The same boundary for dynamic imports, which `no-restricted-imports` does not see. */
export const providerBoundarySyntax = {
  selector: 'ImportExpression[source.value=/^@dash\\/integrations-(?!core$)/]',
  message: providerBoundaryMessage,
};

const providerBoundary = {
  rules: {
    'no-restricted-imports': [
      'error',
      { patterns: providerBoundaryImportPatterns },
    ],
    'no-restricted-syntax': ['error', providerBoundarySyntax],
  },
};

export default [
  { ignores: ['**/dist/**', '**/coverage/**', '**/.svelte-kit/**'] },
  ...preflight.configs.recommended,
  ...preflight.configs.layout,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      'preflight/module-layout': ['error', preflight.layouts.module],
    },
  },
  providerBoundary,
  {
    files: ['*.config.ts'],
    rules: {
      'import-x/no-default-export': 'off',
    },
  },
];
