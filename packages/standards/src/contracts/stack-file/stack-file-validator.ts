import {
  type ContractProblem,
  type ContractValidation,
  type ContractValidator,
  ZodContractValidator,
} from '#src/contracts/contract-validator.js';
import {
  stackEnvNameSchema,
  stackFile,
  type StackFile,
} from '#src/contracts/stack-file/stack-file.js';
import {
  stackProblemPathMax,
  stackProblemsMax,
} from '#src/contracts/stack-file/stack-file-limits.js';

/** A `ContractValidator` for stack files whose problems are safe to log: the list and each path are bounded, and a path stops before an env name that is not one, since such a name may hold the secret meant for the value. */
export class StackFileValidator implements ContractValidator<StackFile> {
  private readonly contract = new ZodContractValidator({ contract: stackFile });

  // eslint-disable-next-line preflight/no-unknown-parameters -- the validator judges untrusted input, so the parameter is deliberately unparsed
  validate(value: unknown): ContractValidation<StackFile> {
    const result = this.contract.validate(value);

    if (result.ok) return result;

    return {
      ok: false,
      problems: result.problems
        .slice(0, stackProblemsMax)
        .map((problem) => this.bounded(problem)),
    };
  }

  private bounded({ path, message }: ContractProblem): ContractProblem {
    const named = /^(.*\.env)\.(.*)$/s.exec(path);
    const safe =
      named && !stackEnvNameSchema.safeParse(named[2]).success
        ? (named[1] ?? '')
        : path;

    return { path: safe.slice(0, stackProblemPathMax), message };
  }
}

export const stackFileValidator: ContractValidator<StackFile> =
  new StackFileValidator();

/** Validates a value as a stack file. Never throws. YAML text goes through the `./stack-file` reader, which also holds the rules only the text can break. */
export const validateStackFile =
  stackFileValidator.validate.bind(stackFileValidator);
