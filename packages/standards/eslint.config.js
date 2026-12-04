import config from '@dash/config/eslint';

export default [
  ...config,
  {
    files: ['src/**/*.ts'],
    ignores: ['src/mailbox/**', 'src/**/__tests__/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*'],
              message:
                'Only the mailbox subpath may use Node; the main entry point is bundled for the browser.',
            },
          ],
        },
      ],
    },
  },
];
