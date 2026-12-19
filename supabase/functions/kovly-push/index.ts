// Kovly — fonction d'envoi des notifications push (Supabase Edge Function « kovly-push »).
// Appelée par l'app juste après l'envoi d'une note du carnet : { nid, from }.
// Elle retrouve la note, vérifie qu'elle est récente et pas déjà notifiée, puis prévient l'autre téléphone.
// Le texte de la notification ne contient jamais la réponse elle-même.
//
// Secrets à définir dans Supabase (Edge Functions → Secrets) :
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY   (voir secrets/vapid.json, à ne jamais publier)
// SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement par Supabase.
//
// Web Push écrit à la main avec WebCrypto (RFC 8291 + RFC 8292) : aucune dépendance.

const enc = new TextEncoder();

export function b64u(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(t); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

/* Jeton VAPID (RFC 8292), signé ES256. */
export async function vapidHeader(endpoint: string, pub: string, priv: string, subject: string): Promise<string> {
  const P = unb64u(pub);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(P.slice(1, 33)), y: b64u(P.slice(33, 65)), d: priv, ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${pub}`;
}

/* Chiffrement du message (RFC 8291, aes128gcm). */
export async function encryptPayload(p256dh: string, auth: string, plaintext: Uint8Array): Promise<Uint8Array> {
  const uaPub = unb64u(p256dh); const authSecret = unb64u(auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const prkKey = await hmac(authSecret, ecdh);
  const ikm = (await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPub, asPub, new Uint8Array([1])))).slice(0, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(plaintext, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };
export async function sendPush(sub: Sub, payload: unknown, vapid: { pub: string; priv: string; subject: string }): Promise<number> {
  const body = await encryptPayload(sub.keys.p256dh, sub.keys.auth, enc.encode(JSON.stringify(payload)));
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, vapid.pub, vapid.priv, vapid.subject),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high',
    },
    body,
  });
  return res.status;
}

/* ---------------- Fonction HTTP ---------------- */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const TEXT: Record<string, (n: string) => string> = {
  ans: (n) => `${n} a répondu dans votre carnet 💌`,
  ask: (n) => `${n} te pose une question 💌`,
  persona: (n) => `${n} a fait son test de personnalité 🧬`,
};

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const env = (k: string) => (globalThis as any).Deno?.env.get(k) ?? (globalThis as any).process?.env?.[k];
  const url = env('SUPABASE_URL'); const service = env('SUPABASE_SERVICE_ROLE_KEY');
  const vapid = { pub: env('VAPID_PUBLIC_KEY'), priv: env('VAPID_PRIVATE_KEY'), subject: env('VAPID_SUBJECT') || 'https://kovly-app.github.io/kovly/' };
  if (!url || !service || !vapid.pub || !vapid.priv) return json({ error: 'configuration incomplète' }, 500);

  let input: { nid?: string; from?: string };
  try { input = await req.json(); } catch { return json({ error: 'json' }, 400); }
  const nid = String(input.nid || '').slice(0, 64);
  if (nid.length < 8) return json({ error: 'nid' }, 400);

  const rpc = (fn: string, args: unknown) => fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
  // Marque la note comme notifiée (une seule fois, et seulement si elle a moins de 15 minutes) et renvoie les abonnements de l'autre.
  const r = await rpc('kovly_push_job', { p_nid: nid });
  if (!r.ok) return json({ error: 'base', detail: await r.text() }, 502);
  const targets: { endpoint: string; sub: Sub; kind: string; sender: string }[] = await r.json();
  let sent = 0; let dropped = 0;
  for (const t of targets) {
    const name = (t.sender || String(input.from || '') || 'Ton/ta partenaire').slice(0, 30);
    const payload = { title: 'Kovly', body: (TEXT[t.kind] || TEXT.ans)(name), url: './#carnet', tag: 'kovly-carnet' };
    try {
      const status = await sendPush(t.sub, payload, vapid);
      if (status === 404 || status === 410) { await rpc('kovly_push_drop', { p_endpoint: t.endpoint }); dropped++; }
      else if (status < 300) sent++;
    } catch (_) { /* un téléphone injoignable n'empêche pas les autres */ }
  }
  return json({ sent, dropped, targets: targets.length });
}

if ((globalThis as any).Deno?.serve) (globalThis as any).Deno.serve(handler);
