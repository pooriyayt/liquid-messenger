// Liquid Chat Web A: external telegram.org websync is completely disabled.
export const forceWebsync = (_authed: boolean) => Promise.resolve();

export function stopWebsync() {
  // No-op
}

export function startWebsync() {
  // No-op
}

export function clearWebsync() {
  // No-op
}
