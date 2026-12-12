const fs = require('fs'); fs.mkdirSync(require('path').join(__dirname, 'shots'), { recursive: true });
const { start } = require('./bh');
const base = 'http://localhost:4173/';
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
const text = (page) => page.textContent('#app');
async function signup(page, name, email) {
  await page.goto(base + '#/account'); await page.waitForTimeout(400);
  await page.click('#modeup'); await page.fill('#dn', name); await page.fill('#em', email); await page.fill('#pw', 'correct horse');
  await page.check('#tos'); await page.click('#signup'); await page.waitForTimeout(1300);
}
async function signin(page, email) {
  await page.goto(base + '#/account'); await page.waitForTimeout(500);
  await page.fill('#em', email); await page.fill('#pw', 'correct horse'); await page.click('#signin'); await page.waitForTimeout(1300);
}
(async () => {
  const h = await start();
  // ---- ordinary draft: write on device 1, continue on device 2 ----
  const D1 = await h.newPage(); const p1 = D1.page; p1.on('dialog', (d) => d.accept());
  await signup(p1, 'Wren', 'wren@example.com');
  await p1.goto(base + '#/write'); await p1.waitForTimeout(600);
  await p1.fill('#t', 'Morning pages');
  await p1.click('#x'); await p1.keyboard.type('The kettle was loud and nobody was awake yet. ', { delay: 5 });
  await p1.keyboard.type('I wrote the first line three times before I kept it.', { delay: 5 });
  await p1.waitForTimeout(9500);
  // reload: a signed-in cloud draft must stay a cloud draft (it used to be downgraded on reload)
  await p1.reload(); await p1.waitForTimeout(1800);
  ok((await p1.inputValue('#x')).includes('kettle') && /recorded to your account/.test(await p1.textContent('#where')), 'after a reload the draft is still recording to the account');
  await p1.waitForTimeout(500);
  const D2 = await h.newPage(); const p2 = D2.page; p2.on('dialog', (d) => d.accept());
  await signin(p2, 'wren@example.com');
  await p2.goto(base + '#/account'); await p2.waitForTimeout(1500);
  ok(/Unfinished draft/.test(await text(p2)) && (await p2.$$('[data-resume]')).length === 1, 'device 2 sees the unfinished draft in Account with a Continue button');
  await p2.click('[data-resume]'); await p2.waitForURL(/#\/write/, { timeout: 8000 }); await p2.waitForTimeout(1500);
  ok((await p2.inputValue('#x')).includes('I wrote the first line three times') && (await p2.inputValue('#t')) === 'Morning pages', 'continuing there loads the text and title');
  ok(/recorded to your account/.test(await p2.textContent('#where')), 'and keeps recording to the account');
  await p2.click('#x'); await p2.keyboard.press('End'); await p2.keyboard.type(' Then the light came in.', { delay: 5 });
  await p2.waitForTimeout(9500);
  // device 1 is now stale: opening the editor there shows the conflict screen
  await p1.reload(); await p1.waitForTimeout(1800);
  ok(/This draft moved on/.test(await text(p1)) && !(await p1.$('#x')), 'the older device is told the draft moved on instead of overwriting it');
  await p1.click('#usesrv'); await p1.waitForURL(/#\/write/, { timeout: 8000 }); await p1.waitForTimeout(1500);
  ok((await p1.inputValue('#x')).includes('Then the light came in.'), 'loading the latest version brings in what was written on the other device');
  await p1.click('#x'); await p1.keyboard.press('End'); await p1.keyboard.type(' Done.', { delay: 5 });
  await p1.waitForTimeout(9500);
  await p1.click('#publish'); await p1.waitForURL(/#\/p\//, { timeout: 9000 }); await p1.waitForTimeout(1500);
  const bp = await text(p1);
  ok(/Then the light came in\. Done\./.test(bp) && /The record is intact/.test(bp), 'publishing gives the combined text with an intact record');
  ok(!/pasted/i.test(bp.replace(/No pasted text was recorded/, '')), 'and nothing was counted as pasted');
  // device 2 still holds the old local copy of a published piece: it's cleaned up, not resurrected
  await p2.reload(); await p2.waitForTimeout(1800);
  ok((await p2.$('#x')) !== null, 'and the editor is usable');

  // ---- class assignment across devices ----
  const T = await h.newPage(); const pt = T.page; pt.on('dialog', (d) => d.accept());
  await signup(pt, 'Prof Reed', 'reed@example.com');
  await pt.goto(base + '#/classes'); await pt.waitForTimeout(800);
  await pt.fill('#cn', 'Writing 201'); await pt.click('#cmake'); await pt.waitForURL(/#\/class\//); await pt.waitForTimeout(800);
  const code = (await pt.textContent('#code')).trim();
  await pt.fill('#at', 'Memoir page'); await pt.fill('#ai', 'One page.'); await pt.click('#amake'); await pt.waitForURL(/#\/assignment\//); await pt.waitForTimeout(600);
  const asg = pt.url();
  const S1 = await h.newPage(); const s1 = S1.page; s1.on('dialog', (d) => d.accept());
  await signup(s1, 'Stu', 'stu@example.com');
  await s1.goto(base + '#/join/' + code); await s1.waitForTimeout(1200);
  await s1.fill('#jn', 'Stu Dent'); await s1.click('#jgo'); await s1.waitForURL(/#\/class\//); await s1.waitForTimeout(700);
  await s1.goto(asg); await s1.reload(); await s1.waitForTimeout(1000);
  await s1.click('#go'); await s1.waitForURL(/#\/write/); await s1.waitForTimeout(700);
  await s1.click('#x'); await s1.keyboard.type('My grandmother kept her recipes in her head and told them like stories. ', { delay: 5 });
  await s1.waitForTimeout(9500);
  const S2 = await h.newPage(); const s2 = S2.page; s2.on('dialog', (d) => d.accept());
  await signin(s2, 'stu@example.com');
  await s2.goto(asg); await s2.reload(); await s2.waitForTimeout(1500);
  ok(/Continue writing/.test(await text(s2)) && /another device/.test(await text(s2)), 'on a second device the assignment offers Continue writing');
  await s2.click('#cont'); await s2.waitForURL(/#\/write/, { timeout: 8000 }); await s2.waitForTimeout(1500);
  ok(/Memoir page/.test(await s2.textContent('h1')) && (await s2.inputValue('#x')).includes('recipes in her head') && /Submit to Prof Reed/.test(await s2.textContent('#publish')), 'it opens in assignment mode with the text so far');
  await s2.click('#x'); await s2.keyboard.press('End'); await s2.keyboard.type('She never wrote a measurement down.', { delay: 5 });
  await s2.waitForTimeout(9500);
  await s2.click('#publish'); await s2.waitForURL(/#\/assignment\//, { timeout: 9000 }); await s2.waitForTimeout(1200);
  ok(/Submitted/.test(await text(s2)), 'and can be submitted from there');
  // the first device is stale and its draft is gone: it must not resurrect or error
  await s1.goto(base + '#/write'); await s1.reload(); await s1.waitForTimeout(2000);
  ok(/This draft is gone|moved on/.test(await text(s1)), 'the first device is told the draft is gone, not left to write into nothing');
  await pt.goto(asg); await pt.reload(); await pt.waitForTimeout(1500);
  await pt.click('.rowitem.sub a'); await pt.waitForTimeout(1500);
  const tb = await text(pt);
  ok(/recipes in her head/.test(tb) && /She never wrote a measurement down\./.test(tb) && /The record is intact/.test(tb), 'the teacher sees the text from both devices with an intact record');

  // ---- private profile ----
  const W = await h.newPage(); const pw = W.page; pw.on('dialog', (d) => d.accept());
  await signup(pw, 'Hidden Hana', 'hana@example.com');
  await pw.goto(base + '#/account'); await pw.waitForTimeout(1500);
  ok((await pw.$$('input[name="pvis"]')).length === 3, 'Account offers public, link only and private');
  await pw.check('input[name="pvis"][value="private"]'); await pw.click('#savepf'); await pw.waitForTimeout(1200);
  ok(/Saved/.test(await pw.textContent('#pmsg')), 'the setting saves');
  const hid = await pw.getAttribute('#viewpf', 'href');
  await pw.goto(base + hid); await pw.waitForTimeout(1200);
  ok(/Private/.test(await text(pw)) && /Hidden Hana/.test(await text(pw)), 'the owner still sees the page, marked Private');
  const V = await h.newPage(); const pv = V.page;
  await pv.goto(base + hid); await pv.waitForTimeout(1500);
  ok(/isn’t here/.test(await text(pv)), 'a visitor with the link gets “isn’t here”');
  await pv.goto(base + '#/artists'); await pv.waitForTimeout(1200);
  ok(!/Hidden Hana/.test(await text(pv)), 'and she isn’t in Artists');

  for (const x of [D1, D2, T, S1, S2, W, V]) { const bad = x.problems.filter((p) => !/401|403|400/.test(p)); if (bad.length) console.log('PROBLEMS', bad); ok(bad.length === 0, 'no page errors or CSP problems'); }
  console.log(`\n${pass} passed, ${fail} failed`); await h.stop(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
