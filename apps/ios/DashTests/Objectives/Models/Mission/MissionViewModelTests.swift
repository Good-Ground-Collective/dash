import Foundation
import Testing

@testable import Dash

struct MissionViewModelTests {
    @Test func tellsARunningEpicWithItsBucketsWaitingRowsAndNextActions() throws {
        let mission = try viewModel(from: "mission-running-epic")

        #expect(mission.state == .running)
        #expect(mission.scope == .epic)
        #expect(mission.scopeReference == "#662")
        #expect(mission.harness == "Claude Code")
        #expect(mission.session == "3b7e9f20")
        #expect(mission.buckets.map(\.key) == MissionBucketKey.allCases)
        #expect(
            mission.buckets.map(\.key.label)
                == ["Startable", "In flight", "Mergeable", "Waiting on you", "Blocked", "Done"]
        )
        #expect(mission.buckets.map(\.count) == [2, 1, 1, 1, 1, 1])
        #expect(mission.waiting.map(\.reference) == ["#739"])
        #expect(mission.waiting.first?.reasons == ["Open review threads"])
        #expect(mission.next.map(\.action) == [.merge, .start])
        #expect(mission.next.flatMap(\.steps).map(\.text) == ["Merge #813", "Start #735"])
        #expect(mission.unlisted.isEmpty)
    }

    @Test func listsEveryPullRequestByNumberWithItsVerdictAndState() throws {
        let pulls = try viewModel(from: "mission-running-epic").pulls

        #expect(pulls.map(\.number) == [811, 812, 813, 814])
        #expect(pulls.map(\.verdict) == ["Done", "In flight", "Mergeable", "Waiting on you"])
        #expect(pulls.map(\.pullState) == ["Merged", "Draft", nil, nil])
        #expect(pulls.first?.url == URL(string: "https://github.com/example/widgets/pull/811"))
        #expect(pulls.first?.reasons == ["Ticket is done"])
    }

    @Test func tellsAnInitiativeMission() throws {
        let mission = try viewModel(from: "mission-initiative")

        #expect(mission.state == .running)
        #expect(mission.scope == .initiative)
        #expect(mission.scopeTitle == "Companion app")
        #expect(mission.next.flatMap(\.steps).map(\.text) == ["Start #735"])
    }

    @Test func showsAnUnknownActionAsWrittenAndNeverAsNextOrWaiting() throws {
        let mission = try viewModel(from: "mission-unknown-action")

        #expect(mission.unlisted.map(\.action) == ["abandon"])
        #expect(mission.unlisted.first?.pullReference == "#815")
        #expect(mission.next.isEmpty)
        #expect(mission.waiting.isEmpty)
        #expect(mission.harness == "next-harness")
        #expect(mission.pulls.first?.reasons == ["awaiting-release-window"])
        #expect(mission.pulls.first?.pullState == nil)
    }

    @Test func wordsAWaitStepAsOneSentence() throws {
        let item = MissionSnapshots.item(id: "741", action: "wait")

        let mission = try MissionSnapshots.mission(next: ["wait"], awaitingHuman: [item])

        #expect(MissionViewModel(mission).next.flatMap(\.steps).map(\.text) == ["Wait for #741"])
    }

    @Test func treatsNothingToDoAsKnownButNeverAsAStep() throws {
        let item = MissionSnapshots.item(id: "742", action: "none")

        let mission = try MissionSnapshots.mission(next: ["none"], awaitingHuman: [item])
        let viewModel = MissionViewModel(mission)

        #expect(viewModel.unlisted.isEmpty)
        #expect(viewModel.waiting.map(\.reference) == ["#742"])
        #expect(viewModel.next.isEmpty)
        #expect(viewModel.state == .waiting)
    }

    @Test func tellsACompleteMission() throws {
        let mission = try viewModel(from: "mission-complete")

        #expect(mission.state == .complete)
        #expect(mission.next.isEmpty)
        #expect(mission.waiting.isEmpty)
        #expect(mission.pulls.map(\.pullState) == ["Merged"])
    }

    @Test(
        arguments: [
            (["human"], [], MissionState.waiting),
            (["wait"], ["wait"], .waiting),
            (["human"], ["start"], .running),
            (["human"], ["merge"], .running),
            (["human"], ["remediate"], .running),
            (["human"], ["close"], .running),
            (["abandon"], [], .running),
            (["abandon", "human"], [], .waiting),
            ([], [], .running),
        ] as [([String], [String], MissionState)]
    )
    func waitsOnlyForHumanWorkThatNoAgentActionIsAheadOf(
        actions: [String],
        next: [String],
        state: MissionState
    ) throws {
        let items = actions.enumerated().map { MissionSnapshots.item(id: "\($0.offset)", action: $0.element) }

        let mission = try MissionSnapshots.mission(next: next, awaitingHuman: items)

        #expect(MissionViewModel(mission).state == state)
    }

    @Test(arguments: ["http://github.com/pull/1", "javascript:alert(1)", "file:///etc/hosts"])
    func linksAPullRequestOnlyOverHTTPS(url: String) throws {
        let item = MissionSnapshots.item(id: "1", action: "human", pullRequest: (number: 1, url: url))

        let mission = try MissionSnapshots.mission(awaitingHuman: [item])

        #expect(MissionViewModel(mission).pulls.map(\.url) == [nil])
    }

    private func viewModel(from name: String) throws -> MissionViewModel {
        let body = try ObjectiveFixtures.decode(ObjectiveMissionResponse.self, from: name)
        return MissionViewModel(try #require(body.mission))
    }
}
