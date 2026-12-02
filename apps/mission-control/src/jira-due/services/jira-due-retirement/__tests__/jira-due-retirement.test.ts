import { describe, expect, it } from 'vitest';

import {
  JiraDueRetirement,
  retiredJiraDueScheduleName,
  type ScheduleStore,
} from '#src/jira-due/services/jira-due-retirement/jira-due-retirement.ts';

class StoredSchedules implements ScheduleStore {
  readonly deleted: string[] = [];
  private readonly stored: string[];

  constructor(stored: string[]) {
    this.stored = stored;
  }

  async getSchedule(name: string): Promise<{ scheduleName: string } | null> {
    return this.stored.includes(name) ? { scheduleName: name } : null;
  }

  async deleteSchedule(name: string): Promise<void> {
    this.deleted.push(name);
  }
}

describe('JiraDueRetirement', () => {
  it('deletes the stored due-Jira schedule on activation', async () => {
    const schedules = new StoredSchedules([retiredJiraDueScheduleName]);

    await new JiraDueRetirement({ schedules }).activate();

    expect(schedules.deleted).toEqual([retiredJiraDueScheduleName]);
  });

  it('deletes nothing once the schedule is gone', async () => {
    const schedules = new StoredSchedules([]);

    await new JiraDueRetirement({ schedules }).activate();

    expect(schedules.deleted).toEqual([]);
  });
});
