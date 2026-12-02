import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { Platform } from 'react-native';

export function localId(date = new Date()) {
  return `${date.toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 10)}`;
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export async function writeFile(directory: Directory, name: string, text: string) {
  directory.create({ idempotent: true, intermediates: true });
  const temp = new File(directory, `.pending-${localId()}`);
  try {
    temp.create();
    await temp.write(text);
    await temp.move(new File(directory, name), { overwrite: true });
  } catch (error) {
    if (temp.exists) temp.delete();
    throw error;
  }
}

export async function pickRecordingFile() {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
    base64: false,
  });
  if (result.canceled) return;
  const asset = result.assets[0];
  if (Platform.OS !== 'web') {
    const file = new File(asset.uri);
    return { name: asset.name, text: await file.text() };
  }
  try {
    if (!asset.file) throw new Error('Could not read the selected file.');
    return { name: asset.name, text: await asset.file.text() };
  } finally {
    URL.revokeObjectURL(asset.uri);
  }
}

export async function shareRecordingFile(file: File | null, name: string, webText?: string) {
  const json = /\.json$/i.test(name);
  const mimeType = json ? 'application/json' : 'text/csv';
  if (Platform.OS === 'web' && webText !== undefined) {
    const url = URL.createObjectURL(new Blob([webText], { type: mimeType }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  if (!file || !(await isAvailableAsync())) throw new Error('Sharing is unavailable on this device.');
  await shareAsync(file.uri, { mimeType, UTI: json ? 'public.json' : 'public.comma-separated-values-text', dialogTitle: 'Export recording' });
}

export function documentsFolder(name: string) {
  return new Directory(Paths.document, 'DragonSense', name);
}

export function readWeb<T>(key: string, fallback: T): T {
  return JSON.parse(localStorage.getItem(`dragonsense:${key}`) ?? JSON.stringify(fallback)) as T;
}

export function writeWeb(key: string, value: unknown) {
  localStorage.setItem(`dragonsense:${key}`, JSON.stringify(value));
}
