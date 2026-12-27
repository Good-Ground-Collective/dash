package sandbox

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/moby/buildkit/frontend/dockerfile/parser"
	"github.com/moby/buildkit/frontend/dockerfile/shell"
)

const (
	dockerfileMaxBytes = 1 << 20

	instructionArg     = "arg"
	instructionCopy    = "copy"
	instructionFrom    = "from"
	instructionOnBuild = "onbuild"
	instructionRun     = "run"

	scratch = "scratch"
)

var (
	officialSyntax = regexp.MustCompile(`^(?:docker\.io/)?docker/dockerfile(?::[\w.-]+)?(?:@sha256:[a-f0-9]{64})?$`)
	baseFrom       = regexp.MustCompile(`(?i)(from=["']?)` + regexp.QuoteMeta(baseRepository) + `(?:[:@][^,\s"']*)?`)
)

// externalImage is an image a Dockerfile names, which the engine must hold
// before the build, since a build cannot pull.
type externalImage struct {
	ref string
	// stageBase says a stage starts FROM the image, which runs its ONBUILD
	// instructions.
	stageBase bool
}

// dockerfilePlan is what building a Dockerfile takes: its content with the Dash
// base substituted, the images to pull and whether the base is one of them.
type dockerfilePlan struct {
	content  []byte
	images   []externalImage
	usesBase bool
}

// dockerfileReader walks one Dockerfile as the engine's own parser reads it.
type dockerfileReader struct {
	base string
	// platform is the engine's own, as os/arch.
	platform string
	lex      *shell.Lex
	lines    [][]byte

	args map[string]string
	// unknown are the args whose value only the engine knows.
	unknown map[string]bool
	// stages are the names of the stages read so far.
	stages map[string]bool

	images   []externalImage
	usesBase bool
	rewrites []rewrite
}

// rewrite replaces the lines first to last, counted from 1.
type rewrite struct {
	first, last int
	text        []byte
}

// planDockerfile reads a Dockerfile, with base as the image that takes the place
// of the Dash base repository wherever it is named, for an engine of the given
// platform. An image that cannot be worked out is an error, and so is a stage
// of another platform.
func planDockerfile(source []byte, base, platform string) (dockerfilePlan, error) {
	source, err := withoutSyntax(source)
	if err != nil {
		return dockerfilePlan{}, err
	}
	parsed, err := parser.Parse(bytes.NewReader(source))
	if err != nil {
		return dockerfilePlan{}, fmt.Errorf("read the Dockerfile: %w", err)
	}
	instructions := parsed.AST.Children
	if first := strings.ToLower(instructions[0].Value); first != instructionArg && first != instructionFrom {
		return dockerfilePlan{}, errors.New("the Dockerfile must start with ARG or FROM")
	}

	r := &dockerfileReader{
		base: base, platform: platform, lex: shell.NewLex(parsed.EscapeToken), lines: bytes.SplitAfter(source, []byte("\n")),
		args:    map[string]string{"BUILDPLATFORM": platform, "TARGETPLATFORM": platform},
		unknown: map[string]bool{}, stages: map[string]bool{},
	}
	if err := r.readStages(instructions); err != nil {
		return dockerfilePlan{}, err
	}
	for _, instruction := range instructions {
		if err := r.readSources(instruction); err != nil {
			return dockerfilePlan{}, fmt.Errorf("line %d of the Dockerfile: %w", instruction.StartLine, err)
		}
	}
	return dockerfilePlan{content: r.rewritten(), images: r.images, usesBase: r.usesBase}, nil
}

// withoutSyntax drops the line naming the official frontend, which could not be
// pulled, so that the engine uses its own. Any other frontend is refused.
func withoutSyntax(source []byte) ([]byte, error) {
	for {
		frontend, _, location, found := parser.DetectSyntax(source)
		if !found {
			return source, nil
		}
		if !officialSyntax.MatchString(frontend) {
			return nil, errors.New("the Dockerfile's syntax directive names a frontend other than docker/dockerfile")
		}
		lines := bytes.SplitAfter(source, []byte("\n"))
		index := location[0].Start.Line - 1
		if index < 0 || !bytes.HasPrefix(bytes.TrimPrefix(lines[index], []byte("\ufeff")), []byte("#")) {
			return source, nil
		}
		source = bytes.Join(slices.Delete(lines, index, index+1), nil)
	}
}

