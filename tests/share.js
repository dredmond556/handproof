const fs = require('fs'), path = require('path');
const share = require('../api/share.js');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
const ID = '3f2b1c9e-1111-4222-8333-444455556666';
function run(q, data, opts) {
  opts = opts || {};
  return new Promise(async (resolve) => {
    const headers = {}; let body = '', status = 0;
    const res = { setHeader: (k, v) => (headers[k] = v), end: (b) => resolve({ headers, body: b, status: res.statusCode }), statusCode: 200 };
    const calls = [];
    const f = async (url, init) => { calls.push({ url, init }); if (opts.throws) throw new Error('down'); return { ok: !opts.bad, json: async () => data }; };
    await share.handler({ query: q }, res, f); resolve.calls = calls;
  }).then((r) => r);
}
(async () => {
  const piece = { title: 'Morning pages', author: 'Wren', word_count: 412, active_seconds: 840, pasted_chars: 0, visibility: 'public' };
  let r = await run({ kind: 'p', id: ID }, piece);
  ok(/og:title" content="Morning pages · Wren"/.test(r.body), 'a piece preview carries its title and author');
  ok(/412 words/.test(r.body) && /14 minutes of writing/.test(r.body) && /no pasted text/.test(r.body), 'and says words, time and that nothing was pasted');
  ok(/og:image" content="https:\/\/handproof.ai\/og.png"/.test(r.body) && /summary_large_image/.test(r.body), 'with the large preview image');
  ok(new RegExp('location.replace\\("/#/p/' + ID + '"\\)').test(r.body) && /http-equiv="refresh" content="0; url=\/#\/p\//.test(r.body), 'and sends people to the real page');
  ok(!/noindex/.test(r.body), 'a public piece may be indexed');
  ok(/public, s-maxage=120/.test(r.headers['Cache-Control']), 'and is cached for a couple of minutes only');

  r = await run({ kind: 'p', id: ID }, { ...piece, pasted_chars: 90 });
  ok(/some pasted text marked/.test(r.body), 'pasted text is mentioned honestly');
  r = await run({ kind: 'p', id: ID }, { ...piece, visibility: 'unlisted' });
  ok(/noindex/.test(r.body), 'a link-only piece asks search engines to skip it');
  r = await run({ kind: 'p', id: ID }, { ...piece, visibility: 'private', submission: { class: 'Eng' } });
  ok(!/Morning pages|Wren|Eng/.test(r.body) && /Handproof: see how it was made/.test(r.body), 'a class submission shows only the generic preview');
  r = await run({ kind: 'p', id: ID }, null);
  ok(/Handproof: see how it was made/.test(r.body), 'a missing piece shows the generic preview');
  r = await run({ kind: 'p', id: ID }, piece, { throws: true });
  ok(/Handproof: see how it was made/.test(r.body) && /location.replace/.test(r.body), 'if the lookup fails it still redirects with the generic preview');
  r = await run({ kind: 'p', id: ID }, piece, { bad: true });
  ok(/Handproof: see how it was made/.test(r.body), 'and so does an error reply');

  r = await run({ kind: 'p', id: ID }, { ...piece, title: '"><script>alert(1)</script>', author: '<b>x</b>' });
  ok(!/<script>alert/.test(r.body) && /&lt;script&gt;/.test(r.body), 'titles are escaped, so a title can’t inject markup');
  r = await run({ kind: 'p', id: ID }, { ...piece, title: 'x'.repeat(400) });
  ok(/og:title" content="x{1,89}…|og:title" content="x{80,90}/.test(r.body) && r.body.length < 3000, 'long titles are cut short');

  const work = { kind: 'photo', title: 'Dock at dawn', author: 'Ines', description: 'Shot on film, scanned at home.', visibility: 'public' };
  r = await run({ kind: 'm', id: ID }, work);
  ok(/Dock at dawn · Ines/.test(r.body) && /Shot on film, scanned at home\./.test(r.body) && /\/#\/m\//.test(r.body), 'a work preview uses its description and the work route');
  r = await run({ kind: 'm', id: ID }, { ...work, description: '' });
  ok(/A photograph by Ines/.test(r.body), 'or a plain sentence if it has none');

  const prof = { name: 'Wren', bio: 'I write short things.', visibility: 'public', pieces: [{}, {}], works: [{}] };
  r = await run({ kind: 'w', id: ID }, prof);
  ok(/Wren on Handproof/.test(r.body) && /I write short things\./.test(r.body) && /\/#\/w\//.test(r.body), 'a profile preview uses name and bio');
  r = await run({ kind: 'w', id: ID }, { ...prof, bio: '' });
  ok(/3 published pieces/.test(r.body), 'or counts what is published');
  r = await run({ kind: 'w', id: ID }, { ...prof, visibility: 'link' });
  ok(/noindex/.test(r.body), 'a link-only profile is noindex');
  r = await run({ kind: 'w', id: ID }, { ...prof, visibility: 'private' });
  ok(!/Wren/.test(r.body), 'a private profile reveals nothing');

  r = await run({ kind: 'x', id: ID }, piece);
  ok(/Handproof: see how it was made/.test(r.body) && /url=https:\/\/handproof.ai\//.test(r.body), 'an unknown kind goes home');
  r = await run({ kind: 'p', id: 'not-an-id' }, piece);
  ok(/Handproof: see how it was made/.test(r.body) && !/\/#\/p\/not-an-id/.test(r.body), 'a malformed id never reaches the redirect');
  r = await run({ kind: 'p', id: ID + '"><x' }, piece);
  ok(!/<x/.test(r.body), 'an id with markup is refused');
  const calls = (await new Promise(async (res0) => { const c = []; await share.handler({ query: { kind: 'p', id: ID } }, { setHeader() {}, end() {}, statusCode: 200 }, async (u, i) => { c.push([u, i]); return { ok: true, json: async () => piece }; }); res0(c); }));
  ok(calls.length === 1 && /rpc\/get_public_piece$/.test(calls[0][0]) && JSON.parse(calls[0][1].body).p_piece === ID && !/service_role/i.test(JSON.stringify(calls[0][1].headers)), 'it asks the public function with the public key only');

  const v = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
  ok(v.rewrites && v.rewrites[0].source === '/s/:kind/:id' && /\/api\/share\?kind=:kind&id=:id/.test(v.rewrites[0].destination), 'vercel.json routes /s/<kind>/<id> to the function');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  ok(/og:image" content="https:\/\/handproof.ai\/og.png"/.test(html) && /summary_large_image/.test(html), 'the home page has the large preview image tags');
  ok(fs.statSync(path.join(__dirname, '..', 'public', 'og.png')).size > 5000, 'and the image exists');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
  ok(/indexOf\('\/s\/'\) === 0/.test(sw), 'the service worker leaves preview pages to the server');
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
