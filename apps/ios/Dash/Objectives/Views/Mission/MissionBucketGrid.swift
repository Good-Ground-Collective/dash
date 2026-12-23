import SwiftUI

/// The six bucket counts side by side.
struct MissionBucketGrid: View {
    let buckets: [MissionViewModel.Bucket]

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), alignment: .topLeading)], alignment: .leading) {
            ForEach(buckets) { bucket in
                VStack(alignment: .leading) {
                    Text(bucket.count, format: .number)
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(bucket.key.tone == .muted ? Color.primary : bucket.key.tone.color)
                    Text(bucket.key.label)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

#Preview {
    List {
        MissionBucketGrid(buckets: ObjectiveDetailSample.missionViewModel.buckets)
    }
}
