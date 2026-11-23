// swift-tools-version: 6.0
import PackageDescription

// The companion's pure logic: no AppKit, no windows. Tested by `PollyTests` (xcodebuild test).
let package = Package(
    name: "PollyCompanionCore",
    platforms: [.macOS(.v14)],
    products: [.library(name: "PollyCompanionCore", targets: ["PollyCompanionCore"])],
    targets: [.target(name: "PollyCompanionCore")]
)
