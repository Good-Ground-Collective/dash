import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PermissionScenario } from '#src/__tests__/support/permission-scenario/permission-scenario.js';
import { ClaudeProcessConfig } from '#src/config/claude-process-config.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { MailboxPermissionRouter } from '#src/services/permission-router/permission-router.js';

let scenario: PermissionScenario;

beforeEach(async () => {
  scenario = new PermissionScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

describe('MailboxPermissionRouter routing in a task session', () => {
  it('stands aside when DASH_TASK_ID is set, where it would route otherwise', async () => {
    const invocation = scenario.permissionInvocation();
    const taskConfig = HooksConfig.fromEnvironment({
      DASH_TASK_ID: 'task-1',
      DASH_STATE_DIR: scenario.state.directory,
      AGENTIC_STATE_DIR: scenario.state.config.mailboxRoot,
    });

    expect(await scenario.permissionRouter().routes(invocation)).toBe(true);
    expect(
      await new MailboxPermissionRouter({
        config: taskConfig,
        claude: new ClaudeProcessConfig({ attended: true }),
      }).routes(invocation),
    ).toBe(false);
  });
});
