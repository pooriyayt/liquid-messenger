// Preserves pending and failed message sends so Retry works without re-selecting files
// and without re-uploading when the upload stage already succeeded.

export type PendingSendRecord = {
  chatId: string;
  localMessageId: number;
  clientMsgId: string;
  messageType: 'text' | 'image' | 'voice' | 'audio' | 'video' | 'video_note' | 'file' | 'gif' | 'sticker' | 'poll' | 'todo';
  text: string;
  metaJson?: string;
  replyToId?: number;
  topicId?: number;
  file?: Blob;
  filename?: string;
  mimeType?: string;
  uploadedFileUrl?: string;
  uploadedSize?: number;
  uploadedWidth?: number;
  uploadedHeight?: number;
  lastError?: string;
  abortController?: AbortController;
};

const recordsByKey = new Map<string, PendingSendRecord>();

function makeKey(chatId: string, localMessageId: number): string {
  return `${chatId}:${localMessageId}`;
}

export function savePendingSend(record: PendingSendRecord): void {
  recordsByKey.set(makeKey(record.chatId, record.localMessageId), record);
}

export function getPendingSend(chatId: string, localMessageId: number): PendingSendRecord | undefined {
  return recordsByKey.get(makeKey(chatId, localMessageId));
}

export function updatePendingSend(
  chatId: string,
  localMessageId: number,
  patch: Partial<PendingSendRecord>,
): PendingSendRecord | undefined {
  const key = makeKey(chatId, localMessageId);
  const existing = recordsByKey.get(key);
  if (!existing) return undefined;
  const next = { ...existing, ...patch };
  recordsByKey.set(key, next);
  return next;
}

export function abortPendingSend(chatId: string, localMessageId: number): void {
  const existing = recordsByKey.get(makeKey(chatId, localMessageId));
  existing?.abortController?.abort();
}

export function removePendingSend(chatId: string, localMessageId: number): void {
  const key = makeKey(chatId, localMessageId);
  const existing = recordsByKey.get(key);
  existing?.abortController?.abort();
  recordsByKey.delete(key);
}

export function getAllFailedSends(): PendingSendRecord[] {
  return Array.from(recordsByKey.values()).filter((r) => Boolean(r.lastError));
}
