import type { ContractValidation } from '#src/contracts/contract-validator.js';
import type { StackFile } from '#src/contracts/stack-file/stack-file.js';
import { stackProblemPathMax } from '#src/contracts/stack-file/stack-file-limits.js';
import { stackFileValidator } from '#src/contracts/stack-file/stack-file-validator.js';
import { StackFileRefusal } from '#src/stack-file/stack-file-refusal.js';
import { StackFileText } from '#src/stack-file/stack-file-text.js';
import { StackFileYaml } from '#src/stack-file/stack-file-yaml.js';

/** Reads the YAML text of a stack file. */
export interface StackFileReader {
  read(source: string | Uint8Array): ContractValidation<StackFile>;
}

/** A `StackFileReader` that holds the text to the rules it shares with the Go reader, `ReadStackFile`, then validates what it says. It never throws. Pass bytes when you have them: a string decoded elsewhere has already lost any invalid UTF-8. */
export class YamlStackFileReader implements StackFileReader {
  read(source: string | Uint8Array): ContractValidation<StackFile> {
    try {
      const text = StackFileText.of(source);

      return stackFileValidator.validate(StackFileYaml.value(text));
    } catch (error) {
      const refusal =
        error instanceof StackFileRefusal
          ? error
          : new StackFileRefusal({
              message: 'The file cannot be read as YAML.',
            });

      return {
        ok: false,
        problems: [
          {
            path: refusal.path.slice(0, stackProblemPathMax),
            message: refusal.message,
          },
        ],
      };
    }
  }
}

export const stackFileReader: StackFileReader = new YamlStackFileReader();

/** Reads the YAML text of a stack file. Never throws. */
export const readStackFile = stackFileReader.read.bind(stackFileReader);
