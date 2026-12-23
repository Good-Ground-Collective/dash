import Foundation

nonisolated extension DashWebPages {
    static var objectives: URL { page("/objectives") }

    static func objective(id: String) -> URL {
        let unescaped = CharacterSet(charactersIn: "-_.!~*'()")
            .union(CharacterSet(charactersIn: "a"..."z"))
            .union(CharacterSet(charactersIn: "A"..."Z"))
            .union(CharacterSet(charactersIn: "0"..."9"))
        guard let escaped = id.addingPercentEncoding(withAllowedCharacters: unescaped) else {
            preconditionFailure("An objective id cannot be percent-encoded: \(id)")
        }
        return page("/objectives/\(escaped)")
    }
}
