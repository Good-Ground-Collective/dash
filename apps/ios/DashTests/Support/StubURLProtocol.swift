import Foundation
import Synchronization

nonisolated final class StubURLProtocol: URLProtocol {
    static let idHeader = "X-Stub-Server"

    private static let servers = Mutex<[String: StubServer]>([:])

    static func register(_ server: StubServer, id: String) {
        servers.withLock { $0[id] = server }
    }

    static func unregister(id: String) {
        servers.withLock { $0[id] = nil }
    }

    override class func canInit(with request: URLRequest) -> Bool { true }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let id = request.value(forHTTPHeaderField: Self.idHeader) ?? ""
        let server = Self.servers.withLock { $0[id] }
        guard let server, let url = request.url else {
            client?.urlProtocol(self, didFailWithError: URLError(.cannotConnectToHost))
            return
        }

        var headers = request.allHTTPHeaderFields ?? [:]
        headers[Self.idHeader] = nil
        let recorded = RecordedRequest(
            method: request.httpMethod ?? "GET",
            url: url,
            headers: headers,
            body: Self.readBody(of: request)
        )

        let answer = server.answer(recorded)
        guard let gate = answer.gate else {
            deliver(answer, from: url)
            return
        }
        let load = HeldLoad(loader: self, url: url, response: answer)
        gate.hold { load.resume() }
    }

    func deliver(_ answer: StubResponse, from url: URL) {
        let response = HTTPURLResponse(
            url: url,
            statusCode: answer.status,
            httpVersion: "HTTP/1.1",
            headerFields: answer.headers
        )!
        if let location = answer.headers["Location"], let target = URL(string: location, relativeTo: url) {
            var redirected = request
            redirected.url = target.absoluteURL
            client?.urlProtocol(self, wasRedirectedTo: redirected, redirectResponse: response)
        }
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: answer.body)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}

    private static func readBody(of request: URLRequest) -> Data {
        if let body = request.httpBody {
            return body
        }
        guard let stream = request.httpBodyStream else {
            return Data()
        }
        stream.open()
        defer { stream.close() }

        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let count = stream.read(&buffer, maxLength: buffer.count)
            if count <= 0 { break }
            data.append(buffer, count: count)
        }
        return data
    }
}
