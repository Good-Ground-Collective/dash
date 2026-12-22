import Foundation

/// The person's call on a permission ask. Only a denial can carry a note.
nonisolated enum NeedsYouDecision: Encodable, Sendable, Equatable {
    case allow
    case deny(note: String?)

    private nonisolated enum Behavior: String, Encodable {
        case allow
        case deny
    }

    private enum CodingKeys: String, CodingKey {
        case behavior
        case note
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)

        switch self {
        case .allow:
            try container.encode(Behavior.allow, forKey: .behavior)
        case .deny(let note):
            try container.encode(Behavior.deny, forKey: .behavior)
            try container.encodeIfPresent(note, forKey: .note)
        }
    }
}
