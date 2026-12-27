package standards

import (
	"bytes"
	"errors"
	"io"
	"math/big"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"go.yaml.in/yaml/v3"
)

const quotedOrBlock = yaml.DoubleQuotedStyle | yaml.SingleQuotedStyle | yaml.LiteralStyle | yaml.FoldedStyle

var (
	stackDirective   = regexp.MustCompile(`(?m)^%`)
	stackComplexKey  = regexp.MustCompile(`(?m)(?:^|[[{,]) *(?:- +)*\?(?:[ \r]|$)`)
	stackDocumentEnd = regexp.MustCompile(`(?m)^\.\.\.(?:[ \r]|$)`)
	yamlNull         = regexp.MustCompile(`^(?:~|[Nn]ull|NULL)?$`)
	yamlBool         = regexp.MustCompile(`^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$`)
	yamlInt          = regexp.MustCompile(`^(?:[-+]?[0-9]+|0o[0-7]+|0x[0-9a-fA-F]+)$`)
	yamlNotFinite    = regexp.MustCompile(`^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$`)
	yamlFloat        = regexp.MustCompile(`^[-+]?(?:(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+|\.[0-9]+|[0-9]+\.[0-9]*)$`)
)

// stackRefusal refuses the file for a reason found while reading its text.
func stackRefusal(segments []any, message string) *StackFileError {
	return &StackFileError{Problems: []StackFileProblem{{Path: stackProblemPath(segments), Message: message}}}
}

// parseStackYAML turns the text into maps, slices, strings, float64s, bools and
// nils by the YAML 1.2 core schema, which the library does not follow on its
// own. A number that is not finite reads as nil.
func parseStackYAML(data []byte) (value any, err error) {
	if err := checkStackText(data); err != nil {
		return nil, err
	}

	defer func() {
		if recover() != nil {
			value, err = nil, stackRefusal(nil, "The file cannot be read as YAML.")
		}
	}()

	if !bytes.HasSuffix(data, []byte("\n")) {
		data = append(slices.Clip(data), '\n')
	}

	decoder := yaml.NewDecoder(bytes.NewReader(data))
	var document yaml.Node
	if err := decoder.Decode(&document); errors.Is(err, io.EOF) {
		return nil, stackRefusal(nil, "The file must hold one YAML document.")
	} else if err != nil {
		return nil, stackRefusal(nil, "The file cannot be read as YAML.")
	}
	var second yaml.Node
	if err := decoder.Decode(&second); !errors.Is(err, io.EOF) {
		return nil, stackRefusal(nil, "The file must hold one YAML document.")
	}
	if len(document.Content) != 1 {
		return nil, stackRefusal(nil, "The file must hold one YAML document.")
	}

	tree := newStackTree(string(data))

	return tree.value(document.Content[0], stackPlace{block: -1})
}

// checkStackText holds the text to the rules on its characters, before any
// parser sees it. The two YAML parsers break lines and space tokens differently
// on the characters refused here.
func checkStackText(data []byte) error {
	if len(data) > StackFileMaxBytes {
		return stackRefusal(nil, "The file is over 65536 bytes.")
	}
	if !utf8.Valid(data) {
		return stackRefusal(nil, "The file is not valid UTF-8.")
	}
	text := string(data)
	for i, r := range text {
		lineBreak := r == '\n' || (r == '\r' && strings.HasPrefix(text[i+1:], "\n"))
		if (unicode.IsControl(r) && !lineBreak) || r == '\u2028' || r == '\u2029' || r == '\ufeff' || r == '\ufffe' || r == '\uffff' {
			return stackRefusal(nil, "The file holds a tab, a byte order mark, another control character or an unusual line break.")
		}
	}
	if stackDirective.MatchString(text) {
		return stackRefusal(nil, "YAML directives are not allowed.")
	}
	if stackComplexKey.MatchString(text) {
		return stackRefusal(nil, "`?` mapping keys are not allowed.")
	}
	if len(stackDocumentEnd.FindAllStringIndex(text, 2)) > 1 {
		return stackRefusal(nil, "The file must hold one YAML document.")
	}

	return nil
}

// stackTree walks the library's node tree. It needs the source lines because the
// library drops the non-specific tag `!` without a trace on the node.
type stackTree struct {
	lines [][]rune
}

func newStackTree(text string) stackTree {
	var tree stackTree
	for line := range strings.SplitSeq(text, "\n") {
		tree.lines = append(tree.lines, []rune(strings.TrimSuffix(line, "\r")))
	}

	return tree
}

// stackPlace is where a node sits: how many collections hold it, the indentation
// of the block collection around it (-1 outside any), whether a flow collection
// holds it, and the keys and list indexes that lead to it.
type stackPlace struct {
	depth int
	block int
	flow  bool
	path  []any
}

