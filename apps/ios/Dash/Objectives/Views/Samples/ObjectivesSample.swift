import Foundation

/// Made-up objectives for the previews.
enum ObjectivesSample {
    static var objectives: Objectives {
        let json = """
            {"connections":[{"id":"10000000-0000-4000-8000-000000000001","provider":"github",
             "accountLogin":"acme","site":null,"lastSyncedAt":"2026-11-26T12:00:00Z",
             "lastError":"The tracker answered 401.","droppedKeys":[]}],
             "initiatives":[{"id":"PVT_launch","connectionId":"10000000-0000-4000-8000-000000000001",
             "provider":"github","title":"Launch","url":"https://github.com/orgs/acme/projects/1",
             "status":"active","priority":{"value":"P1","source":"tracker"},
             "dueDate":{"value":"2026-12-01","source":"tracker"},
             "progress":{"source":"tracker","done":1,"total":3},"lastActivityAt":"2026-11-25T09:00:00Z",
             "latestUpdate":null,"nextTicket":{"id":"T3","title":"Write the announcement",
             "url":"https://github.com/acme/app/issues/3","priority":"P1"},"hints":[],"standalone":false,
             "tasks":{"items":[],"total":0,"urls":[]},
             "epics":[{"id":"E1","connectionId":"10000000-0000-4000-8000-000000000001",
             "provider":"github","title":"Onboarding","url":"https://github.com/acme/app/issues/1",
             "status":"active","priority":null,"dueDate":null,"progress":{"source":"manual","percent":40},
             "lastActivityAt":"2026-11-25T09:00:00Z","latestUpdate":null,"nextTicket":null,"hints":[],
             "dueAfterInitiative":false,"tasks":{"items":[],"total":0,"urls":[]}}]}]}
            """
        do {
            return try JSONDecoder.missionControl.decode(Objectives.self, from: Data(json.utf8))
        } catch {
            preconditionFailure("The sample objectives do not decode: \(error)")
        }
    }

    static var entries: [ObjectiveListEntry] {
        objectives.initiatives.map { ObjectiveListEntry($0, now: .now, timeZone: .current) }
    }

    /// A store on a phone with no token, so a preview never reaches the network.
    static var store: ObjectivesStore {
        ObjectivesStore(client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {}))
    }
}
