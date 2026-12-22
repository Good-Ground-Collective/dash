import Testing

@testable import Dash

struct NeedsYouItemInboxTests {
    @Test(arguments: [
        ("needs-input-plain-question", false),
        ("stopped-responding", true),
        ("major-break", false),
        ("mention", false),
        ("artifact-to-look-at", true),
    ])
    func offersDismissOnlyForLostAgentsAndArtifactCards(name: String, isDismissible: Bool) throws {
        #expect(try NeedsYouFixtures.item(named: name).isDismissible == isDismissible)
    }
}
