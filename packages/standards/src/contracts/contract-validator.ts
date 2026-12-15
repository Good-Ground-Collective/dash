import type { z } from 'zod';

import type { ContractDefinition } from '#src/contracts/contract-definition.js';
import {
  type ContractValidatorProps,
  contractValidatorPropsSchema,
} from '#src/contracts/contract-validator-props.js';

/** A reason a value does not follow the contract. `path` is the dotted location of the field at fault, empty for the value as a whole. */
export type ContractProblem = { path: string; message: string };

export type ContractValidation<Value> =
  { ok: true; value: Value } | { ok: false; problems: ContractProblem[] };

/** Judges whether a value follows one contract, naming each field that fails. */
export interface ContractValidator<Value> {
  // eslint-disable-next-line preflight/no-unknown-parameters -- the validator judges untrusted input, so the parameter is deliberately unparsed
  validate(value: unknown): ContractValidation<Value>;
}

/** A `ContractValidator` that checks a value against the contract's Zod schema. It never throws, including for a document that is not an object. */
export class ZodContractValidator<
  Schema extends z.ZodType,
> implements ContractValidator<z.infer<Schema>> {
  private readonly contract: ContractDefinition<string, Schema>;

  constructor(
    props: ContractValidatorProps<ContractDefinition<string, Schema>>,
  ) {
    contractValidatorPropsSchema.parse(props);

    this.contract = props.contract;
  }

  // eslint-disable-next-line preflight/no-unknown-parameters -- the validator judges untrusted input, so the parameter is deliberately unparsed
  validate(value: unknown): ContractValidation<z.infer<Schema>> {
    const parsed = this.contract.schema.safeParse(value);

    if (parsed.success) return { ok: true, value: parsed.data };

    return {
      ok: false,
      problems: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    };
  }
}
