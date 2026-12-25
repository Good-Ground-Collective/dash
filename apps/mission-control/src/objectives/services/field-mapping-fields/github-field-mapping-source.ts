import type {
  CustomFieldReader,
  FollowableProject,
  MappableField,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { OwnedConnection } from '#src/connections/contracts/connections.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { GithubProjectFollowRepository } from '#src/connections/repositories/github-project-follows/github-project-follow-repository.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { FieldMappingScopeNotFoundError } from '#src/objectives/errors.ts';
import { CombinedProjectFields } from '#src/objectives/services/field-mapping-fields/combined-project-fields.ts';
import type {
  FieldMappingScope,
  FieldMappingSource,
} from '#src/objectives/services/field-mapping-fields/field-mapping-source.ts';
import { TrackerFieldFailure } from '#src/objectives/services/field-mapping-fields/tracker-field-failure.ts';

const githubFieldMappingSourcePropsSchema = z.object({
  provider: z.string().min(1),
  reader: z.custom<CustomFieldReader>(),
  connections: z.custom<Pick<ConnectionRepository, 'findOwnedBy'>>(),
  projectFollows: z.custom<Pick<GithubProjectFollowRepository, 'list'>>(),
  projectsTokens: z
    .custom<Pick<ProjectsTokenVault, 'open'>>()
    .nullable()
    .describe(
      'Opens a personal account’s Projects token. Null when tokens are off, so a personal account can’t be read.',
    ),
});

/**
 * The fields of the followed Projects an organization or personal account owns, combined by name.
 */
export class GithubFieldMappingSource implements FieldMappingSource {
  private readonly props: z.output<typeof githubFieldMappingSourcePropsSchema>;

  constructor(props: z.input<typeof githubFieldMappingSourcePropsSchema>) {
    this.props = githubFieldMappingSourcePropsSchema.parse(props);
  }

  async fieldsOf(
    scope: FieldMappingScope,
  ): Promise<readonly MappableField[] | null> {
    const connection = await this.props.connections.findOwnedBy(scope);
    if (connection?.provider !== this.props.provider) {
      return null;
    }

    const owner = scope.scopeNodeId.toLowerCase();
    const follows = await this.props.projectFollows.list(scope);
    const owned = follows.filter(
      (project) => project.owner.toLowerCase() === owner,
    );
    if (owned.length === 0) {
      throw new FieldMappingScopeNotFoundError({ scope: scope.scopeNodeId });
    }
    return CombinedProjectFields.of(await this.read({ connection, owned }));
  }

  private async read(props: {
    connection: OwnedConnection;
    owned: readonly FollowableProject[];
  }): Promise<readonly (readonly MappableField[])[]> {
    const { connection } = props;
    const query: Parameters<CustomFieldReader['listCustomFields']>[0] = {
      installationId: connection.installationId,
      account: { kind: connection.account.kind },
      projectIds: props.owned.map(({ id }) => id),
    };
    const projectsToken =
      connection.account.kind === 'user'
        ? await this.props.projectsTokens?.open({ connectionId: connection.id })
        : undefined;
    if (projectsToken !== undefined && projectsToken !== null) {
      query.projectsToken = projectsToken;
    }

    try {
      return await this.props.reader.listCustomFields(query);
    } catch (cause) {
      throw TrackerFieldFailure.of(cause);
    }
  }
}
