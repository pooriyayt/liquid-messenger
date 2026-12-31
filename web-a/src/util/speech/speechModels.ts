import { createStore, get, set, keys, delMany } from 'idb-keyval';
import type { ApiTranscriptionModel } from '../../api/types';

import { callApi } from '../../api/gramjs';
import { createSignal } from '../signals';
import { runOnLidWorker } from './speechWorkers';

export type SpeechModelsState = {
  // Server order. Recognizers, tinylid, the VAD and the paragraph model.
  models: ApiTranscriptionModel[];
  fileNames: string[];
  progress: Record<string, number>;
  errors: Record<string, string>;
};

type ModelsCache = {
  version: number;
  fetchedAt: number;
  models: ApiTranscriptionModel[];
};

const CACHE_KEY = 'tt-speech-models-en-fa-tr-az';
const MODELS_DIRECTORY = 'speech';
// Keep installed packs independent of app versions and temporary media caches.
const packs = createStore('liquid-speech-packs', 'installed');
let persistenceRequested = false;
function requestPersistence() {
  if (persistenceRequested || !navigator.storage?.persist) return;
  persistenceRequested = true;
  void navigator.storage.persist().catch(() => undefined);
}

async function install(fileName: string, blob: Blob) {
  await runOnLidWorker((connector) => connector.request({ name: 'saveModelFile', args: [fileName, blob] }));
}

async function recoverInstalledModels() {
  if (requestedDuringDeletion) return;
  const directory = await getModelsDirectory();
  const cached = await keys<string>(packs).catch(() => [] as string[]);
  for (const model of getSpeechModelsState().models) {
    const fileName = getModelFileName(model);
    const file = await directory.getFileHandle(fileName).then((h) => h.getFile()).catch(() => undefined);
    if (file && file.size >= 1024) {
      requestPersistence();
      if (!cached.includes(fileName)) await set(fileName, file, packs).catch(() => undefined);
    } else if (cached.includes(fileName)) {
      const blob = await get<Blob>(fileName, packs).catch(() => undefined);
      if (blob && !requestedDuringDeletion) await install(fileName, blob).catch(() => undefined);
    }
  }
}

export async function repairSpeechFiles(names: string[]) {
  for (const name of names) {
    const saved = await get<Blob>(name, packs).catch(() => undefined);
    if (saved && !requestedDuringDeletion) await install(name, saved).catch(() => undefined);
  }
  await refreshFileNames();
}
const LID_KEY = 'tinylid';
const VAD_KEY = 'silero-vad';
const PARA_KEY = 'tinypar';
const REFRESH_INTERVAL = 24 * 60 * 60 * 1000;
const EMPTY_REFRESH_INTERVAL = 60 * 60 * 1000;
// The method's flood limit is 20 a minute
const MIN_REQUEST_INTERVAL = 60 * 1000;

const [getSpeechModelsState, setSpeechModelsState] = createSignal<SpeechModelsState>({
  models: readCache()?.models || [],
  fileNames: [],
  progress: {},
  errors: {},
});

export { getSpeechModelsState };

let versionPromise: Promise<number> | undefined;
let loadPromise: Promise<void> | undefined;
// The last request of the list, which may still wait for the connection
let listRequest: Promise<void> | undefined;
let lastRequestAt = 0;
// Documents are downloadable only after a request in this session put them into the API worker's database
let isListFetchedInSession = false;
const downloadPromises = new Map<string, Promise<boolean>>();
// Models requested while a deletion is in progress: the user picked them after Delete, so their files stay
let requestedDuringDeletion: Set<string> | undefined;

function updateState(update: Partial<SpeechModelsState>) {
  setSpeechModelsState({ ...getSpeechModelsState(), ...update });
}

function readCache(): ModelsCache | undefined {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null') || undefined;
  } catch {
    return undefined;
  }
}

export function getBaseLanguage(code: string) {
  return code.split('-')[0].toLowerCase();
}

export function getModelKey(model: ApiTranscriptionModel) {
  return model.languages.join('+');
}

