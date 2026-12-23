import Foundation
import Testing

@testable import Dash

struct DashWebPagesTests {
    private let id: UUID

    init() throws {
        id = try #require(UUID(uuidString: "2F0F6D1E-0000-4C1A-9A51-2F1F6A3C0099"))
    }

    @Test func linksHomeToTheNeedsYouPanel() {
        #expect(DashWebPages.home.absoluteString == "https://dash.doublel.studio/?needsYou=open")
    }

    @Test func linksAQuestionByItsId() {
        #expect(
            DashWebPages.question(id).absoluteString
                == "https://dash.doublel.studio/questions/2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099"
        )
    }

    @Test func linksAnArtifactByItsId() {
        #expect(
            DashWebPages.artifact(id).absoluteString
                == "https://dash.doublel.studio/artifacts/2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099"
        )
    }
}
