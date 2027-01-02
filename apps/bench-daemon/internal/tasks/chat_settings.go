package tasks

import (
	"strconv"
	"strings"
)

// chatSettingsMinor is the minor version of task.assigned 1 that added a chat's
// model and effort.
const chatSettingsMinor = 7

// knowsChatSettings says whether the Mission Control that wrote an assignment of
// this schema version knows a chat's model and effort.
func knowsChatSettings(schemaVersion string) bool {
	minor, err := strconv.Atoi(strings.TrimPrefix(schemaVersion, "1."))
	return err == nil && minor >= chatSettingsMinor
}

// restoresDefaultModel says whether the first message to the runner of this
// start line has to name the default model. A resumed session keeps the model it
// had, and Mission Control names none for a chat on the default, so one that
// knows of models and names none means the default.
func (t *taskRun) restoresDefaultModel(start startLine) bool {
	return knowsChatSettings(t.schemaVersion) && start.ResumeSessionID != nil && start.Model == ""
}
