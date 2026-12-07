import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleRoot = join(dirname(fileURLToPath(import.meta.url)), '../../modules/pose-landmarker');

function readModule(path: string): string {
  return readFileSync(join(moduleRoot, path), 'utf8');
}

/** Same rule as PoseTimestamps.mediaPipeTimestampMs. NDJSON keeps the original value. */
function mediaPipeTimestampMs(presentationMs: number, previous: number | null): number {
  if (previous !== null && presentationMs <= previous) return previous + 1;
  return presentationMs;
}

describe('android pose module contract', () => {
  it('passes strictly increasing timestamps to MediaPipe and keeps the presentation time', () => {
    const presentations = [0, 0, 1, 1, 5];
    const mediaPipe: number[] = [];
    let previous: number | null = null;
    for (const presentation of presentations) {
      const timestamp = mediaPipeTimestampMs(presentation, previous);
      mediaPipe.push(timestamp);
      previous = timestamp;
    }
    assert.deepEqual(presentations, [0, 0, 1, 1, 5]);
    assert.deepEqual(mediaPipe, [0, 1, 2, 3, 5]);
    assert.ok(mediaPipe.every((timestamp, index) => index === 0 || timestamp > mediaPipe[index - 1]!));
  });

  it('pins MediaPipe Tasks Vision 1.2.3 and the packaged model', () => {
    const gradle = readModule('android/build.gradle');
    const config = readModule('expo-module.config.json');
    const runtime = readModule('android/src/main/java/expo/modules/poselandmarker/PoseRuntime.kt');
    assert.match(gradle, /com\.google\.mediapipe:tasks-vision:1\.2\.3/);
    assert.match(gradle, /assets\.srcDirs/);
    assert.match(config, /expo\.modules\.poselandmarker\.PoseDetectionModule/);
    assert.match(config, /"apple"/);
    assert.match(runtime, /pose_landmarker_full\.task/);
    assert.match(runtime, /Delegate\.CPU/);
    assert.match(runtime, /RunningMode\.IMAGE/);
    assert.match(runtime, /setNumPoses\(1\)/);
    assert.match(runtime, /setOutputSegmentationMasks\(false\)/);
    assert.match(runtime, /setMinPoseDetectionConfidence\(0\.5f\)/);
    assert.match(runtime, /setMinPosePresenceConfidence\(0\.5f\)/);
    assert.match(runtime, /setMinTrackingConfidence\(0\.5f\)/);
  });

  it('decodes one frame at a time and preserves the presentation timestamp in NDJSON', () => {
    const processor = readModule('android/src/main/java/expo/modules/poselandmarker/VideoPoseProcessor.kt');
    const ndjson = readModule('android/src/main/java/expo/modules/poselandmarker/PoseNdjson.kt');
    const timestamps = readModule('android/src/main/java/expo/modules/poselandmarker/PoseTimestamps.kt');
    assert.match(processor, /MediaExtractor/);
    assert.match(processor, /MediaCodec/);
    assert.match(processor, /presentationTimeUs/);
    assert.match(processor, /detectForVideo/);
    assert.match(processor, /RunningMode\.VIDEO/);
    assert.match(processor, /\(ySample - 16\) \* 255\.0 \/ 219\.0/);
    assert.match(processor, /1\.5748 \* v/);
    assert.match(processor, /0\.1873 \* u - 0\.4681 \* v/);
    assert.match(processor, /1\.8556 \* u/);
    assert.doesNotMatch(processor, /EXPORT_DEBUG_FRAMES/);
    assert.doesNotMatch(processor, /1\.402 \* v/);
    assert.match(processor, /bitmap\.recycle\(\)/);
    assert.match(processor, /pose\.ndjson/);
    assert.doesNotMatch(processor, /KEY_ROTATION/);
    assert.doesNotMatch(processor, /mutableListOf|ArrayList|mutableMapOf/);
    assert.match(timestamps, /presentationMs <= previous/);
    assert.match(timestamps, /previous \+ 1/);
    assert.match(ndjson, /JSONObject\.NULL/);
    assert.match(ndjson, /"frameIndex"/);
    assert.match(ndjson, /"timestampMs"/);
    assert.match(ndjson, /"landmarks"/);
    assert.match(ndjson, /"visibility"/);
    assert.match(ndjson, /"presence"/);
  });

  it('keeps the TypeScript native function names', () => {
    const source = readModule('src/index.ts');
    assert.match(source, /detectPoseInImage\(imageUri: string\)/);
    assert.match(source, /processVideo\(videoUri: string, workoutId: string\)/);
    assert.match(source, /requireNativeModule<PoseDetectionModule>\('PoseDetection'\)/);
  });
});
