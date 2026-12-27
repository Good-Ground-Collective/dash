package tasks

// ClaudeSettings says whether the bench's own Claude settings would replace the
// token a run is given, or send it elsewhere, so that the bench must take no
// tasks. reason is for the bench's owner, and quotes nothing from the settings.
type ClaudeSettings interface {
	Blocker() (reason string, blocked bool)
}
