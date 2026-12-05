"""Check both Dash routes, the web app and Mission Control under /mc, on a specific ingress host without changing public DNS."""

import argparse
import ipaddress
import json
import subprocess
import sys


HOST = "dash.doublel.studio"
WEB = "/healthz"
API = "/mc/healthz"


def probe(path, address, port=443, host=HOST):
    """Return a diagnostic on failure, or None on success. `path` is the web app's or Mission Control's health path on the one host."""
    target = str(address) if address.version == 4 else f"[{address}]"
    response = subprocess.run(
        [
            "curl", "-q", "--silent", "--show-error", "--noproxy", "*",
            "--connect-timeout", "3", "--max-time", "10", "--max-filesize", "65536",
            "--resolve", f"{host}:{port}:{target}", "--write-out", "\n%{http_code}",
            f"https://{host}:{port}{path}",
        ],
        capture_output=True,
    )
    if response.returncode:
        return response.stderr.decode(errors="replace").strip() or f"curl exited {response.returncode}"
    body, _, code = response.stdout.rpartition(b"\n")
    if code != b"200":
        return f"HTTP {code.decode(errors='replace')}"
    if path == WEB:
        return None if body.rstrip(b"\r\n") == b"ok" else "unexpected web health response"
    try:
        health = json.loads(body)
        if (
            health["status"] == "ok"
            and health["checks"]["database"] == "ok"
            and health["checks"]["workflows"] == "ok"
        ):
            return None
    except (ValueError, KeyError, TypeError, RecursionError):
        pass
    return "unexpected API health response"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipv4", type=ipaddress.IPv4Address)
    parser.add_argument("ipv6", type=ipaddress.IPv6Address)
    args = parser.parse_args(argv)
    if "%" in str(args.ipv6):
        parser.error("use an IPv6 address without an interface scope")
    if args.ipv6.ipv4_mapped is not None:
        parser.error("an IPv4-mapped address cannot test the IPv6 route")
    failed = False
    for path in (WEB, API):
        for address in (args.ipv4, args.ipv6):
            error = probe(path, address)
            print(f"{HOST}{path} IPv{address.version} {address}  {error or 'OK'}", flush=True)
            if error:
                failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
