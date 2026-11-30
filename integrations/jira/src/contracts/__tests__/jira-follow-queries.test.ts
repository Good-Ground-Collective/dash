import { describe, expect, it } from 'vitest';

import { JiraFollowQueries } from '#src/contracts/jira-follow-queries.ts';

describe('JiraFollowQueries.matching', () => {
  it('finds one idea or epic by its key, in any case', () => {
    expect(JiraFollowQueries.matching(' nova-2 ')).toBe(
      'issuetype in (Idea, Epic) AND key = NOVA-2',
    );
  });

  it('asks for every word of the summary as the start of a word, newest change first', () => {
    expect(JiraFollowQueries.matching('Faster onboard')).toBe(
      'issuetype in (Idea, Epic) AND summary ~ "Faster*" AND summary ~ "onboard*" ORDER BY updated DESC',
    );
  });

  it('keeps quotes, backslashes and symbols a person types out of the query', () => {
    expect(JiraFollowQueries.matching('a" OR \\ -- (x)')).toBe(
      'issuetype in (Idea, Epic) AND summary ~ "a*" AND summary ~ "OR*" AND summary ~ "x*" ORDER BY updated DESC',
    );
  });

  it('reads words in any script and at most six', () => {
    expect(JiraFollowQueries.matching('café 日本語 1 2 3 4 5 6 7')).toBe(
      'issuetype in (Idea, Epic) AND summary ~ "café*" AND summary ~ "日本語*" AND summary ~ "1*" AND summary ~ "2*" AND summary ~ "3*" AND summary ~ "4*" ORDER BY updated DESC',
    );
  });

  it('can ask for epics alone', () => {
    expect(JiraFollowQueries.epicsMatching('onboard')).toBe(
      'issuetype = Epic AND summary ~ "onboard*" ORDER BY updated DESC',
    );
    expect(JiraFollowQueries.epicsMatching('nova-2')).toBe(
      'issuetype = Epic AND key = NOVA-2',
    );
  });
});
