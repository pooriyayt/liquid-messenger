import nacl from 'tweetnacl';

export type TransportSession = {
  transport_key: string;
  token: string;
  user_id: number;
  transport_clock: number;
};

// One ephemeral key pair per exchange. The PHP session holds the peer private key.
export function protectRequest(session: TransportSession, params: URLSearchParams, method: string, data?: unknown) {
  if (!self.isSecureContext || self.location.protocol !== 'https:') throw new Error('HTTPS required');
  const peer = Uint8Array.from(atob(session.transport_key), (c) => c.charCodeAt(0));
  const keys = nacl.box.keyPair();
  const nonce = nacl.randomBytes(nacl.box.nonceLength);
  nonce[0] = 0;
  const files = new FormData();
  const fields: Record<string, string> = {};
  if (data instanceof FormData) {
    data.forEach((value, name) => {
      if (typeof value === 'string') fields[name] = value;
      else files.append(name, value);
    });
  }
  const message = JSON.stringify({
    version: 1, token: session.token, user: session.user_id, time: Math.floor((Date.now() + session.transport_clock) / 1000),
    method, params: Object.fromEntries(params), fields, body: data instanceof FormData ? undefined : data,
  });
  const encrypted = nacl.box(new TextEncoder().encode(message), nonce, peer, keys.secretKey);
  const packet = new Uint8Array(32 + 24 + encrypted.length);
  packet.set(keys.publicKey);
  packet.set(nonce, 32);
  packet.set(encrypted, 56);
  if (data instanceof FormData) {
    files.append('lc_packet', new Blob([packet]), 'request.bin');
  }
  return {
    body: data instanceof FormData ? files : packet,
    async open(response: Response) {
      if (response.status === 401) return response;
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length < 40 || bytes[0] !== 1) throw new Error('Encrypted response required');
      const plain = nacl.box.open(bytes.subarray(24), bytes.subarray(0, 24), peer, keys.secretKey);
      keys.secretKey.fill(0);
      if (!plain) throw new Error('Response authentication failed');
      return new Response(new Uint8Array(plain), { status: response.status, headers: {
        'Content-Type': response.headers.get('Content-Type') || 'application/json',
      } });
    },
  };
}
