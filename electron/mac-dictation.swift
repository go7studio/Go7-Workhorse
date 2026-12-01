@preconcurrency import AVFoundation
import Foundation
@preconcurrency import Speech

func emit(_ payload: [String: Any]) {
  guard JSONSerialization.isValidJSONObject(payload),
        let data = try? JSONSerialization.data(withJSONObject: payload),
        let line = String(data: data, encoding: .utf8) else { return }
  fputs(line + "\n", stdout)
  fflush(stdout)
}

final class DeskDictation: @unchecked Sendable {
  private let recognizer: SFSpeechRecognizer
  private let engine = AVAudioEngine()
  private let queue = DispatchQueue(label: "workhorse.dictation")
  private let requestLock = NSLock()
  private var activeRequest: SFSpeechAudioBufferRecognitionRequest?
  private var activeAnalyzerSink: ((AVAudioPCMBuffer) -> Void)?
  private var cancelModernSession: (() -> Void)?
  private var tapFormat: AVAudioFormat?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var committed = ""
  private var lastEmitted = ""
  private var listening = false
  private var paused = false
  private var tapped = false
  private var sessionGeneration: UInt64 = 0
  private var configObserver: NSObjectProtocol?
  private var lastLevel = Date.distantPast

  init(recognizer: SFSpeechRecognizer) {
    self.recognizer = recognizer
    self.configObserver = NotificationCenter.default.addObserver(
      forName: .AVAudioEngineConfigurationChange,
      object: engine,
      queue: nil
    ) { [weak self] _ in
      self?.queue.async {
        self?.handleConfigurationChangeLocked()
      }
    }
  }

  deinit {
    if let configObserver {
      NotificationCenter.default.removeObserver(configObserver)
    }
  }

  private func setActiveRequest(_ next: SFSpeechAudioBufferRecognitionRequest?) {
    requestLock.lock()
    activeRequest = next
    requestLock.unlock()
  }

  private func setActiveAnalyzerSink(_ next: ((AVAudioPCMBuffer) -> Void)?) {
    requestLock.lock()
    activeAnalyzerSink = next
    requestLock.unlock()
  }

  private func appendBuffer(_ buffer: AVAudioPCMBuffer) {
    requestLock.lock()
    let sink = activeAnalyzerSink
    let target = activeRequest
    requestLock.unlock()
    if let sink {
      sink(buffer)
    } else {
      target?.append(buffer)
    }
  }

  func start() throws {
    try queue.sync {
      sessionGeneration &+= 1
      let generation = sessionGeneration
      committed = ""
      lastEmitted = ""
      paused = false
      listening = false
      tearDownRecognitionLocked()

      if !engine.isRunning {
        try installTapAndStartEngineLocked()
      }
      startTranscriptionLocked(generation: generation)
      emit(["type": "ready"])
    }
  }

  func pause() {
    queue.sync {
      sessionGeneration &+= 1
      paused = true
      listening = false
      committed = ""
      lastEmitted = ""
      tearDownRecognitionLocked()
      if engine.isRunning { engine.stop() }
      if tapped {
        engine.inputNode.removeTap(onBus: 0)
        tapped = false
      }
      tapFormat = nil
      engine.reset()
    }
  }

  private func commitLastEmittedLocked() {
    if !lastEmitted.isEmpty {
      committed = lastEmitted
    }
  }

  private func tearDownRecognitionLocked() {
    setActiveRequest(nil)
    setActiveAnalyzerSink(nil)
    cancelModernSession?()
    cancelModernSession = nil
    task?.cancel()
    task = nil
    request?.endAudio()
    request = nil
  }

