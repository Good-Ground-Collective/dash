import Foundation

/// Made-up items for the Needs you previews.
enum NeedsYouSample {
    static var question: NeedsYouItem {
        item(
            """
            {"kind":"needs_input","id":"a0000000-0000-4000-8000-000000000001",
             "reportedBy":"2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099","sessionId":"session-1",
             "agentId":"builder","openedAt":"2026-11-27T09:30:00Z","question":{"text":"Which layout?"},
             "asks":[{"questionId":"c0000000-0000-4000-8000-000000000001",
             "openedAt":"2026-11-27T09:30:00Z","context":"One call before I build the list.","blocking":true,
             "questions":[{"header":"Layout","question":"Which layout?",
             "options":[{"label":"Table","description":"Dense"},{"label":"Cards"}]}]}]}
            """
        )
    }

    private static var permissionRequest: NeedsYouItem {
        item(
            """
            {"kind":"needs_input","id":"a0000000-0000-4000-8000-000000000003",
             "reportedBy":"2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099","sessionId":"session-3",
             "agentId":"builder","openedAt":"2026-11-27T09:40:00Z","question":{"text":"Run the tests?"},
             "asks":[{"questionId":"c0000000-0000-4000-8000-000000000003",
             "openedAt":"2026-11-27T09:40:00Z","context":"The agent wants to run a command.","blocking":true,
             "permission":{"tool":"Bash","command":"pnpm test","cwd":"/work/dash",
             "expiresAt":"2026-11-27T09:55:00Z"},
             "questions":[{"header":"Permission","question":"Allow Bash to run this command?",
             "options":[{"label":"Allow once"},{"label":"Deny"}]}]}]}
            """
        )
    }

    /// A question about an artifact with two variants, neither rendered yet.
    private static var artifactRequest: NeedsYouItem {
        item(
            """
            {"kind":"needs_input","id":"a0000000-0000-4000-8000-000000000004",
             "reportedBy":"2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099","sessionId":"session-4",
             "agentId":"builder","openedAt":"2026-11-27T09:50:00Z","question":{"text":"Which layout?"},
             "asks":[{"questionId":"c0000000-0000-4000-8000-000000000004",
             "openedAt":"2026-11-27T09:50:00Z","context":"I mocked up two layouts.","blocking":true,
             "artifacts":[{"artifactId":"d0000000-0000-4000-8000-000000000001",
             "versionId":"e0000000-0000-4000-8000-000000000001","title":"Benches layout","kind":"html",
             "widths":["compact"],"version":1,"versions":1,"openComments":0,"history":[],
             "variants":[{"key":"A","label":"Dense table","thumbnails":{}},
             {"key":"B","label":"Grouped by bench","thumbnails":{}}]}],
             "questions":[{"header":"Layout","question":"Which layout?","recommended":"Table",
             "options":[{"label":"Table","variant":{"artifactId":"d0000000-0000-4000-8000-000000000001","key":"A"}},
             {"label":"Cards","variant":{"artifactId":"d0000000-0000-4000-8000-000000000001","key":"B"}}]}]}]}
            """
        )
    }

    static var lostAgent: NeedsYouItem {
        item(
            """
            {"kind":"stopped_responding","id":"a0000000-0000-4000-8000-000000000002",
             "reportedBy":"2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099","sessionId":"session-2",
             "openedAt":"2026-11-27T09:10:00Z"}
            """
        )
    }

    static var questionSubmission: AskSubmission {
        submission(for: question)
    }

    static var artifactSubmission: AskSubmission {
        submission(for: artifactRequest)
    }

    static var permissionSubmission: AskSubmission {
        submission(for: permissionRequest)
    }

    /// An inbox on a phone with no token, so a preview never reaches the network.
    static var inbox: InboxModel {
        InboxModel(client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {}))
    }

    private static func submission(for item: NeedsYouItem) -> AskSubmission {
        guard let ask = item.openAsks.first else {
            preconditionFailure("The sample item has no ask")
        }
        return AskSubmission(ask: ask) { _ in }
    }

    private static func item(_ json: String) -> NeedsYouItem {
        do {
            return try JSONDecoder.missionControl.decode(NeedsYouItem.self, from: Data(json.utf8))
        } catch {
            preconditionFailure("A sample item does not decode: \(error)")
        }
    }
}
