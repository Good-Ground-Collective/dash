import Foundation
import Testing

@testable import Dash

struct ArtifactFrameURLTests {
    private let origin: ArtifactOrigin
    private let versionId: UUID
    private let nonce: UUID

    init() throws {
        origin = try #require(
            ArtifactOrigin(infoDictionary: [ArtifactOrigin.infoKey: "https://artifacts.doublel.studio"])
        )
        versionId = try #require(UUID(uuidString: "2F0F6D1E-0000-4C1A-9A51-2F1F6A3C0099"))
        nonce = try #require(UUID(uuidString: "9B2C1D3E-1111-4A2B-8C3D-4E5F6A7B8C9D"))
    }

    @Test func buildsThePathAndThenTheQueryInOrder() {
        let frameURL = ArtifactFrameURL(origin: origin, versionId: versionId, variantKey: "compact", mode: .light)

        #expect(
            frameURL.url(nonce: nonce).absoluteString
                == "https://artifacts.doublel.studio/v/2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099/compact"
                + "?theme=disciplined&mode=light&width=420&nonce=9b2c1d3e-1111-4a2b-8c3d-4e5f6a7b8c9d"
        )
    }

    @Test(arguments: [
        ("https://localhost:8443", "https://localhost:8443/v/"),
        ("https://artifacts.doublel.studio:443", "https://artifacts.doublel.studio/v/"),
    ])
    func keepsOnlyAPortThatIsNotTheDefault(configured: String, prefix: String) throws {
        let origin = try #require(ArtifactOrigin(infoDictionary: [ArtifactOrigin.infoKey: configured]))
        let frameURL = ArtifactFrameURL(origin: origin, versionId: versionId, variantKey: "a", mode: .light)

        #expect(frameURL.url(nonce: nonce).absoluteString.hasPrefix(prefix))
    }

    @Test(arguments: [
        ("two words", "two%20words"),
        ("a/b", "a%2Fb"),
        ("a?b#c", "a%3Fb%23c"),
        ("50%", "50%25"),
        ("é", "%C3%A9"),
        ("-_.!~*'()", "-_.!~*'()"),
    ])
    func percentEncodesTheVariantKey(variantKey: String, segment: String) {
        let frameURL = ArtifactFrameURL(origin: origin, versionId: versionId, variantKey: variantKey, mode: .light)

        #expect(frameURL.url(nonce: nonce).path(percentEncoded: true).hasSuffix("0099/\(segment)"))
    }

    @Test(arguments: [
        (ArtifactTheme.disciplined, ArtifactMode.light, "theme=disciplined&mode=light&"),
        (.characters, .dark, "theme=characters&mode=dark&"),
    ])
    func namesTheThemeAndMode(theme: ArtifactTheme, mode: ArtifactMode, query: String) {
        let frameURL = ArtifactFrameURL(
            origin: origin,
            versionId: versionId,
            variantKey: "a",
            theme: theme,
            mode: mode
        )

        #expect(frameURL.url(nonce: nonce).query()?.hasPrefix(query) == true)
    }
}
