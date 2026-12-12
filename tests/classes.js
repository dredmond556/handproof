const fs = require('fs'); fs.mkdirSync(require('path').join(__dirname, 'shots'), { recursive: true });
const { start } = require('./bh');
const base = 'http://localhost:4173/';
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
async function signup(page, name, email, url) {
  await page.goto(base + (url || '#/account')); await page.waitForTimeout(400);
  if (url) await page.goto(base + '#/account'); await page.waitForTimeout(300);
  await page.click('#modeup'); await page.fill('#dn', name); await page.fill('#em', email); await page.fill('#pw', 'correct horse');
  await page.check('#tos'); await page.click('#signup'); await page.waitForTimeout(1200);
}
const text = (page) => page.textContent('#app');
(async () => {
  const h = await start();
  const T = await h.newPage(); const pt = T.page; pt.on('dialog', (d) => d.accept());
  await signup(pt, 'Prof Ada', 'ada@example.com');

  // landing mentions teachers
  await pt.goto(base + '#/'); await pt.waitForTimeout(500);
  ok(/For teachers/.test(await text(pt)) && (await pt.$$('a[href="#/teachers"]')).length >= 1 && (await pt.$$('a[href="#/classes"]')).length >= 1, 'the homepage has a For teachers section and the footer links to Classes');

  // teacher creates a class
  await pt.goto(base + '#/classes'); await pt.waitForTimeout(900);
  ok(/Join a class/.test(await text(pt)) && /You don’t teach a class yet/.test(await text(pt)), 'Classes page loads for a new account');
  await pt.fill('#cn', 'English 101'); await pt.click('#cmake'); await pt.waitForURL(/#\/class\//, { timeout: 8000 }); await pt.waitForTimeout(800);
  const code = (await pt.textContent('#code')).trim();
  ok(/^[A-Z0-9]{8}$/.test(code), 'the class page shows an 8-character code: ' + code);
  ok((await pt.inputValue('#jlink')).endsWith('#/join/' + code), 'and a link that carries the code');
  const classUrl = pt.url();

  // assignment
  await pt.fill('#at', 'Essay one: a place you know'); await pt.fill('#ai', 'Write about a place for at least two paragraphs.');
  await pt.click('#amake'); await pt.waitForURL(/#\/assignment\//, { timeout: 8000 }); await pt.waitForTimeout(800);
  const asgUrl = pt.url();
  ok(/Essay one/.test(await text(pt)) && /0 of 0 submitted/.test(await text(pt)), 'the assignment page opens (nobody has joined yet)');

  // student opens the link signed out, creates an account, and lands on the join page
  const S = await h.newPage(); const ps = S.page; ps.on('dialog', (d) => d.accept());
  await ps.goto(base + '#/join/' + code.toLowerCase()); await ps.waitForTimeout(900);
  ok(/Sign in or create an account/.test(await text(ps)) && !/English 101/.test(await text(ps)), 'signed out, the join link asks for an account and reveals nothing about the class');
  await ps.goto(base + '#/account'); await ps.waitForTimeout(400);
  await ps.click('#modeup'); await ps.fill('#dn', 'Sam'); await ps.fill('#em', 'sam@example.com'); await ps.fill('#pw', 'correct horse');
  await ps.check('#tos'); await ps.click('#signup'); await ps.waitForTimeout(1800);
  ok(/#\/join\//.test(ps.url()) && /Join English 101/.test(await text(ps)), 'after signing up the student comes straight back to join the class');
  ok(/What your teacher can see/.test(await text(ps)) && /Prof Ada/.test(await text(ps)), 'and is told what the teacher can see, and who the teacher is');
  await ps.fill('#jn', 'Sam Rivera'); await ps.click('#jgo'); await ps.waitForURL(/#\/class\//, { timeout: 8000 }); await ps.waitForTimeout(800);
  ok(/English 101/.test(await text(ps)) && /Essay one/.test(await text(ps)) && !(await ps.$('#code')), 'the student joins and sees the assignment, but not the code');
  ok(/Leave class/.test(await text(ps)), 'and can leave the class');

  // student writes it
  await ps.click('a[href*="#/assignment/"]'); await ps.waitForTimeout(800);
  ok(/Before you start/.test(await text(ps)) && /including text you delete/.test(await text(ps)), 'the student is told how it is recorded before starting');
  await ps.click('#go'); await ps.waitForURL(/#\/write/, { timeout: 8000 }); await ps.waitForTimeout(700);
  ok(/Essay one: a place you know/.test(await ps.textContent('h1')) && /Instructions from Prof Ada/.test(await text(ps)) && /Submit to Prof Ada/.test(await ps.textContent('#publish')), 'the editor shows the assignment, the instructions and a Submit button');
  ok(await ps.$eval('#vispick', (e) => e.hidden), 'and has no public/link-only choice');
  ok(/Only you and Prof Ada can open it/.test(await ps.textContent('#where')), 'and says who can see it');
  await ps.click('#x');
  await ps.keyboard.type('The harbor was quiet before the boats came in. A gull walked the length of the pier and looked at nothing. '.repeat(2), { delay: 4 });
  await ps.keyboard.press('Backspace'); await ps.keyboard.press('Backspace');
  await ps.waitForTimeout(1600);
  // reload mid-assignment: the draft resumes
  await ps.reload(); await ps.waitForTimeout(1500);
  ok(/Essay one/.test(await ps.textContent('h1')) && (await ps.inputValue('#x')).length > 100, 'after a reload the assignment draft is still there');
  await ps.click('#publish'); await ps.waitForURL(/#\/assignment\//, { timeout: 9000 }); await ps.waitForTimeout(1200);
  ok(/Submitted/.test(await text(ps)) && /View your submission/.test(await text(ps)), 'submitting returns to the assignment, marked Submitted');
  const pieceHref = await ps.getAttribute('a[href*="#/p/"]', 'href');

  // the student's own view of it
  await ps.click('a[href*="#/p/"]'); await ps.waitForTimeout(1500);
  const bs = await text(ps);
  ok(/Private/.test(bs) && /class submission/i.test(bs) && !(await ps.$('#fb')) && !(await ps.$('#reportopen')) && !(await ps.$('#vispanel')), 'the student sees it as private, with no feedback, report or sharing controls');
  ok(await ps.$('.rp-text, #rp') !== null, 'and the replay');
  await ps.goto(base + '#/account'); await ps.waitForTimeout(1200);
  ok(/Class submission/.test(await text(ps)) && (await ps.$$('[data-cdel]')).length === 0, 'Account marks it as a class submission with no delete button');

  // teacher sees the submission
  await pt.goto(asgUrl); await pt.reload(); await pt.waitForTimeout(1500);
  const bt = await text(pt);
  ok(/1 of 1 submitted/.test(bt) && /Sam Rivera/.test(bt) && /No pasted text/.test(bt), 'the teacher sees 1 of 1 submitted, by the name the student gave, with no pasted text');
  await pt.click('.rowitem.sub a'); await pt.waitForTimeout(1500);
  const bp = await text(pt);
  ok(/Sam Rivera/.test(bp) && /English 101/.test(bp) && /Private/.test(bp) && /How to read this/.test(bp), 'the teacher opens it: student, class, private marker and reading guidance');
  ok(/The record is intact/.test(bp), 'with the integrity check passing');
  await pt.screenshot({ path: 'shots/class-piece-teacher.png', fullPage: true });
  await pt.goto(asgUrl); await pt.reload(); await pt.waitForTimeout(1200);
  await pt.screenshot({ path: 'shots/class-assignment-teacher.png', fullPage: true });

  // an outsider and a signed-out visitor cannot open the piece
  const O = await h.newPage(); const po = O.page;
  await signup(po, 'Cy', 'cy@example.com');
  await po.goto(base + pieceHref); await po.reload(); await po.waitForTimeout(1500);
  ok(/isn’t here/.test(await text(po)), 'another signed-in user gets "isn’t here"');
  const V = await h.newPage(); const pv = V.page;
  await pv.goto(base + pieceHref); await pv.waitForTimeout(1500);
  ok(/isn’t here/.test(await text(pv)) && /sign in/i.test(await text(pv)), 'a signed-out visitor gets "isn’t here" with a hint to sign in');
  await pv.goto(base + '#/browse'); await pv.waitForTimeout(1200);
  ok(!/Essay one|harbor/i.test(await text(pv)), 'and it never shows in Browse');
  await po.goto(base + '#/join/ZZZZZZZZ'); await po.waitForTimeout(1200);
  ok(/doesn’t match a class/.test(await text(po)), 'a wrong code says so');
  await po.goto(classUrl); await po.waitForTimeout(1200);
  ok(/isn’t here/.test(await text(po)), 'a non-member cannot open the class page');

  // teacher: close class, roster, mobile layout
  await pt.goto(classUrl); await pt.reload(); await pt.waitForTimeout(1200);
  ok(/Sam Rivera/.test(await text(pt)) && /1 of 1 in/.test(await text(pt)), 'the class page lists the student and the count');
  await pt.click('#toggle'); await pt.waitForTimeout(900);
  ok(/Closed to new students/.test(await text(pt)), 'the teacher can close the class to new students');
  await po.goto(base + '#/join/' + code); await po.waitForTimeout(1200);
  ok(/isn’t accepting new students/.test(await text(po)), 'and a new student is told so');
  const M = await h.newPage({ viewport: { width: 375, height: 800 } }); const pm = M.page;
  await pt.context().cookies();
  await pm.goto(base + '#/'); await pm.waitForTimeout(300);
  await pm.goto(base + '#/account'); await pm.waitForTimeout(400);
  await pm.click('#modeup'); await pm.fill('#dn', 'Prof Mobile'); await pm.fill('#em', 'mob@example.com'); await pm.fill('#pw', 'correct horse');
  await pm.check('#tos'); await pm.click('#signup'); await pm.waitForTimeout(1200);
  await pm.goto(base + '#/classes'); await pm.waitForTimeout(800);
  await pm.fill('#cn', 'Mobile class'); await pm.click('#cmake'); await pm.waitForURL(/#\/class\//); await pm.waitForTimeout(700);
  const ow = await pm.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(ow <= 1, 'the class page does not scroll sideways on a phone');
  await pm.screenshot({ path: 'shots/class-mobile.png', fullPage: true });

  // student leaves: the teacher loses it
  await ps.goto(classUrl); await ps.reload(); await ps.waitForTimeout(1000);
  await ps.click('#leave'); await ps.waitForURL(/#\/classes/, { timeout: 8000 }); await ps.waitForTimeout(600);
  await pt.goto(asgUrl); await pt.reload(); await pt.waitForTimeout(1200);
  ok(/0 of 0 submitted/.test(await text(pt)), 'after the student leaves, the teacher no longer sees them');

  for (const x of [T, S, O, V, M]) { const bad = x.problems.filter((p) => !/401|403|400/.test(p)); if (bad.length) console.log('PROBLEMS', bad); ok(bad.length === 0, 'no page errors or CSP problems'); }
  console.log(`\n${pass} passed, ${fail} failed`); await h.stop(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
