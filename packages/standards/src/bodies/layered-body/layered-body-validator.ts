import {
  layeredBody,
  type LayeredBodyDraft,
} from '#src/bodies/layered-body.js';
import { parseLayeredBody } from '#src/bodies/layered-body/layered-body-parser.js';
import { renderLayeredBody } from '#src/bodies/layered-body/layered-body-renderer.js';
import { layeredBodyViews } from '#src/bodies/layered-body/layered-body-views.js';

/** A reason a body does not follow the format. `section` is the key of the section at fault: a section name such as `problemStatement`, `acceptanceCriteria` or `metadata`, or the top-level field, such as `blocks`. */
export type LayeredBodyProblem = { section: string; message: string };

export type LayeredBodyValidation = {
  ok: boolean;
  problems: LayeredBodyProblem[];
};

/** Judges whether a body follows the layered body format, naming each section that fails. */
export interface LayeredBodyValidator {
  validate(body: LayeredBodyDraft): LayeredBodyValidation;
}

const requiredSections = [
  ['problemStatement', 'Problem Statement'],
  ['solution', 'Solution'],
  ['acceptanceCriteria', 'Acceptance Criteria'],
] as const;

/** Checks the sections of the body as it would read after rendering, so an edited view is judged as the markdown it would become, then the shape against the Zod schema. */
export class ZodLayeredBodyValidator implements LayeredBodyValidator {
  validate(body: LayeredBodyDraft): LayeredBodyValidation {
    const rendered = parseLayeredBody(renderLayeredBody(body));
    const problems = [
      ...this.requiredSectionProblems(rendered),
      ...this.metadataProblems(rendered),
    ];
    const reported = new Set(problems.map(({ section }) => section));
    const parsed = layeredBody.schema.safeParse(body);

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const isSection = issue.path[0] === 'sections';
        const section = String(issue.path[isSection ? 1 : 0] ?? 'body');
        const detail = issue.path.slice(isSection ? 2 : 1).join('.');

        if (reported.has(section)) continue;

        problems.push({
          section,
          message:
            detail === '' ? issue.message : `${detail}: ${issue.message}`,
        });
      }
    }

    return { ok: problems.length === 0, problems };
  }

  private requiredSectionProblems(
    body: LayeredBodyDraft,
  ): LayeredBodyProblem[] {
    return requiredSections.flatMap(([section, title]) => {
      const block = body.blocks.find((candidate) => candidate.kind === section);

      if (block === undefined) {
        return [
          { section, message: `The required section "${title}" is missing.` },
        ];
      }

      if (
        section === 'acceptanceCriteria' &&
        layeredBodyViews.criteria(block.markdown).length === 0
      ) {
        return [
          {
            section,
            message:
              'The Acceptance Criteria has no checklist items. Write each condition as a `- [ ]` item.',
          },
        ];
      }

      if (layeredBodyViews.sectionText(section, block.markdown) === '') {
        return [
          { section, message: `The required section "${title}" is empty.` },
        ];
      }

      return [];
    });
  }

  private metadataProblems(body: LayeredBodyDraft): LayeredBodyProblem[] {
    const block = body.blocks.find(
      (candidate) => candidate.kind === 'metadata',
    );

    if (block === undefined) return [];

    const reading = layeredBodyViews.metadata(block.markdown);

    return reading.malformed
      ? [
          {
            section: 'metadata',
            message: `The LLM Context YAML is malformed. ${reading.reason}`,
          },
        ]
      : [];
  }
}

export const layeredBodyValidator: LayeredBodyValidator =
  new ZodLayeredBodyValidator();

/** Validates a parsed body. Never throws; a body that follows the format returns `{ ok: true, problems: [] }`. */
export const validateLayeredBody =
  layeredBodyValidator.validate.bind(layeredBodyValidator);
