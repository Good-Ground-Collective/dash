import Foundation
import Testing

@testable import Dash

struct ArtifactOriginThumbnailTests {
    private let origin: ArtifactOrigin

    init() throws {
        origin = try #require(
            ArtifactOrigin(infoDictionary: [ArtifactOrigin.infoKey: "https://artifacts.doublel.studio"])
        )
    }

    @Test(arguments: [
        "https://artifacts.doublel.studio/t/abc.png",
        "https://artifacts.doublel.studio:443/t/abc.png",
    ])
    func allowsAThumbnailFromTheOrigin(image: String) {
        #expect(origin.thumbnailURL(in: ["image": image])?.absoluteString == image)
    }

    @Test(arguments: [
        "https://example.com/t/abc.png",
        "https://artifacts.doublel.studio.example.com/t/abc.png",
        "https://artifacts.doublel.studio@example.com/t/abc.png",
        "https://artifacts.doublel.studio:8443/t/abc.png",
        "http://artifacts.doublel.studio/t/abc.png",
        "file:///t/abc.png",
    ])
    func refusesAnImageFromElsewhere(image: String) {
        #expect(origin.thumbnailURL(in: ["image": image]) == nil)
    }

    @Test func findsNothingInAPushWithoutAnImage() {
        #expect(origin.thumbnailURL(in: ["url": "https://artifacts.doublel.studio/t/abc.png"]) == nil)
    }
}
