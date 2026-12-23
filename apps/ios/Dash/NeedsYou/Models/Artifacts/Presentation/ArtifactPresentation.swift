import Foundation

/// How an artifact on a question card shows on a phone, by the same rules as the web app.
nonisolated extension NeedsYouAskArtifact {
    /// Designed only for a wide screen, so a phone cannot show it live. A document reads at any width.
    var isWideOnly: Bool {
        kind != "document" && !widths.isEmpty && !widths.contains("compact")
    }

    /// The render a card draws for a variant; `nil` while that render is not finished.
    func thumbnailURL(of variant: NeedsYouArtifactVariant) -> URL? {
        let render = isWideOnly ? variant.thumbnails.wide : variant.thumbnails.compact
        return render.flatMap(URL.init(string:))
    }
}
