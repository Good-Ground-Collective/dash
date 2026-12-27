package tasks

import "time"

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
// The runner writes nothing while it waits for its owner's next message, which
// ends in its idle line once its idle timeout and its cancel grace have passed,
// so the limit is never shorter than those.
func (t *taskRun) silenceLimit() time.Duration {
	limit := t.supervisor.timeLimit()
	if seconds := t.assigned.Limits.SilenceLimitSeconds; seconds != nil && *seconds > 0 {
		limit = time.Duration(*seconds) * time.Second
	}
	if idle := t.idleTimeoutMs(); idle != nil {
		limit = max(limit, time.Duration(*idle)*time.Millisecond+t.supervisor.cancelGrace())
	}
	return limit
}

// idleTimeoutMs is how long a chat's runner waits for the owner before it
// leaves, or nil when the task sets none.
func (t *taskRun) idleTimeoutMs() *int64 {
	seconds := t.assigned.Limits.IdleTimeoutSeconds
	if !t.isChat() || seconds == nil || *seconds <= 0 {
		return nil
	}
	return new((time.Duration(*seconds) * time.Second).Milliseconds())
}

// limitAt is the instant a research task's time limit and its grace have both
// passed.
func (t *taskRun) limitAt() time.Time {
	return t.startedAt.Add(t.timeLimit() + t.supervisor.limitGrace())
}

// newLimitTimer is the timer that ends the task: a research task's time limit
// and grace from its start, or a chat's silence limit from now, preparation
// included, which its runner's output restarts.
func (t *taskRun) newLimitTimer() *time.Timer {
	if t.isChat() {
		return t.supervisor.limitTimer(t.silenceLimit())
	}
	return t.supervisor.limitTimer(t.limitAt().Sub(t.supervisor.now()))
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