// readStages reads the ARGs before the first FROM and then every FROM, each of
// which can start from a stage before it.
func (r *dockerfileReader) readStages(instructions []*parser.Node) error {
	started := false
	for _, instruction := range instructions {
		var err error
		switch name := strings.ToLower(instruction.Value); {
		case name == instructionFrom:
			started = true
			err = r.readFrom(instruction)
		case name == instructionArg && !started:
			err = r.readArg(instruction)
		}
		if err != nil {
			return fmt.Errorf("line %d of the Dockerfile: %w", instruction.StartLine, err)
		}
	}
	return nil
}

func words(node *parser.Node) []string {
	var values []string
	for next := node.Next; next != nil; next = next.Next {
		values = append(values, next.Value)
	}
	return values
}

// expand is word with the ARGs put in. known is false when it refers to a
// value only the engine has.
func (r *dockerfileReader) expand(word string) (value string, known bool, err error) {
	env := make([]string, 0, len(r.args))
	for name, value := range r.args {
		env = append(env, name+"="+value)
	}
	result, err := r.lex.ProcessWordWithMatches(word, shell.EnvsFromSlice(env))
	if err != nil {
		return "", false, fmt.Errorf("expand %q: %w", word, err)
	}
	for _, referred := range []map[string]struct{}{result.Matched, result.Unmatched} {
		for name := range referred {
			if r.unknown[name] || isEngineArg(name) {
				return "", false, nil
			}
		}
	}
	return result.Result, true, nil
}

// isEngineArg says whether only the engine knows the value it gives the ARG.
// The two platforms it gives are known from the start.
func isEngineArg(name string) bool {
	switch name {
	case "BUILDOS", "BUILDARCH", "BUILDVARIANT", "TARGETOS", "TARGETARCH", "TARGETVARIANT", "TARGETSTAGE":
		return true
	}
	return strings.HasPrefix(name, "BUILDKIT_")
}

func (r *dockerfileReader) readArg(node *parser.Node) error {
	for _, declared := range words(node) {
		name, given, hasValue := strings.Cut(declared, "=")
		if !hasValue {
			continue
		}
		value, known, err := r.expand(given)
		if err != nil {
			return err
		}
		r.args[name], r.unknown[name] = value, !known
	}
	return nil
}

func (r *dockerfileReader) readFrom(node *parser.Node) error {
	args := words(node)
	if len(args) != 1 && (len(args) != 3 || !strings.EqualFold(args[1], "as")) {
		return errors.New("FROM takes an image, and AS with a name")
	}
	image, known, err := r.expand(args[0])
	if err != nil {
		return err
	}
	if !known || image == "" {
		return fmt.Errorf("the image of FROM %s cannot be worked out", args[0])
	}
	if err := r.checkPlatform(node.Flags); err != nil {
		return err
	}

	switch {
	case r.stages[strings.ToLower(image)] || image == scratch:
	case namesCache(image):
		return errReservedName
	case namesBase(image):
		r.usesBase = true
		text := slices.Concat([]string{"FROM"}, node.Flags, []string{r.base}, args[1:])
		r.rewrites = append(r.rewrites, rewrite{node.StartLine, node.EndLine, []byte(strings.Join(text, " ") + "\n")})
	default:
		r.images = append(r.images, externalImage{ref: withTag(image), stageBase: true})
	}
	if len(args) == 3 {
		r.stages[strings.ToLower(args[2])] = true
	}
	return nil
}

