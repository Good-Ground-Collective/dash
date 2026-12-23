package redact

// Stream masks values in text that arrives in pieces, where a value may be split
// between two of them. The zero value passes every piece through.
type Stream struct {
	values Values
	held   string
}

// Stream answers a new Stream that masks the same values.
func (r Values) Stream() Stream {
	return Stream{values: r}
}

// Next takes the next piece and answers the text that is safe to pass on, which
// is masked. An end that could be the start of a value is held for the pieces
// that follow.
func (s *Stream) Next(piece string) string {
	text := s.values.Redact(s.held + piece)
	kept := len(text) - s.values.unfinished(text)
	s.held = text[kept:]
	return text[:kept]
}

// Reset drops what is held, once the text it was part of has ended.
func (s *Stream) Reset() {
	s.held = ""
}
