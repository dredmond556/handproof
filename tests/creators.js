const { start } = require('./bh');
const base = 'http://localhost:4173/';
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
(async () => {
  const h = await start(); const D = await h.newPage(); const p = D.page;
  const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(base + '#/creators'); await p.waitForTimeout(800);
  const t = await p.textContent('#app');
  ok(/Show how you made it/.test(t), 'creator page renders');
  ok(/Copy for a video description/.test(t), 'explains the description button');
  ok(/evidence, not a certificate/.test(t) && /No AI was involved|That no AI was involved/.test(t), 'states it is not proof of no AI');
  ok(/thumbs up or down/.test(t) && /comment/.test(t), 'mentions votes and comments');
  ok((await p.$$('a[href="#/make"]')).length >= 2, 'links to upload');
  await p.goto(base + '#/'); await p.waitForTimeout(600);
  ok((await p.$$('a[href="#/creators"]')).length >= 2, 'landing and footer link to creators');
  ok(errs.length === 0, 'no page errors');
  console.log(pass + ' passed, ' + fail + ' failed');
  await h.stop(); process.exit(fail ? 1 : 0);
})();
