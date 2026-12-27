package standards

import (
	"strconv"
	"strings"
)

// stackSection is what a problem's path may name below one place in a stack file.
type stackSection struct {
	fields map[string]*stackSection
	item   *stackSection
	// envNames marks the keys here as env names, with nothing below them named.
	envNames bool
}

var (
	stackValueSection   = &stackSection{}
	stackCommandSection = &stackSection{item: stackValueSection}
	stackServiceSection = &stackSection{fields: map[string]*stackSection{
		"name":    stackValueSection,
		"image":   stackValueSection,
		"command": stackCommandSection,
		"env":     {envNames: true},
		"port":    stackValueSection,
		"healthCheck": {fields: map[string]*stackSection{
			"command":            stackCommandSection,
			"intervalSeconds":    stackValueSection,
			"timeoutSeconds":     stackValueSection,
			"retries":            stackValueSection,
			"startPeriodSeconds": stackValueSection,
		}},
	}}
	stackFileSection = &stackSection{fields: map[string]*stackSection{
		"image":      stackValueSection,
		"dockerfile": stackValueSection,
		"services": {fields: map[string]*stackSection{
			"default":  {item: stackServiceSection},
			"optional": {item: stackServiceSection},
		}},
	}}
)

// stackProblemPath is the path every problem reports: the dotted form of the
// leading segments that may be named. An int is a list index, a string a mapping
// key. No other text from the file is named than the field names the schema
// knows and the env names of a service, since any other key may be a secret or
// carry control characters.
func stackProblemPath(segments []any) string {
	var named []string
	section := stackFileSection
	for _, segment := range segments {
		var text string
		switch segment := segment.(type) {
		case int:
			text, section = strconv.Itoa(segment), section.item
		case string:
			text, section = segment, section.below(segment)
		}
		if section == nil {
			break
		}
		named = append(named, text)
	}
	runes := []rune(strings.Join(named, "."))

	return string(runes[:min(len(runes), StackProblemPathMax)])
}

func (s *stackSection) below(key string) *stackSection {
	if !s.envNames {
		return s.fields[key]
	}
	if isStackEnvName(key) {
		return stackValueSection
	}

	return nil
}
