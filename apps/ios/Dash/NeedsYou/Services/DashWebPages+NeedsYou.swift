import Foundation

/// Where "Open in Dash" goes from a Needs you item: the same page the web's Needs you links to.
nonisolated extension DashWebPages {
    static func url(for item: NeedsYouItem) -> URL {
        switch item {
        case .needsInput(let agent), .stoppedResponding(let agent):
            return session(of: agent)
        case .majorBreak(let failure):
            return website(failure.workflow.runUrl)
        case .mention(let mention):
            return website(mention.mention.url)
        case .artifactToLookAt(let card):
            return artifact(card.artifactId)
        case .unknown:
            return home
        }
    }

    /// The page for an item's own screen: the question itself when the item asks exactly one.
    static func screen(for item: NeedsYouItem) -> URL {
        if case .needsInput(let agent) = item, agent.asks.count == 1, let ask = agent.asks.first {
            return question(ask.questionId)
        }
        return url(for: item)
    }

    private static func session(of agent: AgentNeedsYouItem) -> URL {
        let reportedBy = queryValue(agent.reportedBy.uuidString.lowercased())
        return page("/agents?reportedBy=\(reportedBy)&session=\(queryValue(agent.sessionId))")
    }

    private static func queryValue(_ value: String) -> String {
        let unescaped = CharacterSet(charactersIn: "-._*")
            .union(CharacterSet(charactersIn: "a"..."z"))
            .union(CharacterSet(charactersIn: "A"..."Z"))
            .union(CharacterSet(charactersIn: "0"..."9"))
        guard let escaped = value.addingPercentEncoding(withAllowedCharacters: unescaped) else {
            preconditionFailure("A query value cannot be percent-encoded: \(value)")
        }
        return escaped
    }

    /// Safari's in-app view takes web pages only, so any other link goes to Dash instead.
    private static func website(_ url: URL) -> URL {
        url.scheme == "https" || url.scheme == "http" ? url : home
    }
}
