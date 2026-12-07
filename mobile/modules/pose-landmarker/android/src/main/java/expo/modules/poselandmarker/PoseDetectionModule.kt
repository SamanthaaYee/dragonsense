package expo.modules.poselandmarker

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PoseDetectionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PoseDetection")

    AsyncFunction("detectPoseInImage") { imageUri: String ->
      val context = appContext.reactContext
        ?: throw PoseDetectionException("The Android context is unavailable.")
      PoseRuntime.detectStillImage(context, imageUri)
    }

    AsyncFunction("processVideo") { videoUri: String, workoutId: String ->
      val documents = appContext.persistentFilesDirectory
      val context = appContext.reactContext
        ?: throw PoseDetectionException("The Android context is unavailable.")
      VideoPoseProcessor.process(context, videoUri, workoutId, documents)
    }
  }
}
