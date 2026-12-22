import Foundation
import Testing

@testable import Dash

struct Base64URLTests {
    @Test func encodesWithUrlSafeAlphabetAndNoPadding() {
        let data = Data([0xfb, 0xff, 0xfe, 0x01])
        #expect(Base64URL.encode(data) == "-__-AQ")
    }

    @Test func decodesWithoutPadding() {
        #expect(Base64URL.decode("-__-AQ") == Data([0xfb, 0xff, 0xfe, 0x01]))
    }

    @Test func decodesWithPadding() {
        #expect(Base64URL.decode("-__-AQ==") == Data([0xfb, 0xff, 0xfe, 0x01]))
    }

    @Test func roundTripsEveryLengthModuloThree() {
        for length in 0..<12 {
            let data = Data((0..<length).map { UInt8($0 * 37 % 256) })
            #expect(Base64URL.decode(Base64URL.encode(data)) == data)
        }
    }

    @Test func rejectsTextThatIsNotBase64URL() {
        #expect(Base64URL.decode("a") == nil)
        #expect(Base64URL.decode("!!!!") == nil)
    }
}
