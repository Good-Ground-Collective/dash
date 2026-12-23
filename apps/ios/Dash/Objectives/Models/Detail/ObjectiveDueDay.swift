import Foundation

/// A due date as the header words it, adding the year when it isn't the current one.
nonisolated enum ObjectiveDueDay {
    /// - Parameters:
    ///   - value: A calendar day as `yyyy-MM-dd`, read and written in UTC so that no time zone moves it.
    ///   - now: The moment that says which year is current.
    static func label(for value: String, at now: Date, locale: Locale = .current) -> String {
        guard let day = try? Date.ISO8601FormatStyle().year().month().day().parse(value) else { return value }

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        var style = Date.FormatStyle(locale: locale, calendar: calendar, timeZone: .gmt).day().month(.abbreviated)
        if calendar.component(.year, from: day) != calendar.component(.year, from: now) {
            style = style.year()
        }
        return day.formatted(style)
    }
}
