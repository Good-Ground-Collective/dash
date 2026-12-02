import { DBOS, type WorkflowStatus } from '@dbos-inc/dbos-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  JiraDueRetirement,
  retiredJiraDueQueueName,
  retiredJiraDueScheduleName,
  retiredJiraDueWorkflowNames,
} from '#src/jira-due/services/jira-due-retirement/jira-due-retirement.ts';

class Stored {
  static workflow(workflowID: string): WorkflowStatus {
    return {
      workflowID,
      workflowName: 'jiraDueConnection',
      workflowClassName: '',
      status: 'ENQUEUED',
      queueName: retiredJiraDueQueueName,
      priority: 0,
      createdAt: 0,
    };
  }

  static schedule(): NonNullable<Awaited<ReturnType<typeof DBOS.getSchedule>>> {
    return {
      scheduleId: 'schedule-1',
      scheduleName: retiredJiraDueScheduleName,
      workflowName: 'jiraDueScheduled',
      workflowClassName: '',
      schedule: '0 */15 * * * *',
      status: 'ACTIVE',
      context: null,
      lastFiredAt: null,
      automaticBackfill: false,
      cronTimezone: null,
      queueName: null,
    };
  }
}

describe('JiraDueRetirement', () => {
  const getSchedule = vi.spyOn(DBOS, 'getSchedule');
  const deleteSchedule = vi.spyOn(DBOS, 'deleteSchedule');
  const listWorkflows = vi.spyOn(DBOS, 'listWorkflows');
  const cancelWorkflow = vi.spyOn(DBOS, 'cancelWorkflow');

  beforeEach(() => {
    getSchedule.mockResolvedValue(null);
    deleteSchedule.mockResolvedValue(undefined);
    listWorkflows.mockResolvedValue([]);
    cancelWorkflow.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('constructs with no arguments', () => {
    expect(() => new JiraDueRetirement()).not.toThrow();
  });

  it('deletes the stored due-Jira schedule on activation', async () => {
    getSchedule.mockResolvedValue(Stored.schedule());

    await new JiraDueRetirement().activate();

    expect(deleteSchedule).toHaveBeenCalledExactlyOnceWith(
      retiredJiraDueScheduleName,
    );
  });

  it('deletes nothing once the schedule is gone', async () => {
    await new JiraDueRetirement().activate();

    expect(deleteSchedule).not.toHaveBeenCalled();
  });

  it('cancels each unfinished retired workflow once', async () => {
    listWorkflows.mockImplementation(async (input) =>
      input.queueName === retiredJiraDueQueueName
        ? [Stored.workflow('queued-1'), Stored.workflow('queued-2')]
        : [Stored.workflow('queued-2'), Stored.workflow('scheduled-1')],
    );

    await new JiraDueRetirement().activate();

    expect(cancelWorkflow.mock.calls.map(([id]) => id).sort()).toEqual([
      'queued-1',
      'queued-2',
      'scheduled-1',
    ]);
    expect(listWorkflows).toHaveBeenCalledWith(
      expect.objectContaining({ workflowName: retiredJiraDueWorkflowNames }),
    );
  });

  it('cancels nothing when no retired workflow is waiting', async () => {
    await new JiraDueRetirement().activate();

    expect(cancelWorkflow).not.toHaveBeenCalled();
  });
});
