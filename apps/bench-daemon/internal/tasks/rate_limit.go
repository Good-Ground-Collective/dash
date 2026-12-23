package tasks

import (
	"slices"
	"unicode/utf8"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const maxRateLimitTypeRunes = 64

// reading is the line as a task.update carries it, and false for one Dash would
// refuse. Dash takes no status it does not know, and refusing the update would
// refuse the lease renewal with it.
func (l rateLimitLine) reading() (standards.TaskUpdateV1PayloadRateLimit, bool) {
	known := slices.Contains([]string{"allowed", "allowed_warning", "rejected"}, l.Status)
	if !known || l.ObservedAt.IsZero() || (l.Utilization != nil && *l.Utilization < 0) {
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
	if l.RateLimitType != "" && utf8.RuneCountInString(l.RateLimitType) <= maxRateLimitTypeRunes {
		reading.RateLimitType = &l.RateLimitType
	}
	return reading, true
}
