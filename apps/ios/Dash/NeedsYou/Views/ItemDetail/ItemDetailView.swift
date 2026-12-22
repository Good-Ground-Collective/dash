import SwiftUI

/// One item's screen. It keeps the item it was opened with, so that what became of an action stays
/// readable after the item has left the list.
struct ItemDetailView: View {
    let item: NeedsYouItem

    @State private var submissions: [AskSubmission]
    @State private var dismissal: ItemDismissal?
    @Environment(\.dismiss) private var closeScreen

    init(item: NeedsYouItem, inbox: InboxModel) {
        self.item = item

        let itemId = item.itemId
        _submissions = State(
            initialValue: itemId.map { itemId in
                item.openAsks.map { ask in
                    AskSubmission(ask: ask) { try await inbox.answer(itemId: itemId, request: $0) }
                }
            } ?? []
        )
        _dismissal = State(
            initialValue: itemId.flatMap { itemId in
                item.isDismissible ? ItemDismissal { try await inbox.dismiss(itemId: itemId) } : nil
            }
        )
    }

    var body: some View {
        Form {
            ItemSummarySection(item: item)
            ForEach(submissions) { submission in
                AskView(submission: submission, showsPageButton: submissions.count > 1)
            }
            if let dismissal {
                DismissSection(dismissal: dismissal)
            }
        }
        .navigationTitle(item.kindLabel)
        .navigationBarTitleDisplayMode(.inline)
        .openInDash(DashWebPages.screen(for: item))
        .onChange(of: isFinished) {
            if isFinished {
                closeScreen()
            }
        }
    }

    private var isFinished: Bool {
        dismissal?.state == .sent || (!submissions.isEmpty && submissions.allSatisfy { $0.state == .sent })
    }
}

#Preview("Question") {
    NavigationStack {
        ItemDetailView(item: NeedsYouSample.question, inbox: NeedsYouSample.inbox)
    }
}

#Preview("Lost agent") {
    NavigationStack {
        ItemDetailView(item: NeedsYouSample.lostAgent, inbox: NeedsYouSample.inbox)
    }
}
