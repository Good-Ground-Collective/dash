import Foundation

/// An objective's due day as a row words it, such as "Due 12 Dec".
nonisolated struct ObjectiveDueLabel: Equatable, Sendable {
    let text: String
    /// Whether the day is before today. An objective due today is not overdue.
    let isOverdue: Bool

    /// `timeZone` decides which day `now` falls on. The year is written only when it is not this year.
    /// Fails when the value is not a `yyyy-MM-dd` day.
    init?(_ dueDate: DueDate, now: Date, timeZone: TimeZone) {
        let calendarDay = Date.ISO8601FormatStyle(timeZone: .gmt).year().month().day()
        guard let day = try? calendarDay.parse(dueDate.value) else { return nil }
        let today = Date.ISO8601FormatStyle(timeZone: timeZone).year().month().day().format(now)

        var style = Date.FormatStyle(
            locale: Locale(identifier: "en_GB"),
            calendar: Calendar(identifier: .gregorian),
            timeZone: .gmt
        )
        .day()
        .month(.abbreviated)
        if dueDate.value.prefix(4) != today.prefix(4) {
            style = style.year()
        }

        text = String(localized: "Due \(day.formatted(style))")
        isOverdue = dueDate.value < today
    }
}
