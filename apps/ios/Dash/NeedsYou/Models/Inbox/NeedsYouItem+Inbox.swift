import Foundation

/// What the inbox needs from an item, whatever its kind.
nonisolated extension NeedsYouItem {
    var itemId: UUID? {
        switch self {
        case .needsInput(let agent), .stoppedResponding(let agent): agent.id
        case .majorBreak(let failure): failure.id
        case .mention(let mention): mention.id
        case .artifactToLookAt(let card): card.id
        case .unknown: nil
        }
    }

    var openedAt: Date? {
        switch self {
        case .needsInput(let agent), .stoppedResponding(let agent): agent.openedAt
        case .majorBreak(let failure): failure.openedAt
        case .mention(let mention): mention.openedAt
        case .artifactToLookAt(let card): card.openedAt
        case .unknown: nil
        }
    }

    /// Whether the item is part of the header count. A lost agent and an artifact card are listed and not
    /// counted, as on the web.
    var isCounted: Bool {
        switch self {
        case .needsInput, .majorBreak, .mention: true
        case .stoppedResponding, .artifactToLookAt, .unknown: false
        }
    }

    var isDismissible: Bool {
        switch self {
        case .stoppedResponding, .artifactToLookAt: true
        case .needsInput, .majorBreak, .mention, .unknown: false
        }
    }

    /// The questions that can be answered here.
    var openAsks: [NeedsYouAsk] {
        if case .needsInput(let agent) = self { return agent.asks }
        return []
    }

    var kindLabel: String {
        switch self {
        case .needsInput(let agent) where agent.question == nil: String(localized: "Needs input")
        case .needsInput: String(localized: "Question")
        case .stoppedResponding: String(localized: "Stopped responding")
        case .majorBreak: String(localized: "Major break")
        case .mention: String(localized: "Mention")
        case .artifactToLookAt: String(localized: "To look at")
        case .unknown(let kind): kind
        }
    }

    var title: String {
        switch self {
        case .needsInput(let agent):
            agent.question?.text.split(whereSeparator: \.isNewline).first.map(String.init)
                ?? String(localized: "An agent is waiting for you")
        case .stoppedResponding: String(localized: "An agent stopped responding")
        case .majorBreak(let failure): String(localized: "\(failure.workflow.name) is failing")
        case .mention(let mention): mention.mention.subject
        case .artifactToLookAt(let card): card.title
        case .unknown(let kind): kind
        }
    }

    /// The agent or reporter the item comes from.
    var source: String {
        switch self {
        case .needsInput(let agent), .stoppedResponding(let agent):
            agent.agentId ?? String(localized: "Main session")
        case .majorBreak(let failure): failure.workflow.repository
        case .mention(let mention): mention.mention.author
        case .artifactToLookAt(let card): card.agentName
        case .unknown(let kind): kind
        }
    }
}

/// Lets an item be a navigation value.
nonisolated extension NeedsYouItem: Hashable {
    func hash(into hasher: inout Hasher) {
        hasher.combine(itemId)
    }
}
