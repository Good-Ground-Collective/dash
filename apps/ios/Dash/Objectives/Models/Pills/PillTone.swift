/// How much a short status asks of the reader, as the web's pill tones do.
nonisolated enum PillTone: Sendable, Equatable {
    case muted
    case ok
    case warn
    case bad
}
