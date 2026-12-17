import { describe, expect, it } from 'vitest';

import { ArtifactSourceAllowance } from '#src/services/tool-server/publish-artifact/artifact-source-allowance.js';
import { PublishArtifactRequest } from '#src/services/tool-server/publish-artifact/publish-artifact-request.js';

const allowance = new ArtifactSourceAllowance({
  allowedFolders: ['/work', '/abs'],
  homeOrAboveFolders: [],
});

const base = {
  title: 'Layout',
  kind: 'html' as const,
  widths: ['compact' as const],
  cwd: '/work/app',
};

describe('PublishArtifactRequest', () => {
  it('makes a single path variant A, labelled with the title, resolved against the working directory', async () => {
    expect(
      await PublishArtifactRequest.from({
        call: { ...base, path: 'out/a.html' },
        links: undefined,
        allowance,
      }),
    ).toEqual({
      kind: 'html',
      widths: ['compact'],
      title: 'Layout',
      variants: [
        {
          key: 'A',
          label: 'Layout',
          file: '/work/app/out/a.html',
          readFrom: '/work/app/out/a.html',
        },
      ],
      links: {},
    });
  });
});

describe('PublishArtifactRequest carrying the rest of the call', () => {
  it('keeps each variant with its description, and carries the audience, agent, revision, comments and links', async () => {
    const request = await PublishArtifactRequest.from({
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
      allowance,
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
          readFrom: '/work/app/a.html',
        },
        {
          key: 'B',
          label: 'Grouped',
          file: '/abs/b.html',
          readFrom: '/abs/b.html',
        },
      ],
      artifactId: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8b01',
      addresses: ['0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55'],
      audience: 'owner',
      agentId: 'agent-1',
      links: { ticket: '#12' },
    });
  });
});
