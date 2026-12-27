package standards

import (
	"maps"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

var (
	stackServiceNamePattern = regexp.MustCompile(`^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$`)
	stackImagePattern       = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$`)
	stackEnvNamePattern     = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	stackArgumentPattern    = regexp.MustCompile(`^[^\x00]*$`)
	stackPathPattern        = regexp.MustCompile(`^[^\\\p{Cc}]*$`)
)

// stackCheck holds the parsed value to the rules of the Zod schema, keeping the
// first StackProblemsMax problems. An explicit null fails every type check.
type stackCheck struct {
	problems []StackFileProblem
}

func (c *stackCheck) fail(path, message string) {
	if len(c.problems) < StackProblemsMax {
		c.problems = append(c.problems, StackFileProblem{Path: stackProblemPath(stackSegments(path)), Message: message})
	}
}

// stackSegments splits a path the check built. It holds only field names, list
// indexes and env names, none of which has a `.` or is a number but an index.
func stackSegments(path string) []any {
	var segments []any
	for name := range strings.SplitSeq(path, ".") {
		if index, err := strconv.Atoi(name); err == nil {
			segments = append(segments, index)
		} else if name != "" {
			segments = append(segments, name)
		}
	}

	return segments
}

func stackField(path, name string) string {
	if path == "" {
		return name
	}

	return path + "." + name
}

// field checks the property when the object has it.
func (c *stackCheck) field(object map[string]any, path, name string, check func(string, any)) {
	if value, ok := object[name]; ok {
		check(stackField(path, name), value)
	}
}

// required checks the property, and fails when the object lacks it.
func (c *stackCheck) required(object map[string]any, path, name string, check func(string, any)) {
	if _, ok := object[name]; !ok {
		c.fail(stackField(path, name), "Required.")

		return
	}
	c.field(object, path, name, check)
}

func (c *stackCheck) object(path string, value any) (map[string]any, bool) {
	object, ok := value.(map[string]any)
	if !ok {
		c.fail(path, "Must be a mapping.")
	}

	return object, ok
}

func (c *stackCheck) list(path string, value any, maximum int) []any {
	list, ok := value.([]any)
	if !ok {
		c.fail(path, "Must be a list.")

		return nil
	}
	if len(list) > maximum {
		c.fail(path, "Holds at most "+strconv.Itoa(maximum)+" entries.")

		return nil
	}

	return list
}

func (c *stackCheck) text(into *string, maximum int, pattern *regexp.Regexp) func(string, any) {
	return func(path string, value any) {
		text, ok := value.(string)
		if !ok {
			c.fail(path, "Must be a string.")

			return
		}
		if utf8.RuneCountInString(text) > maximum {
			c.fail(path, "Holds at most "+strconv.Itoa(maximum)+" characters.")

			return
		}
		if !pattern.MatchString(text) {
			c.fail(path, "Holds characters it must not.")

			return
		}
		*into = text
	}
}

func (c *stackCheck) integer(into *int, maximum int) func(string, any) {
	return func(path string, value any) {
		number, ok := value.(float64)
		if !ok || number != math.Trunc(number) || number < 1 || number > float64(maximum) {
			c.fail(path, "Must be an integer from 1 to "+strconv.Itoa(maximum)+".")

			return
		}
		*into = int(number)
	}
}

func (c *stackCheck) command(into *[]string) func(string, any) {
	return func(path string, value any) {
		arguments := c.list(path, value, StackCommandArgumentsMax)
		if list, ok := value.([]any); ok && len(list) == 0 {
			c.fail(path, "Holds at least one argument.")
		}
		*into = make([]string, len(arguments))
		for i, argument := range arguments {
			c.text(&(*into)[i], StackCommandArgumentMax, stackArgumentPattern)(stackField(path, strconv.Itoa(i)), argument)
		}
	}
}

func isStackEnvName(name string) bool {
	return name != "__proto__" && len(name) <= StackEnvNameMax && stackEnvNamePattern.MatchString(name)
}

// env never puts a name that is not one in a path: it may hold the secret meant
// for the value.
func (c *stackCheck) env(into *map[string]string) func(string, any) {
	return func(path string, value any) {
		entries, ok := c.object(path, value)
		if !ok {
			return
		}
		if len(entries) > StackEnvEntriesMax {
			c.fail(path, "Holds at most "+strconv.Itoa(StackEnvEntriesMax)+" entries.")

			return
		}
		*into = make(map[string]string, len(entries))
		for _, name := range slices.Sorted(maps.Keys(entries)) {
			if !isStackEnvName(name) {
				c.fail(path, "Holds a name that is not an env name.")

				continue
			}
			var text string
			c.text(&text, StackEnvValueMax, stackArgumentPattern)(stackField(path, name), entries[name])
			(*into)[name] = text
		}
	}
}

func (c *stackCheck) dockerfile(into *string) func(string, any) {
	return func(path string, value any) {
		var text string
		c.text(&text, StackDockerfileMax, stackPathPattern)(path, value)
		if _, ok := value.(string); !ok {
			return
		}
		for segment := range strings.SplitSeq(text, "/") {
			if segment == "" || segment == "." || segment == ".." {
				c.fail(path, "Must be a path inside the repository.")

				return
			}
		}
		*into = text
	}
}

func (c *stackCheck) healthCheck(into **StackHealthCheck) func(string, any) {
	return func(path string, value any) {
		object, ok := c.object(path, value)
		if !ok {
			return
		}
		check := &StackHealthCheck{}
		c.required(object, path, "command", c.command(&check.Command))
		c.field(object, path, "intervalSeconds", c.integer(&check.IntervalSeconds, StackHealthSecondsMax))
		c.field(object, path, "timeoutSeconds", c.integer(&check.TimeoutSeconds, StackHealthSecondsMax))
		c.field(object, path, "retries", c.integer(&check.Retries, StackHealthRetriesMax))
		c.field(object, path, "startPeriodSeconds", c.integer(&check.StartPeriodSeconds, StackHealthSecondsMax))
		*into = check
	}
}

func (c *stackCheck) service(path string, value any) StackService {
	var service StackService
	object, ok := c.object(path, value)
	if !ok {
		return service
	}
	c.required(object, path, "name", c.text(&service.Name, StackServiceNameMax, stackServiceNamePattern))
	c.required(object, path, "image", c.text(&service.Image, StackImageMax, stackImagePattern))
	c.field(object, path, "command", c.command(&service.Command))
	c.field(object, path, "env", c.env(&service.Env))
	c.required(object, path, "port", c.integer(&service.Port, math.MaxUint16))
	c.field(object, path, "healthCheck", c.healthCheck(&service.HealthCheck))

	return service
}

// serviceList reads one list, adding its names to the ones seen: each name is a
// host name on the same network.
func (c *stackCheck) serviceList(into *[]StackService, names map[string]bool) func(string, any) {
	return func(path string, value any) {
		entries := c.list(path, value, StackServicesMax)
		*into = make([]StackService, len(entries))
		for i, entry := range entries {
			at := stackField(path, strconv.Itoa(i))
			(*into)[i] = c.service(at, entry)
			name := (*into)[i].Name
			if name != "" && names[name] {
				c.fail(at+".name", "Another service already has this name.")
			}
			names[name] = true
		}
	}
}

func (c *stackCheck) services(into **StackServices) func(string, any) {
	return func(path string, value any) {
		object, ok := c.object(path, value)
		if !ok {
			return
		}
		services := &StackServices{}
		names := map[string]bool{}
		c.field(object, path, "default", c.serviceList(&services.Default, names))
		c.field(object, path, "optional", c.serviceList(&services.Optional, names))
		*into = services
	}
}

func (c *stackCheck) file(value any) StackFile {
	var file StackFile
	object, ok := c.object("", value)
	if !ok {
		return file
	}
	_, hasImage := object["image"]
	_, hasDockerfile := object["dockerfile"]
	if hasImage == hasDockerfile {
		c.fail("", "Give exactly one of `image` and `dockerfile`.")
	}
	c.field(object, "", "image", c.text(&file.Image, StackImageMax, stackImagePattern))
	c.field(object, "", "dockerfile", c.dockerfile(&file.Dockerfile))
	c.field(object, "", "services", c.services(&file.Services))

	return file
}
