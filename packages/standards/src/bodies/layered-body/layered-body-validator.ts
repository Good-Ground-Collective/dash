import { type z } from 'zod';

import {
  layeredBody,
  type LayeredBodyDraft,
} from '#src/bodies/layered-body.js';
import { parseLayeredBody } from '#src/bodies/layered-body/layered-body-parser.js';
import { renderLayeredBody } from '#src/bodies/layered-body/layered-body-renderer.js';
import { layeredBodyViewReader } from '#src/bodies/layered-body/layered-body-view-reader.js';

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

const derivedViews = new Set([
  'sections',
  'acceptanceCriteriaItems',
  'technicalWriteup',
  'metadata',
]);

const renderedFields = new Set([
  'blocks',
  'acceptanceCriteriaItems',
  'technicalWriteup',
  'metadata',
]);

const requiredSections = [
  ['problemStatement', 'Problem Statement'],
  ['solution', 'Solution'],
  ['acceptanceCriteria', 'Acceptance Criteria'],
] as const;

/** Checks the sections of the body as it would read after rendering, so an edited view is judged as the markdown it would become, then the shape against the Zod schema. */
export class ZodLayeredBodyValidator implements LayeredBodyValidator {
  validate(body: LayeredBodyDraft): LayeredBodyValidation {
    const unsafe = this.renderUnsafeIssues(body);

    if (unsafe.length > 0) {
      return {
        ok: false,
        problems: unsafe.map((issue) => this.problemOf(issue)),
      };
    }

    let rendered: LayeredBodyDraft;

    try {
      rendered = parseLayeredBody(renderLayeredBody(body));
    } catch (error) {
      return {
        ok: false,
        problems: [
          {
            section: 'blocks',
            message: `The body could not be rendered. ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
      };
    }

    const problems = [
      ...this.requiredSectionProblems(rendered),
      ...this.metadataProblems(rendered),
    ];
    const reported = new Set(problems.map(({ section }) => section));
    const issues = [...this.inputIssues(body), ...this.viewIssues(rendered)];

    for (const issue of issues) {
      const problem = this.problemOf(issue);

      if (!reported.has(problem.section)) problems.push(problem);
    }

    return { ok: problems.length === 0, problems };
  }

  private problemOf(issue: z.core.$ZodIssue): LayeredBodyProblem {
    const isSection = issue.path[0] === 'sections';
    const section = String(issue.path[isSection ? 1 : 0] ?? 'body');
    const detail = issue.path.slice(isSection ? 2 : 1).join('.');

    return {
      section,
      message: detail === '' ? issue.message : `${detail}: ${issue.message}`,
    };
  }

  /** Schema issues in the fields the renderer reads, other than a list that is merely empty. A body with such an issue cannot be rendered, so it is reported as it stands. */
  private renderUnsafeIssues(body: LayeredBodyDraft): z.core.$ZodIssue[] {
    const parsed = layeredBody.schema.safeParse(body);

    return parsed.success
      ? []
      : parsed.error.issues.filter(
          ({ code, path }) =>
            path.length === 0 ||
            (renderedFields.has(String(path[0])) &&
              !(code === 'too_small' && path.length === 1)),
        );
  }

  /** Issues in the input as the caller wrote it, leaving out the views the renderer rewrites. */
  private inputIssues(body: LayeredBodyDraft): z.core.$ZodIssue[] {
    const parsed = layeredBody.schema.safeParse(body);

    return parsed.success
      ? []
      : parsed.error.issues.filter(
          ({ path }) => !derivedViews.has(String(path[0])),
        );
  }

  /** Issues in the views of the rendered-and-reparsed body, which is what the caller's edits become. */
  private viewIssues(rendered: LayeredBodyDraft): z.core.$ZodIssue[] {
    const parsed = layeredBody.schema.safeParse(rendered);

    return parsed.success
      ? []
      : parsed.error.issues.filter(({ path }) =>
          derivedViews.has(String(path[0])),
        );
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
        layeredBodyViewReader.criteria(block.markdown).length === 0
      ) {
        return [
          {
            section,
            message:
              'The Acceptance Criteria has no checklist items. Write each condition as a `- [ ]` item.',
          },
        ];
      }

      if (layeredBodyViewReader.sectionText(section, block.markdown) === '') {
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

    const reading = layeredBodyViewReader.metadata(block.markdown);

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

/** Validates a parsed body. Never throws, including for a value that is not a body at all; a body that follows the format returns `{ ok: true, problems: [] }`. */
export const validateLayeredBody =
  layeredBodyValidator.validate.bind(layeredBodyValidator);
