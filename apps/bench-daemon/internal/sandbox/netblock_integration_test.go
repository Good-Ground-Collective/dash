package sandbox_test

import (
	"archive/tar"
	"bytes"
	"context"
	_ "embed"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math/rand/v2"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

//go:embed testdata/probe.js
var probeScript string

const probeDockerfile = "FROM node:24-alpine\nRUN apk add --no-cache nftables && mkdir -p /opt/dash/pnpm-store && chmod 1777 /opt/dash/pnpm-store\n"

type target struct {
	Host  string `json:"host"`
	Port  int    `json:"port"`
	Bound bool   `json:"bound,omitempty"`
	UDP   bool   `json:"udp,omitempty"`
}

// probeImage builds the image of the block's test, which holds nft.
func probeImage(ctx context.Context, t *testing.T, engine *markedEngine) string {
	t.Helper()

	var archive bytes.Buffer
	writer := tar.NewWriter(&archive)
	if err := writer.WriteHeader(&tar.Header{Name: "Dockerfile", Mode: 0o600, Size: int64(len(probeDockerfile))}); err != nil {
		t.Fatal(err)
	}
	if _, err := io.WriteString(writer, probeDockerfile); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	tag := engine.mark + "-probebox:latest"
	engine.tags = append(engine.tags, tag)
	options := docker.BuildOptions{Context: &archive, Tags: []string{tag}, Labels: map[string]string{testLabel: engine.mark}}
	if _, err := engine.Client.BuildImage(ctx, options); err != nil {
		t.Fatalf("build the image of the probe: %v", err)
	}
	return tag
}

// listening is the port of a server on this machine. On macOS it listens on
// localhost alone, which a container reaches through the engine; on Linux a
// container reaches the machine at its network's gateway.
func listening(t *testing.T) int {
	t.Helper()

	address := "0.0.0.0:0"
	if runtime.GOOS == "darwin" {
		address = "127.0.0.1:0"
	}
	listener, err := net.Listen("tcp", address)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	go func() {
		for {
			connection, err := listener.Accept()
			if err != nil {
				return
			}
			_ = connection.Close()
		}
	}()
	return listener.Addr().(*net.TCPAddr).Port
}

// neighbour is the address of a server in a container on a network of its own,
// as another task's would be.
func neighbour(ctx context.Context, t *testing.T, engine *markedEngine, image string) string {
	t.Helper()

	network := "dash-task-neighbour"
	if _, err := engine.CreateNetwork(ctx, docker.NetworkSpec{Name: network}); err != nil {
		t.Fatal(err)
	}
	subnets, err := engine.NetworkSubnets(ctx, network)
	if err != nil || len(subnets) == 0 {
		t.Fatalf("NetworkSubnets() = %v, %v", subnets, err)
	}
	address := netip.MustParsePrefix(subnets[0].Subnet).Addr().Next().Next()
	created, err := engine.CreateContainer(ctx, docker.ContainerSpec{
		Name: network + ".server", Image: image, Network: network,
		Entrypoint: []string{"node"}, Command: []string{"-e", "require('node:net').createServer((s) => s.end()).listen(9000)"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := engine.StartContainer(ctx, created.ID); err != nil {
		t.Fatal(err)
	}
	return address.String()
}

// echoing is the port of a UDP server in the network namespace of the engine's
// host, which on Linux is the machine itself. The client cannot make such a
// container, so the engine is asked directly.
func echoing(t *testing.T, engine *markedEngine, socket, image string) int {
	t.Helper()

	port := 20000 + rand.IntN(20000)
	name := engine.mark + "-echo"
	server := fmt.Sprintf("const s = require('node:dgram').createSocket('udp4'); s.on('message', (m, from) => s.send('host', from.port, from.address)); s.bind(%d)", port)
	var created struct {
		ID string `json:"Id"`
	}
	askEngine(t, socket, http.MethodPost, "/containers/create?name="+name, map[string]any{
		"Image": image, "Cmd": []string{"node", "-e", server}, "Labels": map[string]string{testLabel: engine.mark},
		"HostConfig": map[string]any{"NetworkMode": "host"},
	}, &created)
	if err := engine.StartContainer(t.Context(), created.ID); err != nil {
		t.Fatal(err)
	}
	return port
}

// edges are the first and last address of an IPv4 range.
func edges(subnet string) (first, last string) {
	prefix := netip.MustParsePrefix(subnet).Masked()
	address := prefix.Addr().As4()
	binary.BigEndian.PutUint32(address[:], binary.BigEndian.Uint32(address[:])|^uint32(0)>>prefix.Bits())
	return prefix.Addr().String(), netip.AddrFrom4(address).String()
}

// probeCommand runs the probe from a service's command, in pieces as long as a
// stack file takes.
func probeCommand(t *testing.T) string {
	t.Helper()

	command := []string{"node", "-e", "eval(process.argv.slice(1).join(''))"}
	for rest := probeScript; rest != ""; {
		length := min(len(rest), 2000)
		command, rest = append(command, rest[:length]), rest[length:]
	}
	encoded, err := json.Marshal(command)
	if err != nil {
		t.Fatal(err)
	}
	return string(encoded)
}

// probed runs the probe as the stack's runner and answers what it and the
// service reached.
func probed(ctx context.Context, t *testing.T, stack *sandbox.Stack, targets map[string]target) map[string]map[string]string {
	t.Helper()

	script := filepath.Join(t.TempDir(), "runner.js")
	if err := os.WriteFile(script, []byte(probeScript), 0o600); err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(targets)
	if err != nil {
		t.Fatal(err)
	}
	runner, err := stack.CreateRunner(ctx, sandbox.RunnerSpec{
		Env: []string{"TARGETS=" + string(encoded)}, Script: script,
		Task: t.TempDir(), Mailbox: t.TempDir(), Hooks: t.TempDir(), Token: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("CreateRunner() failed: %v", err)
	}
	stream, err := runner.Attach(ctx)
	if err != nil {
		t.Fatalf("Attach() failed: %v", err)
	}
	defer func() { _ = stream.Close() }()
	if err := runner.Start(ctx); err != nil {
		t.Fatalf("Start() failed: %v", err)
	}
	var printed, complained bytes.Buffer
	if err := stream.CopyOutput(&printed, &complained); err != nil {
		t.Fatalf("CopyOutput() failed: %v", err)
	}
	var reached map[string]map[string]string
	if err := json.Unmarshal(printed.Bytes(), &reached); err != nil {
		t.Fatalf("the probe printed %q and %q: %v", printed.String(), complained.String(), err)
	}
	if err := runner.Remove(ctx); err != nil {
		t.Fatalf("Remove() failed: %v", err)
	}
	return reached
}

func TestNetworkBlockAgainstARealEngine(t *testing.T) {
	engine, socket := realEngine(t)
	ctx, cancel := context.WithTimeout(t.Context(), 8*time.Minute)
	defer cancel()

	image := probeImage(ctx, t, engine)
	port := listening(t)
	other := neighbour(ctx, t, engine, image)
	echo := echoing(t, engine, socket, image)
	command := probeCommand(t)
	dir := repository(t, map[string]string{standards.StackFilePath: `image: ghcr.io/good-ground-collective/dash-bench-sandbox
services:
  default:
    - name: probe
      image: ` + developmentImage + `
      port: 8080
      env: {LISTEN: "8080"}
      command: ` + command + `
`})
	log := &journal{}
	builder := &sandbox.Builder{
		Engine:           engine,
		Records:          &fakeRecorder{log: log},
		Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
		Version:          "dev",
		DevelopmentImage: image,
	}

	// The run with the local network comes first, and shows that the servers
	// answer.
	for _, local := range []bool{true, false} {
		asked := sandbox.Request{TaskID: engine.mark + "-block", ClaimID: "claim-1", Repository: "dash-test/block", Dir: dir, Boxed: true, LocalNetwork: local}
		stack, err := builder.Build(ctx, asked)
		if err != nil {
			t.Fatalf("Build() failed: %v", err)
		}
		subnets, err := engine.NetworkSubnets(ctx, stack.Network)
		if err != nil || len(subnets) == 0 {
			t.Fatalf("NetworkSubnets() = %v, %v", subnets, err)
		}
		gateway := subnets[0].Gateway
		first, broadcast := edges(subnets[0].Subnet)
		targets := map[string]target{
			"gateway":            {Host: gateway, Port: port},
			"the machine":        {Host: "host.docker.internal", Port: port},
			"another task":       {Host: other, Port: 9000},
			"another task bound": {Host: other, Port: 9000, Bound: true},
			"over IPv6":          {Host: "2606:4700:4700::1111", Port: 443},
			"metadata":           {Host: "169.254.169.254", Port: 80},
			"own service":        {Host: "probe", Port: 8080},
			"the internet":       {Host: "example.com", Port: 443},
			"gateway datagram":   {Host: gateway, Port: echo, UDP: true},
			"subnet broadcast":   {Host: broadcast, Port: echo, UDP: true},
			"subnet address":     {Host: first, Port: echo, UDP: true},
		}

		reached := probed(ctx, t, stack, targets)

		for _, from := range []string{"runner", "service"} {
			got := reached[from]
			for _, name := range []string{"own service", "the internet"} {
				if got[name] != "open" {
					t.Errorf("local network %t, from the %s: %s = %q, want open", local, from, name, got[name])
				}
			}
			if !local {
				for _, name := range []string{"gateway", "the machine", "another task", "another task bound", "over IPv6", "metadata", "gateway datagram", "subnet broadcast", "subnet address"} {
					if got[name] == "open" || got[name] == "" {
						t.Errorf("from the %s: %s = %q, want it refused", from, name, got[name])
					}
				}
				continue
			}
			if got["subnet broadcast"] != "open" {
				t.Errorf("local network, from the %s: the broadcast is not answered: %v", from, got)
			}
			if !slices.Contains([]string{got["gateway"], got["the machine"]}, "open") {
				t.Errorf("local network, from the %s: the machine is not reached: %v", from, got)
			}
		}
		t.Logf("local network %t: %v", local, reached)
		if err := stack.Remove(ctx); err != nil {
			t.Fatalf("Remove() failed: %v", err)
		}
	}
	if held, err := engine.ListContainers(ctx, map[string]string{sandbox.LabelTaskID: engine.mark + "-block"}); err != nil || len(held) != 0 {
		t.Errorf("containers left = %v, %v, want none", held, err)
	}
}
