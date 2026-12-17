import { describe, expect, it } from 'vitest';

import { PublishArtifactRequest } from '#src/services/tool-server/publish-artifact/publish-artifact-request.js';

const base = {
  title: 'Layout',
  kind: 'html' as const,
  widths: ['compact' as const],
  cwd: '/work/app',
};

describe('PublishArtifactRequest', () => {
  it('makes a single path variant A, labelled with the title, resolved against the working directory', () => {
    expect(
      PublishArtifactRequest.from({
        call: { ...base, path: 'out/a.html' },
        links: undefined,
      }),
    ).toEqual({
      kind: 'html',
      widths: ['compact'],
      title: 'Layout',
      variants: [{ key: 'A', label: 'Layout', file: '/work/app/out/a.html' }],
      links: {},
    });
  });

  it('keeps each variant with its description, and carries the audience, agent, revision, comments and links', () => {
    const request = PublishArtifactRequest.from({
      call: {
        ...base,
        audience: 'owner',
        agentId: 'agent-1',
        artifactId: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8b01',
        addresses: ['0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55'],
        variants: [
          {
            key: 'A',
            label: 'Dense',
            description: 'More rows',
            path: 'a.html',
          },
          { key: 'B', label: 'Grouped', path: '/abs/b.html' },
        ],
      },
      links: { ticket: '#12' },
    });

    expect(request).toEqual({
      kind: 'html',
      widths: ['compact'],
      title: 'Layout',
      variants: [
        {
          key: 'A',
          label: 'Dense',
          description: 'More rows',
          file: '/work/app/a.html',
        },
        { key: 'B', label: 'Grouped', file: '/abs/b.html' },
      ],
      artifactId: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8b01',
      addresses: ['0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55'],
      audience: 'owner',
      agentId: 'agent-1',
      links: { ticket: '#12' },
    });
  });
});
