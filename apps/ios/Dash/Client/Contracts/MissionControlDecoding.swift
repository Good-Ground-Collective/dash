import Foundation

extension JSONDecoder {
    /// A decoder for Mission Control's JSON, whose timestamps are ISO-8601
    /// with an offset, with or without fractional seconds.
    nonisolated static var missionControl: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            if let date = MissionControlTimestamp.date(from: text) {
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
nonisolated enum MissionControlTimestamp {
    private static let withFraction = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
    private static let withoutFraction = Date.ISO8601FormatStyle()

    static func date(from text: String) -> Date? {
        (try? withFraction.parse(text)) ?? (try? withoutFraction.parse(text))
    }
}
