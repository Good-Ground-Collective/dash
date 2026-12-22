package tasks

import "testing"

func TestSupervisorAsksForMessagesEveryTwoSecondsByDefault(t *testing.T) {
	if got := (&Supervisor{}).messagePoll(); got != defaultMessagePoll {
		t.Errorf("messagePoll() = %v, want %v", got, defaultMessagePoll)
	}
}
