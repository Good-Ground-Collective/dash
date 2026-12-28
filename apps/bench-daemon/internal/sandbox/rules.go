package sandbox

import (
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"slices"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

const (
	blockTable     = "dash"
	refuse         = "reject with icmpx admin-prohibited"
	extServersLine = "# ExtServers:"
)

// blockedRanges are the addresses outside its own network that a box cannot
// reach: the private, shared, link-local, benchmarking, multicast and reserved
// ranges.
func blockedRanges() []string {
	return []string{"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.168.0.0/16", "198.18.0.0/15", "224.0.0.0/3"}
}

// networkBlock is what one namespace of a task's network is kept from.
type networkBlock struct {
	// subnets are the task network's own ranges, and gateways the addresses
	// this machine, or the engine's, has in them.
	subnets  []netip.Prefix
	gateways []netip.Addr
	// broadcasts are the first and last address of each range. A datagram sent
	// to one reaches whoever listens on the gateway's side.
	broadcasts []netip.Addr
	// host are the addresses of this machine's own interfaces.
	host []netip.Addr
	// resolvers are the DNS servers the engine asks from inside the namespace.
	resolvers []netip.Addr
}

// newNetworkBlock reads what a network's ranges are. The first address of a
// range is taken for a gateway whatever the engine says, as that is where it
// puts one. A network with no IPv4 range is refused, since what it is cannot be
// told.
func newNetworkBlock(subnets []docker.Subnet, host, resolvers []netip.Addr) (networkBlock, error) {
	block := networkBlock{host: host, resolvers: resolvers}
	for _, said := range subnets {
		prefix, err := netip.ParsePrefix(said.Subnet)
		if err != nil {
			return networkBlock{}, fmt.Errorf("the task network has a range that cannot be read: %q", said.Subnet)
		}
		if !prefix.Addr().Is4() {
			continue
		}
		prefix = prefix.Masked()
		block.subnets = append(block.subnets, prefix)
		block.gateways = append(block.gateways, prefix.Addr().Next())
		block.broadcasts = append(block.broadcasts, prefix.Addr(), lastAddress(prefix))

		if said.Gateway == "" {
			continue
		}
		gateway, err := netip.ParseAddr(said.Gateway)
		if err != nil {
			return networkBlock{}, fmt.Errorf("the task network has a gateway that is not an address: %q", said.Gateway)
		}
		block.gateways = append(block.gateways, gateway)
	}
	if len(block.subnets) == 0 {
		return networkBlock{}, errors.New("the task network has no IPv4 range")
	}
	slices.SortFunc(block.gateways, netip.Addr.Compare)
	block.gateways = slices.Compact(block.gateways)
	return block, nil
}

// lastAddress is the broadcast address of an IPv4 range.
func lastAddress(prefix netip.Prefix) netip.Addr {
	first := prefix.Addr().As4()
	var last [4]byte
	binary.BigEndian.PutUint32(last[:], binary.BigEndian.Uint32(first[:])|^uint32(0)>>prefix.Bits())
	return netip.AddrFrom4(last)
}

// rules are the lines of the output chain, in order, each written as nft lists
// it back. All IPv6 is refused. A resolver is reached at its DNS port and no
// other. The network's gateway and broadcast addresses and this machine's own
// addresses are refused before the network's range is allowed.
func (b networkBlock) rules() []string {
	rules := []string{
		`oifname "lo" accept`,
		"meta nfproto ipv6 " + refuse,
	}
	for _, resolver := range b.resolvers {
		to := "ip daddr " + resolver.String() + " "
		rules = append(rules, to+"udp dport 53 accept", to+"tcp dport 53 accept", to+refuse)
	}
	for _, address := range slices.Concat(b.gateways, b.broadcasts, b.host) {
		rules = append(rules, "ip daddr "+address.String()+" "+refuse)
	}
	for _, subnet := range b.subnets {
		rules = append(rules, "ip daddr "+subnet.String()+" accept")
	}
	for _, blocked := range blockedRanges() {
		rules = append(rules, "ip daddr "+blocked+" "+refuse)
	}
	return rules
}

// table is the ruleset nft is given. The engine keeps a table of its own in the
// namespace for its DNS server, which this one leaves alone.
func (b networkBlock) table() string {
	return "table inet " + blockTable + " {\nchain out {\ntype filter hook output priority 0; policy accept;\n" +
		strings.Join(b.rules(), "\n") + "\n}\n}"
}

// inPlace says whether listed, what nft answers for the table, is the block:
// one chain on the output hook holding exactly these rules in this order.
func (b networkBlock) inPlace(listed string) error {
	var lines []string
	for line := range strings.SplitSeq(listed, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			lines = append(lines, line)
		}
	}
	rules := b.rules()
	switch {
	case len(lines) != len(rules)+5,
		lines[0] != "table inet "+blockTable+" {",
		lines[1] != "chain out {",
		!strings.HasPrefix(lines[2], "type filter hook output priority "),
		!strings.HasSuffix(lines[2], "; policy accept;"),
		!slices.Equal(lines[3:3+len(rules)], rules):
		return errors.New("the check did not find the block in the namespace")
	}
	return nil
}

// externalResolvers reads the servers the engine's DNS server forwards to from
// inside the namespace, out of the comment the engine writes in resolv.conf. One
// written as host(...) is asked from the host's side and needs no way through.
// An IPv6 one is left out, as all IPv6 is refused.
func externalResolvers(resolvConf string) ([]netip.Addr, error) {
	var resolvers []netip.Addr
	for line := range strings.SplitSeq(resolvConf, "\n") {
		listed, found := strings.CutPrefix(strings.TrimSpace(line), extServersLine)
		if !found {
			continue
		}
		listed, opened := strings.CutPrefix(strings.TrimSpace(listed), "[")
		listed, closed := strings.CutSuffix(listed, "]")
		if !opened || !closed {
			return nil, errors.New("the DNS servers of the engine cannot be read")
		}
		for _, entry := range strings.Fields(listed) {
			if strings.HasPrefix(entry, "host(") && strings.HasSuffix(entry, ")") {
				continue
			}
			address, err := netip.ParseAddr(entry)
			if err != nil || address.Zone() != "" {
				return nil, errors.New("a DNS server of the engine is not an address")
			}
			if address.Is4() {
				resolvers = append(resolvers, address)
			}
		}
	}
	slices.SortFunc(resolvers, netip.Addr.Compare)
	return slices.Compact(resolvers), nil
}

// interfaceAddresses are the IPv4 addresses of this machine's own interfaces,
// without its loopback ones.
func interfaceAddresses() ([]netip.Addr, error) {
	held, err := net.InterfaceAddrs()
	if err != nil {
		return nil, fmt.Errorf("read the addresses of this machine: %w", err)
	}
	var addresses []netip.Addr
	for _, entry := range held {
		prefix, err := netip.ParsePrefix(entry.String())
		if err != nil {
			return nil, fmt.Errorf("read an address of this machine: %w", err)
		}
		address := prefix.Addr().Unmap()
		if address.Is4() && !address.IsLoopback() && !address.IsUnspecified() {
			addresses = append(addresses, address)
		}
	}
	slices.SortFunc(addresses, netip.Addr.Compare)
	return slices.Compact(addresses), nil
}