  private func installTapAndStartEngineLocked() throws {
    if tapped {
      engine.inputNode.removeTap(onBus: 0)
      tapped = false
    }
    engine.reset()
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw NSError(
        domain: "workhorse.dictation",
        code: 1,
        userInfo: [NSLocalizedDescriptionKey: "The microphone has no audio format."]
      )
    }
    tapFormat = format
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      self?.appendBuffer(buffer)
      self?.emitLevel(buffer)
    }
    tapped = true
    engine.prepare()
    try engine.start()
  }

  private func handleConfigurationChangeLocked() {
    guard !paused else { return }
    sessionGeneration &+= 1
    let generation = sessionGeneration
    listening = false
    commitLastEmittedLocked()
    tearDownRecognitionLocked()
    if engine.isRunning { engine.stop() }
    do {
      try installTapAndStartEngineLocked()
      startTranscriptionLocked(generation: generation)
      emit(["type": "ready"])
    } catch {
      paused = true
      emit(["type": "error", "message": error.localizedDescription])
    }
  }

  private func startTranscriptionLocked(generation: UInt64) {
    #if compiler(>=6.2)
    if #available(macOS 26.0, *), let inputFormat = tapFormat {
      startModernLocked(generation: generation, inputFormat: inputFormat)
      return
    }
    #endif
    listenLocked(generation: generation)
  }

  #if compiler(>=6.2)
  @available(macOS 26.0, *)
  private func startModernLocked(generation: UInt64, inputFormat: AVAudioFormat) {
    guard !paused, !listening, generation == sessionGeneration else { return }
    listening = true
    let locale = recognizer.locale
    var stopped = false
    var setupTask: Task<Void, Never>?
    var resultsTask: Task<Void, Never>?
    var activeAnalyzer: SpeechAnalyzer?
    var activeContinuation: AsyncStream<AnalyzerInput>.Continuation?

    let cancelBlock: () -> Void = {
      stopped = true
      activeContinuation?.finish()
      activeContinuation = nil
      resultsTask?.cancel()
      resultsTask = nil
      setupTask?.cancel()
      setupTask = nil
      if let analyzer = activeAnalyzer {
        activeAnalyzer = nil
        Task {
          await analyzer.cancelAndFinishNow()
        }
      }
    }
    cancelModernSession = cancelBlock

    setupTask = Task { [weak self] in
      guard let self else { return }
      do {
        if Task.isCancelled || stopped { return }
        let selected = try await self.resolveModernModule(for: locale)
        guard let selected else {
          self.queue.async {
            guard generation == self.sessionGeneration, !self.paused, !stopped else { return }
            self.listening = false
            self.cancelModernSession = nil
            self.listenLocked(generation: generation)
          }
          return
        }
        guard let analyzerFormat = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [selected.module]),
              let converter = AVAudioConverter(from: inputFormat, to: analyzerFormat) else {
          self.queue.async {
            guard generation == self.sessionGeneration, !self.paused, !stopped else { return }
            self.listening = false
            self.cancelModernSession = nil
            self.listenLocked(generation: generation)
          }
          return
        }
        let (stream, continuation) = AsyncStream.makeStream(of: AnalyzerInput.self)
        let analyzer = SpeechAnalyzer(modules: [selected.module])
        activeAnalyzer = analyzer
        activeContinuation = continuation

        let installed: Bool = self.queue.sync {
          guard generation == self.sessionGeneration, !self.paused, !stopped else { return false }
          self.setActiveAnalyzerSink { buffer in
            let ratio = analyzerFormat.sampleRate / buffer.format.sampleRate
            let capacity = max(AVAudioFrameCount(16), AVAudioFrameCount(ceil(Double(buffer.frameLength) * ratio)) + 16)
            guard let converted = AVAudioPCMBuffer(pcmFormat: analyzerFormat, frameCapacity: capacity) else { return }
            var err: NSError?
            var fed = false
            let status = converter.convert(to: converted, error: &err) { _, outStatus in
              if fed {
                outStatus.pointee = .noDataNow
                return nil
              }
              fed = true
              outStatus.pointee = .haveData
              return buffer
            }
            if status != .error && err == nil && converted.frameLength > 0 {
              continuation.yield(AnalyzerInput(buffer: converted))
            }
          }
          return true
        }
        if !installed {
          continuation.finish()
          await analyzer.cancelAndFinishNow()
          return
        }

        resultsTask = Task { [weak self] in
          guard let self else { return }
          do {
            for try await update in selected.results {
              if Task.isCancelled || stopped { break }
              self.queue.async {
                guard generation == self.sessionGeneration, !self.paused else { return }
                let piece = update.text.trimmingCharacters(in: .whitespacesAndNewlines)
                if piece.isEmpty {
                  if update.isFinal {
                    self.commitLastEmittedLocked()
                  }
                  return
                }
                let text = self.joined(piece)
                self.lastEmitted = text
                emit(["type": update.isFinal ? "final" : "partial", "text": text])
                if update.isFinal {
                  self.committed = text
                }
              }
            }
            if Task.isCancelled || stopped { return }
            self.queue.async {
              guard generation == self.sessionGeneration, !self.paused else { return }
              self.commitLastEmittedLocked()
              self.setActiveAnalyzerSink(nil)
              self.cancelModernSession = nil
              self.listening = false
              self.queue.asyncAfter(deadline: .now() + 0.05) {
                guard generation == self.sessionGeneration, !self.paused else { return }
                self.startTranscriptionLocked(generation: generation)
              }
            }
          } catch {
            if Task.isCancelled || stopped { return }
            self.queue.async {
              guard generation == self.sessionGeneration, !self.paused else { return }
              self.commitLastEmittedLocked()
              self.setActiveAnalyzerSink(nil)
              self.cancelModernSession?()
              self.cancelModernSession = nil
              self.listening = false
              self.listenLocked(generation: generation)
            }
          }
        }

        try await analyzer.start(inputSequence: stream)
      } catch {
        if Task.isCancelled || stopped { return }
        self.queue.async {
          guard generation == self.sessionGeneration, !self.paused else { return }
          self.commitLastEmittedLocked()
          self.setActiveAnalyzerSink(nil)
          self.cancelModernSession?()
          self.cancelModernSession = nil
          self.listening = false
          self.listenLocked(generation: generation)
        }
      }
    }
  }

  @available(macOS 26.0, *)
  private struct ModernModuleSelection {
    let module: any SpeechModule
    let results: AsyncThrowingStream<(text: String, isFinal: Bool), Error>
  }

  @available(macOS 26.0, *)
  private func resolveModernModule(for targetLocale: Locale) async throws -> ModernModuleSelection? {
    if let dLocale = await DictationTranscriber.supportedLocale(equivalentTo: targetLocale) {
      let installed = await DictationTranscriber.installedLocales
      let targetBcp = dLocale.identifier(.bcp47)
      if installed.contains(where: { $0.identifier(.bcp47) == targetBcp }) {
        let module = DictationTranscriber(locale: dLocale, preset: .progressiveLongDictation)
        let mapped = AsyncThrowingStream<(text: String, isFinal: Bool), Error> { cont in
          let reader = Task {
            do {
              for try await result in module.results {
                cont.yield((String(result.text.characters), result.isFinal))
              }
              cont.finish()
            } catch {
              cont.finish(throwing: error)
            }
          }
          cont.onTermination = { _ in reader.cancel() }
        }
        return ModernModuleSelection(module: module, results: mapped)
      }
    }

    if let sLocale = await SpeechTranscriber.supportedLocale(equivalentTo: targetLocale) {
      let installed = await SpeechTranscriber.installedLocales
      let targetBcp = sLocale.identifier(.bcp47)
      if installed.contains(where: { $0.identifier(.bcp47) == targetBcp }) {
        let module = SpeechTranscriber(locale: sLocale, preset: .progressiveTranscription)
        let mapped = AsyncThrowingStream<(text: String, isFinal: Bool), Error> { cont in
          let reader = Task {
            do {
              for try await result in module.results {
                cont.yield((String(result.text.characters), result.isFinal))
              }
              cont.finish()
            } catch {
              cont.finish(throwing: error)
            }
          }
          cont.onTermination = { _ in reader.cancel() }
        }
        return ModernModuleSelection(module: module, results: mapped)
      }
    }

    return nil
  }
  #endif

  private func listenLocked(generation: UInt64) {
    guard !paused, !listening, generation == sessionGeneration else { return }
    listening = true
    task?.cancel()
    let next = SFSpeechAudioBufferRecognitionRequest()
    next.shouldReportPartialResults = true
    next.taskHint = .dictation
    if recognizer.supportsOnDeviceRecognition {
      next.requiresOnDeviceRecognition = true
    }
    if #available(macOS 13, *) {
      next.addsPunctuation = true
    }
    request = next
    setActiveRequest(next)
    task = recognizer.recognitionTask(with: next) { [weak self] result, error in
      self?.queue.async {
        self?.handleLocked(generation: generation, result: result, error: error)
      }
    }
  }

  private func handleLocked(generation: UInt64, result: SFSpeechRecognitionResult?, error: Error?) {
    guard generation == sessionGeneration, !paused else { return }
    if let result {
      let piece = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
      if piece.isEmpty {
        if result.isFinal {
          commitLastEmittedLocked()
          scheduleRestartLocked(generation: generation)
          return
        }
      } else {
        let text = joined(piece)
        lastEmitted = text
        emit(["type": result.isFinal ? "final" : "partial", "text": text])
        if result.isFinal {
          committed = text
          scheduleRestartLocked(generation: generation)
          return
        }
      }
    }
    guard let error else { return }
    let ns = error as NSError
    if ns.code == 216 || ns.code == 301 { return }
    if ns.domain == "kAFAssistantErrorDomain" && (ns.code == 1110 || ns.code == 203 || ns.code == 209) {
      commitLastEmittedLocked()
      scheduleRestartLocked(generation: generation)
      return
    }
    emit(["type": "error", "message": ns.localizedDescription])
  }

  private func scheduleRestartLocked(generation: UInt64) {
    commitLastEmittedLocked()
    queue.asyncAfter(deadline: .now() + 0.02) {
      guard generation == self.sessionGeneration, !self.paused else { return }
      self.commitLastEmittedLocked()
      self.listening = false
      self.setActiveRequest(nil)
      self.task = nil
      self.request = nil
      self.listenLocked(generation: generation)
    }
  }

  private func joined(_ current: String) -> String {
    let piece = current.trimmingCharacters(in: .whitespacesAndNewlines)
    if piece.isEmpty { return committed }
    if committed.isEmpty { return piece }
    if committed.hasSuffix("\n") || committed.hasSuffix(" ") { return committed + piece }
    return committed + " " + piece
  }

  private func emitLevel(_ buffer: AVAudioPCMBuffer) {
    guard let samples = buffer.floatChannelData?.pointee else { return }
    let count = Int(buffer.frameLength)
    if count == 0 { return }
    let now = Date()
    if now.timeIntervalSince(lastLevel) < 0.1 { return }
    lastLevel = now
    var sum: Float = 0
    for index in 0..<count {
      let sample = samples[index]
      sum += sample * sample
    }
    let rms = sqrt(sum / Float(count))
    let level = min(1, max(0, Double(rms) * 8))
    emit(["type": "level", "value": level])
  }
}

