// Package sandbox builds the stack a task runs in: its image, a network of its
// own and the services beside it, as the repository's stack file asks, and
// takes all of it away again.
//
// The repository is not trusted. A file of it is opened only inside the clone
// and never through a link, an image it names is always pulled from its
// registry, and no environment value of its stack file reaches an error, a label
// or the ledger. The names of its services do.
package sandbox
