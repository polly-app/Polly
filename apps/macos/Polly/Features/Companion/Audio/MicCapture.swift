import AVFoundation
import Foundation

/// Takes microphone audio while a hold is on and hands it out as 16 kHz mono PCM16 chunks (what the
/// overlay page's Live client expects). It starts when the hold reaches 250 ms (`HotkeyState`
/// never asks for it sooner, so a short tap leaves the mic indicator dark) and stops on release.
@MainActor
final class MicCapture {
    /// A chunk as base64 PCM16, and the input level 0...1.
    var onChunk: ((String, Float) -> Void)?

    private var engine: AVAudioEngine?
    private(set) var isRunning = false

    /// False when the engine could not start (no input device, or no permission).
    @discardableResult
    func start() -> Bool {
        guard !isRunning else { return true }
        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0,
              let pipeline = MicPipeline(input: format, deliver: { [weak self] data, level in
                  // The tap runs on an audio thread; the main queue keeps the chunks in order.
                  DispatchQueue.main.async {
                      MainActor.assumeIsolated { self?.deliver(data, level: level) }
                  }
              }) else { return false }
        input.installTap(onBus: 0, bufferSize: 2048, format: format, block: pipeline.tapBlock())
        engine.prepare()
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            return false
        }
        self.engine = engine
        isRunning = true
        return true
    }

    /// Stops at once. Chunks still queued on the main queue are dropped.
    func stop() {
        guard let engine else { return }
        isRunning = false
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        self.engine = nil
    }

    private func deliver(_ data: Data, level: Float) {
        guard isRunning else { return }
        onChunk?(data.base64EncodedString(), level)
    }
}

/// Converts the input's buffers to 16 kHz mono PCM16. Used from the audio thread only.
private final class MicPipeline: @unchecked Sendable {
    private let converter: AVAudioConverter
    private let outFormat: AVAudioFormat
    private let deliver: @Sendable (Data, Float) -> Void

    init?(input: AVAudioFormat, deliver: @escaping @Sendable (Data, Float) -> Void) {
        guard let out = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true),
              let converter = AVAudioConverter(from: input, to: out) else { return nil }
        self.converter = converter
        self.outFormat = out
        self.deliver = deliver
    }

    func tapBlock() -> @Sendable (AVAudioPCMBuffer, AVAudioTime) -> Void {
        { [self] buffer, _ in process(buffer) }
    }

    private final class Feed: @unchecked Sendable {
        var used = false
        let buffer: AVAudioPCMBuffer
        init(_ buffer: AVAudioPCMBuffer) { self.buffer = buffer }
    }

    private func process(_ buffer: AVAudioPCMBuffer) {
        guard buffer.frameLength > 0 else { return }
        let ratio = outFormat.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: outFormat, frameCapacity: capacity) else { return }
        let feed = Feed(buffer)
        var error: NSError?
        let status = converter.convert(to: out, error: &error) { _, inputStatus in
            if feed.used {
                inputStatus.pointee = .noDataNow
                return nil
            }
            feed.used = true
            inputStatus.pointee = .haveData
            return feed.buffer
        }
        guard status != .error, out.frameLength > 0, let channel = out.int16ChannelData else { return }
        let data = Data(bytes: channel[0], count: Int(out.frameLength) * MemoryLayout<Int16>.size)
        deliver(data, Self.level(of: buffer))
    }

    /// RMS of the first channel, scaled so ordinary speech reads around 0.3 to 0.8.
    private static func level(of buffer: AVAudioPCMBuffer) -> Float {
        guard let samples = buffer.floatChannelData?[0] else { return 0 }
        let n = Int(buffer.frameLength)
        var sum: Float = 0
        for i in 0..<n { sum += samples[i] * samples[i] }
        return min(1, (sum / Float(max(n, 1))).squareRoot() * 6)
    }
}

