import Foundation

/// The words the mission uses for what flight-rules reports.
nonisolated enum MissionWording {
    private static let reasons: [String: String] = [
        "policy-never": String(localized: "Never merged by policy"),
        "not-open": String(localized: "Pull request not open"),
        "draft": String(localized: "Still a draft"),
        "hold-label": String(localized: "Held by a label"),
        "no-reviewer-verdict": String(localized: "No reviewer verdict yet"),
        "verdict-not-approved": String(localized: "Review not approved"),
        "verdict-stale": String(localized: "Review is out of date"),
        "checks-pending": String(localized: "Checks still running"),
        "checks-failed": String(localized: "Checks failing"),
        "checks-truncated": String(localized: "Checks list cut short"),
        "unresolved-threads": String(localized: "Open review threads"),
        "conflicting": String(localized: "Merge conflicts"),
        "merge-state-unknown": String(localized: "Merge state unknown"),
        "merge-state-blocked": String(localized: "GitHub blocks the merge"),
        "behind": String(localized: "Behind the base branch"),
        "policy-ready": String(localized: "Approved and green"),
        "ready-to-start": String(localized: "Ready to start"),
        "ticket-done": String(localized: "Ticket is done"),
        "no-open-pr": String(localized: "No open pull request"),
        "in-review-without-pr": String(localized: "In review without a pull request"),
        "external-blocker": String(localized: "Blocked outside this epic"),
        "epic-not-in-flight": String(localized: "Epic not in flight"),
        "waiting-on-blocker": String(localized: "Waiting on another ticket"),
        "merged-pending-close": String(localized: "Merged, ticket still open"),
        "outdated-threads": String(localized: "Outdated review threads"),
        "reviewer-usage-limit": String(localized: "Review bot usage limit"),
        "other-repository": String(localized: "Lives in another repository"),
        "closed-with-stale-status": String(localized: "Closed, status label out of date"),
        "epic-complete": String(localized: "Every ticket done, epic still open"),
        "wip-limit": String(localized: "Held back by the ticket limit"),
        "repository-unset": String(localized: "No repository set for the ticket"),
        "repository-no-clone": String(localized: "No local clone of the repository"),
        "repository-ambiguous-clone": String(localized: "More than one local clone of the repository"),
    ]

    /// A reason code in short words; a code flight-rules has not documented shows as itself.
    static func reason(_ code: String) -> String {
        reasons[code] ?? code
    }

    /// A reason a ticket waits on the reader, in the words that say what to do. A usage limit adds its detail,
    /// which flight-rules writes as `resets <time>`.
    static func waitingReason(_ reason: MissionReason) -> String {
        let word =
            reason.code == "verdict-not-approved"
            ? String(localized: "Approve the merge") : Self.reason(reason.code)
        let detail = reason.detail.trimmingCharacters(in: .whitespacesAndNewlines)

        guard reason.code == "reviewer-usage-limit", !detail.isEmpty else { return word }
        return String(localized: "\(word), \(detail)")
    }

    /// `Merged`, `Closed` or `Draft` for a pull request that is not plainly open.
    static func pullState(of pullRequest: MissionPullRequest) -> String? {
        switch pullRequest.state.lowercased() {
        case "merged": String(localized: "Merged")
        case "closed": String(localized: "Closed")
        default: pullRequest.isDraft ? String(localized: "Draft") : nil
        }
    }

    /// A harness Dash has no name for shows as it reports itself.
    static func harness(_ harness: String) -> String {
        switch harness {
        case "claude-code": "Claude Code"
        case "codex": "Codex"
        default: harness
        }
    }
}