export function getModelFileName(model: ApiTranscriptionModel) {
  return `${getModelKey(model)}.${model.documentId}`;
}

function isServiceModel(model: ApiTranscriptionModel) {
  const key = getModelKey(model).toLowerCase();
  return key === LID_KEY || key === VAD_KEY || key === PARA_KEY;
}

function findServiceModel(key: string) {
  return getSpeechModelsState().models.find((model) => getModelKey(model).toLowerCase() === key);
}

export function getLidModel() {
  return findServiceModel(LID_KEY);
}

function getVadModel() {
  return findServiceModel(VAD_KEY);
}

// The library version decides which model files the server offers
export function getSpeechLibraryVersion() {
  if (!versionPromise) {
    const promise = runOnLidWorker((connector) => connector.request({ name: 'getAsrVersion', args: [] }));
    versionPromise = promise;
    promise.catch(() => {
      if (versionPromise === promise) versionPromise = undefined;
    });
  }

  return versionPromise;
}

export function loadSpeechModels(shouldForce?: boolean) {
  loadPromise ??= (async () => {
    const version = await getSpeechLibraryVersion();
    const cache = readCache();
    const interval = cache?.models.length ? REFRESH_INTERVAL : EMPTY_REFRESH_INTERVAL;
    const isCacheFresh = cache?.version === version && Date.now() - cache.fetchedAt < interval;
    const canRequest = Date.now() - lastRequestAt >= MIN_REQUEST_INTERVAL;

    if (canRequest && (!isCacheFresh || shouldForce)) {
      lastRequestAt = Date.now();
      listRequest = callApi('fetchTranscriptionModels', { version }).then((models) => {
        if (!models) return;

        isListFetchedInSession = true;
        updateState({ models });
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ version, fetchedAt: Date.now(), models }));
        } catch {
          // Only the offline cache is missing then
        }
      }).catch(() => undefined);
      // A cached list for this library keeps downloaded models usable offline while the request waits
      if (cache?.version !== version || !cache.models.length) await listRequest;
    }

    await recoverInstalledModels();
    await refreshFileNames();
  })().finally(() => {
    loadPromise = undefined;
  });

  return loadPromise;
}

async function getModelsDirectory() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(MODELS_DIRECTORY, { create: true });
}

async function refreshFileNames() {
  const directory = await getModelsDirectory();
  const fileNames: string[] = [];
  for await (const name of directory.keys()) {
    fileNames.push(name);
  }
  updateState({ fileNames });
}

// Recognizers without the ones other models supersede: a model goes when another one holds all of its languages and
// more, or when other models offer each of its languages at least as well and one of them better
export function getAsrModels(models = getSpeechModelsState().models) {
  const keys = new Set<string>();
  let result = models.filter((model) => {
    const key = getModelKey(model).toLowerCase();
    if (isServiceModel(model) || keys.has(key)) return false;
    keys.add(key);
    return true;
  });

  for (let isChanged = true; isChanged;) {
    isChanged = false;
    for (const model of result) {
      const others = result.filter((other) => other !== model);
      if (others.some((other) => isSuperset(other, model)) || isOfferedBetter(model, others)) {
        result = others;
        isChanged = true;
        break;
      }
    }
  }

  return result;
}

function getCodes(model: ApiTranscriptionModel) {
  return new Set(model.languages.map((code) => code.toLowerCase()));
}

function isSuperset(model: ApiTranscriptionModel, subset: ApiTranscriptionModel) {
  const codes = getCodes(model);
  const subsetCodes = getCodes(subset);
  return codes.size > subsetCodes.size && [...subsetCodes].every((code) => codes.has(code));
}

function isOfferedBetter(model: ApiTranscriptionModel, others: ApiTranscriptionModel[]) {
  let hasBetter = false;
  const bases = new Set(model.languages.map(getBaseLanguage));
  for (const base of bases) {
    const quality = getModelQuality(model, base);
    const bestOther = Math.max(0, ...others.map((other) => getModelQuality(other, base)));
    if (bestOther < quality) return false;
    if (bestOther > quality) hasBetter = true;
  }

  return hasBetter;
}

