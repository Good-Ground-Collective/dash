/// The thumbnail's URL answered with something other than the image. `status` is `nil` for an answer
/// that is not HTTP.
nonisolated struct ThumbnailDownloadFailed: Error, Equatable {
    let status: Int?
}
