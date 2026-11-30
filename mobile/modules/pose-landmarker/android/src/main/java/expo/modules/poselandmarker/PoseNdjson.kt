package expo.modules.poselandmarker

import org.json.JSONArray
import org.json.JSONObject

internal data class PoseLandmarkValue(
  val x: Double,
  val y: Double,
  val z: Double,
  val visibility: Double?,
  val presence: Double?,
)

/** One NDJSON line. The caller writes it and drops it; this does not retain frames. */
internal object PoseNdjson {
  fun line(frameIndex: Int, timestampMs: Long, landmarks: List<PoseLandmarkValue>?): String {
    val frame = JSONObject()
    frame.put("frameIndex", frameIndex)
    frame.put("timestampMs", timestampMs)
    if (landmarks == null) {
      frame.put("landmarks", JSONObject.NULL)
    } else {
      val array = JSONArray()
      for (landmark in landmarks) {
        val point = JSONObject()
        point.put("x", landmark.x)
        point.put("y", landmark.y)
        point.put("z", landmark.z)
        point.put("visibility", landmark.visibility ?: JSONObject.NULL)
        point.put("presence", landmark.presence ?: JSONObject.NULL)
        array.put(point)
      }
      frame.put("landmarks", array)
    }
    return frame.toString()
  }
}
