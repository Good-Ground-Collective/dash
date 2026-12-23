import Foundation

/// What initiatives and epics have in common.
nonisolated struct ObjectiveSummary: Decodable, Sendable, Equatable {
    let id: String
    let connectionId: UUID
    let provider: String
    let title: String
    let url: URL
    let status: String
    let priority: Priority?
    let dueDate: DueDate?
    let progress: Progress
    let lastActivityAt: Date
    let latestUpdate: LatestUpdate?
    let nextTicket: NextTicket?
    let hints: [String]
}
