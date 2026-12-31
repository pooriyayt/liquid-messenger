import type { SpeechWord } from './types';

// Local fallback only. Never serialize a live transcript into outgoing message metadata.
const recordings = new WeakMap<object, SpeechWord[]>();
const sent = new Map<string, SpeechWord[]>();
export function rememberSpeech(recording: object, words: SpeechWord[]) {
  if (words.length) recordings.set(recording, words);
}
export function linkRecording(recording: object, blob: Blob) {
  const words = recordings.get(recording);
  if (words?.length) recordings.set(blob, words);
}
export function confirmRecording(blob: Blob, chatId: string, id: number) {
  const words = recordings.get(blob);
  if (!words?.length) return;
  if (sent.size >= 64) sent.delete(sent.keys().next().value!);
  sent.set(chatId + '/' + id, words);
}
export function getRecordingWords(chatId: string, id: number) {
  return sent.get(chatId + '/' + id);
}
