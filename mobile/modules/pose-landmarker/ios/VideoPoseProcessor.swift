import AVFoundation
import ExpoModulesCore
import MediaPipeTasksVision

/**
 Decodes a saved MP4 and writes one pose record per frame.

 Frames are passed through as the decoder emits them. `preferredTransform` is not
 applied: this version assumes the recording was stored in the orientation we want
 to measure. Width and height are the track's original `naturalSize`.
 */
enum VideoPoseProcessor {
  private static let readerQueue = DispatchQueue(label: "com.dragonsense.pose-reader")

  static func process(videoUri: String, workoutId: String, documents: URL) async throws -> PoseProcessingResult {
    let videoURL = try PoseRuntime.fileURL(from: videoUri)
    let safeId = try PoseRuntime.validatedWorkoutId(workoutId)
    guard FileManager.default.fileExists(atPath: videoURL.path) else {
      throw PoseDetectionException("The video file does not exist.")
    }

    let directory = documents
      .appendingPathComponent("workouts", isDirectory: true)
      .appendingPathComponent(safeId, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let poseURL = directory.appendingPathComponent("pose.ndjson")

    let asset = AVURLAsset(url: videoURL)
    let duration = try await asset.load(.duration)
    guard let track = try await asset.loadTracks(withMediaType: .video).first else {
      throw PoseDetectionException("The video has no video track.")
    }
    async let sizeTask = track.load(.naturalSize)
    async let fpsTask = track.load(.nominalFrameRate)
    let size = try await sizeTask
    let fps = try await fpsTask

    return try await withCheckedThrowingContinuation { continuation in
      readerQueue.async {
        do {
          let result = try read(
            asset: asset,
            track: track,
            size: size,
            fps: fps,
            duration: duration,
            poseURL: poseURL,
            workoutId: safeId
          )
          continuation.resume(returning: result)
        } catch {
          continuation.resume(throwing: error)
        }
      }
    }
  }

  private static func read(
    asset: AVAsset,
    track: AVAssetTrack,
    size: CGSize,
    fps: Float,
    duration: CMTime,
    poseURL: URL,
    workoutId: String
  ) throws -> PoseProcessingResult {
    let width = Int(size.width.rounded())
    let height = Int(size.height.rounded())
    guard width > 0, height > 0 else {
      throw PoseDetectionException("The video track has no frame size.")
    }
    let durationSeconds = CMTimeGetSeconds(duration)
    guard durationSeconds.isFinite, durationSeconds >= 0 else {
      throw PoseDetectionException("The video duration is unavailable.")
    }

    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
    ])
    output.alwaysCopiesSampleData = false
    guard reader.canAdd(output) else {
      throw PoseDetectionException("The video track cannot be decoded.")
    }
    reader.add(output)
    guard reader.startReading() else {
      throw PoseDetectionException(reader.error?.localizedDescription ?? "The video reader could not start.")
    }

    let landmarker = try PoseRuntime.makeLandmarker(mode: .video)
    FileManager.default.createFile(atPath: poseURL.path, contents: nil)
    let handle = try FileHandle(forWritingTo: poseURL)
    var succeeded = false
    defer {
      try? handle.close()
      if !succeeded {
        try? FileManager.default.removeItem(at: poseURL)
      }
    }

    var frameIndex = 0
    var previousMediaPipeTimestamp: Int?
    while reader.status == .reading {
      guard let sample = output.copyNextSampleBuffer() else { break }
      let timestampMs = try presentationTimestampMs(sample, frameIndex: frameIndex)
      var mediaPipeTimestamp = timestampMs
      if let previous = previousMediaPipeTimestamp, mediaPipeTimestamp <= previous {
        mediaPipeTimestamp = previous + 1
      }
      previousMediaPipeTimestamp = mediaPipeTimestamp

      let landmarks = try landmarksJSON(
        sample: sample,
        landmarker: landmarker,
        timestampMs: mediaPipeTimestamp,
        frameIndex: frameIndex
      )
      try writeFrame(
        handle: handle,
        frameIndex: frameIndex,
        timestampMs: timestampMs,
        landmarks: landmarks
      )
      frameIndex += 1
    }

    if reader.status == .failed {
      throw PoseDetectionException(reader.error?.localizedDescription ?? "The video reader failed.")
    }
    try handle.synchronize()
    succeeded = true

    var processed = PoseProcessingResult()
    processed.workoutId = workoutId
    processed.poseFileUri = poseURL.absoluteString
    processed.frameCount = frameIndex
    processed.durationMs = durationSeconds * 1000
    processed.width = width
    processed.height = height
    processed.fps = Double(fps)
    return processed
  }

  private static func landmarksJSON(
    sample: CMSampleBuffer,
    landmarker: PoseLandmarker,
    timestampMs: Int,
    frameIndex: Int
  ) throws -> Any {
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sample) else {
      return NSNull()
    }
    let format = CVPixelBufferGetPixelFormatType(pixelBuffer)
    guard format == kCVPixelFormatType_32BGRA else {
      throw PoseDetectionException("Frame \(frameIndex) is not 32BGRA, which MediaPipe requires for a pixel buffer.")
    }
    let image = try MPImage(pixelBuffer: pixelBuffer)
    let result = try landmarker.detect(videoFrame: image, timestampInMilliseconds: timestampMs)
    guard let pose = result.landmarks.first, !pose.isEmpty else {
      return NSNull()
    }
    return pose.map(PoseRuntime.landmarkJSON)
  }

  private static func presentationTimestampMs(_ sample: CMSampleBuffer, frameIndex: Int) throws -> Int {
    let time = CMSampleBufferGetPresentationTimeStamp(sample)
    guard time.isValid else {
      throw PoseDetectionException("Frame \(frameIndex) has no presentation timestamp.")
    }
    let seconds = CMTimeGetSeconds(time)
    guard seconds.isFinite else {
      throw PoseDetectionException("Frame \(frameIndex) has a presentation timestamp that is not finite.")
    }
    return Int((seconds * 1000).rounded())
  }

  private static func writeFrame(
    handle: FileHandle,
    frameIndex: Int,
    timestampMs: Int,
    landmarks: Any
  ) throws {
    let object: [String: Any] = [
      "frameIndex": frameIndex,
      "timestampMs": timestampMs,
      "landmarks": landmarks,
    ]
    let data = try JSONSerialization.data(withJSONObject: object, options: [])
    try handle.write(contentsOf: data)
    try handle.write(contentsOf: Data([0x0A]))
  }
}
