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

    @Test func allowsAThumbnailFromTheOrigin() {
        let url = origin.thumbnailURL(in: ["image": "https://artifacts.doublel.studio/t/abc.png"])

        #expect(url?.absoluteString == "https://artifacts.doublel.studio/t/abc.png")
    }

    @Test(arguments: [
        "https://example.com/t/abc.png",
        "https://artifacts.doublel.studio.example.com/t/abc.png",
        "https://artifacts.doublel.studio@example.com/t/abc.png",
        "http://artifacts.doublel.studio/t/abc.png",
        "file:///t/abc.png",
    ])
    func refusesAnImageFromElsewhere(image: String) {
        #expect(origin.thumbnailURL(in: ["image": image]) == nil)
    }

    @Test func findsNothingInAPushWithoutAnImage() {
        #expect(origin.thumbnailURL(in: ["url": "https://artifacts.doublel.studio/t/abc.png"]) == nil)
    }

    @Test func isNamedByTheAppsInfoPlist() {
        #expect(ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary) == origin)
    }
}
