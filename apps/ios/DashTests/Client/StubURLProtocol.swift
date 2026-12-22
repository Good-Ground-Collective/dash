import Foundation

nonisolated struct RecordedRequest {
    let method: String
    let url: URL
    let headers: [String: String]
    let body: Data

    func header(_ name: String) -> String? {
        headers.first { $0.key.caseInsensitiveCompare(name) == .orderedSame }?.value
    }

    var path: String { url.path }

    var json: [String: Any]? {
        try? JSONSerialization.jsonObject(with: body) as? [String: Any]
    }
}

nonisolated struct StubResponse {
    var status: Int = 200
    var headers: [String: String] = [:]
    var body: Data = Data("{}".utf8)

    static func json(_ text: String, status: Int = 200, headers: [String: String] = [:]) -> StubResponse {
        StubResponse(status: status, headers: headers, body: Data(text.utf8))
    }
}

/** A canned server for one test. Sessions made by `makeSession()` reach only this server's handler. */
nonisolated final class StubServer: @unchecked Sendable {
    private let lock = NSLock()
    private let id = UUID().uuidString
    private var recorded: [RecordedRequest] = []
    private let handler: @Sendable (RecordedRequest) -> StubResponse

    init(handler: @escaping @Sendable (RecordedRequest) -> StubResponse) {
        self.handler = handler
        StubURLProtocol.register(self, id: id)
    }

    deinit {
        StubURLProtocol.unregister(id: id)
    }

    var requests: [RecordedRequest] {
        lock.withLock { recorded }
    }

    func makeSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        configuration.httpAdditionalHeaders = [StubURLProtocol.idHeader: id]
        return URLSession(configuration: configuration)
    }

    fileprivate func answer(_ request: RecordedRequest) -> StubResponse {
        lock.withLock { recorded.append(request) }
        return handler(request)
    }
}

nonisolated final class StubURLProtocol: URLProtocol {
    static let idHeader = "X-Stub-Server"

    private static let lock = NSLock()
    nonisolated(unsafe) private static var servers: [String: StubServer] = [:]

    static func register(_ server: StubServer, id: String) {
        lock.withLock { servers[id] = server }
    }

    static func unregister(id: String) {
        lock.withLock { servers[id] = nil }
    }

    override class func canInit(with request: URLRequest) -> Bool { true }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let id = request.value(forHTTPHeaderField: Self.idHeader) ?? ""
        let server = Self.lock.withLock { Self.servers[id] }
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
        let response = HTTPURLResponse(
            url: url,
            statusCode: answer.status,
            httpVersion: "HTTP/1.1",
            headerFields: answer.headers
        )!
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
