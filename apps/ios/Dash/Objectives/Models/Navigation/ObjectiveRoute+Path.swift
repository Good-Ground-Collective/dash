import Foundation

nonisolated extension ObjectiveRoute {
    /// Where Mission Control and Dash on the web both keep the objective. The tracker's id is percent-encoded as
    /// the web's `encodeURIComponent` does it.
    var path: String {
        let unescaped = CharacterSet(charactersIn: "-_.!~*'()")
            .union(CharacterSet(charactersIn: "a"..."z"))
            .union(CharacterSet(charactersIn: "A"..."Z"))
            .union(CharacterSet(charactersIn: "0"..."9"))
        guard let segment = objectiveId.addingPercentEncoding(withAllowedCharacters: unescaped) else {
            preconditionFailure("An objective id cannot be percent-encoded: \(objectiveId)")
        }
        return "/objectives/\(segment)"
    }
}
