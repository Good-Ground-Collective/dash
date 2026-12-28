package sandbox

import (
	"net/netip"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
)

func addresses(t *testing.T, texts ...string) []netip.Addr {
	t.Helper()

	var parsed []netip.Addr
	for _, text := range texts {
		parsed = append(parsed, netip.MustParseAddr(text))
	}
	return parsed
}

func TestNetworkBlockRefusesTheGatewayAndThisMachineBeforeAllowingItsOwnRange(t *testing.T) {
	block, err := newNetworkBlock(
		[]docker.Subnet{{Subnet: "192.168.97.0/24", Gateway: "192.168.97.254"}, {Subnet: "fd00::/64", Gateway: "fd00::1"}},
		addresses(t, "203.0.113.7"), addresses(t, "1.1.1.1"),
	)
	if err != nil {
		t.Fatal(err)
	}

	want := []string{
		`oifname "lo" accept`,
		"meta nfproto ipv6 reject with icmpx admin-prohibited",
		"ip daddr 1.1.1.1 udp dport 53 accept",
		"ip daddr 1.1.1.1 tcp dport 53 accept",
		"ip daddr 1.1.1.1 reject with icmpx admin-prohibited",
		"ip daddr 192.168.97.1 reject with icmpx admin-prohibited",
		"ip daddr 192.168.97.254 reject with icmpx admin-prohibited",
		"ip daddr 192.168.97.0 reject with icmpx admin-prohibited",
		"ip daddr 192.168.97.255 reject with icmpx admin-prohibited",
		"ip daddr 203.0.113.7 reject with icmpx admin-prohibited",
		"ip daddr 192.168.97.0/24 accept",
		"ip daddr 0.0.0.0/8 reject with icmpx admin-prohibited",
		"ip daddr 10.0.0.0/8 reject with icmpx admin-prohibited",
		"ip daddr 100.64.0.0/10 reject with icmpx admin-prohibited",
		"ip daddr 169.254.0.0/16 reject with icmpx admin-prohibited",
		"ip daddr 172.16.0.0/12 reject with icmpx admin-prohibited",
		"ip daddr 192.0.0.0/24 reject with icmpx admin-prohibited",
		"ip daddr 192.168.0.0/16 reject with icmpx admin-prohibited",
		"ip daddr 198.18.0.0/15 reject with icmpx admin-prohibited",
		"ip daddr 224.0.0.0/3 reject with icmpx admin-prohibited",
	}
	if diff := cmp.Diff(want, block.rules()); diff != "" {
		t.Errorf("rules (-want +got):\n%s", diff)
	}
}

func TestNetworkBlockIsOnlyFoundWholeAndInOrder(t *testing.T) {
	block, err := newNetworkBlock([]docker.Subnet{{Subnet: "192.168.97.0/24"}}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	listed := func(rules []string, policy string) string {
		return "table inet dash {\n\tchain out {\n\t\ttype filter hook output priority filter; policy " + policy + ";\n\t\t" +
			strings.Join(rules, "\n\t\t") + "\n\t}\n}\n"
	}
	rules := block.rules()
	swapped := append([]string{rules[1], rules[0]}, rules[2:]...)

	if err := block.inPlace(listed(rules, "accept")); err != nil {
		t.Errorf("inPlace() of the block = %v", err)
	}
	for name, said := range map[string]string{
		"nothing":            "",
		"a rule missing":     listed(rules[1:], "accept"),
		"a rule too many":    listed(append([]string{"accept"}, rules...), "accept"),
		"rules out of order": listed(swapped, "accept"),
		"another policy":     listed(rules, "drop"),
		"another table":      strings.Replace(listed(rules, "accept"), "inet dash", "inet other", 1),
	} {
		if err := block.inPlace(said); err == nil {
			t.Errorf("inPlace() of %s = nil, want an error", name)
		}
	}
}

func TestNewNetworkBlockRefusesRangesItCannotTell(t *testing.T) {
	for name, subnets := range map[string][]docker.Subnet{
		"no range":                nil,
		"only IPv6":               {{Subnet: "fd00::/64"}},
		"a range that is no one":  {{Subnet: "somewhere"}},
		"a gateway that is no IP": {{Subnet: "192.168.97.0/24", Gateway: "host"}},
	} {
		if _, err := newNetworkBlock(subnets, nil, nil); err == nil {
			t.Errorf("newNetworkBlock() with %s = nil, want an error", name)
		}
	}
}

func TestExternalResolversAreTheOnesAskedFromInside(t *testing.T) {
	cases := []struct {
		name, resolvConf string
		want             []string
		refused          bool
	}{
		{name: "asked from the host", resolvConf: "nameserver 127.0.0.11\n# ExtServers: [host(0.250.250.200)]\n"},
		{name: "asked from inside", resolvConf: "# ExtServers: [host(127.0.0.53) 10.0.0.2 1.1.1.1 2606:4700::1111]\n", want: []string{"1.1.1.1", "10.0.0.2"}},
		{name: "none written", resolvConf: "nameserver 127.0.0.11\n"},
		{name: "not an address", resolvConf: "# ExtServers: [1.1.1.1; accept]\n", refused: true},
		{name: "not a list", resolvConf: "# ExtServers: 1.1.1.1\n", refused: true},
		{name: "a zone", resolvConf: "# ExtServers: [fe80::1%eth0]\n", refused: true},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			got, err := externalResolvers(test.resolvConf)

			if (err != nil) != test.refused {
				t.Fatalf("externalResolvers(%q) failed with %v", test.resolvConf, err)
			}
			var texts []string
			for _, address := range got {
				texts = append(texts, address.String())
			}
			if diff := cmp.Diff(test.want, texts); diff != "" {
				t.Errorf("externalResolvers(%q) (-want +got):\n%s", test.resolvConf, diff)
			}
		})
	}
}
