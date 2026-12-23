import Testing

@testable import Dash

struct MissionWordingTests {
    @Test(
        arguments: [
            ("verdict-not-approved", "", "Approve the merge"),
            ("reviewer-usage-limit", " resets 4pm ", "Review bot usage limit, resets 4pm"),
            ("reviewer-usage-limit", "", "Review bot usage limit"),
            ("conflicting", "ignored", "Merge conflicts"),
            ("brand-new-code", "", "brand-new-code"),
        ]
    )
    func wordsWhyATicketWaitsOnYou(code: String, detail: String, words: String) throws {
        let item = MissionSnapshots.item(id: "1", action: "human", reason: code, detail: detail)

        let mission = try MissionSnapshots.mission(awaitingHuman: [item])

        #expect(MissionViewModel(mission).waiting.first?.reasons == [words])
    }
}
