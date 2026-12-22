import Foundation

/// The body of `GET /api/needs-you`: the open items, newest first.
///
/// Items of a kind this build does not know are dropped while every other
/// item is kept. An item of a known kind with a malformed body fails the
/// whole read.
nonisolated struct NeedsYouListing: Decodable, Sendable, Equatable {
    let items: [NeedsYouItem]

    private enum CodingKeys: String, CodingKey {
        case items
    }

    init(items: [NeedsYouItem]) {
        self.items = items
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let entries = try container.decode([NeedsYouItem].self, forKey: .items)
        self.items = entries.filter(\.isKnown)
    }

    /// Decodes a listing body the way Mission Control writes its dates.
    static func decode(from data: Data) throws -> NeedsYouListing {
        try JSONDecoder.needsYou.decode(NeedsYouListing.self, from: data)
    }
}
