package expo.modules.poselandmarker

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker.PoseLandmarkerOptions
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.util.Optional

internal const val MODEL_ASSET = "pose_landmarker_full.task"

class PoseLandmarkRecord : Record {
  @Field
  var x: Double = 0.0

  @Field
  var y: Double = 0.0

  @Field
  var z: Double = 0.0

  @Field
  var visibility: Double? = null

  @Field
  var presence: Double? = null
}

class StillPoseResult : Record {
  @Field
  var poseDetected: Boolean = false

  @Field
  var landmarkCount: Int = 0

  @Field
  var landmarks: List<PoseLandmarkRecord>? = null
}

class PoseProcessingResult : Record {
  @Field
  var workoutId: String = ""

  @Field
  var poseFileUri: String = ""

  @Field
  var frameCount: Int = 0

  @Field
  var durationMs: Double = 0.0

  @Field
  var width: Int = 0

  @Field
  var height: Int = 0

  @Field
  var fps: Double = 0.0
}

internal object PoseRuntime {
  fun requireModelAsset(context: Context) {
    try {
      context.assets.open(MODEL_ASSET).use { stream ->
        if (stream.read() == -1) {
          throw PoseDetectionException("$MODEL_ASSET is empty.")
        }
      }
    } catch (error: PoseDetectionException) {
      throw error
    } catch (error: Exception) {
      throw PoseDetectionException(
        "$MODEL_ASSET is not in the app assets. ${error.message ?: ""}".trim()
      )
    }
  }

  fun makeLandmarker(context: Context, mode: RunningMode): PoseLandmarker {
    requireModelAsset(context)
    val base = BaseOptions.builder()
      .setModelAssetPath(MODEL_ASSET)
      .setDelegate(Delegate.CPU)
      .build()
    val options = PoseLandmarkerOptions.builder()
      .setBaseOptions(base)
      .setRunningMode(mode)
      .setNumPoses(1)
      .setOutputSegmentationMasks(false)
      .setMinPoseDetectionConfidence(0.5f)
      .setMinPosePresenceConfidence(0.5f)
      .setMinTrackingConfidence(0.5f)
      .build()
    return try {
      PoseLandmarker.createFromOptions(context, options)
    } catch (error: Exception) {
      throw PoseDetectionException(error.message ?: "MediaPipe could not load the pose model.")
    }
  }

  fun detectStillImage(context: Context, imageUri: String): StillPoseResult {
    val file = fileFromUri(imageUri)
    if (!file.isFile) {
      throw PoseDetectionException("Could not read the image at ${file.path}.")
    }
    val decoded = BitmapFactory.decodeFile(file.path)
      ?: throw PoseDetectionException("Could not read the image at ${file.path}.")
    val bitmap = if (decoded.config == Bitmap.Config.ARGB_8888) {
      decoded
    } else {
      val copy = decoded.copy(Bitmap.Config.ARGB_8888, false)
        ?: throw PoseDetectionException("Could not read the image at ${file.path}.")
      decoded.recycle()
      copy
    }
    val landmarker = makeLandmarker(context, RunningMode.IMAGE)
    try {
      val image = BitmapImageBuilder(bitmap).build()
      try {
        val pose = landmarker.detect(image).landmarks().firstOrNull()?.takeIf { it.isNotEmpty() }
          ?: return StillPoseResult()
        val still = StillPoseResult()
        still.poseDetected = true
        still.landmarkCount = pose.size
        still.landmarks = pose.map(::landmarkRecord)
        return still
      } finally {
        image.close()
      }
    } finally {
      bitmap.recycle()
      landmarker.close()
    }
  }

  fun landmarkValue(landmark: NormalizedLandmark): PoseLandmarkValue {
    return PoseLandmarkValue(
      x = landmark.x().toDouble(),
      y = landmark.y().toDouble(),
      z = landmark.z().toDouble(),
      visibility = optionalScore(landmark.visibility()),
      presence = optionalScore(landmark.presence()),
    )
  }

  fun landmarkRecord(landmark: NormalizedLandmark): PoseLandmarkRecord {
    val value = landmarkValue(landmark)
    val record = PoseLandmarkRecord()
    record.x = value.x
    record.y = value.y
    record.z = value.z
    record.visibility = value.visibility
    record.presence = value.presence
    return record
  }

  fun fileFromUri(uri: String): File {
    if (uri.startsWith("file:")) {
      val path = Uri.parse(uri).path
        ?: throw PoseDetectionException("The video URI is not a local file.")
      return File(path)
    }
    if (uri.contains("://")) {
      throw PoseDetectionException("The video URI is not a local file.")
    }
    return File(uri)
  }

  fun validatedWorkoutId(workoutId: String): String {
    val allowed = workoutId.all { character ->
      character in 'a'..'z' || character in 'A'..'Z' || character in '0'..'9' || character == '-' || character == '_'
    }
    if (workoutId.isEmpty() || !allowed) {
      throw PoseDetectionException("The workout id can only contain letters, numbers, hyphens, and underscores.")
    }
    return workoutId
  }

  private fun optionalScore(value: Optional<Float>): Double? {
    return if (value.isPresent) value.get().toDouble() else null
  }
}
