import type { z } from 'zod';

import {
  type ContractDefinitionProps,
  contractDefinitionPropsSchema,
} from '#src/contracts/contract-definition-props.js';

/** One structured contract at its current version. A contract is a document another tool reads or writes as it stands, so it has a schema and no envelope. */
export class ContractDefinition<
  const Name extends string,
  Schema extends z.ZodObject,
> {
  readonly name: Name;
  readonly version: string;
  readonly schema: Schema;

  constructor(props: ContractDefinitionProps<Name, Schema>) {
    const { version } = contractDefinitionPropsSchema.parse(props);

    this.name = props.name;
    this.version = version;
    this.schema = props.schema;
  }
}
