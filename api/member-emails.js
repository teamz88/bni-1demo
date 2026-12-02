// Member emails the chapter adds by hand in the BNI Brain.
// GET  -> { emails: { [memberId]: { email, at } } }
// POST { id, email } -> saves it (empty email clears it). Every change is also appended to a log, so nothing is lost.
// Storage is Upstash Redis, connected through Vercel's Storage tab (it sets the env vars below).
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const HASH = 'bni:member-emails', LOG = 'bni:member-emails:log';
const ID_RE = /^members:[0-9a-f]{6,40}$/;
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i;

async function redis(...cmds) {
  const r = await fetch(URL_ + '/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error('Storage error ' + r.status);
  return (await r.json()).map(x => x.result);
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let s = '';
  for await (const c of req) { s += c; if (s.length > 2000) break; }
  return JSON.parse(s || '{}');
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'storage-not-connected' });
  try {
    if (req.method === 'GET') {
      const [flat] = await redis(['HGETALL', HASH]);
      const emails = {};
      for (let i = 0; i < (flat || []).length; i += 2) emails[flat[i]] = JSON.parse(flat[i + 1]);
      return res.status(200).json({ emails });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });

    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const [hits] = await redis(['INCR', 'bni:rl:' + ip], ['EXPIRE', 'bni:rl:' + ip, 3600, 'NX']);
    if (hits > 300) return res.status(429).json({ error: 'Too many changes this hour. Try again later.' });

    const { id, email } = await readBody(req);
    const clean = String(email || '').trim().toLowerCase();
    if (!ID_RE.test(String(id || ''))) return res.status(400).json({ error: 'Unknown member.' });
    if (clean && (clean.length > 254 || !EMAIL_RE.test(clean))) return res.status(400).json({ error: 'That does not look like an email address.' });

    const at = new Date().toISOString();
    const [prev] = await redis(['HGET', HASH, id]);
    const entry = { id, email: clean, prev: prev ? JSON.parse(prev).email : '', at };
    await redis(clean ? ['HSET', HASH, id, JSON.stringify({ email: clean, at })] : ['HDEL', HASH, id], ['LPUSH', LOG, JSON.stringify(entry)]);
    return res.status(200).json({ ok: true, email: clean, at });
  } catch (e) {
    return res.status(500).json({ error: 'Could not save right now.' });
  }
};
