import Foundation

/// A pull request and where it stands under the merge policy.
nonisolated struct MissionPullRow: Identifiable, Sendable, Equatable {
    let id: String
    let number: Int
    let reference: String
    /// Nil unless the bench reported an `https` address.
    let url: URL?
    let ticketReference: String
    let ticketTitle: String
    let verdict: String
    let verdictTone: PillTone
    let reasons: [String]
    /// `Merged`, `Closed` or `Draft`; nil for a plainly open pull request.
    let pullState: String?
}