let recognizer = SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
guard let recognizer, recognizer.isAvailable else {
  emit(["type": "error", "message": "Speech recognition is not available on this Mac."])
  exit(1)
}

func speechIsAllowed() -> Bool {
  let status = SFSpeechRecognizer.authorizationStatus()
  if status == .authorized { return true }
  if status != .notDetermined { return false }
  let auth = DispatchSemaphore(value: 0)
  var allowed = false
  SFSpeechRecognizer.requestAuthorization { next in
    allowed = next == .authorized
    auth.signal()
  }
  auth.wait()
  return allowed
}

func microphoneIsAllowed() -> Bool {
  guard #available(macOS 14, *) else { return true }
  switch AVAudioApplication.shared.recordPermission {
  case .granted:
    return true
  case .denied:
    return false
  case .undetermined:
    let mic = DispatchSemaphore(value: 0)
    var allowed = false
    AVAudioApplication.requestRecordPermission { granted in
      allowed = granted
      mic.signal()
    }
    mic.wait()
    return allowed
  @unknown default:
    return false
  }
}

guard speechIsAllowed() else {
  emit([
    "type": "error",
    "message": "Speech recognition is off. Allow it in System Settings, then try the mic again.",
    "openSettings": true,
    "settingsUrl": "x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition",
  ])
  exit(2)
}
guard microphoneIsAllowed() else {
  emit([
    "type": "error",
    "message": "The microphone is off. Allow it in System Settings, then try the mic again.",
    "openSettings": true,
    "settingsUrl": "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  ])
  exit(3)
}

let desk = DeskDictation(recognizer: recognizer)
DispatchQueue.global(qos: .userInitiated).async {
  while let line = readLine() {
    let command = line.trimmingCharacters(in: .whitespacesAndNewlines)
    if command == "start" || command.hasPrefix("start ") {
      DispatchQueue.main.async {
        do {
          try desk.start()
        } catch {
          emit(["type": "error", "message": error.localizedDescription])
        }
      }
    } else if command == "stop" {
      DispatchQueue.main.async {
        desk.pause()
      }
    }
  }
}
dispatchMain()
