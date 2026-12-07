"""Check the web app, Mission Control under /mc and the artifact origin on a specific ingress host without changing public DNS."""

import argparse
import ipaddress
import json
import subprocess
import sys


HOST = "dash.doublel.studio"
ARTIFACTS_HOST = "artifacts.doublel.studio"
WEB = (HOST, "/healthz")
API = (HOST, "/mc/healthz")
ARTIFACTS = (ARTIFACTS_HOST, "/healthz")


def healthy_web(body):
    return body.rstrip(b"\r\n") == b"ok"


def healthy_api(body):
    health = json.loads(body)
    return (
        health["status"] == "ok"
        and health["checks"]["database"] == "ok"
        and health["checks"]["workflows"] == "ok"
    )


def healthy_artifact_origin(body):
    health = json.loads(body)
    return health["status"] == "ok" and all(
        isinstance(health[key], str) and health[key].strip() for key in ("version", "commit")
    )


ROUTES = {
    WEB: (healthy_web, "unexpected web health response"),
    API: (healthy_api, "unexpected API health response"),
    ARTIFACTS: (healthy_artifact_origin, "unexpected artifact origin health response"),
}


def probe(route, address, port=443):
    """Return a diagnostic on failure, or None on success. `route` is a (host, path) pair."""
    host, path = route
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

    validate, failure = ROUTES[route]
    try:
        return None if validate(body) else failure
    except (ValueError, KeyError, TypeError, RecursionError):
        return failure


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
    for route in ROUTES:
        host, path = route
        for address in (args.ipv4, args.ipv6):
            error = probe(route, address)
            print(f"{host}{path} IPv{address.version} {address}  {error or 'OK'}", flush=True)
            if error:
                failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
