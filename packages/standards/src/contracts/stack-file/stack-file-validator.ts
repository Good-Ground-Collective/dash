import type {
  ContractValidation,
  ContractValidator,
} from '#src/contracts/contract-validator.js';
import {
  stackFile,
  type StackFile,
} from '#src/contracts/stack-file/stack-file.js';
import { stackProblemsMax } from '#src/contracts/stack-file/stack-file-limits.js';
import { StackProblemPath } from '#src/contracts/stack-file/stack-problem-path.js';

/** A `ContractValidator` for stack files whose problems are safe to log: the list is bounded, and each path is a `StackProblemPath`. */
export class StackFileValidator implements ContractValidator<StackFile> {
  // eslint-disable-next-line preflight/no-unknown-parameters -- the validator judges untrusted input, so the parameter is deliberately unparsed
  validate(value: unknown): ContractValidation<StackFile> {
    const parsed = stackFile.schema.safeParse(value);

    if (parsed.success) return { ok: true, value: parsed.data };

    return {
      ok: false,
      problems: parsed.error.issues
        .slice(0, stackProblemsMax)
        .map(({ path, message }) => ({
          path: StackProblemPath.of(path),
          message,
        })),
    };
  }
}

export const stackFileValidator: ContractValidator<StackFile> =
  new StackFileValidator();

/** Validates a value as a stack file. Never throws. YAML text goes through the `./stack-file` reader, which also holds the rules only the text can break. */
export const validateStackFile =
  stackFileValidator.validate.bind(stackFileValidator);
