package tasks

// masked is the runner's line with the run's credentials masked in the text the
// bench relays to Dash from it. Errors are masked where the failure they end up
// in is written.
func (t *taskRun) masked(line any) any {
	t.adoptRefreshedMasking()
	switch line := line.(type) {
	case sessionLine:
		line.Model = t.secrets.Redact(line.Model)
		return line
	case sessionOptionsLine:
		return line.masked(t.secrets)
	case textDeltaLine:
		line.Text = t.streamed.Next(line.Text)
		return line
	case textLine:
		t.streamed.Reset()
		line.Text = t.secrets.RedactTruncated(line.Text)
		return line
	case turnEndLine:
		t.streamed.Reset()
		return line
	case toolLine:
		line.ToolName = t.secrets.Redact(line.ToolName)
		line.Input = t.secrets.RedactTruncated(line.Input)
		return line
	case rateLimitLine:
		line.Status = t.secrets.Redact(line.Status)
		line.RateLimitType = t.secrets.Redact(line.RateLimitType)
		return line
	case resultLine:
		line.Answer = t.secrets.RedactTruncated(line.Answer)
		line.FailureCode = t.secrets.Redact(line.FailureCode)
		errors := make([]string, len(line.Errors))
		for i, message := range line.Errors {
			errors[i] = t.secrets.RedactTruncated(message)
		}
		line.Errors = errors
		return line
	default:
		return line
	}
}

// adoptRefreshedMasking masks a token refreshed since the run last looked. A
// token is offered before it is written for the runner, so a line that holds it
// is read after.
func (t *taskRun) adoptRefreshedMasking() {
	if replacer := t.folder.refreshed(); replacer != nil {
		t.secrets = *replacer
		t.streamed.SetReplacer(*replacer)
	}
}
