import Foundation
import Testing

@testable import Dash

struct PasskeyRequestOptionsTests {
    @Test func decodesOptionsWithAllowedCredentials() throws {
        let json =
            #"{"challenge":"AQID","rpId":"dash.doublel.studio","allowCredentials":[{"id":"-_8","type":"public-key"}]}"#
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
