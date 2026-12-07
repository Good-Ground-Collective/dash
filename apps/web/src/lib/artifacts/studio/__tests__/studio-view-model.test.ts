import { describe, expect, it } from 'vitest';
import {
  StudioViewModel,
  type StudioViewChoice,
} from '#lib/artifacts/studio/studio-view-model.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type {
  NeedsYouAsk,
  NeedsYouAskArtifact,
} from '#lib/needs-you/needs-you-ask-contracts.ts';

const [ask] = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
}).asks;
const [sampled] = ask?.artifacts ?? [];

if (ask === undefined || sampled === undefined) {
  throw new Error('The sample item asks about an artifact');
}

const askedAbout: NeedsYouAsk = ask;

const versionIds = [
  'e0000000-0000-4000-8000-000000000001',
  'e0000000-0000-4000-8000-000000000002',
  'e0000000-0000-4000-8000-000000000003',
];

const artifact: NeedsYouAskArtifact = {
  ...sampled,
  widths: ['compact', 'wide'],
  versionId: versionIds[2] ?? '',
  history: [1, 2, 3].map((version) => ({
    version,
    versionId: versionIds[version - 1] ?? '',
  })),
};

class Models {
  static only(variantKey: string): StudioViewChoice {
    return { kind: 'variant', variantKey };
  }

  static of(
    props: {
      view?: StudioViewChoice;
      width?: 'compact' | 'wide' | null;
      viewing?: number | null;
      artifact?: NeedsYouAskArtifact;
    } = {},
  ) {
    return StudioViewModel.of({
      ask: askedAbout,
      artifact: props.artifact ?? artifact,
      view: props.view ?? StudioViewModel.COMPARE,
      width: props.width ?? null,
      viewing: props.viewing ?? null,
    });
  }
}

const { of: modelOf, only } = Models;
const compare = StudioViewModel.COMPARE;

describe('StudioViewModel views', () => {
  it('offers Compare and one view per variant, and compares every variant by default', () => {
    const model = modelOf();

    expect(model.views.map(({ label }) => label)).toEqual([
      'Compare',
      'A only',
      'B only',
    ]);
    expect(model.view).toEqual(compare);
    expect(model.views.map(({ selected }) => selected)).toEqual([
      true,
      false,
      false,
    ]);
    expect(model.frames.map(({ variantKey }) => variantKey)).toEqual([
      'A',
      'B',
    ]);
  });

  it('shows one variant alone for its view', () => {
    const model = modelOf({ view: only('B') });

    expect(model.view).toEqual(only('B'));
    expect(model.views.map(({ selected }) => selected)).toEqual([
      false,
      false,
      true,
    ]);
    expect(model.frames.map(({ variantKey }) => variantKey)).toEqual(['B']);
  });

  it('falls back to Compare for a variant the artifact does not have', () => {
    expect(modelOf({ view: only('Z') }).view).toEqual(compare);
  });

  it('has nothing to switch for a single variant', () => {
    const [sole] = artifact.variants;
    if (sole === undefined) throw new Error('The sample has variants');

    const model = modelOf({ artifact: { ...artifact, variants: [sole] } });

    expect(model.views).toEqual([]);
    expect(model.frames).toHaveLength(1);
    expect(model).toMatchObject({ single: true, width: 'wide' });
    expect(model.frames[0]?.title).toBe(sole.label);
  });
});

describe('StudioViewModel views of a variant keyed `compare`', () => {
  it('keeps a variant keyed `compare` apart from the Compare view', () => {
    const [first] = artifact.variants;
    if (first === undefined) throw new Error('The sample has variants');
    const keyedCompare: NeedsYouAskArtifact = {
      ...artifact,
      variants: [first, { ...first, key: 'compare', label: 'Side by side' }],
    };

    const all = modelOf({ artifact: keyedCompare });
    const alone = modelOf({ artifact: keyedCompare, view: only('compare') });

    expect(new Set(all.views.map(({ id }) => id)).size).toBe(3);
    expect(all.frames.map(({ variantKey }) => variantKey)).toEqual([
      'A',
      'compare',
    ]);
    expect(alone.view).toEqual(only('compare'));
    expect(alone.views.map(({ selected }) => selected)).toEqual([
      false,
      false,
      true,
    ]);
    expect(alone.frames.map(({ variantKey }) => variantKey)).toEqual([
      'compare',
    ]);
  });
});

describe('StudioViewModel frames', () => {
  it('labels each frame with its key and label, the file and whether its option is recommended', () => {
    const [a, b] = modelOf().frames;

    expect(a).toMatchObject({
      title: 'A · Dense table',
      file: 'Benches layout · sandboxed',
      recommended: true,
      choosable: true,
    });
    expect(b).toMatchObject({
      title: 'B · Grouped by bench',
      recommended: false,
    });
  });

  it('cannot be chosen when no option stands for the variant', () => {
    const plain = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000002',
      openedAt: '2026-12-04T11:56:00.000Z',
    }).asks[0];
    if (plain === undefined) throw new Error('The sample asks a question');

    const model = StudioViewModel.of({
      ask: plain,
      artifact,
      view: compare,
      width: null,
      viewing: null,
    });

    expect(model.frames.every(({ choosable }) => !choosable)).toBe(true);
  });

  it('runs compact frames at 420 px and lets wide frames fill the column', () => {
    expect(modelOf().frames.map(({ pixels }) => pixels)).toEqual([420, 420]);
    expect(
      modelOf({ width: 'wide' }).frames.map(({ pixels }) => pixels),
    ).toEqual([null, null]);
  });
});

