import SwiftUI

/// A failed load keeps the last list on screen, with the error above it.
struct InboxView: View {
    let model: InboxModel

    var body: some View {
        List {
            if let loadError = model.loadError {
                Label(loadError, systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.red)
            }
            if let items = model.items, !items.isEmpty {
                Section("Waiting on you: \(model.waitingCount)") {
                    ForEach(items, id: \.itemId) { item in
                        NavigationLink(value: item) {
                            ItemRow(item: item)
                        }
                    }
                }
            }
        }
        .overlay {
            InboxPlaceholder(items: model.items, hasFailed: model.loadError != nil)
        }
        .refreshable {
            await model.refresh()
        }
        .navigationDestination(for: NeedsYouItem.self) { item in
            ItemDetailView(item: item, inbox: model)
                .id(item)
        }
        .openInDash(DashWebPages.home)
    }
}

/// What stands in for the list before it has loaded, and when nothing is on it.
private struct InboxPlaceholder: View {
    let items: [NeedsYouItem]?
    let hasFailed: Bool

    var body: some View {
        if let items {
            if items.isEmpty {
                ContentUnavailableView("Nothing needs you", systemImage: "checkmark.circle")
            }
        } else if !hasFailed {
            ProgressView()
        }
    }
}

#Preview {
    NavigationStack {
        InboxView(model: NeedsYouSample.inbox)
    }
}
