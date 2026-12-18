const fs = require('fs'); fs.mkdirSync(require('path').join(__dirname, 'shots'), { recursive: true });
const { start } = require('./bh');
const base = 'http://localhost:4173/';
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
(async () => {
  const h = await start(); const A = await h.newPage(); const p = A.page;
  await p.goto(base + '#/account'); await p.waitForTimeout(300);
  await p.click('#modeup'); await p.fill('#dn', 'Ada'); await p.fill('#em', 'ada@example.com'); await p.fill('#pw', 'correct horse'); await p.check('#tos'); await p.click('#signup'); await p.waitForTimeout(900);
  await p.goto(base + '#/write'); await p.waitForTimeout(400);
  await p.fill('#t', 'Votes'); await p.click('#x'); await p.keyboard.type('Some words to publish here, enough to count.', { delay: 4 });
  await p.waitForTimeout(1200); await p.click('#publish'); await p.waitForURL(/#\/p\//, { timeout: 8000 }); await p.waitForTimeout(900);
  const piece = p.url();
  await p.goto(base + '#/browse'); await p.waitForTimeout(900);
  let t = (await p.textContent('.tile .tvotes')).replace(/\s+/g, '').trim();
  ok(t === '00', 'a new piece shows 0 up and 0 down on its tile');
  ok((await p.getAttribute('.tile .tvotes', 'aria-label')) === '0 thumbs up, 0 thumbs down', 'with a readable label');
  await p.goto(piece); await p.waitForTimeout(900); await p.click('#rup'); await p.waitForTimeout(600);
  await p.goto(base + '#/browse'); await p.waitForTimeout(900);
  t = (await p.textContent('.tile .tvotes')).replace(/\s+/g, '').trim();
  ok(t === '10', 'the tile shows the vote after reacting');
  await p.goto(base + '#/w/' + (await h.pg.query(`select id from auth.users where email='ada@example.com'`)).rows[0].id); await p.waitForTimeout(900);
  ok(!!(await p.$('.tile .tvotes')), 'writer pages show votes on tiles too');
  await p.screenshot({ path: 'shots/tilevotes.png', fullPage: true });
  console.log(pass + ' passed, ' + fail + ' failed'); await h.stop(); process.exit(fail ? 1 : 0);
})();
