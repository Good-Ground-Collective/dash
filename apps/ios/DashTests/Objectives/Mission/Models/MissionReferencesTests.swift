import Testing

@testable import Dash

struct MissionReferencesTests {
    @Test(
        arguments: [
            ("412", "#412"),
            ("Example/Widgets#412", "#412"),
            ("example/gadgets#7", "gadgets#7"),
            ("DASH-412", "DASH-412"),
        ]
    )
    func namesATicketFromTheMissionsRepository(id: String, reference: String) {
        #expect(MissionReferences(repository: "example/widgets").ticket(id) == reference)
    }

    @Test func namesTheRepositoryWhenTheMissionHasNone() {
        #expect(MissionReferences(repository: nil).ticket("example/widgets#412") == "widgets#412")
    }
}