// The model's codes of a base language: `uz-Latn`, `uz-Latin-Russian` and `uz-Cyrl` for `uz`
export function getLanguageVariants(model: ApiTranscriptionModel, base: string) {
  return model.languages.filter((code) => getBaseLanguage(code) === base);
}

// 2 per variant of the language, and 1 more when a variant has subtags. 0 when the model lacks the language.
export function getModelQuality(model: ApiTranscriptionModel, base: string) {
  const variants = getLanguageVariants(model, base);
  if (!variants.length) return 0;
  return variants.length * 2 + (variants.some((code) => code.includes('-')) ? 1 : 0);
}

// The best model for a base language, the first in the server's order among equals
export function getLanguageModel(base: string, models = getAsrModels()) {
  let best: ApiTranscriptionModel | undefined;
  let bestQuality = 0;
  for (const model of models) {
    const quality = getModelQuality(model, base);
    if (quality > bestQuality) {
      best = model;
      bestQuality = quality;
    }
  }

  return best;
}

// The model's file on the device: the current one, else an older version that keeps working until updated
export function getModelFile(model: ApiTranscriptionModel) {
  const { fileNames } = getSpeechModelsState();
  const fileName = getModelFileName(model);
  if (fileNames.includes(fileName)) return { fileName, isOutdated: false };

  const prefix = `${getModelKey(model)}.`;
  const outdated = fileNames.find((name) => name.startsWith(prefix) && /^-?\d+$/.test(name.slice(prefix.length)));
  return outdated ? { fileName: outdated, isOutdated: true } : undefined;
}

// A recognizer counts as on the device only with the VAD it runs with, and as outdated when either one is
export function getRecognizerFile(model: ApiTranscriptionModel) {
  const file = getModelFile(model);
  const vad = getVadModel();
  const vadFile = vad && getModelFile(vad);
  if (!file || (vad && !vadFile)) return undefined;

  return { fileName: file.fileName, isOutdated: file.isOutdated || Boolean(vadFile?.isOutdated) };
}

// Splits a recorded file's text into paragraphs. As on Android, optional and never waited for: a missing or older file
// downloads in the background, and the text comes without paragraphs or with the older file until then.
export function getParaFileName(canDownload?: boolean) {
  const para = findServiceModel(PARA_KEY);
  if (!para) return undefined;

  const file = getModelFile(para);
  if (canDownload && file?.isOutdated !== false) void downloadSpeechModel(para);
  return file?.fileName;
}

export function getVadFileName() {
  const vad = getVadModel();
  return vad && getModelFile(vad)?.fileName;
}

// Resolves to whether the model, and the VAD for a recognizer, are now on the device
export function downloadSpeechModel(model: ApiTranscriptionModel): Promise<boolean> {
  const key = getModelKey(model);
  if (requestedDuringDeletion) {
    requestedDuringDeletion.add(key);
    // A recognizer is usable only with the VAD, which may need no download
    const vad = !isServiceModel(model) ? getVadModel() : undefined;
    if (vad) requestedDuringDeletion.add(getModelKey(vad));
  }

  const { [key]: _oldErr, ...clearedErrors } = getSpeechModelsState().errors;
  updateState({ errors: clearedErrors });

  requestPersistence();
  const pending = downloadPromises.get(key);
  if (pending) return pending;
  const promise = (async () => {
    // A download needs the connection anyway, and documents from this session's list
    if (!isListFetchedInSession) {
      await loadSpeechModels(true);
      await listRequest;
    }

    // The list may have changed the document since
    const current = getSpeechModelsState().models.find((item) => getModelKey(item) === key);
    if (!current || !isListFetchedInSession) {
      throw new Error('Speech model list is unavailable');
    }

    const vad = !isServiceModel(current) ? getVadModel() : undefined;
    // Both settle before the download is over, so a retry never writes a file that is still being written
    // A retry after a failed VAD download does not fetch the recognizer again
    const results = await Promise.allSettled([
      getModelFile(current)?.isOutdated === false || downloadFile(current),
      vad && getModelFile(vad)?.isOutdated !== false ? downloadSpeechModel(vad) : true,
    ]);

    const rejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (rejected) {
      throw rejected.reason;
    }
    const ok = results.every((result) => result.status === 'fulfilled' && result.value);
    if (!ok) {
      const vadErr = vad ? getSpeechModelsState().errors[getModelKey(vad)] : undefined;
      throw new Error(vadErr || 'Model download or storage failed');
    }
    return true;
  })().catch((err) => {
    const message = err instanceof Error ? err.message : String(err || 'Download failed');
    console.error('[TinyASR] downloadSpeechModel failed:', key, err);
    updateState({ errors: { ...getSpeechModelsState().errors, [key]: message } });
    return false;
  }).finally(() => {
    downloadPromises.delete(key);
    const { [key]: removed, ...progress } = getSpeechModelsState().progress;
    updateState({ progress });
  });

  downloadPromises.set(key, promise);
  return promise;
}

