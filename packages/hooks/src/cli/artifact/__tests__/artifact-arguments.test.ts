import { ZodError, z } from 'zod';
import { describe, expect, it } from 'vitest';

import { ArtifactArguments } from '#src/cli/artifact/artifact-arguments.js';
import { ArtifactUsageError } from '#src/services/artifact-publisher/artifact-errors.js';

describe('ArtifactArguments reading the files to publish', () => {
  it('makes a single positional file variant A, labelled with the title', () => {
    expect(
      ArtifactArguments.variants({
        variants: undefined,
        positionals: ['a.html'],
        title: 'Layout',
      }),
    ).toEqual([{ key: 'A', label: 'Layout', file: 'a.html' }]);
  });

  it('splits each --variant into its key, label and file', () => {
    expect(
      ArtifactArguments.variants({
        variants: ['A=Dense table=a.html', 'B=Grouped=b.html'],
        positionals: [],
        title: 'Layout',
      }),
    ).toEqual([
      { key: 'A', label: 'Dense table', file: 'a.html' },
      { key: 'B', label: 'Grouped', file: 'b.html' },
    ]);
  });

  it.each([
    [
      'a file and --variant together',
      { variants: ['A=a=a.html'], positionals: ['a.html'] },
      'Give either one file or --variant options, not both',
    ],
    [
      'two files',
      { variants: undefined, positionals: ['a.html', 'b.html'] },
      'Give one file; use --variant for several',
    ],
  ])('refuses %s', (_name, given, detail) => {
    expect(() =>
      ArtifactArguments.variants({ ...given, title: 'Layout' }),
    ).toThrow(new ArtifactUsageError({ detail }));
  });
});

describe('ArtifactArguments reading the links and the issues', () => {
  it('maps --pull-request to pullRequest and keeps the others', () => {
    expect(
      ArtifactArguments.links({
        repository: 'acme/app',
        'pull-request': '#800',
        epic: 'acme/app#978',
      }),
    ).toEqual({
      repository: 'acme/app',
      branch: undefined,
      ticket: undefined,
      epic: 'acme/app#978',
      initiative: undefined,
      pullRequest: '#800',
    });
  });

  it('joins the issues of a schema failure, naming the field of each', () => {
    const failure = z
      .object({ title: z.string().min(1), kind: z.enum(['html']) })
      .safeParse({ title: '', kind: 'video' });

    expect(
      ArtifactArguments.describeIssues(
        new ZodError(failure.error?.issues ?? []),
      ),
    ).toBe(
      'title: Too small: expected string to have >=1 characters; kind: Invalid input: expected "html"',
    );
  });
});
