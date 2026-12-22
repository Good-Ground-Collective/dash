import SwiftUI

/// One variant of an artifact a question asks about, light or dark as the phone is. It has a fixed
/// height and scrolls inside it, since a page loaded top-level cannot say how tall it is.
struct ArtifactView: View {
    private static let height: CGFloat = 480

    let versionId: UUID
    let variantKey: String
    let questionId: UUID

    @Environment(\.colorScheme) private var colorScheme

    private let origin = ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary)

    var body: some View {
        Group {
            if let origin {
                let frameURL = ArtifactFrameURL(
                    origin: origin,
                    versionId: versionId,
                    variantKey: variantKey,
                    mode: ArtifactMode(colorScheme)
                )
                ArtifactLoadView(frameURL: frameURL, questionId: questionId)
                    .id(frameURL)
            } else {
                ArtifactUnavailableView(questionId: questionId)
            }
        }
        .frame(height: Self.height)
    }
}

#Preview {
    ArtifactView(versionId: UUID(), variantKey: "a", questionId: UUID())
}
