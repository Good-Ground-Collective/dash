import Foundation

@testable import Dash

/// Missions shaped as Mission Control sends them, for cases the golden fixtures don't hold.
nonisolated enum MissionSnapshots {
    static func item(
        id: String,
        action: String,
        reason: String = "ready-to-start",
        detail: String = "",
        pullRequest: (number: Int, url: String)? = nil
    ) -> String {
        let pr =
            pullRequest.map {
                """
                {"number":\($0.number),"url":"\($0.url)","state":"open","isDraft":true,"headSha":"abc",
                 "baseRefName":"main"}
                """
            } ?? "null"
        return """
            {"ticket":{"id":"\(id)","title":"Ticket \(id)","status":"todo","epicId":"662"},"wave":0,
             "action":"\(action)","reasons":[{"code":"\(reason)","detail":"\(detail)"}],"pr":\(pr)}
            """
    }

    /// An epic mission over `example/widgets`, incomplete.
    static func mission(next: [String] = [], awaitingHuman: [String]) throws -> ObjectiveMission {
        let actions = next.map { "\"\($0)\"" }.joined(separator: ",")
        let json = """
            {"sessionId":"3b7e9f20-5c4a","harness":"codex","repository":"example/widgets",
             "reportedAt":"2026-11-26T11:59:00Z","receivedAt":"2026-11-26T12:00:00Z","stop":null,
             "status":{"scope":{"kind":"epic","id":"662","title":"Reports"},"epicInFlight":null,"complete":false,
             "next":[\(actions)],
             "counts":{"startable":0,"inFlight":0,"mergeable":0,"awaitingHuman":\(awaitingHuman.count),"blocked":0,
             "done":0},
             "startable":[],"inFlight":[],"mergeable":[],"blocked":[],"done":[],
             "awaitingHuman":[\(awaitingHuman.joined(separator: ","))]}}
            """
        return try JSONDecoder.missionControl.decode(ObjectiveMission.self, from: Data(json.utf8))
    }
}