describe('StudioViewModel widths', () => {
  it('enables only the widths the artifact declares', () => {
    const model = modelOf({ artifact: { ...artifact, widths: ['wide'] } });

    expect(model.widths).toEqual([
      { width: 'compact', label: 'Compact', enabled: false },
      { width: 'wide', label: 'Wide', enabled: true },
    ]);
  });

  it('starts compact, or wide for a wide-only artifact, and ignores a width it cannot show', () => {
    expect(modelOf().width).toBe('compact');
    expect(modelOf({ width: 'wide' }).width).toBe('wide');

    const wideOnly = { ...artifact, widths: ['wide' as const] };
    expect(modelOf({ artifact: wideOnly }).width).toBe('wide');
    expect(modelOf({ artifact: wideOnly, width: 'compact' }).width).toBe(
      'wide',
    );
  });

  it('enables both widths for an artifact that declares none', () => {
    const model = modelOf({ artifact: { ...artifact, widths: [] } });

    expect(model.widths.every(({ enabled }) => enabled)).toBe(true);
  });
});

describe('StudioViewModel versions', () => {
  it('shows the newest version, “v3 of 3”, from its own id', () => {
    const model = modelOf();

    expect(model.versionLabel).toBe('v3 of 3');
    expect(model.viewingNote).toBeNull();
    expect(model.frames.map(({ versionId }) => versionId)).toEqual([
      versionIds[2],
      versionIds[2],
    ]);
    expect(model.versions.map(({ label }) => label)).toEqual([
      'v3',
      'v2',
      'v1',
    ]);
  });

  it('loads an older version in every frame and says which one is on view', () => {
    const model = modelOf({ viewing: 1 });

    expect(model.shownVersion).toBe(1);
    expect(model.versionLabel).toBe('v1 of 3');
    expect(model.viewingNote).toBe('Viewing v1 of 3');
    expect(model.frames.map(({ versionId }) => versionId)).toEqual([
      versionIds[0],
      versionIds[0],
    ]);
  });

  it('shows the newest for a version it has no id for', () => {
    expect(modelOf({ viewing: 9 }).shownVersion).toBe(3);
  });

  it('has only the newest version from a Mission Control that sends no history', () => {
    const { history: _history, ...bare } = artifact;

    const model = modelOf({ artifact: bare, viewing: 1 });

    expect(model.versions).toEqual([{ version: 3, label: 'v3' }]);
    expect(model.shownVersion).toBe(3);
    expect(model.frames[0]?.versionId).toBe(versionIds[2]);
  });

  it('has no version to load without an id', () => {
    const { versionId: _versionId, history: _history, ...bare } = artifact;

    expect(modelOf({ artifact: bare }).frames[0]?.versionId).toBeNull();
  });
});

const [a, b] = artifact.variants;
if (a === undefined || b === undefined) {
  throw new Error('The sample has two variants');
}
const renamed = { key: 'C', label: 'Cards' };
const changed: NeedsYouAskArtifact = {
  ...artifact,
  version: 2,
  versionId: versionIds[1] ?? '',
  variants: [a, b],
  history: [
    {
      version: 1,
      versionId: versionIds[0] ?? '',
      variants: [{ key: a.key, label: a.label }, renamed],
    },
    {
      version: 2,
      versionId: versionIds[1] ?? '',
      variants: [a, b],
    },
  ],
};

describe('StudioViewModel frames of an older version', () => {
  it('builds an older version’s frames from the variants it offered', () => {
    const model = modelOf({ artifact: changed, viewing: 1 });

    expect(model.frames.map(({ variantKey }) => variantKey)).toEqual([
      'A',
      'C',
    ]);
    expect(model.frames.map(({ title }) => title)).toEqual([
      'A · Dense table',
      'C · Cards',
    ]);
    expect(model.views.map(({ label }) => label)).toEqual([
      'Compare',
      'A only',
      'C only',
    ]);
  });

  it('does not request a variant the shown version lacks, falling back to Compare', () => {
    const model = modelOf({ artifact: changed, viewing: 1, view: only('B') });

    expect(model.view).toEqual(compare);
    expect(model.frames.map(({ variantKey }) => variantKey)).toEqual([
      'A',
      'C',
    ]);
  });
});

describe('StudioViewModel versions that list their variants', () => {
  it('leaves a frame with no option to choose, so Send still works from the rail', () => {
    const model = modelOf({ artifact: changed, viewing: 1 });

    expect(
      model.frames.find(({ variantKey }) => variantKey === 'C'),
    ).toMatchObject({
      choosable: false,
    });
    expect(
      model.frames.find(({ variantKey }) => variantKey === 'A'),
    ).toMatchObject({
      choosable: true,
    });
  });

  it('uses the newest variants for a history entry that lists none', () => {
    const bare: NeedsYouAskArtifact = {
      ...changed,
      history: changed.history?.map(({ version, versionId }) => ({
        version,
        versionId,
      })),
    };

    expect(
      modelOf({ artifact: bare, viewing: 1 }).frames.map(
        ({ variantKey }) => variantKey,
      ),
    ).toEqual(['A', 'B']);
  });
});
