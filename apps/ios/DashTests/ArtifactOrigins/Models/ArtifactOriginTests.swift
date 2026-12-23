import Foundation
import Testing

@testable import Dash

struct ArtifactOriginTests {
    private let origin: ArtifactOrigin

    init() throws {
        origin = try #require(
            ArtifactOrigin(infoDictionary: [ArtifactOrigin.infoKey: "https://artifacts.doublel.studio"])
        )
    }

    @Test(arguments: [
        "https://artifacts.doublel.studio",
        "https://localhost:8443",
    ])
    func readsABareHttpsOrigin(origin: String) {
        #expect(ArtifactOrigin(infoDictionary: [ArtifactOrigin.infoKey: origin]) != nil)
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
        #expect(ArtifactOrigin(infoDictionary: [ArtifactOrigin.infoKey: origin]) == nil)
    }

    @Test func isNamedByTheAppsInfoPlist() {
        #expect(ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary) == origin)
    }

    @Test func isNamedByTheNotificationExtensionsInfoPlist() throws {
        let plugIns = try #require(Bundle.main.builtInPlugInsURL)
        let notificationService = try #require(Bundle(url: plugIns.appending(component: "NotificationService.appex")))

        #expect(ArtifactOrigin(infoDictionary: notificationService.infoDictionary) == origin)
    }
}
