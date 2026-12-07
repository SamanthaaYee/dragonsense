package expo.modules.poselandmarker

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageFormat
import android.media.Image
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import java.io.File
import java.io.OutputStreamWriter
import java.nio.charset.StandardCharsets
import kotlin.math.roundToInt

/**
 * Decodes a saved video one frame at a time and writes one pose line per frame.
 *
 * The stored sample is used as-is. Rotation metadata is not applied. Width and height are the
 * decoded crop size, which is the image MediaPipe sees.
 */
internal object VideoPoseProcessor {
  fun process(
    context: Context,
    videoUri: String,
    workoutId: String,
    documents: File,
  ): PoseProcessingResult {
    val videoFile = PoseRuntime.fileFromUri(videoUri)
    val safeId = PoseRuntime.validatedWorkoutId(workoutId)
    if (!videoFile.isFile) {
      throw PoseDetectionException("The video file does not exist.")
    }

    val directory = File(File(documents, "workouts"), safeId)
    if (!directory.isDirectory && !directory.mkdirs()) {
      throw PoseDetectionException("Could not create the workout directory.")
    }
    val poseFile = File(directory, "pose.ndjson")
    if (poseFile.exists() && !poseFile.delete()) {
      throw PoseDetectionException("Could not replace the existing pose file.")
    }

    val extractor = MediaExtractor()
    try {
      extractor.setDataSource(videoFile.absolutePath)
    } catch (error: Exception) {
      extractor.release()
      throw PoseDetectionException(error.message ?: "The video could not be opened.")
    }

    val trackIndex = (0 until extractor.trackCount).firstOrNull { index ->
      extractor.getTrackFormat(index).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true
    }
    if (trackIndex == null) {
      extractor.release()
      throw PoseDetectionException("The video has no video track.")
    }
    extractor.selectTrack(trackIndex)
    val format = extractor.getTrackFormat(trackIndex)
    val widthHint: Int
    val heightHint: Int
    val durationMs: Double
    val fps: Double
    val mime: String
    try {
      widthHint = positiveDimension(format, MediaFormat.KEY_WIDTH, "width")
      heightHint = positiveDimension(format, MediaFormat.KEY_HEIGHT, "height")
      if (!format.containsKey(MediaFormat.KEY_DURATION)) {
        throw PoseDetectionException("The video duration is unavailable.")
      }
      durationMs = format.getLong(MediaFormat.KEY_DURATION) / 1000.0
      if (durationMs < 0) {
        throw PoseDetectionException("The video duration is unavailable.")
      }
      fps = frameRate(format)
      mime = format.getString(MediaFormat.KEY_MIME)
        ?: throw PoseDetectionException("The video track cannot be decoded.")
    } catch (error: PoseDetectionException) {
      extractor.release()
      throw error
    } catch (error: Exception) {
      extractor.release()
      throw PoseDetectionException(error.message ?: "The video could not be opened.")
    }
    val codec = try {
      MediaCodec.createDecoderByType(mime)
    } catch (error: Exception) {
      extractor.release()
      throw PoseDetectionException(error.message ?: "The video track cannot be decoded.")
    }

    var landmarker: PoseLandmarker? = null
    var writer: OutputStreamWriter? = null
    var succeeded = false
    try {
      codec.configure(format, null, null, 0)
      codec.start()
      landmarker = PoseRuntime.makeLandmarker(context, RunningMode.VIDEO)
      writer = OutputStreamWriter(poseFile.outputStream(), StandardCharsets.UTF_8)
      val decoded = decode(
        extractor = extractor,
        codec = codec,
        landmarker = landmarker,
        writer = writer,
        widthHint = widthHint,
        heightHint = heightHint,
      )
      writer.flush()
      succeeded = true
      val result = PoseProcessingResult()
      result.workoutId = safeId
      result.poseFileUri = poseFile.toURI().toString()
      result.frameCount = decoded.frameCount
      result.durationMs = durationMs
      result.width = decoded.width
      result.height = decoded.height
      result.fps = fps
      return result
    } catch (error: PoseDetectionException) {
      throw error
    } catch (error: Exception) {
      throw PoseDetectionException(error.message ?: "The video reader failed.")
    } finally {
      try {
        writer?.close()
      } catch (_: Exception) {
      }
      try {
        landmarker?.close()
      } catch (_: Exception) {
      }
      try {
        codec.stop()
      } catch (_: Exception) {
      }
      codec.release()
      extractor.release()
      if (!succeeded) {
        poseFile.delete()
      }
    }
  }

