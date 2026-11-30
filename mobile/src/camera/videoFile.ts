export type VideoFileTarget = {
  readonly uri: string;
  readonly filePath: string;
  readonly fileName: string;
};

export function filesystemPathFromUri(uri: string): string {
  const withoutScheme = uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
  try {
    return decodeURIComponent(withoutScheme);
  } catch {
    return withoutScheme;
  }
}

export function videoFileName(startedAtMs: number, id: string): string {
  const stamp = new Date(startedAtMs).toISOString().replace(/[:.]/g, '-');
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
  return `dragonsense-video-${stamp}-${safeId}.mp4`;
}

/** Build a document-directory video path. Vision Camera writes the filesystem path, not the file URI. */
export function buildVideoFileTarget(documentDirectoryUri: string, startedAtMs: number, id: string): VideoFileTarget {
  const fileName = videoFileName(startedAtMs, id);
  const directoryUri = documentDirectoryUri.endsWith('/') ? documentDirectoryUri : `${documentDirectoryUri}/`;
  const uri = `${directoryUri}videos/${fileName}`;
  return { uri, filePath: filesystemPathFromUri(uri), fileName };
}

export function createVideoId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `video-${Date.now()}`;
}
