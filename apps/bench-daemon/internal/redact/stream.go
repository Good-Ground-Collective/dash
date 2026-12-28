package redact

// Stream masks values in text that arrives in pieces, where a value may be split
// between two of them. The zero value passes every piece through.
type Stream struct {
	replacer Replacer

	// held is as it arrived, not masked, so that a value is looked for in all
	// of it. covered counts the bytes at its start whose marker has been passed
	// on already.
	held    string
	covered int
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
	text := s.held + piece
	values := s.replacer.values(text)
	if s.covered > 0 {
		values = joined(append([]span{{end: s.covered, shown: true}}, values...))
	}
	kept := len(text) - s.replacer.unfinished(text)
	masked, accounted := mask(text, values, kept)
	s.held, s.covered = text[kept:], max(accounted, s.covered)-kept
	return masked
}

// Reset drops what is held, once the text it was part of has ended.
func (s *Stream) Reset() {
	s.held, s.covered = "", 0
}
