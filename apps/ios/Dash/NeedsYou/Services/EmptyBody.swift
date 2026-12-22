/// `{}`, so that a write with nothing to say is still sent as JSON.
nonisolated struct EmptyBody: Encodable {}
