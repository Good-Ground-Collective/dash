import config from '@dash/config/eslint';

/**
 * The manifest is the whole app, with no source file to name its test for, so
 * the folder holding it counts as a module and tests in its `__tests__/` pass.
 */
const manifestModule = {
  files: ['__tests__/*.ts'],
  rules: {
    'preflight/test-file-naming': [
      'error',
      { module: { marker: 'manifest.yml' } },
    ],
  },
};

export default [...config, manifestModule];
