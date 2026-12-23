import Foundation

nonisolated struct StubResponse {
    var status: Int = 200
    var headers: [String: String] = [:]
    var body: Data = Data("{}".utf8)
    /// Keeps the response back until the test opens it.
    var gate: StubGate?

    static func json(_ text: String, status: Int = 200, headers: [String: String] = [:]) -> StubResponse {
        StubResponse(status: status, headers: headers, body: Data(text.utf8))
    }

    static func redirect(to location: String) -> StubResponse {
        StubResponse(status: 302, headers: ["Location": location])
    }
}