// checkPlatform refuses a FROM that asks for a platform other than the
// engine's own, since what it names is pulled for that one only.
func (r *dockerfileReader) checkPlatform(flags []string) error {
	for _, flag := range flags {
		given, ok := strings.CutPrefix(flag, "--platform=")
		if !ok {
			continue
		}
		asked, known, err := r.expand(given)
		if err != nil {
			return err
		}
		if !known {
			return fmt.Errorf("the platform %s cannot be worked out", given)
		}
		if !samePlatform(asked, r.platform) {
			return fmt.Errorf("FROM asks for the platform %q, and only the engine's own, %s, can be built", asked, r.platform)
		}
	}
	return nil
}

// sources are the images and stages a COPY or a RUN reads from.
func sources(node *parser.Node) ([]string, error) {
	var from []string
	for _, flag := range node.Flags {
		switch name := strings.ToLower(node.Value); {
		case name == instructionCopy:
			if value, ok := strings.CutPrefix(flag, "--from="); ok {
				from = append(from, value)
			}
		case name == instructionRun:
			mount, ok := strings.CutPrefix(flag, "--mount=")
			if !ok {
				continue
			}
			values, err := mountSources(mount)
			if err != nil {
				return nil, err
			}
			from = append(from, values...)
		}
	}
	for _, value := range from {
		if strings.Contains(value, "$") {
			return nil, fmt.Errorf("the image of %s cannot be worked out, since it holds a variable", value)
		}
	}
	return from, nil
}

func mountSources(mount string) ([]string, error) {
	fields, err := csv.NewReader(strings.NewReader(mount)).Read()
	if err != nil {
		return nil, fmt.Errorf("read the mount %q: %w", mount, err)
	}
	var from []string
	for _, field := range fields {
		key, value, _ := strings.Cut(field, "=")
		if strings.Contains(key, "$") {
			return nil, fmt.Errorf("the mount %q cannot be worked out", mount)
		}
		if strings.EqualFold(key, "from") {
			from = append(from, value)
		}
	}
	return from, nil
}

// trigger is the instruction an ONBUILD holds, or node itself.
func trigger(node *parser.Node) *parser.Node {
	if strings.EqualFold(node.Value, instructionOnBuild) && node.Next != nil && len(node.Next.Children) > 0 {
		return node.Next.Children[0]
	}
	return node
}

// readSources reads what a COPY or a RUN takes files from. A number is the index
// of a stage to a COPY, and the name of an image to a RUN's mount.
func (r *dockerfileReader) readSources(node *parser.Node) error {
	instruction := trigger(node)
	from, err := sources(instruction)
	if err != nil {
		return err
	}
	copies := strings.EqualFold(instruction.Value, instructionCopy)
	bases := 0
	for _, value := range from {
		_, notNumber := strconv.Atoi(value)
		stageIndex := copies && notNumber == nil
		switch {
		case value == "" || value == scratch || stageIndex || r.stages[strings.ToLower(value)]:
		case namesCache(value):
			return errReservedName
		case namesBase(value):
			bases++
		default:
			r.images = append(r.images, externalImage{ref: withTag(value)})
		}
	}
	if bases == 0 {
		return nil
	}
	r.usesBase = true
	return r.rewriteSources(node, bases)
}

// rewriteSources puts the base in place of the first count from= flags of the
// instruction that name the base repository.
func (r *dockerfileReader) rewriteSources(node *parser.Node, count int) error {
	text := bytes.Join(r.lines[node.StartLine-1:node.EndLine], nil)
	found := baseFrom.FindAllSubmatchIndex(text, count)
	if len(found) != count {
		return errors.New("a from= naming the Dash base image must be written on one line")
	}
	var out []byte
	end := 0
	for _, match := range found {
		out = append(append(out, text[end:match[3]]...), r.base...)
		end = match[1]
	}
	r.rewrites = append(r.rewrites, rewrite{node.StartLine, node.EndLine, append(out, text[end:]...)})
	return nil
}

// rewritten is the Dockerfile with every rewrite made, all its other bytes as
// they were.
func (r *dockerfileReader) rewritten() []byte {
	slices.SortFunc(r.rewrites, func(a, b rewrite) int { return b.first - a.first })
	lines := r.lines
	for _, change := range r.rewrites {
		lines = slices.Replace(lines, change.first-1, change.last, change.text)
	}
	return bytes.Join(lines, nil)
}
