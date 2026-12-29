package sandbox

import "crypto/rand"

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

// The labels that say whose an object is, each holding the bench's own value.
// Containers, networks and volumes carry LabelBench and images LabelBenchImage,
// so that nothing made from a built image can carry the first by inheriting it.
// A container also names itself in LabelContainer, which one that inherits the
// label of another has under a different name. LabelLife says which run of the
// daemon made a container or network.
const (
	LabelBench      = "dash.bench"
	LabelBenchImage = "dash.bench-image"
	LabelContainer  = "dash.container"
	LabelLife       = "dash.daemon-life"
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

// runningLabels are those of a network of the task, and with containerLabels of
// a container. A builder with no bench value marks nothing as its own.
func (b *Builder) runningLabels(taskID, claimID string) map[string]string {
	labels := createdLabels(taskID, claimID)
	if bench := b.bench(); bench != "" {
		labels[LabelBench], labels[LabelLife] = bench, b.life()
	}
	return labels
}

func (b *Builder) containerLabels(taskID, claimID, name string) map[string]string {
	labels := b.runningLabels(taskID, claimID)
	if labels[LabelBench] != "" {
		labels[LabelContainer] = name
	}
	return labels
}

func (b *Builder) bench() string {
	if b.Bench == nil {
		return ""
	}
	return b.Bench()
}

func (b *Builder) life() string {
	b.named.Do(func() { b.lifeName = rand.Text() })
	return b.lifeName
}
