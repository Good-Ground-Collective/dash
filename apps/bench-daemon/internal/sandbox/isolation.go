package sandbox

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const (
	// holderUser is nobody, which is all a container that only keeps a
	// namespace open needs to be.
	holderUser = "65534:65534"
	// setUpUser is root, which nft needs beside NET_ADMIN.
	setUpUser = "0:0"

	defaultHelperLimit = time.Minute
	maxHelperOutput    = 64 << 10
)

// isolate makes a network namespace on the task's network with the block in it,
// before any container of the repository's choosing is in it. A holder of the
// base image keeps the namespace open under the aliases, a helper with NET_ADMIN
// puts the block in, and another confirms it is there. It answers the holder's
// ID whenever that was created, and every failure carries CodeNetworkFailed.
func (s *Stack) isolate(ctx context.Context, name string, aliases []string) (string, error) {
	holder, err := s.blockedHolder(ctx, name, aliases)
	if err != nil {
		return holder, &Error{Code: CodeNetworkFailed, Message: fmt.Sprintf("the network block could not be put in place: %v", err), cause: err}
	}
	return holder, nil
}

func (s *Stack) blockedHolder(ctx context.Context, name string, aliases []string) (string, error) {
	base, err := s.builder.base(ctx)
	if err != nil {
		return "", err
	}
	holder, err := s.run(ctx, name, docker.ContainerSpec{
		Name:       name,
		Image:      base.ID,
		Entrypoint: []string{"sleep"},
		Command:    []string{"infinity"},
		User:       holderUser,
		Aliases:    aliases,
	})
	if err != nil {
		return holder, err
	}
	return holder, s.blockNamespace(ctx, base.ID, name, holder)
}

func (s *Stack) blockNamespace(ctx context.Context, image, name, holder string) error {
	helper := helperRun{image: image, name: name + ".nft", namespace: holder}

	resolvConf, err := s.runHelper(ctx, helper, "cat", "/etc/resolv.conf")
	if err != nil {
		return fmt.Errorf("read the DNS servers of the engine: %w", err)
	}
	block, err := s.plannedBlock(ctx, resolvConf)
	if err != nil {
		return err
	}

	helper.admin = true
	if _, err := s.runHelper(ctx, helper, "sh", "-ec", `printf '%s\n' "$1" | nft -f -`, "sh", block.table()); err != nil {
		return fmt.Errorf("put the rules in: %w", err)
	}
	listed, err := s.runHelper(ctx, helper, "nft", "list", "table", "inet", blockTable)
	if err != nil {
		return fmt.Errorf("check the rules: %w", err)
	}
	return block.inPlace(listed)
}

func (s *Stack) plannedBlock(ctx context.Context, resolvConf string) (networkBlock, error) {
	resolvers, err := externalResolvers(resolvConf)
	if err != nil {
		return networkBlock{}, err
	}
	subnets, err := s.builder.Engine.NetworkSubnets(ctx, s.Network)
	if err != nil {
		return networkBlock{}, fmt.Errorf("read the ranges of the task network: %w", err)
	}
	host, err := s.builder.hostAddresses()
	if err != nil {
		return networkBlock{}, err
	}
	return newNetworkBlock(subnets, host, resolvers)
}

// helperRun is a short-lived container of the base image in a namespace.
type helperRun struct {
	image, name, namespace string
	// admin gives it root and NET_ADMIN, which reading a file does not need.
	admin bool
}

// runHelper runs the command in the namespace, removes its container and
// answers what it printed.
func (s *Stack) runHelper(ctx context.Context, helper helperRun, command ...string) (printed string, err error) {
	ctx, cancel := context.WithTimeout(ctx, s.builder.helperLimit())
	defer cancel()

	spec := docker.ContainerSpec{
		Name:       helper.name,
		Image:      helper.image,
		Entrypoint: command[:1],
		Command:    command[1:],
		User:       holderUser,
		WorkingDir: "/",
		Namespace:  helper.namespace,
	}
	if helper.admin {
		spec.User, spec.CapAdd = setUpUser, []string{"NET_ADMIN"}
	}
	id, err := s.create(ctx, spec)
	if id != "" {
		defer func() { err = errors.Join(err, s.discard(context.WithoutCancel(ctx), []string{id})) }()
	}
	if err != nil {
		return "", err
	}

	var output bytes.Buffer
	err = s.builder.follow(ctx, id, FolderRun{Output: &output, MaxOutput: maxHelperOutput})
	return output.String(), err
}
