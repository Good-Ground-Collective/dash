package redact

// Stream masks values in text that arrives in pieces, where a value may be split
// between two of them. The zero value passes every piece through.
type Stream struct {
	replacer Replacer
	held     string
}

// Stream answers a new Stream that masks the same values.
func (r Replacer) Stream() Stream {
	return Stream{replacer: r}
}

// SetReplacer masks replacer's values from here on, keeping what is held.
func (s *Stream) SetReplacer(replacer Replacer) {
	s.replacer = replacer
}

// Next takes the next piece and answers the text that is safe to pass on, which
// is masked. An end that could be the start of a value is held for the pieces
// that follow.
func (s *Stream) Next(piece string) string {
	text := s.replacer.Redact(s.held + piece)
	kept := len(text) - s.replacer.unfinished(text)
	s.held = text[kept:]
	return text[:kept]
}

// Reset drops what is held, once the text it was part of has ended.
func (s *Stream) Reset() {
	s.held = ""
}
