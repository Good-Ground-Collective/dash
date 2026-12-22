import SwiftUI

/// One frame page from first try to shown or given up on. Give it the frame's identity, so another
/// frame starts again from the first try.
struct ArtifactLoadView: View {
    let frameURL: ArtifactFrameURL
    let questionId: UUID

    @State private var load = ArtifactLoad.loading(.first)

    var body: some View {
        Group {
            switch load {
            case .loading, .loaded:
                ArtifactViewer(frameURL: frameURL) { outcome in
                    load.record(outcome)
                }
            case .waitingToRetry:
                Color.clear
            case .failed:
                ArtifactUnavailableView(questionId: questionId)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay {
            switch load {
            case .loading, .waitingToRetry:
                ProgressView()
            case .loaded, .failed:
                EmptyView()
            }
        }
        .task(id: load) {
            guard load == .waitingToRetry, (try? await Task.sleep(for: ArtifactLoad.retryDelay)) != nil else {
                return
            }
            load.retry()
        }
    }
}

#Preview {
    if let origin = ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary) {
        ArtifactLoadView(
            frameURL: ArtifactFrameURL(origin: origin, versionId: UUID(), variantKey: "a", mode: .light),
            questionId: UUID()
        )
    }
}
