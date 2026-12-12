/* Link previews. Social apps and chat apps read a page's <meta> tags without running its JavaScript, and they ignore
   everything after the # in an address, so the app's own #/p/... links can't carry a preview. Shareable links
   look like /s/p/<id>; this function answers them with a tiny page that holds the preview tags and then sends
   people on to the real page. It reads only what a visitor could already read (the same public functions the app calls),
   so private submissions, private profiles and anything removed get a plain generic preview. */

const SITE = 'https://handproof.ai';
const SB_URL = process.env.SUPABASE_URL || 'https://qmxkbvpzkgkkcdzbyget.supabase.co';
const SB_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_SAngV-RM7ahc_GkMtApWow_xSsaVCRX';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = { p: { rpc: 'get_public_piece', arg: 'p_piece', hash: 'p' }, m: { rpc: 'get_work', arg: 'p_work', hash: 'm' }, w: { rpc: 'get_public_profile', arg: 'p_id', hash: 'w' } };

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
function mins(sec) { const m = Math.round((sec || 0) / 60); return m < 1 ? 'under a minute' : plural(m, 'minute'); }
const KIND_WORD = { art: 'artwork', photo: 'photograph', music: 'piece of music', film: 'film' };

const GENERIC = {
  title: 'Handproof: see how it was made',
  description: 'Writing, art, photos, music and film shared with a record of how they were made, so you can see the process instead of trusting a detector’s score.',
  noindex: false,
};

/* Turns the data a visitor could already read into preview text. Returns the generic preview when there's nothing to show. */
function describe(kind, d) {
  if (!d || typeof d !== 'object') return GENERIC;
  if (kind === 'p') {
    if (d.visibility === 'private' || d.submission) return GENERIC;
    const words = d.word_count || 0;
    const paste = Number(d.pasted_chars) || 0;
    return {
      title: clip((d.title || 'Untitled') + ' · ' + (d.author || 'Writer'), 90),
      description: `A ${plural(words, 'word')} piece by ${clip(d.author || 'a writer', 40)}. Watch it come together: ${mins(d.active_seconds)} of writing, ${paste > 0 ? 'with some pasted text marked' : 'no pasted text'}.`,
      noindex: d.visibility === 'unlisted',
    };
  }
  if (kind === 'm') {
    const what = KIND_WORD[d.kind] || 'work';
    return {
      title: clip((d.title || 'Untitled') + ' · ' + (d.author || 'Creator'), 90),
      description: clip(d.description, 150) || `A ${what} by ${clip(d.author || 'a creator', 40)}, shared with the files that show how it was made.`,
      noindex: d.visibility === 'unlisted',
    };
  }
  if (kind === 'w') {
    if (d.visibility === 'private') return GENERIC;
    const n = (d.pieces || []).length + (d.works || []).length;
    return {
      title: clip((d.name || 'A writer') + ' on Handproof', 90),
      description: clip(d.bio, 150) || (n ? `${plural(n, 'published piece')} with the record of how ${n === 1 ? 'it was' : 'they were'} made.` : 'On Handproof, where work comes with a record of how it was made.'),
      noindex: d.visibility !== 'public',
    };
  }
  return GENERIC;
}

function page(meta, target, url) {
  const t = esc(meta.title), ds = esc(meta.description), img = SITE + '/og.png';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>${t}</title>
<meta name="description" content="${ds}">
${meta.noindex ? '<meta name="robots" content="noindex, nofollow">\n' : ''}<meta property="og:site_name" content="Handproof">
<meta property="og:type" content="website">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${ds}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Handproof: see how it was made">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${ds}">
<meta name="twitter:image" content="${img}">
<meta http-equiv="refresh" content="0; url=${esc(target)}">
<link rel="canonical" href="${esc(url)}">
</head><body><p><a href="${esc(target)}">Open on Handproof</a></p>
<script>location.replace(${JSON.stringify(target)});</script>
</body></html>`;
}

async function lookup(kind, id, fetchImpl) {
  const k = KINDS[kind];
  const res = await fetchImpl(`${SB_URL}/rest/v1/rpc/${k.rpc}`, {
    method: 'POST',
    headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ [k.arg]: id }),
  });
  if (!res.ok) return null;
  return res.json();
}

async function handler(req, res, fetchImpl) {
  const q = req.query || {};
  const kind = String(q.kind || ''), id = String(q.id || '');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (!KINDS[kind] || !UUID.test(id)) {
    res.setHeader('Cache-Control', 'public, s-maxage=60');
    res.statusCode = 200;
    return res.end(page(GENERIC, SITE + '/', SITE + '/'));
  }
  const target = `/#/${KINDS[kind].hash}/${id}`;
  let meta = GENERIC;
  try { meta = describe(kind, await lookup(kind, id, fetchImpl || fetch)); } catch (e) { meta = GENERIC; }
  /* a short cache so a piece that was just made private or deleted stops being previewed within a couple of minutes */
  res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
  res.statusCode = 200;
  res.end(page(meta, target, `${SITE}/s/${kind}/${id}`));
}

module.exports = (req, res) => handler(req, res);
module.exports.handler = handler;
module.exports.describe = describe;
module.exports.page = page;
