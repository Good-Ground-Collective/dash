import Foundation

/// The keys Mission Control puts beside `aps` in a push. Which of them are present depends on what the
/// notification is about.
nonisolated struct PushPayload: Decodable, Equatable, Sendable {
    let itemId: UUID?
    let questionId: UUID?
    let kind: String?
    let url: URL?
}

nonisolated extension PushPayload {
    /// A payload that names nothing.
    static let empty = PushPayload(itemId: nil, questionId: nil, kind: nil, url: nil)

    init(userInfo: [AnyHashable: Any]) throws {
        guard JSONSerialization.isValidJSONObject(userInfo) else {
            throw UnreadablePushPayload()
        }
        let data = try JSONSerialization.data(withJSONObject: userInfo)
        self = try JSONDecoder().decode(PushPayload.self, from: data)
    }
}
