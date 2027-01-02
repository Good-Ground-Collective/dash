package tasks

import (
	"unicode/utf8"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

// The runner's limits on the text of a session.options line, in bytes. Masking
// can lengthen a text, so they are applied again after it.
const (
	maxSessionNameBytes  = 128
	maxDescriptionBytes  = 256
	maxArgumentHintBytes = 128
)

// sessionOptionsLine lists the models and slash commands a chat's session
// offers. The runner prints it whole again when either changes.
type sessionOptionsLine struct {
	Models   []dash.SessionModel   `json:"models"`
	Commands []dash.SessionCommand `json:"commands"`
}

// masked is a copy of the line with secrets masked and no nil slice. Free text,
// which the runner may have cut inside a secret, is cut to its limit again. An
// id or a name that selects something is never cut: one over its limit is left
// out, with its model or command when that cannot be selected without it.
func (l sessionOptionsLine) masked(secrets redact.Replacer) sessionOptionsLine {
	masked := sessionOptionsLine{Models: []dash.SessionModel{}, Commands: []dash.SessionCommand{}}
	freeText := func(text string, limit int) string {
		return cutToBytes(secrets.RedactTruncated(text), limit)
	}

	for _, model := range l.Models {
		model.ID = secrets.Redact(model.ID)
		if len(model.ID) > maxSessionNameBytes {
			continue
		}
		model.Name = freeText(model.Name, maxSessionNameBytes)
		model.ResolvedModel = secrets.Redact(model.ResolvedModel)
		if len(model.ResolvedModel) > maxSessionNameBytes {
			model.ResolvedModel = ""
		}
		model.EffortLevels = maskedNames(secrets, model.EffortLevels)
		masked.Models = append(masked.Models, model)
	}

	for _, command := range l.Commands {
		command.Name = secrets.Redact(command.Name)
		if len(command.Name) > maxSessionNameBytes {
			continue
		}
		command.Description = freeText(command.Description, maxDescriptionBytes)
		command.ArgumentHint = freeText(command.ArgumentHint, maxArgumentHintBytes)
		command.Aliases = maskedNames(secrets, command.Aliases)
		masked.Commands = append(masked.Commands, command)
	}
	return masked
}

// maskedNames answers the names masked, without those then over the limit.
func maskedNames(secrets redact.Replacer, names []string) []string {
	masked := []string{}
	for _, name := range names {
		if name = secrets.Redact(name); len(name) <= maxSessionNameBytes {
			masked = append(masked, name)
		}
	}
	return masked
}

// cutToBytes answers text cut to at most limit bytes without splitting a
// character.
func cutToBytes(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	for limit > 0 && !utf8.RuneStart(text[limit]) {
		limit--
	}
	return text[:limit]
}