  private data class DecodedVideo(
    val frameCount: Int,
    val width: Int,
    val height: Int,
  )

  private fun decode(
    extractor: MediaExtractor,
    codec: MediaCodec,
    landmarker: PoseLandmarker,
    writer: OutputStreamWriter,
    widthHint: Int,
    heightHint: Int,
  ): DecodedVideo {
    val bufferInfo = MediaCodec.BufferInfo()
    var inputDone = false
    var outputDone = false
    var frameIndex = 0
    var previousMediaPipeTimestamp: Long? = null
    var width = widthHint
    var height = heightHint
    var sawBitmap = false
    var stalls = 0

    while (!outputDone) {
      if (!inputDone) {
        val inputIndex = codec.dequeueInputBuffer(50_000)
        if (inputIndex >= 0) {
          val buffer = codec.getInputBuffer(inputIndex)
            ?: throw PoseDetectionException("The video decoder lost an input buffer.")
          val sampleSize = extractor.readSampleData(buffer, 0)
          if (sampleSize < 0) {
            codec.queueInputBuffer(inputIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            inputDone = true
          } else {
            val sampleTime = extractor.sampleTime
            codec.queueInputBuffer(inputIndex, 0, sampleSize, sampleTime, 0)
            extractor.advance()
          }
        }
      }

      val outputIndex = codec.dequeueOutputBuffer(bufferInfo, 50_000)
      when {
        outputIndex == MediaCodec.INFO_TRY_AGAIN_LATER -> {
          stalls += 1
          if (inputDone && stalls > 100) {
            throw PoseDetectionException("The video decoder stopped before the end of the file.")
          }
        }
        outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED ||
          outputIndex == MediaCodec.INFO_OUTPUT_BUFFERS_CHANGED -> {
          stalls = 0
        }
        outputIndex >= 0 -> {
          stalls = 0
          val endOfStream = bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
          val config = bufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
          if (!config && bufferInfo.size > 0) {
            writeDecodedFrame(
              codec = codec,
              outputIndex = outputIndex,
              bufferInfo = bufferInfo,
              landmarker = landmarker,
              writer = writer,
              frameIndex = frameIndex,
              previousMediaPipeTimestamp = previousMediaPipeTimestamp,
              onBitmap = { bitmap ->
                if (!sawBitmap) {
                  width = bitmap.width
                  height = bitmap.height
                  sawBitmap = true
                }
              },
              onTimestamp = { mediaPipeTimestamp ->
                previousMediaPipeTimestamp = mediaPipeTimestamp
              },
            )
            frameIndex += 1
          } else {
            codec.releaseOutputBuffer(outputIndex, false)
          }
          if (endOfStream) outputDone = true
        }
      }
    }
    return DecodedVideo(frameIndex, width, height)
  }

  private fun writeDecodedFrame(
    codec: MediaCodec,
    outputIndex: Int,
    bufferInfo: MediaCodec.BufferInfo,
    landmarker: PoseLandmarker,
    writer: OutputStreamWriter,
    frameIndex: Int,
    previousMediaPipeTimestamp: Long?,
    onBitmap: (Bitmap) -> Unit,
    onTimestamp: (Long) -> Unit,
  ) {
    var image: Image? = null
    var released = false
    try {
      image = codec.getOutputImage(outputIndex)
        ?: throw PoseDetectionException("Frame $frameIndex could not be decoded.")
      val bitmap = yuvToBitmap(image, frameIndex)
      image.close()
      image = null
      codec.releaseOutputBuffer(outputIndex, false)
      released = true
      try {
        onBitmap(bitmap)
        val presentationMs = presentationTimestampMs(bufferInfo.presentationTimeUs, frameIndex)
        val mediaPipeTimestamp = PoseTimestamps.mediaPipeTimestampMs(presentationMs, previousMediaPipeTimestamp)
        onTimestamp(mediaPipeTimestamp)
        val mpImage = BitmapImageBuilder(bitmap).build()
        val landmarks = try {
          val pose = landmarker.detectForVideo(mpImage, mediaPipeTimestamp)
            .landmarks()
            .firstOrNull()
            ?.takeIf { it.isNotEmpty() }
          pose?.map(PoseRuntime::landmarkValue)
        } finally {
          mpImage.close()
        }
        writer.write(PoseNdjson.line(frameIndex, presentationMs, landmarks))
        writer.write("\n")
        writer.flush()
      } finally {
        bitmap.recycle()
      }
    } finally {
      image?.close()
      if (!released) codec.releaseOutputBuffer(outputIndex, false)
    }
  }

  private fun presentationTimestampMs(presentationTimeUs: Long, frameIndex: Int): Long {
    if (presentationTimeUs < 0) {
      throw PoseDetectionException("Frame $frameIndex has no presentation timestamp.")
    }
    return (presentationTimeUs / 1000.0).roundToInt().toLong()
  }

  private fun yuvToBitmap(image: Image, frameIndex: Int): Bitmap {
    if (image.format != ImageFormat.YUV_420_888) {
      throw PoseDetectionException("Frame $frameIndex is not YUV_420_888.")
    }
    val crop = image.cropRect
    val width = if (crop.width() > 0) crop.width() else image.width
    val height = if (crop.height() > 0) crop.height() else image.height
    if (width <= 0 || height <= 0) {
      throw PoseDetectionException("Frame $frameIndex has no frame size.")
    }
    val yPlane = image.planes[0]
    val uPlane = image.planes[1]
    val vPlane = image.planes[2]
    val yBuffer = yPlane.buffer
    val uBuffer = uPlane.buffer
    val vBuffer = vPlane.buffer
    val pixels = IntArray(width * height)
    val offsetX = crop.left
    val offsetY = crop.top
    for (row in 0 until height) {
      val sourceRow = row + offsetY
      for (col in 0 until width) {
        val sourceCol = col + offsetX
        val ySample = yBuffer.get(sourceRow * yPlane.rowStride + sourceCol).toInt() and 0xFF
        val uvIndexU = (sourceRow / 2) * uPlane.rowStride + (sourceCol / 2) * uPlane.pixelStride
        val uvIndexV = (sourceRow / 2) * vPlane.rowStride + (sourceCol / 2) * vPlane.pixelStride
        val uSample = uBuffer.get(uvIndexU).toInt() and 0xFF
        val vSample = vBuffer.get(uvIndexV).toInt() and 0xFF
        // Limited-range BT.709. The recorded videos are labeled that way.
        val y = (ySample - 16) * 255.0 / 219.0
        val u = (uSample - 128) * 255.0 / 224.0
        val v = (vSample - 128) * 255.0 / 224.0
        val r = (y + 1.5748 * v).roundToInt().coerceIn(0, 255)
        val g = (y - 0.1873 * u - 0.4681 * v).roundToInt().coerceIn(0, 255)
        val b = (y + 1.8556 * u).roundToInt().coerceIn(0, 255)
        pixels[row * width + col] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
      }
    }
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    bitmap.setPixels(pixels, 0, width, 0, 0, width, height)
    return bitmap
  }

  private fun positiveDimension(format: MediaFormat, key: String, label: String): Int {
    if (!format.containsKey(key)) {
      throw PoseDetectionException("The video track has no frame size.")
    }
    val value = format.getInteger(key)
    if (value <= 0) {
      throw PoseDetectionException("The video track has no $label.")
    }
    return value
  }

  private fun frameRate(format: MediaFormat): Double {
    if (!format.containsKey(MediaFormat.KEY_FRAME_RATE)) return 0.0
    return try {
      format.getInteger(MediaFormat.KEY_FRAME_RATE).toDouble()
    } catch (_: Exception) {
      format.getFloat(MediaFormat.KEY_FRAME_RATE).toDouble()
    }
  }
}
