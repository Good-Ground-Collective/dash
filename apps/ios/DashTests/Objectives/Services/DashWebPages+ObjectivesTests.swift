import Testing

@testable import Dash

struct DashWebPagesObjectivesTests {
    @Test func linksTheObjectivesList() {
        #expect(DashWebPages.objectives.absoluteString == "https://dash.doublel.studio/objectives")
    }

    @Test(arguments: [
        ("PVT_launch", "PVT_launch"),
        ("acme/app#12 ?", "acme%2Fapp%2312%20%3F"),
    ])
    func percentEncodesAnObjectiveId(id: String, segment: String) {
        #expect(
            DashWebPages.objective(id: id).absoluteString == "https://dash.doublel.studio/objectives/\(segment)"
        )
    }
}
