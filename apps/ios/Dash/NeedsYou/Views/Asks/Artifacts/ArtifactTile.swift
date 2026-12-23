import SwiftUI

/// A variant's thumbnail and label.
struct ArtifactTile: View {
    private static let width: CGFloat = 150

    let label: String
    let thumbnail: URL?
    let isRecommended: Bool
    let isChosen: Bool
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            VStack(alignment: .leading, spacing: 4) {
                ArtifactThumbnail(url: thumbnail)
                    .frame(width: Self.width, height: 130)
                    .background(.fill.tertiary)
                    .clipShape(.rect(cornerRadius: 8))
                    .overlay {
                        RoundedRectangle(cornerRadius: 8)
                            .strokeBorder(.tint, lineWidth: isChosen ? 3 : 0)
                    }
                Text(label)
                    .font(.footnote)
                if isRecommended {
                    Text("Recommended")
                        .font(.caption2.bold())
                        .foregroundStyle(.secondary)
                }
            }
            .frame(width: Self.width, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open \(label)")
        .accessibilityValue(isRecommended ? "Recommended" : "")
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }
}

/// The top of a rendered thumbnail, filling its frame.
private struct ArtifactThumbnail: View {
    let url: URL?

    var body: some View {
        if let url {
            AsyncImage(url: url) { phase in
                switch phase {
                case .success(let image):
                    Color.clear
                        .overlay(alignment: .top) {
                            image
                                .resizable()
                                .scaledToFill()
                                .accessibilityHidden(true)
                        }
                        .clipped()
                case .failure:
                    MissingThumbnail()
                case .empty:
                    ProgressView()
                @unknown default:
                    ProgressView()
                }
            }
        } else {
            MissingThumbnail()
        }
    }
}

private struct MissingThumbnail: View {
    var body: some View {
        Text("Preview not ready")
            .font(.caption)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
            .padding(8)
    }
}

#Preview {
    ArtifactTile(label: "Dense table", thumbnail: nil, isRecommended: true, isChosen: true) {}
}
