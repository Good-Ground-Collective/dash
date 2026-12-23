import Testing

@testable import Dash

struct ArtifactLoadOutcomeTests {
    @Test(arguments: [
        (200, nil),
        (304, nil),
        (400, ArtifactLoadOutcome.failed),
        (404, .notFound),
        (500, .failed),
    ])
    func readsTheHttpStatus(status: Int, outcome: ArtifactLoadOutcome?) {
        #expect(ArtifactLoadOutcome(httpStatus: status) == outcome)
    }
}
