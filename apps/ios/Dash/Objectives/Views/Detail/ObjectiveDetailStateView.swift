import SwiftUI

struct ObjectiveDetailStateView: View {
    let state: ObjectiveDetailState
    let route: ObjectiveRoute
    let stopSubmission: MissionStopSubmission
    let retry: () -> Void

    var body: some View {
        switch state {
        case .loading:
            ProgressView()
        case .loaded(let detail, let isStale):
            ObjectiveDetailList(detail: detail, isStale: isStale, stopSubmission: stopSubmission)
        case .notFound:
            ContentUnavailableView("That objective isn't in your trackers.", systemImage: "questionmark.folder.fill")
        case .failed:
            ObjectiveLoadFailure(url: DashWebPages.objective(id: route.objectiveId), retry: retry)
        }
    }
}

private struct ObjectiveLoadFailure: View {
    let url: URL
    let retry: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("Couldn't load this objective", systemImage: "exclamationmark.triangle.fill")
        } actions: {
            Button("Retry", action: retry)
            DashPageButton(title: "Open in Dash", url: url)
        }
    }
}

#Preview("Failed") {
    ObjectiveDetailStateView(
        state: .failed,
        route: ObjectiveRoute(objectiveId: "PVT_launch"),
        stopSubmission: MissionStopSubmission {},
        retry: {}
    )
}

#Preview("Not found") {
    ObjectiveDetailStateView(
        state: .notFound,
        route: ObjectiveRoute(objectiveId: "PVT_gone"),
        stopSubmission: MissionStopSubmission {},
        retry: {}
    )
}
