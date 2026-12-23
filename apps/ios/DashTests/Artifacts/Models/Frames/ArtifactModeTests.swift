import SwiftUI
import Testing

@testable import Dash

struct ArtifactModeTests {
    @Test(arguments: [
        (ColorScheme.light, ArtifactMode.light),
        (.dark, .dark),
    ])
    func followsTheSystemAppearance(colorScheme: ColorScheme, mode: ArtifactMode) {
        #expect(ArtifactMode(colorScheme) == mode)
    }
}
