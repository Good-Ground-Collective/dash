import Foundation

/// One of the one to four questions an ask poses.
nonisolated struct NeedsYouQuestion: Decodable, Sendable, Equatable {
    let question: String
    let header: String
    let multiSelect: Bool
    let options: [NeedsYouOption]
    let keepDecision: Bool?
    let recommended: String?

    private enum CodingKeys: String, CodingKey {
        case question
        case header
        case multiSelect
        case options
        case keepDecision
        case recommended
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        question = try container.decode(String.self, forKey: .question)
        header = try container.decode(String.self, forKey: .header)
        multiSelect = try container.decodeIfPresent(Bool.self, forKey: .multiSelect) ?? false
        options = try container.decode([NeedsYouOption].self, forKey: .options)
        keepDecision = try container.decodeIfPresent(Bool.self, forKey: .keepDecision)
        recommended = try container.decodeIfPresent(String.self, forKey: .recommended)
    }
}

/// An answer a question offers. Free text is always available beside these.
nonisolated struct NeedsYouOption: Decodable, Sendable, Equatable {
    let label: String
    let description: String?
    let preview: String?
    let variant: NeedsYouOptionVariant?
}

/// The artifact variant that choosing an option picks.
nonisolated struct NeedsYouOptionVariant: Decodable, Sendable, Equatable {
    let artifactId: UUID
    let key: String
}
