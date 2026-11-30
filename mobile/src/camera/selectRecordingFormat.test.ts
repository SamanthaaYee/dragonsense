import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isFullHd, selectRecordingFormat } from './selectRecordingFormat.ts';
import type { VerifiedVideoMode } from './types.ts';

const fullHd60: VerifiedVideoMode = { width: 1920, height: 1080, fps: 60 };
const fullHd30Portrait: VerifiedVideoMode = { width: 1080, height: 1920, fps: 30 };

describe('isFullHd', () => {
  it('accepts 1080p in either orientation', () => {
    assert.equal(isFullHd({ width: 1920, height: 1080 }), true);
    assert.equal(isFullHd({ width: 1080, height: 1920 }), true);
  });

  it('rejects nearby sizes', () => {
    assert.equal(isFullHd({ width: 1920, height: 1088 }), false);
    assert.equal(isFullHd({ width: 1280, height: 720 }), false);
    assert.equal(isFullHd({ width: 3840, height: 2160 }), false);
  });
});

describe('selectRecordingFormat', () => {
  it('prefers 1080p at 60 FPS when both qualifying modes were verified', () => {
    const selected = selectRecordingFormat([fullHd30Portrait, fullHd60]);
    assert.deepEqual(selected, { available: true, width: 1920, height: 1080, fps: 60 });
  });

  it('uses 1080p at 30 FPS when 60 FPS was not verified', () => {
    const selected = selectRecordingFormat([fullHd30Portrait]);
    assert.deepEqual(selected, { available: true, width: 1080, height: 1920, fps: 30 });
  });

  it('does not treat separate 1080p and 60 FPS support as a combined mode', () => {
    const selected = selectRecordingFormat([
      { width: 3840, height: 2160, fps: 30 },
      { width: 1280, height: 720, fps: 60 },
    ]);
    assert.deepEqual(selected, { available: false });
  });

  it('rejects 1080p below 30 FPS and frame rates above 60 that are not 1080p', () => {
    const selected = selectRecordingFormat([
      { width: 1920, height: 1080, fps: 24 },
      { width: 1280, height: 720, fps: 120 },
    ]);
    assert.deepEqual(selected, { available: false });
  });

  it('is unavailable when no mode was verified', () => {
    assert.deepEqual(selectRecordingFormat([]), { available: false });
  });
});
