package sandbox

// Recorder writes down what a task's stack is about to create, so that it can
// be found again if the daemon dies. A task it holds no record of is an error
// to each Record method, since what cannot be recorded must not be created.
type Recorder interface {
	RecordNetwork(taskID, network string) error
	RecordContainer(taskID, container string) error
	RecordImage(taskID, image string) error
	// RecordRunImage keeps the ID of the image a boxed task's stack runs in,
	// for a later run of the task.
	RecordRunImage(taskID, imageID string) error
	// ForgetStack drops the task's network and containers, once they are gone.
	ForgetStack(taskID string) error
}
