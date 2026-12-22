import { ChatMessageCases } from '#src/tasks/__tests__/support/cases/chat-message-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_chat_messages',
  cases: (world) => {
    ChatMessageCases.define(world);
  },
});
