import ExpoModulesCore
import MediaPipeTasksVision
import UIKit

final class PoseDetectionException: GenericException<String> {
  override var reason: String { param }
}

private struct PoseLandmarkRecord: Record {
  @Field var x: Double = 0
  @Field var y: Double = 0
  @Field var z: Double = 0
  @Field var visibility: Double? = nil
  @Field var presence: Double? = nil
}

private struct StillPoseResult: Record {
  @Field var poseDetected: Bool = false
  @Field var landmarkCount: Int = 0
  @Field var landmarks: [PoseLandmarkRecord]? = nil
}

struct PoseProcessingResult: Record {
  @Field var workoutId: String = ""
  @Field var poseFileUri: String = ""
  @Field var frameCount: Int = 0
  @Field var durationMs: Double = 0
  @Field var width: Int = 0
  @Field var height: Int = 0
  @Field var fps: Double = 0
}

public class PoseDetectionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PoseDetection")

    AsyncFunction("detectPoseInImage") { (imageUri: String) -> StillPoseResult in
      try PoseRuntime.detectStillImage(imageUri: imageUri)
    }

    AsyncFunction("processVideo") { (videoUri: String, workoutId: String) async throws -> PoseProcessingResult in
      guard let documents = self.appContext?.config.documentDirectory else {
        throw PoseDetectionException("The document directory is unavailable.")
      }
      return try VideoPoseProcessor.process(
        videoUri: videoUri,
        workoutId: workoutId,
        documents: documents
      )
    }
  }
}

enum PoseRuntime {
  static func modelPath() throws -> String {
    if let path = Bundle.main.path(forResource: "pose_landmarker_full", ofType: "task") {
      return path
    }
    if let path = Bundle(for: PoseDetectionModule.self).path(forResource: "pose_landmarker_full", ofType: "task") {
      return path
    }
    throw PoseDetectionException("pose_landmarker_full.task is not in the app bundle.")
  }

  static func makeLandmarker(mode: RunningMode) throws -> PoseLandmarker {
    let options = PoseLandmarkerOptions()
    options.baseOptions.modelAssetPath = try modelPath()
    options.baseOptions.delegate = .CPU
    options.runningMode = mode
    options.numPoses = 1
    options.outputSegmentationMasks = false
    options.minPoseDetectionConfidence = 0.5
    options.minPosePresenceConfidence = 0.5
    options.minTrackingConfidence = 0.5
    return try PoseLandmarker(options: options)
  }

  static func detectStillImage(imageUri: String) throws -> StillPoseResult {
    let url = try fileURL(from: imageUri)
    guard let image = UIImage(contentsOfFile: url.path) else {
      throw PoseDetectionException("Could not read the image at \(url.path).")
    }
    let mpImage = try MPImage(uiImage: image)
    let result = try makeLandmarker(mode: .image).detect(image: mpImage)
    guard let pose = result.landmarks.first, !pose.isEmpty else {
      return StillPoseResult()
    }
    var still = StillPoseResult()
    still.poseDetected = true
    still.landmarkCount = pose.count
    still.landmarks = pose.map(landmarkRecord)
    return still
  }

  static func landmarkRecord(_ landmark: NormalizedLandmark) -> PoseLandmarkRecord {
    var record = PoseLandmarkRecord()
    record.x = Double(landmark.x)
    record.y = Double(landmark.y)
    record.z = Double(landmark.z)
    record.visibility = landmark.visibility?.doubleValue
    record.presence = landmark.presence?.doubleValue
    return record
  }

  static func landmarkJSON(_ landmark: NormalizedLandmark) -> [String: Any] {
    [
      "x": Double(landmark.x),
      "y": Double(landmark.y),
      "z": Double(landmark.z),
      "visibility": landmark.visibility.map { $0.doubleValue } ?? NSNull(),
      "presence": landmark.presence.map { $0.doubleValue } ?? NSNull(),
    ]
  }

  static func fileURL(from uri: String) throws -> URL {
    if uri.hasPrefix("file:") {
      guard let url = URL(string: uri), url.isFileURL else {
        throw PoseDetectionException("The video URI is not a local file.")
      }
      return url
    }
    return URL(fileURLWithPath: uri)
  }

  static func validatedWorkoutId(_ workoutId: String) throws -> String {
    let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
    if workoutId.isEmpty || workoutId.unicodeScalars.contains(where: { !allowed.contains($0) }) {
      throw PoseDetectionException("The workout id can only contain letters, numbers, hyphens, and underscores.")
    }
    return workoutId
  }
}
