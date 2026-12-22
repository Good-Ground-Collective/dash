import SwiftUI

/// One variant of an artifact a question asks about, light or dark as the phone is. It has a fixed
/// height and scrolls inside it, since a page loaded top-level cannot say how tall it is.
struct ArtifactView: View {
    private static let height: CGFloat = 480

    let versionId: UUID
    let variantKey: String
    let questionId: UUID

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let frameURL = ArtifactFrameURL(
            origin: .configured,
            versionId: versionId,
            variantKey: variantKey,
            mode: ArtifactMode(colorScheme)
        )

        ArtifactLoadView(frameURL: frameURL, questionId: questionId)
            .id(frameURL)
            .frame(height: Self.height)
    }
}

#Preview {
    ArtifactView(versionId: UUID(), variantKey: "a", questionId: UUID())
}
