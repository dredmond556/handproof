const path = require('path'), fs = require('fs');
const { PGlite } = require('@electric-sql/pglite');
const schema = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');
const shim = require('./shim');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
(async () => {
  const pg = new PGlite(); await pg.exec(shim); await pg.exec(schema);
  let again = true; try { await pg.exec(schema); } catch (e) { again = false; console.log(e.message); }
  ok(again, 'schema with classes runs twice without errors');
  const T = '11111111-1111-1111-1111-111111111111', S1 = '22222222-2222-2222-2222-222222222222', S2 = '33333333-3333-3333-3333-333333333333', X = '44444444-4444-4444-4444-444444444444', T2 = '55555555-5555-5555-5555-555555555555';
  await pg.exec(`insert into auth.users (id,email,raw_user_meta_data) values ('${T}','t@x.com','{"display_name":"Prof Ada"}'),('${S1}','s1@x.com','{"display_name":"Writer"}'),('${S2}','s2@x.com','{"display_name":"Writer"}'),('${X}','x@x.com','{"display_name":"Xavier"}'),('${T2}','t2@x.com','{"display_name":"Prof Two"}')`);
  async function as(role, uid, fn) { await pg.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid || ''}', false);`); try { return await fn(); } finally { await pg.exec('reset role'); } }
  const q = (role, uid, sql, p) => as(role, uid, () => pg.query(sql, p || []));
  const one = async (role, uid, sql, p) => (await q(role, uid, sql, p)).rows[0].r;
  async function fails(role, uid, sql, p, re) { try { await q(role, uid, sql, p); return false; } catch (e) { return re ? re.test(e.message) : true; } }
  const J = (x) => JSON.stringify(x);
  const authd = 'authenticated';

  // tables are closed
  ok(await fails(authd, T, `select * from public.classes`, [], /permission denied/), 'the classes table cannot be read directly');
  ok(await fails(authd, T, `select * from public.submissions`, [], /permission denied/), 'the submissions table cannot be read directly');
  ok(await fails('anon', null, `select public.create_class('x')`, [], /permission denied|not signed in/), 'signed-out visitors cannot create a class');

  // teacher makes a class
  ok(await fails(authd, T, `select public.create_class('   ')`, [], /name/), 'a class needs a name');
  const cls = await one(authd, T, `select public.create_class('English 101') r`);
  ok(/^[A-HJ-KM-NP-Z2-9]{8}$/.test(cls.code), 'the join code is 8 unambiguous characters: ' + cls.code);
  const CID = cls.id, CODE = cls.code;

  // joining
  ok((await one(authd, S1, `select public.class_preview('zzzzzzzz') r`)) === null, 'a wrong code finds nothing');
  const prev = await one(authd, S1, `select public.class_preview($1) r`, [CODE.toLowerCase().slice(0, 4) + '-' + CODE.slice(4)]);
  ok(prev && prev.name === 'English 101' && prev.teacher === 'Prof Ada' && prev.joined === false, 'the preview ignores case and dashes, and names the class and teacher');
  ok(await fails(authd, T, `select public.join_class($1,'Me')`, [CODE], /your own class/), 'a teacher cannot join their own class');
  ok(await fails(authd, S1, `select public.join_class($1,'  ')`, [CODE], /name/), 'joining needs a name');
  ok((await one(authd, S1, `select public.join_class($1,'Sam Rivera') r`, [CODE])).id === CID, 'a student joins with the code and a name');
  ok((await one(authd, S1, `select public.join_class($1,'Other Name') r`, [CODE])).id === CID, 'joining twice is harmless');
  ok((await pg.query(`select student_name from public.class_members where student_id='${S1}'`)).rows[0].student_name === 'Sam Rivera', 'and keeps the first name');
  for (let i = 0; i < 15; i++) await q(authd, X, `select public.class_preview('AAAAAAA${i % 10}')`);
  ok(await fails(authd, X, `select public.class_preview($1)`, [CODE], /Too many wrong codes/), 'guessing codes is stopped after 15 misses in an hour');
  await pg.exec(`delete from public.class_code_misses`);

  // class visibility
  ok((await one(authd, X, `select public.get_class('${CID}') r`)) === null, 'an outsider cannot open the class');
  const tv = await one(authd, T, `select public.get_class('${CID}') r`);
  ok(tv.is_teacher && tv.code === CODE && tv.students.length === 1 && tv.students[0].name === 'Sam Rivera', 'the teacher sees the code and the roster');
  const sv = await one(authd, S1, `select public.get_class('${CID}') r`);
  ok(!sv.is_teacher && sv.code === null && sv.students === null && sv.teacher === 'Prof Ada', 'a student sees neither the code nor the roster');
  const mc = await one(authd, S1, `select public.my_classes() r`);
  ok(mc.enrolled.length === 1 && mc.teaching.length === 0 && mc.enrolled[0].teacher === 'Prof Ada', 'my_classes lists where I study');
  ok((await one(authd, T, `select public.my_classes() r`)).teaching[0].students === 1, 'and where I teach, with a student count');

  // assignments
  ok(await fails(authd, S1, `select public.create_assignment('${CID}','Essay')`, [], /Not found/), 'students cannot create assignments');
  ok(await fails(authd, T, `select public.create_assignment('${CID}','')`, [], /title/), 'an assignment needs a title');
  const due = new Date(Date.now() + 86400000).toISOString();
  const AID = await one(authd, T, `select public.create_assignment('${CID}','Essay one','Write 300 words about a place.', $1) r`, [due]);
  ok(!!AID, 'the teacher creates an assignment');
  ok((await one(authd, S1, `select public.get_class('${CID}') r`)).assignments[0].mine === null, 'the student sees it, not started');
  ok((await one(authd, X, `select public.get_assignment('${AID}') r`)) === null, 'an outsider cannot open the assignment');

  // student starts: a private piece
  ok(await fails(authd, X, `select public.start_submission('${AID}')`, [], /Not found/), 'a non-member cannot start it');
  ok(await fails(authd, T, `select public.start_submission('${AID}')`, [], /Not found/), 'the teacher cannot start it');
  const st = await one(authd, S1, `select public.start_submission('${AID}') r`);
  const PID = st.piece_id;
  ok(st.resumed === false && (await pg.query(`select visibility, status from public.pieces where id='${PID}'`)).rows[0].visibility === 'private', 'starting makes a private draft piece');
  ok((await one(authd, S1, `select public.start_submission('${AID}') r`)).piece_id === PID && (await one(authd, S1, `select public.start_submission('${AID}') r`)).resumed === true, 'starting again resumes the same piece');
  ok((await one(authd, S1, `select public.get_class('${CID}') r`)).assignments[0].mine.state === 'writing', 'the student sees it as in progress');
  const row0 = (await one(authd, T, `select public.get_assignment('${AID}') r`)).rows[0];
  ok(row0.state === 'writing' && row0.piece_id === null && row0.word_count === null, 'the teacher sees a draft as started, but not its contents');
  ok(await fails(authd, S1, `select public.set_visibility('piece','${PID}','public')`, [], /stays private/), 'a class piece cannot be made public');
  ok(await fails(authd, S1, `select public.submit_assignment('${AID}')`, [], /nothing to publish/), 'an empty piece cannot be submitted');

  // write something
  const text = 'It rained all week and the harbor smelled of salt and diesel. I walked the pier every morning anyway.';
  await q(authd, S1, `select public.append_batch($1,100,$2::jsonb,$3::jsonb)`, [PID, J([[0, 0, 0], [100, text.length, 0]]), J([{ t: 1, text }])]);
  ok((await one('anon', null, `select public.get_public_piece('${PID}') r`)) === null, 'a draft private piece is not readable by anyone else');

  // submit
  const sub = await one(authd, S1, `select public.submit_assignment('${AID}','My harbor') r`);
  ok(sub.piece_id === PID && sub.late === false && sub.word_count > 10, 'the student submits; it is on time');
  ok(await fails(authd, S1, `select public.submit_assignment('${AID}')`, [], /already submitted/), 'a second submission is refused');
  ok(await fails(authd, S1, `select public.start_submission('${AID}', true)`, [], /already submitted/), 'and so is starting over after submitting');
  ok(await fails(authd, S1, `select public.delete_piece('${PID}')`, [], /submitted to a class/), 'a submitted piece cannot be deleted');
  ok(await fails(authd, S1, `select public.append_batch($1,1,'[]'::jsonb,'[]'::jsonb)`, [PID], /already published/), 'a submitted piece cannot be edited');

  // who can read it
  const asTeacher = await one(authd, T, `select public.get_public_piece('${PID}') r`);
  ok(asTeacher && asTeacher.submission.student === 'Sam Rivera' && asTeacher.submission.teacher_view === true && asTeacher.submission.class === 'English 101' && asTeacher.verification.chain_ok === true, 'the teacher can open it, with the class name and the intact record');
  ok(asTeacher.author_id === null, 'and it links to no public page');
  const asStudent = await one(authd, S1, `select public.get_public_piece('${PID}') r`);
  ok(asStudent && asStudent.mine === true && asStudent.submission.teacher_view === false, 'the student can open their own');
  ok((await one(authd, S2, `select public.get_public_piece('${PID}') r`)) === null, 'another student cannot');
  ok((await one(authd, X, `select public.get_public_piece('${PID}') r`)) === null, 'an outsider cannot');
  ok((await one(authd, T2, `select public.get_public_piece('${PID}') r`)) === null, 'another teacher cannot');
  ok((await one('anon', null, `select public.get_public_piece('${PID}') r`)) === null, 'a signed-out visitor cannot');
  ok((await one('anon', null, `select public.verify_chain('${PID}') r`)) === null && (await one(authd, X, `select public.verify_chain('${PID}') r`)) === null, 'the chain check does not confirm it exists to others');
  ok((await one(authd, T, `select public.verify_chain('${PID}') r`)) === true, 'but works for the teacher');
  ok((await q('anon', null, `select id from public.pieces`)).rows.length === 0, 'the pieces table does not show it to visitors');
  ok((await one('anon', null, `select public.list_public_pieces(20,0) r`)).length === 0, 'it never appears in Browse');
  ok((await one('anon', null, `select public.list_creators(null,20,0) r`)).length === 0, 'its author is not listed as an artist because of it');
  ok(await fails(authd, X, `select public.add_comment('piece','${PID}','hi')`, [], /not found/), 'nobody can comment on it');
  ok(await fails(authd, X, `select public.report_piece('${PID}','spam')`, [], /not found/), 'nobody can report it as a public piece');
  ok(await fails(authd, T, `select public.set_reaction('piece','${PID}',1)`, [], /not found/), 'nobody can react to it');
  const prof = await one('anon', null, `select public.get_public_profile('${S1}') r`);
  ok(!JSON.stringify(prof || {}).includes('My harbor'), 'the student’s public page does not mention it');

  // teacher table
  const ta = await one(authd, T, `select public.get_assignment('${AID}') r`);
  const r1 = ta.rows[0];
  ok(r1.state === 'submitted' && r1.piece_id === PID && r1.word_count > 10 && r1.pasted_chars === 0 && r1.late === false, 'the teacher’s table shows the submission with its statistics');
  ok(ta.rows.length === 1, 'only enrolled students appear');
  await q(authd, S2, `select public.join_class($1,'Dee Park')`, [CODE]);
  ok((await one(authd, T, `select public.get_assignment('${AID}') r`)).rows.map((x) => x.state).join() === 'none,submitted', 'a student who has not started shows as such, in name order');
  ok((await one(authd, S2, `select public.get_assignment('${AID}') r`)).rows === null, 'students do not get the table');

  // late submission and a paste
  const AID2 = await one(authd, T, `select public.create_assignment('${CID}','Essay two','', $1) r`, [new Date(Date.now() - 3600000).toISOString()]);
  const p2 = (await one(authd, S2, `select public.start_submission('${AID2}') r`)).piece_id;
  await q(authd, S2, `select public.append_batch($1,100,$2::jsonb,$3::jsonb)`, [p2, J([[0, 0, 0], [100, 400, 400]]), J([{ t: 1, text: 'x'.repeat(400), paste: 400 }])]);
  const sub2 = await one(authd, S2, `select public.submit_assignment('${AID2}') r`);
  ok(sub2.late === true, 'work submitted after the due time is marked late');
  const r2 = (await one(authd, T, `select public.get_assignment('${AID2}') r`)).rows.find((x) => x.name === 'Dee Park');
  ok(r2.late === true && Number(r2.pasted_chars) === 400 && r2.paste_events === 1, 'the table shows lateness and pasted text');

  // restart an unsubmitted attempt
  const AID3 = await one(authd, T, `select public.create_assignment('${CID}','Essay three') r`);
  const a1 = (await one(authd, S1, `select public.start_submission('${AID3}') r`)).piece_id;
  const a2 = (await one(authd, S1, `select public.start_submission('${AID3}', true) r`)).piece_id;
  ok(a1 !== a2 && (await pg.query(`select count(*)::int n from public.pieces where id='${a1}'`)).rows[0].n === 0, 'starting over replaces the unsubmitted draft');
  ok((await pg.query(`select count(*)::int n from public.submissions where assignment_id='${AID3}'`)).rows[0].n === 1, 'and leaves one submission');
  ok((await one(authd, S1, `select public.delete_piece('${a2}') r`)) === true && (await pg.query(`select count(*)::int n from public.submissions where assignment_id='${AID3}'`)).rows[0].n === 0, 'discarding an unsubmitted draft removes it from the assignment');

  // own list shows it as private
  const mine = await one(authd, S1, `select public.my_pieces() r`);
  ok(mine.some((x) => x.id === PID && x.visibility === 'private'), 'the student’s own list shows it as private');
  const exp = await one(authd, S1, `select public.export_my_data() r`);
  ok(exp.classes_joined[0].class === 'English 101' && exp.submissions.length === 1, 'the data export includes classes and submissions');

  // closing, removing, leaving
  await q(authd, T, `select public.set_class_closed('${CID}', true)`);
  ok(await fails(authd, X, `select public.join_class($1,'Late Larry')`, [CODE], /isn't accepting/), 'a closed class takes no new students');
  ok(await fails(authd, S1, `select public.set_class_closed('${CID}', false)`, [], /Not found/), 'only the teacher can reopen it');
  await q(authd, T, `select public.set_class_closed('${CID}', false)`);
  ok((await one(authd, T, `select public.remove_student('${CID}','${S2}') r`)) === true, 'the teacher removes a student');
  ok((await one(authd, S2, `select public.get_class('${CID}') r`)) === null, 'who then cannot open the class');
  ok((await one(authd, T, `select public.get_assignment('${AID2}') r`)).rows.length === 1, 'and leaves the table');
  ok((await one(authd, T, `select public.get_public_piece('${p2}') r`)) === null, 'and the teacher loses access to their work');
  ok((await one(authd, S2, `select public.get_public_piece('${p2}') r`)) !== null, 'while the student keeps their own piece');
  ok((await one(authd, S1, `select public.leave_class('${CID}') r`)) === true, 'a student can leave');
  ok((await one(authd, T, `select public.get_public_piece('${PID}') r`)) === null, 'and the teacher then loses access to their submissions');
  ok((await one(authd, S1, `select public.delete_piece('${PID}') r`)) === true, 'who can then delete their own piece');

  // deleting
  await q(authd, S1, `select public.join_class($1,'Sam')`, [CODE]);
  ok((await one(authd, S1, `select public.delete_assignment('${AID}') r`)) === false, 'a student cannot delete an assignment');
  ok((await one(authd, T, `select public.delete_assignment('${AID}') r`)) === true, 'the teacher can');
  ok((await one(authd, S1, `select public.delete_class('${CID}') r`)) === false, 'a student cannot delete the class');
  ok((await one(authd, T, `select public.delete_class('${CID}') r`)) === true && (await one(authd, S1, `select public.my_classes() r`)).enrolled.length === 0, 'the teacher deletes the class and it leaves the student’s list');
  ok((await one(authd, S2, `select public.get_public_piece('${p2}') r`)) !== null, 'the student’s piece survives');
  await q(authd, T, `select public.create_class('Temp')`);
  await pg.exec(`delete from auth.users where id='${T}'`);
  ok((await pg.query(`select count(*)::int n from public.classes`)).rows[0].n === 0, 'deleting a teacher account removes their classes');

  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
