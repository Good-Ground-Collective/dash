package standards

import (
	"regexp"
	"strings"

	"go.yaml.in/yaml/v3"
)

// blockCommentTouches matches a block value's header with a comment against it.
var blockCommentTouches = regexp.MustCompile(`^[|>][-+0-9]*#`)

// lenient reports what the library accepts and a YAML 1.2 parser does not: a
// comment touching the header of a block value, such a header on a line of its
// own indented no further than the block around it, and in a flow collection or a
// quoted string the `\'` escape, a comment or a `?` with no space beside it, or
// a further line indented too little. Every further line must be indented more
// than the block the value sits in, though the outermost closing bracket may
// stand level with it. block is that block's indentation, -1 outside any.
func (t stackTree) lenient(node *yaml.Node, block int) bool {
	if node.Line < 1 || node.Line > len(t.lines) {
		return false
	}
	first := t.lines[node.Line-1]
	start := min(node.Column-1, len(first))
	if node.Style&(yaml.LiteralStyle|yaml.FoldedStyle) != 0 {
		alone := indentation(first) == start && start <= block

		return alone || blockCommentTouches.MatchString(string(first[start:min(start+StackProblemPathMax, len(first))]))
	}
	if node.Style&(yaml.FlowStyle|yaml.DoubleQuotedStyle|yaml.SingleQuotedStyle) == 0 {
		return false
	}

	scan := flowScan{}
	for i := node.Line - 1; i < len(t.lines); i++ {
		line, from := t.lines[i], start
		if i > node.Line-1 {
			from = indentation(line)
			if from < len(line) && scan.underIndented(line[from], from, block) {
				return true
			}
		}
		if ended := scan.read(line, from); ended || scan.refused {
			return scan.refused
		}
	}

	return false
}

func indentation(line []rune) int {
	indent := 0
	for indent < len(line) && line[indent] == ' ' {
		indent++
	}

	return indent
}

// flowScan follows one flow collection or quoted string to where it ends.
type flowScan struct {
	depth    int
	quote    rune
	previous rune
	refused  bool
}

// underIndented reports a further line, whose first character stands at indent,
// that is indented too little for the block.
func (s *flowScan) underIndented(first rune, indent, block int) bool {
	if s.quote == 0 && first == '#' {
		return false
	}
	closer := s.quote == 0 && s.depth == 1 && (first == ']' || first == '}')

	return indent < block || (indent == block && !closer)
}

// read scans a line from the rune at from, and reports whether the value the
// scan started on ends in it.
func (s *flowScan) read(line []rune, from int) bool {
	for i := from; i < len(line); i++ {
		r := line[i]
		if s.quote != 0 {
			switch {
			case s.quote == '"' && r == '\\':
				s.refused = s.refused || (i+1 < len(line) && line[i+1] == '\'')
				i++
			case s.quote == '\'' && r == '\'' && i+1 < len(line) && line[i+1] == '\'':
				i++
			case r == s.quote:
				s.quote, s.previous = 0, r
				if s.depth == 0 {
					return s.end(line, i)
				}
			}

			continue
		}
		switch {
		case r == ' ':
			continue
		case r == '#' && (i == 0 || line[i-1] == ' '):
			return false
		case r == '?' && i+1 < len(line) && line[i+1] != ' ':
			s.refused = true
		case r == '#' && strings.ContainsRune(`[{,]}"'`, line[i-1]):
			s.refused = true
		case (r == '"' || r == '\'') && strings.ContainsRune("\x00[{,:?-", s.previous):
			s.quote = r
		case r == '[' || r == '{':
			s.depth++
		case r == ']' || r == '}':
			s.depth--
			if s.depth <= 0 {
				return s.end(line, i)
			}
		}
		s.previous = r
	}

	return false
}

// end reports the end of the value at the rune at last, refusing a comment that
// touches it.
func (s *flowScan) end(line []rune, last int) bool {
	s.refused = s.refused || (last+1 < len(line) && line[last+1] == '#')

	return true
}
