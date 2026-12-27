package sandbox

import (
	"bytes"
	"regexp"
	"slices"
	"strings"

	"github.com/moby/buildkit/frontend/dockerfile/command"
	"github.com/moby/buildkit/frontend/dockerfile/parser"
)

// baseSource is a --from flag or a mount's from that names the Dash base
// repository. What precedes the name is its first group.
var baseSource = regexp.MustCompile(`(?i)((?:--|[,=])from=["']?)` + regexp.QuoteMeta(baseRepository) + `(?:[:@][^,\s"']*)?`)

// withBase is the Dockerfile with base in place of every image that names the
// Dash base repository, all its other bytes as they were. It works on the text,
// so what it answers has to be read again.
func (d dockerfileReading) withBase(base string) []byte {
	lines := slices.Clone(d.lines)
	for _, read := range slices.Backward(d.instructions) {
		count := 0
		for _, name := range read.images {
			if namesBase(name) {
				count++
			}
		}
		if count == 0 {
			continue
		}

		first, last := read.node.StartLine-1, read.node.EndLine
		text := bytes.Join(d.lines[first:last], nil)
		if strings.EqualFold(read.node.Value, command.From) {
			text = fromBase(read.node, base)
		} else {
			text = sourcesFromBase(text, base, count)
		}
		lines = slices.Replace(lines, first, last, text)
	}
	return bytes.Join(lines, nil)
}

func fromBase(from *parser.Node, base string) []byte {
	words := slices.Concat([]string{"FROM"}, from.Flags, []string{base})
	for next := from.Next.Next; next != nil; next = next.Next {
		words = append(words, next.Value)
	}
	return []byte(strings.Join(words, " ") + "\n")
}

// sourcesFromBase puts base in place of the first count sources in text that
// name the base repository.
func sourcesFromBase(text []byte, base string, count int) []byte {
	var out []byte
	end := 0
	for _, match := range baseSource.FindAllSubmatchIndex(text, count) {
		out = append(append(out, text[end:match[3]]...), base...)
		end = match[1]
	}
	return append(out, text[end:]...)
}
