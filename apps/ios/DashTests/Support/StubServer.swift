import Foundation
import Synchronization

/// A canned server for one test. Sessions made by `makeSession()` reach only this server's handler.
nonisolated final class StubServer: Sendable {
    private let id = UUID().uuidString
    private let recorded = Mutex<[RecordedRequest]>([])
    private let handler: @Sendable (RecordedRequest) -> StubResponse

    init(handler: @escaping @Sendable (RecordedRequest) -> StubResponse) {
        self.handler = handler
        StubURLProtocol.register(self, id: id)
    }

    deinit {
        StubURLProtocol.unregister(id: id)
    }

    var requests: [RecordedRequest] {
        recorded.withLock { $0 }
    }

    func makeSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        configuration.httpAdditionalHeaders = [StubURLProtocol.idHeader: id]
        return URLSession(configuration: configuration)
    }

    func answer(_ request: RecordedRequest) -> StubResponse {
        recorded.withLock { $0.append(request) }
        return handler(request)
    }
}
