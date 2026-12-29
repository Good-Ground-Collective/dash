import { describe, expect, it } from 'vitest';
import { WorkspaceSettingsForm } from '#lib/workspaces/settings/workspace-settings-form.ts';

const none = {
  briefingMonthlyBudgetUsd: null,
  summaryMonthlyBudgetUsd: null,
  mentionMonthlyBudgetUsd: null,
  reviewPickMonthlyBudgetUsd: null,
  briefingModel: null,
  briefingHours: null,
  timeZone: null,
};
const empty = WorkspaceSettingsForm.fields(none);

describe('WorkspaceSettingsForm', () => {
  it('shows an override as text, a zero budget included, and the default as empty', () => {
    const fields = WorkspaceSettingsForm.fields({
      ...none,
      briefingMonthlyBudgetUsd: 0,
      briefingHours: [8],
    });

    expect(fields).toEqual({
      ...empty,
      briefingMonthlyBudgetUsd: '0',
      briefingHours: [8],
    });
  });

  it('sends empty fields as null', () => {
    expect(WorkspaceSettingsForm.entry(empty)).toEqual({
      valid: true,
      overrides: none,
    });
  });

  it('sends what was typed, with the hours sorted', () => {
    const entry = WorkspaceSettingsForm.entry({
      ...empty,
      mentionMonthlyBudgetUsd: ' 7.5 ',
      briefingModel: 'gpt-big',
      briefingHours: [17, 8],
      timeZone: ' Europe/London ',
    });

    expect(entry).toEqual({
      valid: true,
      overrides: {
        ...none,
        mentionMonthlyBudgetUsd: 7.5,
        briefingModel: 'gpt-big',
        briefingHours: [8, 17],
        timeZone: 'Europe/London',
      },
    });
  });
});

describe('WorkspaceSettingsForm briefing models', () => {
  const allowed = ['gpt-default', 'gpt-big'];

  it.each([
    ['', ['gpt-big']],
    ['gpt-big', ['gpt-big']],
    ['gpt-default', ['gpt-default', 'gpt-big']],
  ])('lists, with %j chosen, %j', (chosen, listed) => {
    expect(
      WorkspaceSettingsForm.briefingModels({
        allowed,
        standard: 'gpt-default',
        chosen,
      }),
    ).toEqual(listed);
  });
});

describe('WorkspaceSettingsForm refusals and reloads', () => {
  it.each([
    [{ briefingMonthlyBudgetUsd: 'ten' }, 'Enter a dollar amount'],
    [{ summaryMonthlyBudgetUsd: '-1' }, 'A budget can’t be negative'],
    [{ reviewPickMonthlyBudgetUsd: '1e12' }, 'That budget is too big'],
    [{ timeZone: '+05:00' }, 'Not an IANA time zone name'],
  ])('refuses %o', (typed, problem) => {
    expect(WorkspaceSettingsForm.entry({ ...empty, ...typed })).toEqual({
      valid: false,
      problem,
    });
  });

  it('keeps what the person changed and takes the latest of everything else', () => {
    const rebased = WorkspaceSettingsForm.rebased({
      typed: { ...empty, summaryMonthlyBudgetUsd: '3' },
      saved: empty,
      latest: {
        ...empty,
        summaryMonthlyBudgetUsd: '9',
        timeZone: 'Europe/Paris',
      },
    });

    expect(rebased).toEqual({
      ...empty,
      summaryMonthlyBudgetUsd: '3',
      timeZone: 'Europe/Paris',
    });
  });
});
