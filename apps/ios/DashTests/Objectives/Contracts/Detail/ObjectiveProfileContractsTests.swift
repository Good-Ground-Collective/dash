import Testing

@testable import Dash

struct ObjectiveProfileContractsTests {
    @Test func readsADescriptionWithNoEngineer() throws {
        let profile = try ObjectiveFixtures.decode(ObjectiveProfile.self, from: "objective-detail-initiative")

        #expect(profile.description == "## Launch\n\nShip the new billing flow.")
        #expect(profile.engineer == nil)
    }

    @Test func readsAnInheritedEngineer() throws {
        let profile = try ObjectiveFixtures.decode(ObjectiveProfile.self, from: "objective-detail-epic")

        #expect(profile.description == nil)
        #expect(profile.engineer?.name == "Grace Hopper")
        #expect(profile.engineer?.inherited == true)
    }
}
