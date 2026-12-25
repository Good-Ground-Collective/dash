import { z } from 'zod';
import type {
  FieldChoice,
  FieldMapping,
  FieldMappings,
  FieldMappingScope,
  FieldMappingTarget,
  MappableField,
  PriorityOverride,
} from '#lib/api/field-mapping/field-mapping-contracts.ts';
import type { FieldMappingClient } from '#lib/api/field-mapping/field-mapping.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { FieldMappingWording } from '#lib/field-mapping/field-mapping-wording.ts';

/** Why a read or change gave nothing to show. */
export interface FieldMappingProblem {
  kind: 'problem';
  message: string;
}

/**
 * What reading or changing the mapping gave. `mappings` carries every mapping to show now, and
 * `problem` a message to show.
 */
export type FieldMappingOutcome =
  { kind: 'mappings'; mappings: FieldMapping[] } | FieldMappingProblem;

/** What listing a scope's fields gave. */
export type MappableFieldsOutcome =
  { kind: 'fields'; fields: MappableField[] } | FieldMappingProblem;

export const fieldMappingFlowPropsSchema = z.object({
  client: z.custom<FieldMappingClient>(),
});

export type FieldMappingFlowProps = z.input<typeof fieldMappingFlowPropsSchema>;

/** The priority and due date mapping of each organization and space, as Settings changes it. */
export class FieldMappingFlow {
  private readonly client: FieldMappingClient;

  constructor(props: FieldMappingFlowProps) {
    this.client = fieldMappingFlowPropsSchema.parse(props).client;
  }

  async load(): Promise<FieldMappingOutcome> {
    return this.attempt({
      failure: FieldMappingWording.LOAD_FAILED,
      run: async () => this.client.list(),
    });
  }

  async setChoice(choice: FieldChoice): Promise<FieldMappingOutcome> {
    return this.attempt({
      failure: FieldMappingWording.SAVE_FAILED,
      run: async () => this.client.setChoice(choice),
    });
  }

  async setValue(override: PriorityOverride): Promise<FieldMappingOutcome> {
    return this.attempt({
      failure: FieldMappingWording.SAVE_FAILED,
      run: async () => this.client.setValue(override),
    });
  }

  async reset(target: FieldMappingTarget): Promise<FieldMappingOutcome> {
    return this.attempt({
      failure: FieldMappingWording.RESET_FAILED,
      run: async () => this.client.reset(target),
    });
  }

  /** Shows Mission Control's own reason when it names one, such as a missing Projects token. */
  async fields(scope: FieldMappingScope): Promise<MappableFieldsOutcome> {
    try {
      return { kind: 'fields', fields: await this.client.fields(scope) };
    } catch (cause) {
      console.warn('Could not list the mappable fields', cause);
      const given =
        cause instanceof MissionControlError &&
        cause.code.startsWith('FIELD_MAPPING_')
          ? cause.serverMessage
          : undefined;
      const reason = given ?? FieldMappingWording.FIELDS_FAILED;
      return this.problem({ cause, message: reason });
    }
  }

  private async attempt(props: {
    failure: string;
    run: () => Promise<FieldMappings>;
  }): Promise<FieldMappingOutcome> {
    try {
      const { mappings } = await props.run();
      return { kind: 'mappings', mappings };
    } catch (cause) {
      console.warn('Could not read or change the field mapping', cause);
      return this.problem({ cause, message: props.failure });
    }
  }

  private problem(props: {
    cause: unknown;
    message: string;
  }): FieldMappingProblem {
    const signedOut =
      props.cause instanceof MissionControlError && props.cause.status === 401;
    return {
      kind: 'problem',
      message: signedOut ? FieldMappingWording.SIGNED_OUT : props.message,
    };
  }
}
