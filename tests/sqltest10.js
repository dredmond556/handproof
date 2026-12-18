const path = require('path'), fs = require('fs');
const { PGlite } = require('@electric-sql/pglite');
const schema = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');
const shim = require('./shim');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
(async () => {
  const pg = new PGlite(); await pg.exec(shim); await pg.exec(schema);
  let again = true; try { await pg.exec(schema); } catch (e) { again = false; console.log(e.message); }
  ok(again, 'schema with vote counts runs twice without errors');
  const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', C = '33333333-3333-3333-3333-333333333333';
  await pg.exec(`insert into auth.users (id,email,raw_user_meta_data) values ('${A}','a@x.com','{"display_name":"Ada"}'),('${B}','b@x.com','{"display_name":"Bo"}'),('${C}','c@x.com','{"display_name":"Cy"}')`);
  async function as(role, uid, fn) { await pg.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid || ''}', false);`); try { return await fn(); } finally { await pg.exec('reset role'); } }
  const q = (role, uid, sql, p) => as(role, uid, () => pg.query(sql, p || []));
  await pg.exec(`insert into public.pieces (id, author_id, title, status, published_at, final_text, word_count) values
    ('aaaaaaaa-0000-4000-8000-000000000001','${A}','Pub','published', now(), 'x', 1),
    ('aaaaaaaa-0000-4000-8000-000000000003','${A}','Quiet','published', now() - interval '1 day', 'y', 1)`);
  await pg.exec(`insert into public.works (id, author_id, kind, title, status, published_at) values ('bbbbbbbb-0000-4000-8000-000000000001','${A}','art','Art','published', now())`);
  const P = 'aaaaaaaa-0000-4000-8000-000000000001', Q = 'aaaaaaaa-0000-4000-8000-000000000003', W = 'bbbbbbbb-0000-4000-8000-000000000001';

  let rows = (await q('anon', null, `select public.list_public_pieces(24,0) r`)).rows[0].r;
  const pub = rows.find((x) => x.id === P), quiet = rows.find((x) => x.id === Q);
  ok(pub && Number(pub.up) === 0 && Number(pub.down) === 0 && quiet && Number(quiet.up) === 0, 'a piece with no votes lists 0 up and 0 down');
  await q('authenticated', B, `select public.set_reaction('piece','${P}',1)`);
  await q('authenticated', C, `select public.set_reaction('piece','${P}',1)`);
  await q('authenticated', A, `select public.set_reaction('piece','${P}',-1)`);
  await q('authenticated', B, `select public.set_reaction('work','${W}',1)`);
  rows = (await q('anon', null, `select public.list_public_pieces(24,0) r`)).rows[0].r;
  const p2 = rows.find((x) => x.id === P), q2 = rows.find((x) => x.id === Q);
  ok(Number(p2.up) === 2 && Number(p2.down) === 1 && Number(q2.up) === 0, 'Browse counts votes per piece');
  const works = (await q('anon', null, `select public.list_public_works(null,24,0) r`)).rows[0].r;
  ok(Number(works.find((x) => x.id === W).up) === 1 && Number(works.find((x) => x.id === W).down) === 0, 'works list their votes too');
  const prof = (await q('anon', null, `select public.get_public_profile('${A}') r`)).rows[0].r;
  ok(Number(prof.pieces.find((x) => x.id === P).up) === 2 && Number(prof.works[0].up) === 1, 'a writer page lists votes on pieces and works');
  await q('authenticated', B, `select public.set_reaction('piece','${P}',0)`);
  rows = (await q('anon', null, `select public.list_public_pieces(24,0) r`)).rows[0].r;
  ok(Number(rows.find((x) => x.id === P).up) === 1, 'clearing a vote lowers the count');
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
