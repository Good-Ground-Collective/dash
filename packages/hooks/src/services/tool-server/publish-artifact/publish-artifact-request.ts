import { z } from 'zod';

import {
  type ArtifactRequest,
  artifactAudiences,
} from '#src/services/artifact-publisher/artifact-request.js';
import type { AgentLinks } from '#src/services/tool-server/agent-link-filler.js';
import type { PublishArtifactCall } from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import { PublishArtifactPaths } from '#src/services/tool-server/publish-artifact/publish-artifact-paths.js';

const audienceSchema = z.enum(artifactAudiences).optional();

/** Maps what the agent asked `publish_artifact` for to what the publisher takes. */
export class PublishArtifactRequest {
  /**
   * A single `path` becomes variant `A`, labelled with the title, as `dash-hooks artifact` does.
   * An audience left out stays out of the request, so the envelope carries none, and Dash keeps
   * the artifact for the record.
   */
  static from(props: {
    call: PublishArtifactCall;
    links: AgentLinks;
  }): ArtifactRequest {
    const { call, links } = props;
    const { cwd } = call;

    return {
      kind: call.kind,
      widths: call.widths,
      title: call.title,
      variants:
        call.path === undefined
          ? (call.variants ?? []).map((variant) => ({
              key: variant.key,
              label: variant.label,
              description: variant.description,
              file: PublishArtifactPaths.resolve({ path: variant.path, cwd }),
            }))
          : [
              {
                key: 'A',
                label: call.title,
                file: PublishArtifactPaths.resolve({ path: call.path, cwd }),
              },
            ],
      artifactId: call.artifactId,
      addresses: call.addresses,
      audience: audienceSchema.parse(call.audience),
      agentId: call.agentId,
      links: links ?? {},
    };
  }
}
