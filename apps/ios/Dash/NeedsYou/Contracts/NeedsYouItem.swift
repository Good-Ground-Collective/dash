import Foundation

/// One entry of Mission Control's Needs you list, told apart by `kind`.
///
/// Kinds this build does not know decode to `.unknown`, as the retired
/// `orphaned_objective` and `jira_due_issue` do, so a newer Mission Control
/// never breaks the whole list. An item of a known kind whose body is
/// malformed throws.
nonisolated enum NeedsYouItem: Decodable, Sendable, Equatable {
    case needsInput(AgentNeedsYouItem)
    case stoppedResponding(AgentNeedsYouItem)
    case majorBreak(MajorBreakNeedsYouItem)
    case mention(MentionNeedsYouItem)
    case artifactToLookAt(ArtifactToLookAtNeedsYouItem)
    case unknown(kind: String)

    private enum CodingKeys: String, CodingKey {
        case kind
    }

    init(from decoder: Decoder) throws {
        let kind = try decoder.container(keyedBy: CodingKeys.self).decode(String.self, forKey: .kind)

        switch kind {
        case "needs_input":
            self = .needsInput(try AgentNeedsYouItem(from: decoder))
        case "stopped_responding":
            self = .stoppedResponding(try AgentNeedsYouItem(from: decoder))
        case "major_break":
            self = .majorBreak(try MajorBreakNeedsYouItem(from: decoder))
        case "mention":
            self = .mention(try MentionNeedsYouItem(from: decoder))
        case "artifact_to_look_at":
            self = .artifactToLookAt(try ArtifactToLookAtNeedsYouItem(from: decoder))
        default:
            self = .unknown(kind: kind)
        }
    }

    /// Whether this build knows how to show the item.
    var isKnown: Bool {
        if case .unknown = self { return false }
        return true
    }
}
