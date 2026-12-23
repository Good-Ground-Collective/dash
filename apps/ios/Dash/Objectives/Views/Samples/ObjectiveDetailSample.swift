import Foundation

/// Made-up objectives for the objective screen's previews.
enum ObjectiveDetailSample {
    static var initiative: ObjectiveDetail {
        ObjectiveDetail(
            objective: decode(
                Objective.self,
                from: """
                    {\(summary(id: "PVT_launch", title: "Launch")),
                     "standalone":false,"tasks":{"items":[],"total":0,"urls":[]},
                     "epics":[{\(summary(id: "E1", title: "Billing")),
                     "tasks":{"items":[],"total":0,"urls":[]},"dueAfterInitiative":false}]}
                    """
            ),
            mission: nil,
            profile: ObjectiveProfile(description: "Ship the **new billing flow**.", engineer: nil),
            now: .now,
            timeZone: .current
        )
    }

    /// The mission of `epic`, as its sections show it.
    static var missionViewModel: MissionViewModel {
        MissionViewModel(mission)
    }

    static var epic: ObjectiveDetail {
        ObjectiveDetail(
            objective: decode(
                Objective.self,
                from: """
                    {\(summary(id: "E1", title: "Mission status reports")),
                     "tasks":{"items":[],"total":0,"urls":[]},"dueAfterInitiative":false}
                    """
            ),
            mission: mission,
            profile: ObjectiveProfile(
                description: nil,
                engineer: .init(name: "Grace Hopper", avatarUrl: nil, inherited: false)
            ),
            now: .now,
            timeZone: .current
        )
    }

    private static var mission: ObjectiveMission {
        decode(
            ObjectiveMission.self,
            from: """
                {"sessionId":"3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b","harness":"claude-code",
                 "repository":"example/widgets","reportedAt":"2026-11-26T11:59:00Z",
                 "receivedAt":"2026-11-26T12:00:00Z","stop":null,
                 "status":{"scope":{"kind":"epic","id":"662","title":"Mission status reports"},
                 "epicInFlight":"662","complete":false,"next":["merge"],
                 "counts":{"startable":0,"inFlight":0,"mergeable":1,"awaitingHuman":1,"blocked":0,"done":0},
                 "startable":[],"inFlight":[],"blocked":[],"done":[],
                 "mergeable":[\(item(id: "738", action: "merge", pr: 813, reason: "policy-ready"))],
                 "awaitingHuman":[\(item(id: "739", action: "human", pr: 814, reason: "unresolved-threads"))]}}
                """
        )
    }

    private static func summary(id: String, title: String) -> String {
        """
        "id":"\(id)","connectionId":"a0000000-0000-4000-8000-000000000001","provider":"github",
        "title":"\(title)","url":"https://github.com/example/widgets","status":"active",
        "priority":{"value":"P1","source":"tracker"},"dueDate":{"value":"2026-12-31","source":"tracker"},
        "progress":{"source":"tracker","done":3,"review":1,"doing":1,"total":8},
        "lastActivityAt":"2026-11-26T12:00:00Z","latestUpdate":null,"nextTicket":null,"hints":[]
        """
    }

    private static func item(id: String, action: String, pr: Int, reason: String) -> String {
        """
        {"ticket":{"id":"\(id)","title":"Ticket \(id)","status":"in-review","epicId":"662"},"wave":0,
         "action":"\(action)","reasons":[{"code":"\(reason)","detail":""}],
         "pr":{"number":\(pr),"url":"https://github.com/example/widgets/pull/\(pr)","state":"open",
         "isDraft":false,"headSha":"abc","baseRefName":"main"}}
        """
    }

    private static func decode<Value: Decodable>(_ type: Value.Type, from json: String) -> Value {
        do {
            return try JSONDecoder.missionControl.decode(type, from: Data(json.utf8))
        } catch {
            preconditionFailure("A sample objective does not decode: \(error)")
        }
    }
}
