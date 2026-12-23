package tasks

import (
	"unicode/utf8"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// maxOpenStringRunes is the most Dash takes in a reading's status or limit type.
const maxOpenStringRunes = 64

// reading is the line as a task.update carries it, and false for one Dash would
// refuse: an empty or over-long status, no observation time or a negative
// utilization. Status is an open string, so one this bench does not know is
// passed on. Refusing the update would refuse the lease renewal with it.
func (l rateLimitLine) reading() (standards.TaskUpdateV1PayloadRateLimit, bool) {
	length := utf8.RuneCountInString(l.Status)
	if length == 0 || length > maxOpenStringRunes || l.ObservedAt.IsZero() || (l.Utilization != nil && *l.Utilization < 0) {
		return standards.TaskUpdateV1PayloadRateLimit{}, false
	}

	reading := standards.TaskUpdateV1PayloadRateLimit{
		Status:      l.Status,
		Utilization: l.Utilization,
		ObservedAt:  l.ObservedAt.UTC(),
	}
	if l.ResetsAt != nil {
		reading.ResetsAt = new(l.ResetsAt.UTC())
	}
	if l.RateLimitType != "" && utf8.RuneCountInString(l.RateLimitType) <= maxOpenStringRunes {
		reading.RateLimitType = &l.RateLimitType
	}
	return reading, true
}
