import SwiftUI

/// A failed load keeps the last list on screen, with the error above it.
struct ObjectivesList: View {
    let objectives: Objectives?
    let hasFailed: Bool
    let retry: () async -> Void

    var body: some View {
        let now = Date.now
        let timeZone = TimeZone.current
        let connections = objectives?.connections.map { ConnectionSyncStatus($0, now: now) } ?? []
        let entries = objectives?.initiatives.map { ObjectiveListEntry($0, now: now, timeZone: timeZone) } ?? []

        List {
            if hasFailed, objectives != nil {
                HStack {
                    Label("Couldn't load objectives", systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.red)
                    Spacer()
                    RetryButton(retry: retry)
                        .buttonStyle(.borderless)
                }
            }
            ForEach(connections) { connection in
                if let error = connection.error {
                    ConnectionErrorBanner(connection: connection, error: error)
                }
            }
            ForEach(entries) { entry in
                ObjectiveLinkRow(model: entry.row)
                ForEach(entry.epics) { epic in
                    ObjectiveLinkRow(model: epic)
                        .padding(.leading, 24)
                }
            }
            ForEach(connections) { connection in
                if let staleSince = connection.staleSince {
                    StaleSyncFooter(
                        accountLogin: connections.count > 1 ? connection.accountLogin : nil,
                        lastSyncedAt: staleSince
                    )
                }
            }
        }
        .overlay {
            ObjectivesPlaceholder(objectives: objectives, hasFailed: hasFailed, retry: retry)
        }
    }
}

private struct RetryButton: View {
    let retry: () async -> Void

    var body: some View {
        Button("Retry") {
            Task {
                await retry()
            }
        }
    }
}

private struct ConnectionErrorBanner: View {
    let connection: ConnectionSyncStatus
    let error: String

    var body: some View {
        Label {
            VStack(alignment: .leading, spacing: 4) {
                Text("Couldn't sync \(connection.providerName) \(connection.accountLogin)")
                    .font(.headline)
                Text(error)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        } icon: {
            Image(systemName: "exclamationmark.triangle")
                .foregroundStyle(.orange)
                .accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct StaleSyncFooter: View {
    /// Names the connection when there is more than one to tell apart.
    let accountLogin: String?
    let lastSyncedAt: Date

    var body: some View {
        HStack {
            if let accountLogin {
                Text(accountLogin)
            }
            Text("Last synced \(lastSyncedAt, format: .relative(presentation: .named))")
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
        .listRowSeparator(.hidden)
        .accessibilityElement(children: .combine)
    }
}

/// What stands in for the list before it has loaded, and when nothing is on it.
private struct ObjectivesPlaceholder: View {
    let objectives: Objectives?
    let hasFailed: Bool
    let retry: () async -> Void

    var body: some View {
        if let objectives {
            if objectives.initiatives.isEmpty {
                ContentUnavailableView("No active objectives.", systemImage: "target")
            }
        } else if hasFailed {
            ContentUnavailableView {
                Label("Couldn't load objectives", systemImage: "exclamationmark.triangle")
            } actions: {
                RetryButton(retry: retry)
                DashPageButton(title: String(localized: "Open in Dash"), url: DashWebPages.objectives)
            }
        } else {
            ProgressView()
        }
    }
}

#Preview("Loaded") {
    NavigationStack {
        ObjectivesList(objectives: ObjectivesSample.objectives, hasFailed: false) {}
    }
}

#Preview("Failed") {
    ObjectivesList(objectives: nil, hasFailed: true) {}
}
