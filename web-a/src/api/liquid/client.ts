// Authenticated PHP/MySQL HTTP transport for Liquid Chat Web A.

export type LiquidSessionInfo = {
  user_id: number;
  full_name: string;
  username: string;
  bio: string;
  profile_pic: string;
  emoji_status?: string;
  offset: number;
  token: string;
  max_upload_bytes: number;
  settings: {
    last_seen_privacy: string;
    profile_photo_privacy: string;
    bio_privacy: string;
    notify_enabled: number;
    notify_show_sender: number;
    notify_show_preview: number;
    fast_reaction: string;
  };
};

export class LiquidApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.name = 'LiquidApiError';
    this.status = status;
    this.code = code;
  }
}

let currentSession: LiquidSessionInfo | undefined;

export function getLiquidSession(): LiquidSessionInfo | undefined {
  return currentSession;
}

export function getServerTimeOffset(): number {
  return currentSession?.offset || 0;
}

let pendingBootstrap: Promise<LiquidSessionInfo> | undefined;
export function bootstrapLiquidSession(): Promise<LiquidSessionInfo> {
  pendingBootstrap ??= loadSession().finally(() => { pendingBootstrap = undefined; });
  return pendingBootstrap;
}

async function loadSession(): Promise<LiquidSessionInfo> {
  const res = await fetch('./session.php', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });

  if (res.status === 401) {
    throw new LiquidApiError('Not authenticated', 401, 'UNAUTHENTICATED');
  }

  const rawText = await res.text();
  let data: any;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new LiquidApiError('Invalid session response from server', res.status, 'BAD_JSON');
  }

  if (!res.ok || !data?.user_id || !data?.token) {
    throw new LiquidApiError(data?.message || 'Unable to load session', res.status, data?.error);
  }

  currentSession = data as LiquidSessionInfo;
  return currentSession;
}

export async function bridgeFetch<T = any>(
  action: string,
  options: {
    method?: 'GET' | 'POST';
    query?: Record<string, string | number | boolean | undefined>;
    body?: unknown;
    signal?: AbortSignal;
    asMedia?: boolean;
    progress?: (percent: number) => void;
  } = {},
): Promise<T> {
  if (!currentSession) {
    await bootstrapLiquidSession();
  }
  const session = currentSession!;
  const params = new URLSearchParams({ action });
  if (options.query) {
    Object.entries(options.query).forEach(([k, v]) => {
      if (v !== undefined) params.set(k, String(v));
    });
  }

  const headers: Record<string, string> = {
    'X-Liquid-Account': String(session.user_id),
    'X-Dialog-Token': session.token,
  };

  let body: BodyInit | undefined;
  const method = options.method || (options.body !== undefined ? 'POST' : 'GET');
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  let res: Response;
  try {
    if (body instanceof FormData && options.progress) {
      const form = body;
      res = await new Promise<Response>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, './bridge.php?' + params.toString());
        Object.entries(headers).forEach(([key, value]) => xhr.setRequestHeader(key, value));
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) options.progress!(Math.min(99, Math.round(e.loaded * 100 / e.total)));
        };
        xhr.timeout = 180000;
        xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(new Error('Upload interrupted'));
        xhr.onload = () => resolve(new Response(xhr.responseText, { status: xhr.status }));
        xhr.send(form);
      });
    } else res = await fetch(`./bridge.php?${params.toString()}`, {
      method,
      headers,
      body,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new LiquidApiError('Canceled', 0, 'ABORTED');
    }
    throw new LiquidApiError(
      navigator.onLine ? 'Network request failed' : 'You are offline',
      0,
      navigator.onLine ? 'NETWORK_ERROR' : 'OFFLINE',
    );
  }

  if (res.status === 401) {
    throw new LiquidApiError('Session expired', 401, 'SESSION_CHANGED');
  }

  if (options.asMedia && res.ok && /^(image|video)\//.test(res.headers.get('content-type') || '')) {
    return await res.blob() as T;
  }
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new LiquidApiError(`Server returned invalid JSON (HTTP ${res.status})`, res.status, 'BAD_JSON');
  }

  if (!res.ok || json?.success === false) {
    throw new LiquidApiError(
      json?.message || json?.error || `Request failed (HTTP ${res.status})`,
      res.status,
      json?.code || json?.reason,
    );
  }

  return json as T;
}

export type UploadResult = {
  success: true;
  file_url: string;
  file_name: string;
  display_name?: string;
  file_size: number;
  mime_type?: string;
  width?: number;
  height?: number;
};

export function uploadLiquidFile(
  file: Blob,
  filename: string,
  fileType: 'image' | 'voice' | 'audio' | 'video' | 'video_note' | 'file',
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
): Promise<UploadResult> {
  return new Promise<UploadResult>((resolve, reject) => {
    const session = currentSession;
    if (!session) {
      reject(new LiquidApiError('Not authenticated', 401, 'UNAUTHENTICATED'));
      return;
    }

    if (!navigator.onLine) {
      reject(new LiquidApiError('You are offline', 0, 'OFFLINE'));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', './bridge.php?action=upload', true);
    xhr.withCredentials = true;
    xhr.timeout = 10 * 60 * 1000;
    xhr.setRequestHeader('X-Liquid-Account', String(session.user_id));
    xhr.setRequestHeader('X-Dialog-Token', session.token);

    const onAbort = () => {
      try {
        xhr.abort();
      } catch {
        // Ignore abort errors
      }
      reject(new LiquidApiError('Upload canceled', 0, 'ABORTED'));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) {
        onProgress?.(Math.min(0.95, Math.max(0.01, e.loaded / e.total)));
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(new LiquidApiError(
        navigator.onLine ? 'Network error during upload' : 'You are offline',
        0,
        navigator.onLine ? 'NETWORK_ERROR' : 'OFFLINE',
      ));
    };

    xhr.ontimeout = () => {
      cleanup();
      reject(new LiquidApiError('Upload timed out. Please retry.', 0, 'TIMEOUT'));
    };

    xhr.onabort = () => {
      cleanup();
      reject(new LiquidApiError('Upload canceled', 0, 'ABORTED'));
    };

    xhr.onload = () => {
      cleanup();
      let data: any;
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        reject(new LiquidApiError(`Upload failed (HTTP ${xhr.status})`, xhr.status, 'BAD_JSON'));
        return;
      }

      if (xhr.status < 200 || xhr.status >= 300 || !data?.success || !data?.file_url) {
        reject(new LiquidApiError(
          data?.message || data?.error || `Upload failed (HTTP ${xhr.status})`,
          xhr.status,
          data?.code,
        ));
        return;
      }

      onProgress?.(0.98);
      resolve(data as UploadResult);
    };

    const formData = new FormData();
    formData.append('file_type', fileType);
    formData.append('file', file, filename || 'upload.bin');
    xhr.send(formData);
  });
}

export function createClientMessageId(): string {
  return `lc_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
