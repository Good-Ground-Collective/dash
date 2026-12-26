import { describe, expect, it, vi } from 'vitest';
import { PageQuestionArtifactOpener } from '#lib/artifacts/studio/dialog/question-artifact-opener.ts';

const request = { questionId: 'q1', artifactId: 'a1', variantKey: 'A' };
const trigger = { focus: () => {} };

class Opening {
  static with(props: { dialogOpens: boolean | null; phone: boolean }) {
    const dialog = vi.fn(() => props.dialogOpens === true);
    const sheet = vi.fn();
    const visit = vi.fn();
    new PageQuestionArtifactOpener({
      dialog:
        props.dialogOpens === null
          ? null
          : {
              request: null,
              open: dialog,
              close: async () => {},
              handOver: () => {},
            },
      sheet: { open: sheet },
      visit,
    }).open({ request, trigger, phone: props.phone });
    return { dialog, sheet, visit };
  }
}

describe('PageQuestionArtifactOpener', () => {
  it('opens the page’s dialog on a desktop', () => {
    const { dialog, sheet, visit } = Opening.with({
      dialogOpens: true,
      phone: false,
    });

    expect(dialog).toHaveBeenCalledWith(request, trigger);
    expect(sheet).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();
  });

  it('goes to Studio where the page offers no dialog', () => {
    const { visit } = Opening.with({ dialogOpens: null, phone: false });

    expect(visit).toHaveBeenCalledWith('/questions/q1?artifact=a1');
  });

  it('opens the sheet on a phone', () => {
    const { dialog, sheet } = Opening.with({ dialogOpens: true, phone: true });

    expect(sheet).toHaveBeenCalledWith(request, trigger);
    expect(dialog).not.toHaveBeenCalled();
  });
});
