import { afterEach, describe, expect, it } from 'vitest';

import {
  missingKey,
  roadmap,
  TrackerJira,
} from '#src/__tests__/support/tracker-jira.ts';
import { JiraRequestFailedError } from '#src/errors.ts';

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

describe('JiraTaskTracker followed keys Jira cannot find', () => {
  it('skips a missing key, records it and still reads the rest', async () => {
    jira = await TrackerJira.start(roadmap);
    const tracker = jira.tracker(['IDEA-1', missingKey]);

    const snapshot = await tracker.read();

    expect(snapshot.initiatives.map(({ title }) => title)).toEqual([
      'Faster onboarding',
    ]);
    expect(snapshot.epics).toHaveLength(2);
    expect(snapshot.tickets).toHaveLength(3);
    expect(tracker.droppedKeys).toEqual([missingKey]);
    expect(jira.jira.jqls().slice(0, 2)).toEqual([
      `key in (IDEA-1, ${missingKey}) ORDER BY key ASC`,
      'key in (IDEA-1) ORDER BY key ASC',
    ]);
  });

  it('does not touch the other batches when one batch has a missing key', async () => {
    const epics = TrackerJira.epics(60);
    jira = await TrackerJira.start(epics);
    const tracker = jira.tracker([missingKey, ...epics.map(({ key }) => key)]);

    const snapshot = await tracker.read();

    expect(snapshot.epics).toHaveLength(60);
    expect(tracker.droppedKeys).toEqual([missingKey]);
  });

  it('reads nothing and calls nothing more when every followed key is missing', async () => {
    jira = await TrackerJira.start(roadmap);
    const tracker = jira.tracker([missingKey]);

    const snapshot = await tracker.read();

    expect(snapshot.epics).toEqual([]);
    expect(tracker.droppedKeys).toEqual([missingKey]);
    expect(jira.jira.requests).toHaveLength(1);
  });
});

describe('JiraTaskTracker missing key wording and overlapping reads', () => {
  it.each(['issue-with-key', 'value-for-field'] as const)(
    'drops a missing key worded as %s and still reads the rest',
    async (form) => {
      jira = await TrackerJira.start(roadmap);
      jira.jira.missingKeyForm = form;
      const tracker = jira.tracker(['IDEA-1', missingKey]);

      const snapshot = await tracker.read();

      expect(tracker.droppedKeys).toEqual([missingKey]);
      expect(snapshot.initiatives).toHaveLength(1);
      expect(snapshot.epics).toHaveLength(2);
      expect(snapshot.tickets).toHaveLength(3);
    },
  );

  it('ignores a quoted key that is not in the batch and still fails', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.reply = {
      status: 400,
      body: JSON.stringify({
        errorMessages: [
          "The value 'OTHER-1' does not exist for the field 'key'.",
        ],
      }),
    };
    const tracker = jira.tracker(['IDEA-1']);

    await expect(tracker.read()).rejects.toMatchObject({ status: 400 });
    expect(tracker.droppedKeys).toEqual([]);
  });

  it('keeps each overlapping read whole', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.firstRequestDelayMs = 150;
    const tracker = jira.tracker(['IDEA-1', missingKey]);

    const slow = tracker.read();
    const fast = tracker.read();
    await fast;
    expect(tracker.droppedKeys).toEqual([missingKey]);
    await slow;

    expect(tracker.droppedKeys).toEqual([missingKey]);
  });

  it('leaves no partial list when a read fails', async () => {
    jira = await TrackerJira.start(roadmap);
    const tracker = jira.tracker(['IDEA-1', missingKey]);
    await tracker.read();
    jira.jira.reply = { status: 500 };

    await expect(tracker.read()).rejects.toBeInstanceOf(Error);
    expect(tracker.droppedKeys).toEqual([missingKey]);
  });
});

describe('JiraTaskTracker 400s that name no missing key', () => {
  it('still fails on a 400 that names no key, and carries Jira errorMessages', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.reply = {
      status: 400,
      body: JSON.stringify({ errorMessages: ['Error in the JQL Query'] }),
    };

    await expect(jira.tracker(['IDEA-1']).read()).rejects.toMatchObject({
      name: JiraRequestFailedError.name,
      status: 400,
      messages: ['Error in the JQL Query'],
    });
  });

  it('still fails on a 400 whose body is not readable', async () => {
    jira = await TrackerJira.start(roadmap);
    jira.jira.reply = { status: 400, body: '<html>bad</html>' };

    await expect(jira.tracker(['IDEA-1']).read()).rejects.toMatchObject({
      name: JiraRequestFailedError.name,
      status: 400,
      messages: [],
    });
  });
});
