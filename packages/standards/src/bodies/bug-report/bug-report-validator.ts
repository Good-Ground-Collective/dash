import { type z } from 'zod';

import { bugReport, type BugReportDraft } from '#src/bodies/bug-report.js';
import { markdownChecklist } from '#src/bodies/markdown/markdown-checklist.js';
import { markdownSections } from '#src/bodies/markdown/markdown-sections.js';
import { markdownMetadata } from '#src/bodies/markdown/markdown-metadata.js';
import { parseBugReport } from '#src/bodies/bug-report/bug-report-parser.js';
import { renderBugReport } from '#src/bodies/bug-report/bug-report-renderer.js';

/** A reason a body does not follow the format. `section` is the key of the section at fault: a section name such as `symptom`, `stepsToReproduce`, `fixedWhen` or `metadata`, or the top-level field, such as `blocks`. */
export type BugReportProblem = { section: string; message: string };

export type BugReportValidation = {
  ok: boolean;
  problems: BugReportProblem[];
};

/** Judges whether a body follows the bug report format, naming each section that fails. */
export interface BugReportValidator {
  validate(body: BugReportDraft): BugReportValidation;
}

const derivedViews = new Set(['sections', 'fixedWhenItems', 'metadata']);

const renderedFields = new Set(['blocks', 'fixedWhenItems', 'metadata']);

const requiredSections = [
  ['symptom', 'Symptom'],
  ['stepsToReproduce', 'Steps To Reproduce'],
  ['expectedVsActual', 'Expected vs Actual'],
  ['fixedWhen', 'Fixed When'],
] as const;

/** Checks the sections of the body as it would read after rendering, so an edited view is judged as the markdown it would become, then the shape against the Zod schema. */
export class ZodBugReportValidator implements BugReportValidator {
  validate(body: BugReportDraft): BugReportValidation {
    const parsed = bugReport.schema.safeParse(body);
    const bodyIssues = parsed.success ? [] : parsed.error.issues;
    const unsafe = this.renderUnsafeIssues(bodyIssues);

    if (unsafe.length > 0) {
      return {
        ok: false,
        problems: unsafe.map((issue) => this.problemOf(issue)),
      };
    }

    let rendered: BugReportDraft;

    try {
      rendered = parseBugReport(renderBugReport(body));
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
    const issues = [
      ...this.inputIssues(bodyIssues),
      ...this.viewIssues(rendered),
    ];

    for (const issue of issues) {
      const problem = this.problemOf(issue);

      if (!reported.has(problem.section)) problems.push(problem);
    }

    return { ok: problems.length === 0, problems };
  }

  private problemOf(issue: z.core.$ZodIssue): BugReportProblem {
    const isSection = issue.path[0] === 'sections';
    const section = String(issue.path[isSection ? 1 : 0] ?? 'body');
    const detail = issue.path.slice(isSection ? 2 : 1).join('.');

    return {
      section,
      message: detail === '' ? issue.message : `${detail}: ${issue.message}`,
    };
  }

  /** Schema issues in the fields the renderer reads, other than a list that is merely empty. A body with such an issue cannot be rendered, so it is reported as it stands. */
  private renderUnsafeIssues(
    bodyIssues: z.core.$ZodIssue[],
  ): z.core.$ZodIssue[] {
    return bodyIssues.filter(
      ({ code, path }) =>
        path.length === 0 ||
        (renderedFields.has(String(path[0])) &&
          !(code === 'too_small' && path.length === 1)),
    );
  }

  /** Issues in the input as the caller wrote it, leaving out the views the renderer rewrites. */
  private inputIssues(bodyIssues: z.core.$ZodIssue[]): z.core.$ZodIssue[] {
    return bodyIssues.filter(({ path }) => !derivedViews.has(String(path[0])));
  }

  /** Issues in the views of the rendered-and-reparsed body, which is what the caller's edits become. */
  private viewIssues(rendered: BugReportDraft): z.core.$ZodIssue[] {
    const parsed = bugReport.schema.safeParse(rendered);

    return parsed.success
      ? []
      : parsed.error.issues.filter(({ path }) =>
          derivedViews.has(String(path[0])),
        );
  }

  private requiredSectionProblems(body: BugReportDraft): BugReportProblem[] {
    return requiredSections.flatMap(([section, title]) => {
      const block = body.blocks.find((candidate) => candidate.kind === section);

      if (block === undefined) {
        return [
          { section, message: `The required section "${title}" is missing.` },
        ];
      }

      if (
        section === 'fixedWhen' &&
        markdownChecklist.criteria(block.markdown).length === 0
      ) {
        return [
          {
            section,
            message:
              'The Fixed When has no checklist items. Write each condition as a `- [ ]` item.',
          },
        ];
      }

      if (markdownSections.subsectionText(block.markdown) === '') {
        return [
          { section, message: `The required section "${title}" is empty.` },
        ];
      }

      return [];
    });
  }

  private metadataProblems(body: BugReportDraft): BugReportProblem[] {
    const block = body.blocks.find(
      (candidate) => candidate.kind === 'metadata',
    );

    if (block === undefined) return [];

    const reading = markdownMetadata.metadata(block.markdown);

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

export const bugReportValidator: BugReportValidator =
  new ZodBugReportValidator();

/** Validates a parsed body. Never throws, including for a value that is not a body at all; a body that follows the format returns `{ ok: true, problems: [] }`. */
export const validateBugReport =
  bugReportValidator.validate.bind(bugReportValidator);
