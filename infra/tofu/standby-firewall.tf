variable "standby_https_tester" {
  description = "Optional source addresses for a staged, unattached standby HTTPS firewall. Supply one public IPv4 /32 and one native IPv6 /128."
  type = object({
    ipv4 = string
    ipv6 = string
  })
  default = null

  validation {
    condition = var.standby_https_tester == null ? true : try(
      endswith(var.standby_https_tester.ipv4, "/32") &&
      can(cidrnetmask(var.standby_https_tester.ipv4)) &&
      endswith(var.standby_https_tester.ipv6, "/128") &&
      can(regex(":", cidrhost(var.standby_https_tester.ipv6, 0))),
      false
    )
    error_message = "Supply the tester's IPv4 host CIDR (/32) and native IPv6 host CIDR (/128)."
  }
}

resource "linode_firewall" "standby_preflight" {
  count = var.standby_https_tester == null ? 0 : 1

  label           = "dash-standby-preflight"
  inbound_policy  = "DROP"
  outbound_policy = "ACCEPT"
  tags            = ["dash"]

  inbound {
    label    = "tester-https"
    action   = "ACCEPT"
    protocol = "TCP"
    ports    = "443"
    ipv4     = [var.standby_https_tester.ipv4]
    ipv6     = [var.standby_https_tester.ipv6]
  }

  inbound {
    label    = "tailscale"
    action   = "ACCEPT"
    protocol = "UDP"
    ports    = "41641"
    ipv4     = ["0.0.0.0/0"]
    ipv6     = ["::/0"]
  }
}
