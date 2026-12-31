// Drop-in replacement for src/api/gramjs/worker/connector.ts routing everything through Liquid Chat PHP/MySQL.
import type { ApiInitialArgs, ApiOnProgress, OnApiUpdate } from '../types';
import type { LocalDb } from '../gramjs/localDb';
import type { MethodArgs, MethodResponse, Methods } from '../gramjs/methods/types';

import { buildError, dispatchLiquidMethod, initializeLiquidClient, setMethodsEmitter } from './methods';

let updateCallback: OnApiUpdate | undefined;
let isInitialized = false;

export function prepareApiWorker() {
  // No worker or GramJS MTProto bundle needed for Liquid Chat.
}

export function initApi(onUpdate: OnApiUpdate, _initialArgs: ApiInitialArgs) {
  updateCallback = onUpdate;
  setMethodsEmitter(onUpdate);
  if (isInitialized) {
    return Promise.resolve();
  }
  isInitialized = true;
  return initializeLiquidClient();
}

export function closeApi() {
  isInitialized = false;
  updateCallback = undefined;
  setMethodsEmitter(undefined);
}

export function reconnectApi() {
  if (!updateCallback) return Promise.resolve();
  setMethodsEmitter(updateCallback);
  return initializeLiquidClient();
}

export function callApi<T extends keyof Methods>(
  fnName: T,
  ...args: MethodArgs<T>
): Promise<Awaited<MethodResponse<T>>> {
  return dispatchLiquidMethod(String(fnName), args as any[])
    .catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[Liquid API error]', String(fnName), err);
      const apiError = buildError(err);
      if (apiError.message && fnName === 'updateUsername') {
        throw apiError;
      }
      return undefined as any;
    }) as Promise<Awaited<MethodResponse<T>>>;
}

export function callApiLocal<T extends keyof Methods>(
  fnName: T,
  ...args: MethodArgs<T>
): Promise<Awaited<MethodResponse<T>>> {
  return callApi(fnName, ...args);
}

export function cancelApiProgress(progressCallback: ApiOnProgress) {
  progressCallback.isCanceled = true;
  progressCallback.abortController?.abort();
}

export function cancelApiProgressMaster(_messageId: string) {
  // Handled directly via cancelApiProgress abortController
}

export function handleMethodCallback() {
  // Unused in direct Liquid Chat transport
}

export function handleMethodResponse() {
  // Unused in direct Liquid Chat transport
}

export function updateFullLocalDb(_initialLocalDb: LocalDb) {
  // Unused in direct Liquid Chat transport
}

export function updateLocalDb(_name: keyof LocalDb, _prop: string, _value: any) {
  // Unused in direct Liquid Chat transport
}

export function setShouldEnableDebugLog(_value: boolean) {
  // Unused in direct Liquid Chat transport
}
