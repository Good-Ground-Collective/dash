import Foundation
import Testing

@testable import Dash

struct PasskeyCeremonyTests {
    @Test func mapsAssertionToVerificationJSON() throws {
        let assertion = PasskeyAssertion(
            credentialID: Data([0xfb, 0xff]),
            clientDataJSON: Data("client".utf8),
            authenticatorData: Data([1, 2, 3]),
            signature: Data([4, 5]),
            userHandle: Data([9])
        )

        let object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(assertion.verificationBody)) as? [String: Any]
        let response = try #require(object?["response"] as? [String: Any])
        let signed = try #require(response["response"] as? [String: Any])

        #expect(response["id"] as? String == "-_8")
        #expect(response["rawId"] as? String == "-_8")
        #expect(response["type"] as? String == "public-key")
        #expect(response["authenticatorAttachment"] as? String == "platform")
        #expect((response["clientExtensionResults"] as? [String: Any])?.isEmpty == true)
        #expect(signed["clientDataJSON"] as? String == Base64URL.encode(Data("client".utf8)))
        #expect(signed["authenticatorData"] as? String == "AQID")
        #expect(signed["signature"] as? String == "BAU")
        #expect(signed["userHandle"] as? String == "CQ")
    }

    @Test func omitsMissingUserHandle() throws {
        let assertion = PasskeyAssertion(
            credentialID: Data([1]),
            clientDataJSON: Data(),
            authenticatorData: Data(),
            signature: Data(),
            userHandle: nil
        )

        let object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(assertion.verificationBody)) as? [String: Any]
        let signed = try #require((object?["response"] as? [String: Any])?["response"] as? [String: Any])
        #expect(signed["userHandle"] == nil)
    }

    @Test func decodesOptionsWithAllowedCredentials() throws {
        let json = #"{"challenge":"AQID","rpId":"dash.doublel.studio","allowCredentials":[{"id":"-_8","type":"public-key"}]}"#
        let options = try JSONDecoder().decode(PasskeyRequestOptions.self, from: Data(json.utf8))

        #expect(options.challenge == "AQID")
        #expect(options.allowedCredentialIDs == [Data([0xfb, 0xff])])
    }

    @Test func treatsMissingOrEmptyAllowedCredentialsAsNone() throws {
        let without = try JSONDecoder().decode(PasskeyRequestOptions.self, from: Data(#"{"challenge":"AQID"}"#.utf8))
        let empty = try JSONDecoder().decode(
            PasskeyRequestOptions.self,
            from: Data(#"{"challenge":"AQID","allowCredentials":[]}"#.utf8)
        )

        #expect(without.allowedCredentialIDs == nil)
        #expect(empty.allowedCredentialIDs == nil)
    }
}
