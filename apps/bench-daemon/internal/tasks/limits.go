package tasks

import "time"

// isChat says whether the task is a chat, which outlives its runners and is
// stopped by silence rather than by a time limit.
func (t *taskRun) isChat() bool { return t.assigned.Kind == chatKind }

// timeLimit is how long a research task may run, waiting included: the
// Supervisor's own TimeLimit when it has one, else the task's maxRunSeconds,
// else 30 minutes.
func (t *taskRun) timeLimit() time.Duration {
	if t.supervisor.TimeLimit > 0 {
		return t.supervisor.TimeLimit
	}
	if seconds := t.assigned.Limits.MaxRunSeconds; seconds > 0 {
		return time.Duration(seconds) * time.Second
	}
	return defaultTimeLimit
}

// permissionWait is how long the runner lets one permission prompt wait.
func (t *taskRun) permissionWait() time.Duration {
	if t.supervisor.PermissionWait > 0 {
		return t.supervisor.PermissionWait
	}
	if seconds := t.assigned.Limits.PermissionWaitSeconds; seconds > 0 {
		return time.Duration(seconds) * time.Second
	}
	return defaultPermissionWait
}

// silenceLimit is how long a chat's runner may write nothing before the daemon
// stops it: the task's silenceLimitSeconds, else the Supervisor's time limit.
func (t *taskRun) silenceLimit() time.Duration {
	if seconds := t.assigned.Limits.SilenceLimitSeconds; seconds != nil && *seconds > 0 {
		return time.Duration(*seconds) * time.Second
	}
	return t.supervisor.timeLimit()
}

// idleTimeoutMs is how long a chat's runner waits for the owner before it
// leaves, or nil when the task sets none.
func (t *taskRun) idleTimeoutMs() *int64 {
	seconds := t.assigned.Limits.IdleTimeoutSeconds
	if !t.isChat() || seconds == nil || *seconds <= 0 {
		return nil
	}
	millis := (time.Duration(*seconds) * time.Second).Milliseconds()
	return &millis
}

// limitAt is the instant a research task's time limit and its grace have both
// passed.
func (t *taskRun) limitAt() time.Time {
	return t.startedAt.Add(t.timeLimit() + t.supervisor.limitGrace())
}

// newLimitTimer is the timer that ends the task: a research task's time limit
// and grace from its start, or for a chat a stopped timer that the silence
// limit starts once its runner does.
func (t *taskRun) newLimitTimer() *time.Timer {
	if t.isChat() {
		timer := time.NewTimer(t.silenceLimit())
		timer.Stop()
		return timer
	}
	return time.NewTimer(t.limitAt().Sub(t.supervisor.now()))
}

// noteOutput starts or restarts a chat's silence limit, because its runner
// wrote a line. A stopping task keeps the limit it has.
func (t *taskRun) noteOutput(limit *time.Timer) {
	if !t.isChat() || t.stopping {
		return
	}
	limit.Reset(t.silenceLimit())
}

// limitReached notes which limit ran out: a chat's silence or a research
// task's time.
func (t *taskRun) limitReached() {
	if t.isChat() {
		t.silent = true
		return
	}
	t.timedOut = true
}
