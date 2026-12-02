import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { idleRecordingState } from './videoRecordingController.ts';
import {
  VIDEO_CAMERA_BLOCKED,
  VIDEO_MISSED_BEFORE_CAMERA,
  VIDEO_WAITING_FOR_CAMERA,
  isVideoCloseLocked,
  videoOverlayDetail,
} from './previewStatus.ts';

describe('isVideoCloseLocked', () => {
  it('keeps the preview open while video is starting, recording, or saving', () => {
    assert.equal(isVideoCloseLocked('idle'), false);
    assert.equal(isVideoCloseLocked('starting'), true);
    assert.equal(isVideoCloseLocked('recording'), true);
    assert.equal(isVideoCloseLocked('stopping'), true);
  });
});

describe('videoOverlayDetail', () => {
  it('says the workout is waiting when running starts before the camera is ready', () => {
    assert.equal(videoOverlayDetail({
      capturePhase: 'recording',
      video: idleRecordingState,
      sessionReady: false,
      cameraBlocked: false,
      missedNotice: null,
    }), VIDEO_WAITING_FOR_CAMERA);
  });

  it('does not replace an active recording with the waiting message', () => {
    assert.equal(videoOverlayDetail({
      capturePhase: 'recording',
      video: { status: 'recording', error: null, lastSaved: null },
      sessionReady: true,
      cameraBlocked: false,
      missedNotice: null,
    }), 'Recording');
  });

  it('shows a missed video after the workout ends before the camera was ready', () => {
    assert.equal(videoOverlayDetail({
      capturePhase: 'idle',
      video: idleRecordingState,
      sessionReady: false,
      cameraBlocked: false,
      missedNotice: VIDEO_MISSED_BEFORE_CAMERA,
    }), VIDEO_MISSED_BEFORE_CAMERA);
  });

  it('says a running workout is not being recorded when the camera cannot be used', () => {
    assert.equal(videoOverlayDetail({
      capturePhase: 'recording',
      video: idleRecordingState,
      sessionReady: false,
      cameraBlocked: true,
      missedNotice: null,
    }), VIDEO_CAMERA_BLOCKED);
  });
});
