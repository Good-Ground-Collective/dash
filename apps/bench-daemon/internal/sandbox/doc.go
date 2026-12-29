// Package sandbox builds the stack a task runs in: its image, a network of its
// own and the services beside it, as the repository's stack file asks, and
// takes its containers and network away again. Images and package stores are
// kept for later tasks, until a prune finds them over the bench's limits.
//
// The repository is not trusted. A file of it is opened only inside the clone
// and never through a link, and no environment value of its stack file reaches
// an error, a label or the ledger. The names of its services do.
//
// An image it names is always pulled from its registry, so that it cannot read
// one that only this machine holds. The daemon's own base image and the images
// it built are not pulled again. A Dockerfile is read with BuildKit's parser,
// and refused where a version of the engine could find another image in it.
package sandbox
