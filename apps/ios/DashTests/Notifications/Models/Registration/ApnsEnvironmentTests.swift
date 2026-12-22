import Foundation
import Testing

@testable import Dash

struct ApnsEnvironmentTests {
    /// The bytes of a profile: a property list inside a binary signature envelope.
    private nonisolated static func signedProfile(around propertyList: String) -> Data {
        let envelope = Data([0x30, 0x82, 0x00, 0xFF, 0x06, 0x09])
        return envelope + Data(propertyList.utf8) + envelope
    }

    private nonisolated static func propertyList(entitlements: String) -> String {
        """
        <?xml version="1.0" encoding="UTF-8"?>
        <plist version="1.0">
        <dict>
            <key>Entitlements</key>
            <dict>\(entitlements)</dict>
        </dict>
        </plist>
        """
    }

    @Test(arguments: [
        ("development", ApnsEnvironment.sandbox),
        ("production", .production),
    ])
    func followsTheEntitlementInTheProfile(entitlement: String, expected: ApnsEnvironment) throws {
        let profile = Self.signedProfile(
            around: Self.propertyList(entitlements: "<key>aps-environment</key><string>\(entitlement)</string>")
        )

        #expect(try ApnsEnvironment(provisioningProfile: profile) == expected)
    }

    @Test func isProductionWhenTheBuildHasNoProfile() throws {
        #expect(try ApnsEnvironment(provisioningProfile: nil) == .production)
    }

    @Test(arguments: [
        ("", ProvisioningProfileError.noPropertyList),
        ("<?xml version=\"1.0\"?><plist version=\"1.0\">", .noPropertyList),
        (propertyList(entitlements: ""), .noApnsEnvironment),
        (
            propertyList(entitlements: "<key>aps-environment</key><string>sandbox</string>"),
            .unknownApnsEnvironment("sandbox")
        ),
    ])
    func rejectsAProfileThatNamesNoEnvironment(contents: String, expected: ProvisioningProfileError) {
        #expect(throws: expected) {
            try ApnsEnvironment(provisioningProfile: Self.signedProfile(around: contents))
        }
    }

    @Test func rejectsAProfileWhosePropertyListIsMalformed() {
        let profile = Self.signedProfile(around: "<?xml version=\"1.0\"?><plist><dict></plist>")

        let error = #expect(throws: (any Error).self) {
            try ApnsEnvironment(provisioningProfile: profile)
        }
        #expect(!(error is ProvisioningProfileError))
    }
}
