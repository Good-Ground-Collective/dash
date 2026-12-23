import Foundation
import Testing

@testable import Dash

struct ObjectiveProgressSummaryTests {
    @Test func countsAnInitiativesTicketsRatherThanItsClosedEpics() throws {
        let body = try ObjectiveFixtures.decode(ObjectiveResponse.self, from: "objective-initiative")
        let initiative = try #require(initiative(in: body.objective))

        let summary = try #require(
            ObjectiveProgressSummary(progress: initiative.summary.progress, epics: initiative.epics)
        )

        #expect(summary.label == "2 of 4 done")
        #expect(summary.segments.map(\.stage) == [.done, .open])
        #expect(summary.countedSegments.map(\.count) == [2, 2])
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
        #expect(summary.label == "40%")
        #expect(summary.countedSegments.isEmpty)
    }

    @Test(arguments: [Dash.Progress.untracked, .unknown, .tracker(done: 0, review: 0, doing: 0, total: 0)])
    func showsNothingWhenNothingIsCounted(progress: Dash.Progress) {
        #expect(ObjectiveProgressSummary(progress: progress, epics: []) == nil)
    }

    private func initiative(in objective: Objective) -> InitiativeObjective? {
        if case .initiative(let initiative) = objective { initiative } else { nil }
    }
}
