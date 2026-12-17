import type { QuestionCheckInput } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';

const rawCallSchema = z.looseObject({
  questions: z.json().optional(),
  artifacts: z.json().optional(),
});

const entriesSchema = z.array(z.json());

const questionFieldsSchema = z.looseObject({
  question: z.string().optional().catch(undefined),
  options: entriesSchema.optional().catch(undefined),
  recommended: z.string().optional().catch(undefined),
});

const optionFieldsSchema = z.looseObject({
  label: z.string().optional().catch(undefined),
  variant: z
    .looseObject({ artifactId: z.string(), key: z.string().catch('') })
    .optional()
    .catch(undefined),
});

const artifactFieldsSchema = z.looseObject({
  artifactId: z.string().optional().catch(undefined),
});

type QuestionsToCheck = QuestionCheckInput['questions'];
type OptionsToCheck = QuestionsToCheck[number]['options'];

/**
 * Reads what a malformed `ask_human` call still says, so the cross-field checks can run on it and
 * the agent hears every problem in one reply. Entries keep their positions, so paths match the
 * agent's own call. A part that can't be read is replaced by a value that matches nothing, and a
 * rule that would need it is left out rather than reported falsely: a recommended answer is
 * judged only when every option label is readable, and variants only when every artifact's ID is.
 */
export class QuestionCheckSalvage {
  static from(args: ToolArguments): QuestionCheckInput {
    const raw = rawCallSchema.safeParse(args).data ?? {};
    const artifacts = QuestionCheckSalvage.artifacts(raw.artifacts);
    const questions = entriesSchema.safeParse(raw.questions).data ?? [];

    return {
      artifacts: artifacts?.listed,
      questions: questions.map((entry, index) =>
        QuestionCheckSalvage.question({
          entry,
          index,
          keepVariants: artifacts === undefined || artifacts.readable,
        }),
      ),
    };
  }

  private static artifacts(
    value: ToolArguments | undefined,
  ): { listed: { artifactId: string }[]; readable: boolean } | undefined {
    if (value === undefined) {
      return undefined;
    }

    const entries = entriesSchema.safeParse(value);
    if (!entries.success) {
      return { listed: [], readable: false };
    }

    const ids = entries.data.map(
      (entry) => artifactFieldsSchema.safeParse(entry).data?.artifactId,
    );

    return {
      listed: ids.map((id, index) => ({
        artifactId: id ?? `unreadable artifact ${index}`,
      })),
      readable: ids.every((id) => id !== undefined),
    };
  }

  private static question(props: {
    entry: ToolArguments;
    index: number;
    keepVariants: boolean;
  }): QuestionsToCheck[number] {
    const { index } = props;
    const fields = questionFieldsSchema.safeParse(props.entry).data ?? {};
    const options: OptionsToCheck = (fields.options ?? []).map(
      (option, optionIndex) => {
        const read = optionFieldsSchema.safeParse(option).data;

        return {
          label: read?.label ?? `unreadable option ${index}.${optionIndex}`,
          variant: props.keepVariants ? read?.variant : undefined,
        };
      },
    );
    const everyLabelReadable =
      fields.options !== undefined &&
      fields.options.every(
        (option) =>
          optionFieldsSchema.safeParse(option).data?.label !== undefined,
      );

    return {
      question: fields.question ?? `unreadable question ${index}`,
      header: '',
      options,
      recommended: everyLabelReadable ? fields.recommended : undefined,
    };
  }
}
