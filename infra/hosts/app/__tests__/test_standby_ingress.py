import contextlib
import io
import ipaddress
import os
import socket
import ssl
import subprocess
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest.mock import patch

from infra.hosts.app import check_standby_ingress as ingress


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        host = self.headers["Host"].split(":")[0]
        self.server.requests.append((self.server.sni, host, self.path))
        code, body = self.server.replies[(host, self.path)]
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        if code == 302:
            self.send_header("Location", f"https://{host}:{self.server.server_port}/elsewhere")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


class IPv6Server(HTTPServer):
    address_family = socket.AF_INET6


class IngressTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cert = Path(temp.name) / "cert.pem"
        key = Path(temp.name) / "key.pem"
        config = Path(temp.name) / "openssl.cnf"
        config.write_text(
            "[req]\ndistinguished_name=dn\nx509_extensions=extensions\nprompt=no\n"
            "[dn]\nCN=Dash test\n[extensions]\nbasicConstraints=critical,CA:TRUE\n"
            f"subjectAltName=DNS:{ingress.HOST},DNS:{ingress.ARTIFACTS_HOST}\n"
        )
        subprocess.run(
            ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
             "-config", str(config), "-keyout", str(key), "-out", str(cert)],
            check=True, capture_output=True,
        )
        cls.cert = str(cert)
        cls.servers = {}
        for address, server_type in [("127.0.0.1", HTTPServer), ("::1", IPv6Server)]:
            server = server_type((address, 0), Handler)
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(cert, key)
            context.set_servername_callback(
                lambda _, name, __, server=server: setattr(server, "sni", name)
            )
            server.socket = context.wrap_socket(server.socket, server_side=True)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            cls.addClassCleanup(server.server_close)
            cls.addClassCleanup(server.shutdown)
            cls.servers[ipaddress.ip_address(address)] = server

    def setUp(self):
        for server in self.servers.values():
            server.requests = []
            server.replies = {
                ingress.WEB: (200, b"ok\n"),
                ingress.API: (200, b'{"status":"ok","checks":{"database":"ok","workflows":"ok"}}'),
                ingress.ARTIFACTS: (200, b'{"status":"ok","version":"v1.2.3","commit":"abc123"}'),
            }
        trust = patch.dict(os.environ, {"CURL_CA_BUNDLE": self.cert})
        trust.start()
        self.addCleanup(trust.stop)

    def check_all(self):
        real_probe = ingress.probe
        def local_probe(route, addr):
            return real_probe(route, addr, self.servers[addr].server_port)
        output = io.StringIO()
        with patch.object(ingress, "probe", local_probe), contextlib.redirect_stdout(output):
            status = ingress.main(["127.0.0.1", "::1"])
        self.assertEqual(len(output.getvalue().splitlines()), 6)
        return status, output.getvalue()

    def test_every_route_and_address_family(self):
        status, output = self.check_all()
        self.assertEqual((status, output.count(" OK")), (0, 6))
        for server in self.servers.values():
            self.assertEqual(server.requests, [
                (ingress.HOST, ingress.HOST, "/healthz"),
                (ingress.HOST, ingress.HOST, "/mc/healthz"),
                (ingress.ARTIFACTS_HOST, ingress.ARTIFACTS_HOST, "/healthz"),
            ])

    def test_all_results_even_when_routes_misbehave(self):
        v4, v6 = self.servers.values()
        v4.replies[ingress.WEB] = (302, b"ok")
        v4.replies[ingress.API] = (200, b"ok")
        v6.replies[ingress.WEB] = (200, b"some other website")
        v6.replies[ingress.API] = (200, b'{"status":"ok","checks":{"database":"ok","workflows":"failed"}}')
        status, output = self.check_all()
        self.assertEqual(status, 1)
        self.assertIn("HTTP 302", output)
        self.assertIn("unexpected web health", output)
        self.assertEqual(output.count("unexpected API health"), 2)
        self.assertEqual(len(v4.requests), 3)

    def test_artifact_origin_requires_a_healthy_response(self):
        address, server = next(iter(self.servers.items()))
        for code, body in [
            (503, b'{"status":"ok","version":"v1.2.3","commit":"abc123"}'),
            (302, b""),
            (404, b"not found"),
            (200, b"ok"),
            (200, b'{"status":"error","version":"v1.2.3","commit":"abc123"}'),
            (200, b'{"status":"ok"}'),
            (200, b'{"status":"ok","version":null,"commit":"abc123"}'),
            (200, b'{"status":"ok","version":" ","commit":"abc123"}'),
            (200, b'{"status":"ok","version":"v1.2.3","commit":null}'),
            (200, b'{"status":"ok","version":"v1.2.3","commit":""}'),
        ]:
            with self.subTest(code=code, body=body):
                server.replies[ingress.ARTIFACTS] = (code, body)
                expected = "unexpected artifact origin health response" if code == 200 else f"HTTP {code}"
                self.assertEqual(ingress.probe(ingress.ARTIFACTS, address, server.server_port), expected)

    def test_ipv4_mapped_addresses_fail_before_any_probe(self):
        for address in ("::ffff:127.0.0.1", "::ffff:c000:201"):
            with self.subTest(address=address), patch.object(ingress, "probe") as probe:
                error = io.StringIO()
                with contextlib.redirect_stderr(error), self.assertRaises(SystemExit) as failure:
                    ingress.main(["127.0.0.1", address])
                self.assertEqual(failure.exception.code, 2)
                self.assertIn("IPv4-mapped", error.getvalue())
                probe.assert_not_called()

    def test_hostname_and_transport_failure(self):
        address, server = next(iter(self.servers.items()))
        self.assertIsNotNone(ingress.probe(("wrong.example", "/healthz"), address, server.server_port))
        self.assertEqual(server.requests, [])
        with socket.socket() as reserved:
            reserved.bind(("127.0.0.1", 0))
            self.assertIsNotNone(ingress.probe(ingress.WEB, address, reserved.getsockname()[1]))


if __name__ == "__main__":
    unittest.main()
