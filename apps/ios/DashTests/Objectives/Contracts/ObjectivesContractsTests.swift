import Foundation
import Testing

@testable import Dash

struct ObjectivesContractsTests {
    @Test func readsTheListWithAStandaloneEpicAndAFailedConnection() throws {
        let body = try ObjectiveFixtures.decode(Objectives.self, from: "objectives-list")

        let connection = try #require(body.connections.first)
        #expect(connection.accountLogin == "acme")
        #expect(connection.lastError != nil)
        #expect(connection.lastSyncedAt == Date(timeIntervalSince1970: 1_795_694_400))

        let launch = try #require(body.initiatives.first { $0.summary.id == "PVT_launch" })
        #expect(launch.epics.map(\.summary.id) == ["E2", "E3", "E1"])
        #expect(launch.standalone == false)

        let standalone = try #require(body.initiatives.first { $0.standalone })
        #expect(standalone.summary.title == "Retire the old importer")
        #expect(standalone.tasks.items.map(\.stage) == ["todo"])
    }

    @Test func readsEveryProgressSourceAndADashPriority() throws {
        let body = try ObjectiveFixtures.decode(Objectives.self, from: "objectives-list")

        let docs = try #require(body.initiatives.first { $0.summary.id == "PVT_docs" })
        #expect(docs.summary.progress == .manual(percent: 40))
        #expect(docs.summary.priority == Priority(value: "P3", source: "dash"))
        #expect(docs.summary.dueDate == DueDate(value: "2027-02-01", source: "dash"))

        let billing = try #require(body.initiatives.first { $0.summary.id == "PVT_billing" })
        #expect(billing.summary.progress == .untracked)
    }

    @Test func readsAnInitiative() throws {
        let body = try ObjectiveFixtures.decode(ObjectiveResponse.self, from: "objective-initiative")

        guard case .initiative(let initiative) = body.objective else {
            Issue.record("expected an initiative")
            return
        }
        #expect(initiative.summary.title == "Launch")
        #expect(initiative.epics.count == 3)
        #expect(body.connection?.id == initiative.summary.connectionId)
    }

    @Test func readsAnEpic() throws {
        let body = try ObjectiveFixtures.decode(ObjectiveResponse.self, from: "objective-epic")

        guard case .epic(let epic) = body.objective else {
            Issue.record("expected an epic")
            return
        }
        #expect(epic.summary.progress == .tracker(done: 1, review: 0, doing: 0, total: 3))
        #expect(epic.summary.latestUpdate?.ticket.id == "T2")
        #expect(epic.summary.nextTicket?.priority == "P1")
        #expect(epic.tasks.items.map(\.id) == ["T2", "T3", "T1"])
        #expect(epic.dueAfterInitiative)
    }

    @Test func readsAProgressSourceItDoesNotKnowAsUnknown() throws {
        let body = Data(#"{"source":"forecast","percent":70}"#.utf8)

        let progress = try JSONDecoder.missionControl.decode(Dash.Progress.self, from: body)

        #expect(progress == .unknown)
    }
}
