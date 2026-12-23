/// How far along an objective is, told apart by `source`.
nonisolated enum Progress: Decodable, Sendable, Equatable {
    /// Counted from the tracker's tickets or epics.
    case tracker(done: Int, review: Int, doing: Int, total: Int)
    /// Set by hand in Dash.
    case manual(percent: Int)
    /// Nothing is linked and nothing was set.
    case untracked
    /// A source this build does not know.
    case unknown

    private enum CodingKeys: String, CodingKey {
        case source
        case done
        case review
        case doing
        case total
        case percent
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)

        switch try container.decode(String.self, forKey: .source) {
        case "tracker":
            self = .tracker(
                done: try container.decode(Int.self, forKey: .done),
                review: try container.decodeIfPresent(Int.self, forKey: .review) ?? 0,
                doing: try container.decodeIfPresent(Int.self, forKey: .doing) ?? 0,
                total: try container.decode(Int.self, forKey: .total)
            )
        case "manual":
            self = .manual(percent: try container.decode(Int.self, forKey: .percent))
        case "none":
            self = .untracked
        default:
            self = .unknown
        }
    }
}
