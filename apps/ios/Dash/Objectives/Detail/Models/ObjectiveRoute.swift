import Foundation

/// The way to one objective's screen, for a `NavigationStack` to push.
nonisolated struct ObjectiveRoute: Hashable, Sendable {
    let objectiveId: String

    /// Where Mission Control and Dash on the web both keep the objective, with the tracker's id percent-encoded.
    var path: String {
        let unreserved = CharacterSet(charactersIn: "-._~")
            .union(CharacterSet(charactersIn: "a"..."z"))
            .union(CharacterSet(charactersIn: "A"..."Z"))
            .union(CharacterSet(charactersIn: "0"..."9"))
        guard let segment = objectiveId.addingPercentEncoding(withAllowedCharacters: unreserved) else {
            preconditionFailure("An objective id cannot be percent-encoded: \(objectiveId)")
        }
        return "/objectives/\(segment)"
    }
}