async function downloadFile(model: ApiTranscriptionModel) {
  const key = getModelKey(model);
  const onProgress = (progress: number) => {
    updateState({ progress: { ...getSpeechModelsState().progress, [key]: progress } });
  };
  onProgress(0);

  const name = model.documentId.replace(/^lc_asr_/, '');
  if (!/^[a-z0-9_.-]+\.gz$/.test(name)) throw new Error('Invalid model name');
  const fileName = getModelFileName(model);
  const saved = await get<Blob>(fileName, packs).catch(() => undefined);
  if (saved) {
    try {
      await install(fileName, saved);
      await refreshFileNames();
      return true;
    } catch {
      // A stale entry can be replaced by a verified download below.
    }
  }
  const paths = [`./speech-models/${name}`, `./asr_model.php?model=${encodeURIComponent(name)}`];
  let blob: Blob | undefined;
  for (const path of paths) {
    try {
      const response = await fetch(path, { cache: 'no-store' });
      if (!response.ok || !response.body) throw new Error(`Model HTTP ${response.status}`);
      const reader = response.body.getReader();
      const parts: BlobPart[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value as BlobPart);
        received += value.length;
        onProgress(Math.min(0.97, received / model.size));
      }
      const payload = new Blob(parts);
      const header = new Uint8Array(await payload.slice(0, 2).arrayBuffer());
      if (header[0] === 31 && header[1] === 139 ? payload.size !== model.size : payload.size < model.size) {
        throw new Error('Incomplete model download');
      }
      blob = payload;
      break;
    } catch (error) {
      if (path === paths[1]) throw error;
    }
  }
  if (!blob) return false;
  await install(fileName, blob);
  await set(fileName, blob, packs).catch(() => undefined);
  await deleteFiles((item) => item.startsWith(`${key}.`) && item !== fileName);
  return true;
}

// For a file the library rejects, so that it is downloaded again
export function deleteSpeechModelFile(fileName: string) {
  return deleteFiles((name) => name === fileName);
}

// Downloads in progress finish first, so none of them writes a file after the deletion
export async function deleteAllSpeechModels() {
  const requested = new Set<string>();
  requestedDuringDeletion = requested;
  try {
    await Promise.allSettled(downloadPromises.values());
    await deleteFiles((name) => ![...requested].some((key) => name.startsWith(`${key}.`)));
  } finally {
    if (requestedDuringDeletion === requested) requestedDuringDeletion = undefined;
  }
}

async function deleteFiles(predicate: (name: string) => boolean) {
  const directory = await getModelsDirectory();
  const cached = await keys<string>(packs).catch(() => [] as string[]);
  await delMany(cached.filter(predicate), packs).catch(() => undefined);
  const names: string[] = [];
  for await (const name of directory.keys()) {
    if (predicate(name)) names.push(name);
  }
  // Checked again, as a model may have been requested while the folder was listed
  await Promise.all(names.filter(predicate).map((name) => directory.removeEntry(name).catch(() => undefined)));
  await refreshFileNames();
}
