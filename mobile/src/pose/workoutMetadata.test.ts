import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { SavedVideoRecording } from '@/camera/types.ts';

import { createWorkoutPoseCoordinator } from './workoutPoseCoordinator.ts';
import { buildWorkoutMetadata, parsePoseNdjson, POSE_TIMING_NOTE } from './workoutMetadata.ts';

const video: SavedVideoRecording = {
  uri: 'file:///Documents/videos/dragonsense-video-1-workout-1.mp4',
  filePath: '/Documents/videos/dragonsense-video-1-workout-1.mp4',
  workoutId: 'workout-1',
  width: 1920,
  height: 1080,
  fps: 60,
  startedAtMs: 1_000,
  recordingReadyAtMs: 1_180,
  stoppedAtMs: 4_000,
  durationMs: 2_500,
  finishReason: 'stopped',
};

const telemetry = {
  workoutId: 'workout-1',
  telemetryFileUri: 'file:///Documents/dragonsense-live-1-workout-1.ndjson',
  telemetryFileName: 'dragonsense-live-1-workout-1.ndjson',
  telemetryCaptureStartedAtMs: 900,
};

describe('pose ndjson', () => {
  it('keeps a frame with no pose and reads all landmark fields', () => {
    const text = [
      '{"frameIndex":0,"timestampMs":0,"landmarks":[{"x":0.5,"y":0.25,"z":-0.1,"visibility":0.9,"presence":null}]}',
      '{"frameIndex":1,"timestampMs":33,"landmarks":null}',
      '',
    ].join('\n');
    const frames = parsePoseNdjson(text);
    assert.equal(frames.length, 2);
    assert.equal(frames[0]?.landmarks?.length, 1);
    assert.equal(frames[0]?.landmarks?.[0]?.presence, null);
    assert.equal(frames[1]?.landmarks, null);
    assert.ok((frames[1]?.timestampMs ?? 0) > (frames[0]?.timestampMs ?? 0));
  });
});

describe('workout metadata', () => {
  it('points at the existing telemetry and video files and records both clocks', () => {
    const metadata = buildWorkoutMetadata({
      telemetry,
      video,
      pose: {
        workoutId: 'workout-1',
        poseFileUri: 'file:///Documents/workouts/workout-1/pose.ndjson',
        frameCount: 3,
        durationMs: 2_480,
        width: 1920,
        height: 1080,
        fps: 59.94,
      },
      poseError: null,
      completedAtMs: 5_000,
    });

    assert.equal(metadata.workoutId, 'workout-1');
    assert.equal(metadata.telemetryFileName, 'dragonsense-live-1-workout-1.ndjson');
    assert.equal(metadata.videoFileName, 'dragonsense-video-1-workout-1.mp4');
    assert.equal(metadata.poseFileName, 'pose.ndjson');
    assert.equal(metadata.videoStartRequestedAtMs, 1_000);
    assert.equal(metadata.videoRecordingReadyAtMs, 1_180);
    assert.equal(metadata.videoStartDelayMs, 180);
    assert.equal(metadata.telemetryCaptureStartedAtMs, 900);
    assert.equal(metadata.poseProcessingCompletedAtMs, 5_000);
    assert.equal(metadata.nominalFps, 59.94);
    assert.equal(metadata.videoDurationMs, 2_480);
    assert.equal(metadata.recordedDurationMs, 2_500);
    assert.equal(metadata.timingNote, POSE_TIMING_NOTE);
    assert.equal(JSON.stringify(metadata).includes('landmarks'), false);
  });

  it('processes a workout once both files are known, whichever arrives first', async () => {
    const written: string[] = [];
    const coordinator = createWorkoutPoseCoordinator({
      processVideo: async (videoUri, workoutId) => {
        assert.equal(videoUri, video.uri);
        assert.equal(workoutId, 'workout-1');
        return {
          workoutId,
          poseFileUri: 'file:///Documents/workouts/workout-1/pose.ndjson',
          frameCount: 2,
          durationMs: 2_480,
          width: 1920,
          height: 1080,
          fps: 60,
        };
      },
      writeMetadata: async (metadata) => {
        written.push(metadata.poseFileUri ?? '');
      },
      now: () => 5_000,
    });

    coordinator.noteVideo(video);
    assert.equal(written.length, 0);
    await coordinator.noteTelemetry(telemetry);
    await coordinator.noteTelemetry(telemetry);
    assert.deepEqual(written, ['file:///Documents/workouts/workout-1/pose.ndjson']);
  });
});
