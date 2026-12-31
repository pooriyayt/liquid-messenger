import nacl from 'tweetnacl';

export type TransportSession = {
  transport_key: string;
  token: string;
  user_id: number;
  transport_clock: number;
};

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

// One ephemeral key pair per exchange. The PHP session holds the peer private key.
// Encoded as URL-safe Base64 form fields so strict WAF / ModSecurity rules do not return HTTP 406.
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
  const encodedPacket = toBase64Url(packet);
  if (data instanceof FormData) {
    files.append('lc_packet_b64', encodedPacket);
  }
  return {
    body: data instanceof FormData ? files : new URLSearchParams({ lc_packet: encodedPacket }),
    async open(response: Response) {
      if (response.status === 401) return response;
      let bytes = new Uint8Array(await response.arrayBuffer());
      // Support optional base64url JSON wrapper in addition to raw encrypted bytes.
      if (bytes.length > 0 && bytes[0] === 0x7b) {
        try {
          const parsed = JSON.parse(new TextDecoder().decode(bytes));
          if (typeof parsed?.lc_packet === 'string') {
            bytes = fromBase64Url(parsed.lc_packet);
          }
        } catch {
          // Fall through to standard validation error below.
        }
      }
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
