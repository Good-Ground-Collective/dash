import { describe, expect, it } from 'vitest';

import { RenderWorkflowsNotRegisteredError } from '#src/renderer/errors.ts';
import { DbosArtifactRenderWorkflows } from '#src/renderer/services/artifact-render-workflows/artifact-render-workflows.ts';

class IdleJobs {
  async sweep(): Promise<number> {
    return 0;
  }
}

describe('DbosArtifactRenderWorkflows', () => {
  it('refuses to activate before its workflow is registered', async () => {
    const workflows = new DbosArtifactRenderWorkflows({ jobs: new IdleJobs() });

    await expect(workflows.activate()).rejects.toThrow(
      RenderWorkflowsNotRegisteredError,
    );
  });
});
