import { describe, expect, it } from 'vitest';
import { MappingScene } from '#lib/tracker-mappings/__tests__/support/mapping-scene.ts';

describe('MappingFlowSvelte placing values', () => {
  it('shows a placed value at once and takes it from every other row', async () => {
    const scene = new MappingScene();

    const saving = scene.flow.place('review', 'in-review');

    expect(scene.values('review')).toEqual(['in-review']);
    expect(scene.offered('done')).toEqual([]);
    await saving;
    expect(scene.served.changes).toEqual([
      { stage: 'review', values: ['in-review'], source: 'label' },
    ]);
  });

  it('offers a removed value again, keeping the row’s source', async () => {
    const scene = new MappingScene();

    await scene.flow.remove('doing', 'in-progress');

    expect(scene.offered('doing')).toEqual(['in-progress', 'in-review']);
    expect(scene.flow.unmapped).toHaveLength(3);
  });

  it('keeps the source chosen for an empty row without saving it', async () => {
    const scene = new MappingScene();

    await scene.flow.changeSource('done', 'project_status');

    expect(scene.offered('done')).toEqual(['Shipped']);
    expect(scene.served.changes).toEqual([]);
  });

  it('clears a row’s values when its source changes', async () => {
    const scene = new MappingScene();

    await scene.flow.changeSource('doing', 'project_status');

    expect(scene.served.changes).toEqual([
      { stage: 'doing', values: [], source: 'project_status' },
    ]);
    expect(scene.offered('doing')).toEqual(['Shipped']);
  });
});

describe('MappingFlowSvelte refusals', () => {
  it('rolls a refused change back', async () => {
    const scene = new MappingScene();
    scene.served.refusal = 500;

    await scene.flow.place('review', 'in-review');

    expect(scene.values('review')).toEqual([]);
    expect(scene.flow.problem).toBe(
      'Dash couldn’t save the Review row. Try again.',
    );
  });

  it('reads the mapping again after a 409', async () => {
    const scene = new MappingScene();
    scene.served.claim('done', 'in-review');
    scene.served.refusal = 409;

    await scene.flow.place('review', 'in-review');

    expect(scene.values('review')).toEqual([]);
    expect(scene.values('done')).toEqual(['in-review']);
    expect(scene.flow.problem).toBe(
      'That value is already mapped to another stage.',
    );
  });

  it('says the session ended on a 401', async () => {
    const scene = new MappingScene();
    scene.served.refusal = 401;

    await scene.flow.place('review', 'in-review');

    expect(scene.flow.problem).toBe(
      'Your session ended. Sign in again to change mappings.',
    );
  });

  it('refreshes only after the save under way', async () => {
    const scene = new MappingScene();

    await Promise.all([
      scene.flow.place('review', 'in-review'),
      scene.flow.refresh(),
    ]);

    expect(scene.values('review')).toEqual(['in-review']);
  });
});
