const { start } = require('./bh');
const base = 'http://localhost:4173/';
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
(async () => {
  const h = await start();
  const D = await h.newPage(); const p = D.page;
  const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(base + '#/teachers'); await p.waitForTimeout(900);
  const t = await p.textContent('#app');
  ok(/See how each assignment was written/.test(t), 'teacher page renders its headline');
  ok(/made up/.test(t) && /aren.t real students/.test(t), 'examples are labelled as made up');
  ok(/not as proof/.test(t) && /Whose ideas they were/.test(t), 'states what it cannot show');
  ok(/Privacy for students/.test(t), 'has a student-privacy section');
  ok((await p.$$('#demoA .replay')).length === 1 && (await p.$$('#demoB .replay')).length === 1, 'both demo replays mounted');
  ok((await p.$$('#demoB .pastemark')).length >= 1, 'pasted example shows a paste mark');
  ok((await p.$$('#demoA .pastemark')).length === 0, 'typed example has no paste mark');
  await p.click('#demoA .rp-play'); await p.waitForTimeout(2500);
  const txt = await p.textContent('#demoA .rp-text');
  ok(/market/.test(txt), 'playing the typed example shows text');
  ok((await p.$$('a[href="#/classes"]')).length >= 2, 'links to set up a class');
  // landing and footer link to it
  await p.goto(base + '#/'); await p.waitForTimeout(700);
  ok((await p.$$('a[href="#/teachers"]')).length >= 1, 'landing links to the teacher page');
  ok((await p.$$('footer a[href="#/teachers"], .foot-links a[href="#/teachers"]')).length >= 1, 'footer links to the teacher page');
  ok(errs.length === 0, 'no page errors ' + errs.join('|'));
  await p.goto(base + '#/teachers'); await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(500);
  await p.screenshot({ path: 'shots/teachers-mobile.png', fullPage: true });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= 392), 'no horizontal scroll on a phone');
  console.log(pass + ' passed, ' + fail + ' failed');
  await h.stop(); process.exit(fail ? 1 : 0);
})();
