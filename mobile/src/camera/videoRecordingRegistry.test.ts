import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { publishSavedVideo, registerVideoRecording, startVideoRecording, stopVideoRecording, subscribeSavedVideo } from './videoRecordingRegistry.ts';
import type { SavedVideoRecording } from './types.ts';

const saved: SavedVideoRecording = {
  uri: 'file:///Documents/videos/clip.mp4',
  filePath: '/Documents/videos/clip.mp4',
  workoutId: 'workout-1',
  width: 1080,
  height: 1920,
  fps: 30,
  startedAtMs: 10,
  recordingReadyAtMs: 12,
  stoppedAtMs: 20,
  durationMs: 10,
  finishReason: 'stopped',
};

async function assertRejects(run: () => Promise<unknown>): Promise<void> {
  let rejected = false;
  try {
    await run();
  } catch {
    rejected = true;
  }
  assert.equal(rejected, true);
}

describe('video recording registry', () => {
  it('starts and stops only while a camera recorder is registered', async () => {
    await assertRejects(() => startVideoRecording());
    let started = 0;
    const unregister = registerVideoRecording({
      start: async (workoutId) => {
        started += 1;
        assert.equal(workoutId, 'workout-1');
      },
      stop: async () => saved,
    });
    await startVideoRecording('workout-1');
    assert.equal(started, 1);
    assert.equal(await stopVideoRecording(), saved);
    unregister();
    await assertRejects(() => stopVideoRecording());
  });

  it('publishes a saved video once', () => {
    const seen: string[] = [];
    const unsubscribe = subscribeSavedVideo((video) => seen.push(video.workoutId));
    publishSavedVideo(saved);
    publishSavedVideo(saved);
    unsubscribe();
    assert.deepEqual(seen, ['workout-1']);
  });
});
