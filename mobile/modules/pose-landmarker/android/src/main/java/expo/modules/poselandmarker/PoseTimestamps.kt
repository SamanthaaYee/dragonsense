package expo.modules.poselandmarker

/**
 * MediaPipe VIDEO mode rejects a timestamp that is not strictly greater than the previous one.
 * The NDJSON line keeps the rounded presentation time. Only the value passed to MediaPipe moves
 * forward, matching the iOS reader.
 */
internal object PoseTimestamps {
  fun mediaPipeTimestampMs(presentationMs: Long, previous: Long?): Long {
    if (previous != null && presentationMs <= previous) {
      return previous + 1
    }
    return presentationMs
  }
}
