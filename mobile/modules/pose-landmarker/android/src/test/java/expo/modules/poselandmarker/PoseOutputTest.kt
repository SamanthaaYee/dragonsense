package expo.modules.poselandmarker

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PoseTimestampsTest {
  @Test
  fun keepsIncreasingPresentationTimes() {
    val presentations = listOf(0L, 16L, 33L, 50L)
    var previous: Long? = null
    presentations.forEach { presentation ->
      val mediaPipe = PoseTimestamps.mediaPipeTimestampMs(presentation, previous)
      assertEquals(presentation, mediaPipe)
      previous = mediaPipe
    }
  }

  @Test
  fun bumpsOnlyTheMediaPipeTimestampWhenPresentationTimesRepeat() {
    val presentations = listOf(0L, 0L, 1L, 1L, 5L)
    val expected = listOf(0L, 1L, 2L, 3L, 5L)
    var previous: Long? = null
    presentations.forEachIndexed { index, presentation ->
      val mediaPipe = PoseTimestamps.mediaPipeTimestampMs(presentation, previous)
      assertEquals(expected[index], mediaPipe)
      assertTrue(previous == null || mediaPipe > previous!!)
      previous = mediaPipe
    }
  }
}

class PoseNdjsonTest {
  @Test
  fun writesNullLandmarksWithoutDroppingTheFrame() {
    val line = PoseNdjson.line(1, 33, null)
    val frame = JSONObject(line)
    assertEquals(1, frame.getInt("frameIndex"))
    assertEquals(33, frame.getLong("timestampMs"))
    assertTrue(frame.isNull("landmarks"))
  }

  @Test
  fun writesAllLandmarkScoresAndJsonNullForMissingOnes() {
    val line = PoseNdjson.line(
      0,
      0,
      listOf(PoseLandmarkValue(0.5, 0.25, -0.1, 0.9, null)),
    )
    val landmark = JSONObject(line).getJSONArray("landmarks").getJSONObject(0)
    assertEquals(0.5, landmark.getDouble("x"), 0.0)
    assertEquals(0.25, landmark.getDouble("y"), 0.0)
    assertEquals(-0.1, landmark.getDouble("z"), 0.0)
    assertEquals(0.9, landmark.getDouble("visibility"), 0.0)
    assertTrue(landmark.isNull("presence"))
    assertNull(landmark.opt("presence") as? Double)
  }

  @Test
  fun eachLineIsIndependent() {
    val first = PoseNdjson.line(0, 0, null)
    val second = PoseNdjson.line(1, 16, listOf(PoseLandmarkValue(1.0, 1.0, 0.0, null, null)))
    assertEquals(1, JSONObject(second).getJSONArray("landmarks").length())
    assertTrue(JSONObject(first).isNull("landmarks"))
  }
}
