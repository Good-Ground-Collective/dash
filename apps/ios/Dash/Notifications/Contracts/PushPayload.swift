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
    /// What an unreadable notification is treated as, so a tap still opens Home.
    static let empty = PushPayload(itemId: nil, questionId: nil, kind: nil, url: nil)

    private enum CodingKeys: String, CodingKey {
        case itemId, questionId, kind, url
    }

    /// `kind` and `url` only describe the notification, so one that cannot be read is left out rather
    /// than losing the item and question an answer needs.
    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        itemId = try container.decodeIfPresent(UUID.self, forKey: .itemId)
        questionId = try container.decodeIfPresent(UUID.self, forKey: .questionId)
        kind = try? container.decodeIfPresent(String.self, forKey: .kind)
        url = try? container.decodeIfPresent(URL.self, forKey: .url)
    }

    init(userInfo: [AnyHashable: Any]) throws {
        guard JSONSerialization.isValidJSONObject(userInfo) else {
            throw UnreadablePushPayload()
        }
        let data = try JSONSerialization.data(withJSONObject: userInfo)
        self = try JSONDecoder().decode(PushPayload.self, from: data)
    }
}
