mock_provider "linode" {
  mock_resource "linode_instance" {
    defaults = {
      ipv4 = ["192.0.2.20"]
      ipv6 = "2001:db8::20/128"
    }
  }

  override_resource {
    target = linode_firewall.public
    values = { id = "101" }
  }

  override_resource {
    target = linode_firewall.private
    values = { id = "102" }
  }
}

mock_provider "cloudflare" {}

variables {
  tailscale_auth_key = "tskey-test"
}

run "default" {
  command = plan
  assert {
    condition     = length(linode_firewall.standby_preflight) == 0
    error_message = "Staging should require an explicit tester."
  }
}

run "unattached_tester_firewall" {
  command = plan
  variables {
    standby_https_tester = { ipv4 = "192.0.2.10/32", ipv6 = "2001:db8::10/128" }
  }

  assert {
    condition = (
      linode_firewall.standby_preflight[0].inbound_policy == "DROP" &&
      linode_firewall.standby_preflight[0].outbound_policy == "ACCEPT" &&
      length(linode_firewall.standby_preflight[0].inbound) == 2 &&
      anytrue([for r in linode_firewall.standby_preflight[0].inbound :
        r.protocol == "TCP" && r.ports == "443" && r.action == "ACCEPT" &&
        toset(r.ipv4) == toset(["192.0.2.10/32"]) && toset(r.ipv6) == toset(["2001:db8::10/128"])
      ]) &&
      anytrue([for r in linode_firewall.standby_preflight[0].inbound :
        r.protocol == "UDP" && r.ports == "41641" && r.action == "ACCEPT" &&
        toset(r.ipv4) == toset(["0.0.0.0/0"]) && toset(r.ipv6) == toset(["::/0"])
      ])
    )
    error_message = "Allow only the tester's dual-stack HTTPS and Tailscale UDP."
  }

  assert {
    condition = (
      length(linode_firewall.standby_preflight[0].linodes) == 0 &&
      length(linode_firewall.standby_preflight[0].nodebalancers) == 0 &&
      linode_instance.host["app"].firewall_id == 101 &&
      linode_instance.host["db"].firewall_id == 102 &&
      linode_instance.host["spare"].firewall_id == 102
    )
    error_message = "Staging must preserve all three existing host firewall selections."
  }
}

run "reject_ipv4_subnet" {
  command = plan
  variables {
    standby_https_tester = { ipv4 = "192.0.2.0/24", ipv6 = "2001:db8::10/128" }
  }
  expect_failures = [var.standby_https_tester]
}

run "reject_ipv6_subnet" {
  command = plan
  variables {
    standby_https_tester = { ipv4 = "192.0.2.10/32", ipv6 = "::/0" }
  }
  expect_failures = [var.standby_https_tester]
}

run "reject_mapped_ipv6" {
  command = plan
  variables {
    standby_https_tester = { ipv4 = "192.0.2.10/32", ipv6 = "::ffff:c000:20a/128" }
  }
  expect_failures = [var.standby_https_tester]
}
