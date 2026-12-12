const path = require('path'), fs = require('fs');
const { PGlite } = require('@electric-sql/pglite');
const schema = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');
const shim = require('./shim');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
(async () => {
  const pg = new PGlite(); await pg.exec(shim); await pg.exec(schema);
  let again = true; try { await pg.exec(schema); } catch (e) { again = false; console.log(e.message); }
  ok(again, 'schema runs twice without errors');
  const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', T = '33333333-3333-3333-3333-333333333333';
  await pg.exec(`insert into auth.users (id,email,raw_user_meta_data) values ('${A}','a@x.com','{"display_name":"Ann"}'),('${B}','b@x.com','{"display_name":"Bob"}'),('${T}','t@x.com','{"display_name":"Prof"}')`);
  async function as(role, uid, fn) { await pg.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid || ''}', false);`); try { return await fn(); } finally { await pg.exec('reset role'); } }
  const q = (role, uid, sql, p) => as(role, uid, () => pg.query(sql, p || []));
  const one = async (role, uid, sql, p) => (await q(role, uid, sql, p)).rows[0].r;
  const J = JSON.stringify, au = 'authenticated';

  // --- resume ---
  const pid = await one(au, A, `select public.create_piece('Draft') r`);
  ok((await one(au, A, `select public.resume_piece('${pid}') r`)).text === '' && (await one(au, A, `select public.piece_head('${pid}') r`)) === 0, 'a brand-new draft resumes empty at batch 0');
  await q(au, A, `select public.append_batch($1,1500,$2::jsonb,$3::jsonb,'Harbor')`, [pid, J([[0, 0, 0], [800, 5, 0], [1500, 11, 0]]), J([{ t: 1, text: 'Hello', paste: 0 }, { t: 2, text: 'Hello world', paste: 0 }])]);
  await q(au, A, `select public.append_batch($1,2000,$2::jsonb,$3::jsonb)`, [pid, J([[2500, 20, 9], [3500, 18, 0]]), J([{ t: 3, text: 'Hello world, again.', paste: 9 }, { t: 4, text: 'Hello world, agai', paste: 0 }])]);
  const r = await one(au, A, `select public.resume_piece('${pid}') r`);
  ok(r.text === 'Hello world, agai' && r.title === 'Harbor' && r.clock === 3500 && r.batches === 2, 'it returns the latest text, title, clock and batch count');
  ok(r.series.length === 5 && r.series[0][0] === 0 && r.series[4][0] === 3500, 'and the whole series in order');
  ok(r.snaps.length === 4 && r.snaps[3].text === 'Hello world, agai' && r.snaps[2].paste === 9, 'and the snapshots in order, with paste marks');
  ok(r.assignment === null, 'an ordinary draft has no assignment');
  ok((await one(au, A, `select public.piece_head('${pid}') r`)) === 2, 'piece_head counts batches');
  ok((await one(au, B, `select public.resume_piece('${pid}') r`)) === null && (await one(au, B, `select public.piece_head('${pid}') r`)) === null, 'someone else gets nothing');
  ok((await one('anon', null, `select 1 r`)) === 1 && (await q('anon', null, `select public.resume_piece('${pid}')`).then(() => false, () => true)), 'a signed-out visitor cannot call it');
  // many snapshots get sampled but keep the last
  const many = []; for (let i = 1; i <= 120; i++) many.push({ t: i, text: 'x'.repeat(i), paste: 0 });
  for (let i = 0; i < 12; i++) await q(au, A, `select public.append_batch($1,10,'[]'::jsonb,$2::jsonb)`, [pid, J(many.slice(i * 10, i * 10 + 10))]);
  const r2 = await one(au, A, `select public.resume_piece('${pid}') r`);
  ok(r2.snaps.length <= 50 && r2.snaps[r2.snaps.length - 1].text === 'x'.repeat(120) && r2.text === 'x'.repeat(120), 'a long history is sampled down to about 40 snapshots and keeps the final one');
  // published drafts no longer resume
  await q(au, A, `select public.publish_piece('${pid}')`);
  ok((await one(au, A, `select public.resume_piece('${pid}') r`)) === null && (await one(au, A, `select public.piece_head('${pid}') r`)) === null, 'a published piece can no longer be resumed');

  // class draft resumes with its assignment
  const cls = await one(au, T, `select public.create_class('Eng') r`);
  await q(au, A, `select public.join_class($1,'Ann A')`, [cls.code]);
  const aid = await one(au, T, `select public.create_assignment('${cls.id}','Essay','Say things') r`);
  const sp = (await one(au, A, `select public.start_submission('${aid}') r`)).piece_id;
  await q(au, A, `select public.append_batch($1,500,$2::jsonb,$3::jsonb)`, [sp, J([[0, 0, 0], [500, 3, 0]]), J([{ t: 1, text: 'abc', paste: 0 }])]);
  const rc = await one(au, A, `select public.resume_piece('${sp}') r`);
  ok(rc.assignment && rc.assignment.title === 'Essay' && rc.assignment.teacher === 'Prof' && rc.assignment.class_name === 'Eng' && rc.assignment.instructions === 'Say things' && rc.visibility === 'private' && rc.text === 'abc', 'an assignment draft resumes with its class, teacher and instructions, still private');

  // --- private profile ---
  ok((await one('anon', null, `select public.get_public_profile('${A}') r`)).name === 'Ann', 'a public profile opens for anyone');
  ok((await one(au, A, `select public.set_profile_visibility('link') r`)) === 'link' && (await one('anon', null, `select public.get_public_profile('${A}') r`)) !== null, 'a link-only profile still opens with the link');
  ok(await one(au, A, `select public.set_profile_visibility('private') r`) === 'private', 'a profile can be made private');
  ok((await one('anon', null, `select public.get_public_profile('${A}') r`)) === null, 'a private profile gives nothing to visitors');
  ok((await one(au, B, `select public.get_public_profile('${A}') r`)) === null, 'nor to other signed-in people');
  const own = await one(au, A, `select public.get_public_profile('${A}') r`);
  ok(own && own.mine === true && own.visibility === 'private', 'but the owner still sees it');
  ok((await one('anon', null, `select public.list_creators(null,50,0) r`)).every((c) => c.id !== A), 'a private profile is not in Artists');
  ok((await one(au, A, `select public.get_my_profile() r`)).visibility === 'private', 'my profile shows the setting');
  ok(await q(au, A, `select public.set_profile_visibility('hidden')`).then(() => false, (e) => /Choose public/.test(e.message)), 'other values are refused');

  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