// inside is the place of the entry of node at segment, a key or a list index.
func (p stackPlace) inside(node *yaml.Node, segment any) stackPlace {
	child := stackPlace{depth: p.depth + 1, block: p.block, flow: p.flow || node.Style&yaml.FlowStyle != 0, path: append(slices.Clip(p.path), segment)}
	if !child.flow {
		child.block = node.Column - 1
	}

	return child
}

func (t stackTree) value(node *yaml.Node, at stackPlace) (any, error) {
	if t.marked(node) {
		return nil, stackRefusal(nil, "Anchors, aliases and tags are not allowed.")
	}
	if !at.flow && t.lenient(node, at.block) {
		return nil, stackRefusal(nil, "The file cannot be read as YAML.")
	}
	if node.Kind == yaml.ScalarNode {
		if at.flow && misread(node) {
			return nil, stackRefusal(nil, "The file cannot be read as YAML.")
		}

		return stackScalar(node), nil
	}
	if at.depth >= StackFileMaxDepth {
		return nil, stackRefusal(nil, "The file is nested too deeply.")
	}

	switch node.Kind {
	case yaml.SequenceNode:
		return t.sequence(node, at)
	case yaml.MappingNode:
		return t.mapping(node, at)
	default:
		return nil, stackRefusal(nil, "The file cannot be read as YAML.")
	}
}

// marked reports an anchor, an alias or an explicit tag. A node that has one
// starts at it, and no other node can start with those characters.
func (t stackTree) marked(node *yaml.Node) bool {
	if node.Kind == yaml.AliasNode || node.Anchor != "" || node.Style&yaml.TaggedStyle != 0 {
		return true
	}
	if node.Line < 1 || node.Line > len(t.lines) {
		return false
	}
	line := t.lines[node.Line-1]

	return node.Column >= 1 && node.Column <= len(line) && strings.ContainsRune("!&*", line[node.Column-1])
}

func (t stackTree) sequence(node *yaml.Node, at stackPlace) (any, error) {
	entries := make([]any, 0, len(node.Content))
	for i, item := range node.Content {
		entry, err := t.value(item, at.inside(node, i))
		if err != nil {
			return nil, err
		}
		entries = append(entries, entry)
	}

	return entries, nil
}

// mapping reads a key as its text as written, so `True` and `true` are two keys
// in both readers.
func (t stackTree) mapping(node *yaml.Node, at stackPlace) (any, error) {
	entries := make(map[string]any, len(node.Content)/2)
	for i := 0; i+1 < len(node.Content); i += 2 {
		key := node.Content[i]
		if t.marked(key) {
			return nil, stackRefusal(nil, "Anchors, aliases and tags are not allowed.")
		}
		if key.Kind != yaml.ScalarNode {
			return nil, stackRefusal(nil, "A mapping key must be a plain value.")
		}
		if !at.flow && node.Style&yaml.FlowStyle == 0 && t.lenient(key, at.block) {
			return nil, stackRefusal(nil, "The file cannot be read as YAML.")
		}
		if (at.flow || node.Style&yaml.FlowStyle != 0) && misread(key) {
			return nil, stackRefusal(nil, "The file cannot be read as YAML.")
		}
		if key.Value == "" && key.Style&quotedOrBlock == 0 {
			return nil, stackRefusal(nil, "A mapping key must not be empty.")
		}
		if _, repeated := entries[key.Value]; repeated {
			return nil, stackRefusal(at.path, "A mapping repeats a key.")
		}
		value, err := t.value(node.Content[i+1], at.inside(node, key.Value))
		if err != nil {
			return nil, err
		}
		entries[key.Value] = value
	}

	return entries, nil
}

// misread reports a plain value between brackets that a 1.2 parser reads
// otherwise: a bare `-`, or one that took in the `:` after it.
func misread(node *yaml.Node) bool {
	return node.Kind == yaml.ScalarNode && node.Style&quotedOrBlock == 0 && (node.Value == "-" || strings.HasSuffix(node.Value, ":"))
}

func stackScalar(node *yaml.Node) any {
	text := node.Value
	switch {
	case node.Style&quotedOrBlock != 0:
		return text
	case yamlNull.MatchString(text), yamlNotFinite.MatchString(text):
		return nil
	case yamlBool.MatchString(text):
		return strings.EqualFold(text, "true")
	case yamlInt.MatchString(text):
		return stackInteger(text)
	case yamlFloat.MatchString(text):
		number, err := strconv.ParseFloat(text, 64)
		if err != nil {
			return nil
		}

		return number
	default:
		return text
	}
}

func stackInteger(text string) any {
	base := 10
	if digits, ok := strings.CutPrefix(text, "0x"); ok {
		base, text = 16, digits
	} else if digits, ok := strings.CutPrefix(text, "0o"); ok {
		base, text = 8, digits
	}
	integer, ok := new(big.Int).SetString(text, base)
	if !ok {
		return nil
	}
	number, _ := integer.Float64()

	return number
}
