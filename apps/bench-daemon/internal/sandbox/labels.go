package sandbox

// The labels on what a stack creates. Every network, container and built image
// carries the first three, and a built image the other two as well.
const (
	LabelBenchDaemon = "dash.bench-daemon"
	LabelTaskID      = "dash.task-id"
	LabelClaimID     = "dash.claim-id"
	LabelRepository  = "dash.repository"
	LabelDockerfile  = "dash.dockerfile"

	benchDaemonValue = "1"
)

const namePrefix = "dash-task-"

// networkName, serviceContainerName and probeContainerName cannot collide:
// neither a task id nor a service name holds a dot.
func networkName(taskID string) string { return namePrefix + taskID }

func serviceContainerName(taskID, service string) string {
	return networkName(taskID) + "." + service
}

func probeContainerName(taskID, service string) string {
	return networkName(taskID) + ".probe." + service
}

// The containers a boxed task's runner needs have "task" after the network's
// name, and a service's holder has "net" before its own, so that none can be a
// service's.
func runnerContainerName(taskID string) string { return networkName(taskID) + ".task.runner" }

func holderContainerName(taskID string) string { return networkName(taskID) + ".task.holder" }

func storeContainerName(taskID string) string { return networkName(taskID) + ".task.store" }

func serviceHolderName(taskID, service string) string {
	return networkName(taskID) + ".net." + service
}

func ownedLabels(taskID string) map[string]string {
	return map[string]string{LabelBenchDaemon: benchDaemonValue, LabelTaskID: taskID}
}

func createdLabels(taskID, claimID string) map[string]string {
	labels := ownedLabels(taskID)
	labels[LabelClaimID] = claimID
	return labels
}
