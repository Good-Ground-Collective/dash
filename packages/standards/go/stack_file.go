package standards

import "strings"

// StackFilePath is where a repository keeps its stack file, relative to the
// repository root.
const StackFilePath = ".dash/stack.yaml"

// The limits on a stack file, the same as the ones the TypeScript package
// exports. Lengths count code points, as the TypeScript validator does.
const (
	StackFileMaxBytes        = 65536
	StackFileMaxDepth        = 32
	StackServicesMax         = 10
	StackServiceNameMax      = 63
	StackImageMax            = 255
	StackDockerfileMax       = 255
	StackCommandArgumentsMax = 50
	StackCommandArgumentMax  = 2000
	StackEnvEntriesMax       = 50
	StackEnvNameMax          = 128
	StackEnvValueMax         = 4096
	StackHealthSecondsMax    = 3600
	StackHealthRetriesMax    = 100
	StackProblemsMax         = 20
	StackProblemPathMax      = 200
)

// StackFile is the repository stack file: the image a boxed task runs in and
// the services beside it. Exactly one of Image and Dockerfile is set.
//
// Dockerfile is relative to the repository root. It is checked as text only:
// whoever opens it must also refuse a symlink that leaves the repository, and
// the same for the file at StackFilePath itself.
type StackFile struct {
	Image      string         `json:"image,omitempty"`
	Dockerfile string         `json:"dockerfile,omitempty"`
	Services   *StackServices `json:"services,omitempty"`
}

// StackServices are the services a repository declares. Default ones start
// before the agent; Optional ones start when it asks.
type StackServices struct {
	Default  []StackService `json:"default,omitzero"`
	Optional []StackService `json:"optional,omitzero"`
}

// StackService is one service. Name is its host name on the task network.
type StackService struct {
	Name        string            `json:"name"`
	Image       string            `json:"image"`
	Command     []string          `json:"command,omitzero"`
	Env         map[string]string `json:"env,omitzero"`
	Port        int               `json:"port"`
	HealthCheck *StackHealthCheck `json:"healthCheck,omitempty"`
}

// StackHealthCheck says when a service is ready: Command, run in the service
// container, exits 0. A zero number was not given.
type StackHealthCheck struct {
	Command            []string `json:"command"`
	IntervalSeconds    int      `json:"intervalSeconds,omitempty"`
	TimeoutSeconds     int      `json:"timeoutSeconds,omitempty"`
	Retries            int      `json:"retries,omitempty"`
	StartPeriodSeconds int      `json:"startPeriodSeconds,omitempty"`
}

// StackFileProblem is one reason a stack file is refused. Path is the dotted
// location of the field at fault, empty for the file as a whole. Neither field
// holds text from the file, but for list indexes and the env names of a service
// in Path.
type StackFileProblem struct {
	Path    string `json:"path"`
	Message string `json:"message"`
}

// StackFileError is the refusal of a stack file, with at most StackProblemsMax
// problems.
type StackFileError struct {
	Problems []StackFileProblem
}

// Error lists the problems.
func (e *StackFileError) Error() string {
	listed := make([]string, len(e.Problems))
	for i, problem := range e.Problems {
		listed[i] = problem.Message
		if problem.Path != "" {
			listed[i] = problem.Path + ": " + problem.Message
		}
	}

	return "invalid stack file: " + strings.Join(listed, "; ")
}

// ReadStackFile reads and checks the YAML text of a stack file, which it treats
// as hostile. It reaches the same verdict and value as the TypeScript reader,
// readStackFile. Keys it does not know are ignored. Every refusal is a
// *StackFileError.
func ReadStackFile(data []byte) (StackFile, error) {
	value, err := parseStackYAML(data)
	if err != nil {
		return StackFile{}, err
	}

	check := &stackCheck{}
	file := check.file(value)
	if len(check.problems) > 0 {
		return StackFile{}, &StackFileError{Problems: check.problems}
	}

	return file, nil
}
