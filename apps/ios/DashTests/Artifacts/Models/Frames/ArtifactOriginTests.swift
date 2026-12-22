import Foundation
import Testing

@testable import Dash

struct ArtifactOriginTests {
    @Test(arguments: [
        "https://artifacts.doublel.studio",
        "https://localhost:8443",
    ])
    func readsABareHttpsOrigin(origin: String) {
        #expect(ArtifactOrigin(infoDictionary: ["DashArtifactOrigin": origin]) != nil)
    }

    @Test(arguments: [
        "",
        "artifacts.doublel.studio",
        "http://artifacts.doublel.studio",
        "https://",
        "https://artifacts.doublel.studio/",
        "https://artifacts.doublel.studio/v",
        "https://someone@artifacts.doublel.studio",
        "https://artifacts.doublel.studio?a=b",
        "https://artifacts.doublel.studio#top",
    ])
    func refusesAnythingElse(origin: String) {
        #expect(ArtifactOrigin(infoDictionary: ["DashArtifactOrigin": origin]) == nil)
    }

    @Test func theBuildNamesTheProductionOrigin() {
        #expect(
            ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary)
                == ArtifactOrigin("https://artifacts.doublel.studio")
        )
    }
}
