import Testing

struct GoldenFixturesTests {
    @Test func everyBundledFixtureIsDeclaredByAFeature() {
        let declared = NeedsYouFixtures.allNames + ObjectiveFixtures.allNames

        #expect(GoldenFixtures.bundledNames == Set(declared))
    }
}
