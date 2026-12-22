import Foundation

extension JSONDecoder {
    /// A decoder for Mission Control's JSON, whose timestamps are ISO-8601
    /// with an offset, with or without fractional seconds.
    nonisolated static var needsYou: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            if let date = NeedsYouTimestamp.date(from: text) {
                return date
            }
            throw DecodingError.dataCorrupted(
                DecodingError.Context(
                    codingPath: decoder.codingPath,
                    debugDescription: "Not an ISO-8601 timestamp: \(text)"
                )
            )
        }
        return decoder
    }
}

/// Reads the two spellings of an ISO-8601 instant Mission Control sends.
nonisolated enum NeedsYouTimestamp {
    static func date(from text: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = withFraction.date(from: text) {
            return date
        }

        let withoutFraction = ISO8601DateFormatter()
        withoutFraction.formatOptions = [.withInternetDateTime]
        return withoutFraction.date(from: text)
    }
}
