import {
  type ArtifactRequest,
  artifactAudienceSchema,
} from '#src/services/artifact-publisher/artifact-request.js';
import type { AgentLinks } from '#src/services/tool-server/agent-link-filler.js';
import type { ArtifactSourceAllowance } from '#src/services/tool-server/publish-artifact/artifact-source-allowance.js';
import type { PublishArtifactCall } from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import { PublishArtifactPaths } from '#src/services/tool-server/publish-artifact/publish-artifact-paths.js';

/** Maps what the agent asked `publish_artifact` for to what the publisher takes. */
export class PublishArtifactRequest {
  /**
   * A single `path` becomes variant `A`, labelled with the title, as `dash-hooks artifact` does.
   * An audience left out stays out of the request, so the envelope carries none, and Dash keeps
   * the artifact for the record. Each file is checked against `allowance` here, and the request
   * names the real path it was checked at as the one to read from; a file outside the allowed
   * folders throws `OutsideArtifactFoldersError`.
   */
  static async from(props: {
    call: PublishArtifactCall;
    links: AgentLinks;
    allowance: ArtifactSourceAllowance;
  }): Promise<ArtifactRequest> {
    const { call, links, allowance } = props;
    const { cwd } = call;
    const files =
      call.path === undefined
        ? (call.variants ?? []).map((variant) => ({
            key: variant.key,
            label: variant.label,
            description: variant.description,
            given: variant.path,
          }))
        : [
            {
              key: 'A',
              label: call.title,
              description: undefined,
              given: call.path,
            },
          ];

    return {
      kind: call.kind,
      widths: call.widths,
      title: call.title,
      variants: await Promise.all(
        files.map(async ({ given, ...variant }) => {
          const resolved = PublishArtifactPaths.resolve({ path: given, cwd });

          return {
            ...variant,
            file: resolved,
            readFrom: await allowance.pathToRead({ given, resolved }),
          };
        }),
      ),
      artifactId: call.artifactId,
      addresses: call.addresses,
      audience: artifactAudienceSchema.optional().parse(call.audience),
      agentId: call.agentId,
      links: links ?? {},
    };
  }
}
