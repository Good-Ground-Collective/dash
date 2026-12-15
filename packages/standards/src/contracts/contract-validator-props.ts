import { z } from 'zod';

import { ContractDefinition } from '#src/contracts/contract-definition.js';

export const contractValidatorPropsSchema = z.object({
  contract: z.instanceof(ContractDefinition),
});

export type ContractValidatorProps<
  Contract extends ContractDefinition<string, z.ZodObject>,
> = {
  contract: Contract;
};
