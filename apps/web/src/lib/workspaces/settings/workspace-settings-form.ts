import { z } from 'zod';
import {
  briefingHoursSchema,
  budgetUsdSchema,
  timeZoneSchema,
  type WorkspaceSettingOverrides,
} from '#lib/api/workspaces/workspace-settings-contracts.ts';

/** What the form holds. An empty text field, no model or no chosen hour takes the default. */
export interface WorkspaceSettingsFields {
  briefingMonthlyBudgetUsd: string;
  summaryMonthlyBudgetUsd: string;
  mentionMonthlyBudgetUsd: string;
  reviewPickMonthlyBudgetUsd: string;
  briefingModel: string;
  briefingHours: number[];
  timeZone: string;
}

const budgetFieldSchema = z
  .string()
  .trim()
  .transform((text) => (text === '' ? null : Number(text)))
  .pipe(budgetUsdSchema.nullable());

const fieldsSchema = z.object({
  briefingMonthlyBudgetUsd: budgetFieldSchema,
  summaryMonthlyBudgetUsd: budgetFieldSchema,
  mentionMonthlyBudgetUsd: budgetFieldSchema,
  reviewPickMonthlyBudgetUsd: budgetFieldSchema,
  briefingModel: z.string().transform((model) => model || null),
  briefingHours: z
    .array(z.int())
    .transform((hours) => (hours.length === 0 ? null : hours))
    .pipe(briefingHoursSchema.nullable()),
  timeZone: z
    .string()
    .trim()
    .transform((text) => (text === '' ? null : text))
    .pipe(timeZoneSchema.nullable()),
});

export type WorkspaceSettingsEntry =
  | { valid: true; overrides: WorkspaceSettingOverrides }
  | { valid: false; problem: string };

/** The budgets form: a workspace's overrides as typed text, and back. */
export class WorkspaceSettingsForm {
  static fields(overrides: WorkspaceSettingOverrides): WorkspaceSettingsFields {
    return {
      briefingMonthlyBudgetUsd: String(
        overrides.briefingMonthlyBudgetUsd ?? '',
      ),
      summaryMonthlyBudgetUsd: String(overrides.summaryMonthlyBudgetUsd ?? ''),
      mentionMonthlyBudgetUsd: String(overrides.mentionMonthlyBudgetUsd ?? ''),
      reviewPickMonthlyBudgetUsd: String(
        overrides.reviewPickMonthlyBudgetUsd ?? '',
      ),
      briefingModel: overrides.briefingModel ?? '',
      briefingHours: overrides.briefingHours ?? [],
      timeZone: overrides.timeZone ?? '',
    };
  }

  /**
   * The models listed under the picker's placeholder. The placeholder already stands for the
   * default, so the default is listed only while the workspace has chosen it by name.
   */
  static briefingModels(props: {
    allowed: string[];
    standard: string;
    chosen: string;
  }): string[] {
    const { allowed, standard, chosen } = props;
    return allowed.filter((model) => model !== standard || model === chosen);
  }

  /** What saving `fields` would send, or why it can't be sent. */
  static entry(fields: WorkspaceSettingsFields): WorkspaceSettingsEntry {
    const parsed = fieldsSchema.safeParse(fields);
    return parsed.success
      ? { valid: true, overrides: parsed.data }
      : {
          valid: false,
          problem: parsed.error.issues[0]?.message ?? 'Check the values',
        };
  }

  /**
   * The fields after the saved settings moved from `saved` to `latest`: a field the person has
   * changed keeps what they typed, and every other one takes the latest value.
   */
  static rebased(props: {
    typed: WorkspaceSettingsFields;
    saved: WorkspaceSettingsFields;
    latest: WorkspaceSettingsFields;
  }): WorkspaceSettingsFields {
    const { typed, saved, latest } = props;
    const next = <Name extends keyof WorkspaceSettingsFields>(
      name: Name,
    ): WorkspaceSettingsFields[Name] =>
      String(typed[name]) === String(saved[name]) ? latest[name] : typed[name];

    return {
      briefingMonthlyBudgetUsd: next('briefingMonthlyBudgetUsd'),
      summaryMonthlyBudgetUsd: next('summaryMonthlyBudgetUsd'),
      mentionMonthlyBudgetUsd: next('mentionMonthlyBudgetUsd'),
      reviewPickMonthlyBudgetUsd: next('reviewPickMonthlyBudgetUsd'),
      briefingModel: next('briefingModel'),
      briefingHours: next('briefingHours'),
      timeZone: next('timeZone'),
    };
  }
}
