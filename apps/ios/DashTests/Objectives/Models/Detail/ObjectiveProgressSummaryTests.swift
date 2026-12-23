import Foundation
import Testing

@testable import Dash

struct ObjectiveProgressSummaryTests {
    @Test func countsAnInitiativesTicketsRatherThanItsClosedEpics() throws {
        let body = try ObjectiveFixtures.decode(ObjectiveResponse.self, from: "objective-initiative")
        guard case .initiative(let initiative) = body.objective else {
            Issue.record("expected an initiative")
            return
        }
        let epics = initiative.epics
        let tickets = epics.map(\.summary.progress).reduce(into: 0) { sum, progress in
            if case .tracker(_, _, _, let total) = progress {
                sum += total
            }
        }

        let summary = try #require(
            ObjectiveProgressSummary(progress: initiative.summary.progress, epics: epics)
        )

        #expect(summary.segments.map(\.count).reduce(0, +) == tickets)
    }

    @Test func splitsAnEpicsTicketsByStage() throws {
        let summary = try #require(
            ObjectiveProgressSummary(progress: .tracker(done: 2, review: 0, doing: 1, total: 8), epics: [])
        )

        #expect(summary.label == "2 of 8 done")
        #expect(summary.segments.map(\.stage) == [.done, .doing, .open])
        #expect(summary.segments.map(\.count) == [2, 1, 5])
    }

    @Test func keepsAPercentSetByHand() throws {
        let summary = try #require(ObjectiveProgressSummary(progress: .manual(percent: 40), epics: []))

        #expect(summary.segments.map(\.fraction) == [0.4])
        #expect(summary.segments.map(\.count) == [0])
    }

    @Test(arguments: [Dash.Progress.untracked, .unknown, .tracker(done: 0, review: 0, doing: 0, total: 0)])
    func showsNothingWhenNothingIsCounted(progress: Dash.Progress) {
        #expect(ObjectiveProgressSummary(progress: progress, epics: []) == nil)
    }
}
