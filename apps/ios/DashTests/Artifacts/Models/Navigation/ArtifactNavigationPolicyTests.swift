import Foundation
import Testing

@testable import Dash

struct ArtifactNavigationPolicyTests {
    private nonisolated static let frame = "https://artifacts.doublel.studio/v/1/a"

    private let policy: ArtifactNavigationPolicy

    init() throws {
        policy = ArtifactNavigationPolicy(frameURL: try #require(URL(string: Self.frame + "?mode=light&nonce=1")))
    }

    @Test(arguments: [
        frame + "?mode=light&nonce=1",
        frame,
        "https://artifacts.doublel.studio:443/v/1/a",
    ])
    func allowsTheFramePage(address: String) throws {
        #expect(try allows(address))
    }

    @Test(arguments: [
        "https://artifacts.doublel.studio/v/1/b",
        "https://artifacts.doublel.studio/v/1/a/more",
        "https://artifacts.doublel.studio/v/1%2Fa",
        "https://artifacts.doublel.studio/",
        "https://example.com/v/1/a",
        "https://artifacts.doublel.studio.example.com/v/1/a",
        "https://artifacts.doublel.studio:8443/v/1/a",
        "http://artifacts.doublel.studio/v/1/a",
        "about:blank",
        "mailto:someone@example.com",
    ])
    func cancelsEverywhereElse(address: String) throws {
        #expect(try !allows(address))
    }

    @Test func cancelsASubframeEvenToTheFramePage() throws {
        #expect(try !allows(Self.frame, target: .subframe))
    }

    @Test func cancelsABlankTargetEvenToTheFramePage() throws {
        #expect(try !allows(Self.frame, target: .newWindow))
    }

    @Test func cancelsANavigationWithNoAddress() {
        #expect(!policy.allows(ArtifactNavigation(url: nil, target: .mainFrame)))
    }

    private func allows(_ address: String, target: ArtifactNavigationTarget = .mainFrame) throws -> Bool {
        let url = try #require(URL(string: address))
        return policy.allows(ArtifactNavigation(url: url, target: target))
    }
}
