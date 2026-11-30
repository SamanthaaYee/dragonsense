import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildVideoFileTarget, filesystemPathFromUri, videoFileName } from './videoFile.ts';

describe('video file paths', () => {
  it('strips the file URI scheme and decodes the filesystem path', () => {
    assert.equal(
      filesystemPathFromUri('file:///var/mobile/Documents/videos/side%20view.mp4'),
      '/var/mobile/Documents/videos/side view.mp4',
    );
  });

  it('keeps recordings under the app documents videos directory', () => {
    const target = buildVideoFileTarget('file:///var/mobile/Documents', 1_736_000_000_000, 'clip 1');
    assert.equal(target.fileName, videoFileName(1_736_000_000_000, 'clip 1'));
    assert.equal(target.uri, `file:///var/mobile/Documents/videos/${target.fileName}`);
    assert.equal(target.filePath, `/var/mobile/Documents/videos/${target.fileName}`);
    assert.equal(target.filePath.includes('file://'), false);
    assert.equal(target.fileName.endsWith('.mp4'), true);
  });
});
