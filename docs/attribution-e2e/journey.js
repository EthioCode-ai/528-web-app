const { chromium } = require('playwright');
const RULES = 'MAP neuromart.ai 127.0.0.1, MAP *.neuromart.ai 127.0.0.1';
const out = []; const ok = (name, cond, extra) => { out.push({ name, pass: !!cond, extra }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); };
const https = require('https');
const getCalls = () => new Promise((resolve, reject) => https.get({ host: '127.0.0.1', port: 9443, path: '/api/__calls', rejectUnauthorized: false, headers: { host: 'api.neuromart.ai' } }, (r) => { let b=''; r.on('data', (c) => b += c); r.on('end', () => resolve(JSON.parse(b))); }).on('error', reject));

(async () => {
  const browser = await chromium.launch({ args: [`--host-resolver-rules=${RULES}`, '--no-proxy-server', '--ignore-certificate-errors'] });

  // ===== Journey 1: ad click -> marketing page -> register -> verify page -> dashboard -> settings checkout =====
  let ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  let page = await ctx.newPage();
  await page.goto('https://neuromart.ai:8444/solutions/528-mcat-study-engine?rdt_cid=3184742045291813272&ttclid=E.C.P_tt1&oppref=oprefABC&gclid=Cj0KCQtest&utm_source=reddit');
  const cookieOnMarketing = (await ctx.cookies()).find((c) => c.name === '__528_attr');
  ok('marketing page set the shared cookie on .neuromart.ai', cookieOnMarketing && cookieOnMarketing.domain === '.neuromart.ai' && cookieOnMarketing.secure);
  const cookieValue = cookieOnMarketing ? JSON.parse(decodeURIComponent(cookieOnMarketing.value)) : {};
  ok('cookie holds the four click IDs and no UTM/PII', cookieValue.redditClickId === '3184742045291813272' && cookieValue.tiktokClickId === 'E.C.P_tt1' && cookieValue.chatgptOppref === 'oprefABC' && cookieValue.gclid === 'Cj0KCQtest' && !/utm|source|email/i.test(JSON.stringify(cookieValue)));
  const href = await page.getAttribute('#cta', 'href');
  ok('CTA link carries IDs as cookie-blocked fallback', href.includes('rdt_cid=3184742045291813272') && href.includes('ttclid='));

  // click CTA -> web app register page (different host, cookie must carry over)
  await page.click('#cta');
  await page.waitForURL(/528web\.neuromart\.ai:8443\/register/);
  const urlClean = page.url();
  await page.fill('input[type=text] >> nth=0', 'E'); await page.fill('input[type=text] >> nth=1', 'Two');
  await page.fill('input[type=email]', 'e2e@example.com'); await page.fill('input[type=password]', 'Passw0rd!x');
  await page.click('button[type=submit]');
  await page.waitForURL(/verify-email/, { timeout: 15000 });
  await page.waitForTimeout(800);
  let calls = await getCalls(ctx);
  const regSync = calls.find((c) => c.path === '/attribution');
  ok('registration saved click IDs against the new account (before email verification)', regSync && regSync.auth && regSync.body.redditClickId === '3184742045291813272' && regSync.body.tiktokClickId === 'E.C.P_tt1' && regSync.body.chatgptOppref === 'oprefABC' && regSync.body.gclid === 'Cj0KCQtest', JSON.stringify(regSync && regSync.body));
  ok('no personal data in the attribution request', regSync && !/email|password|e2e@/i.test(JSON.stringify(regSync.body)));

  // later visit: settings (dashboard layout) then checkout
  await page.goto('https://528web.neuromart.ai:8443/settings');
  await page.waitForSelector('text=Subscribe', { timeout: 15000 });
  const before = (await getCalls(ctx)).length;
  await page.locator('button:has-text("Subscribe")').first().click();
  await page.waitForTimeout(1500);
  calls = await getCalls(ctx);
  const checkout = calls.find((c) => c.path === '/stripe/create-checkout-session');
  ok('checkout request includes attribution', checkout && checkout.body.priceId && checkout.body.attribution && checkout.body.attribution.redditClickId === '3184742045291813272' && checkout.body.attribution.gclid === 'Cj0KCQtest', JSON.stringify(checkout && checkout.body));
  await ctx.close();

  // ===== Journey 2: returning user, different browser, lands straight on login with a newer Reddit click =====
  ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  page = await ctx.newPage();
  await page.goto('https://528web.neuromart.ai:8443/login?rdt_cid=999000111');
  await page.fill('input[type=email]', 'e2e@example.com'); await page.fill('input[type=password]', 'Passw0rd!x');
  await page.click('button[type=submit]');
  await page.waitForURL(/dashboard/, { timeout: 15000 });
  await page.waitForTimeout(800);
  calls = await getCalls(ctx);
  const loginSyncs = calls.filter((c) => c.path === '/attribution');
  const last = loginSyncs[loginSyncs.length - 1];
  ok('login saves a newer click ID for the account', last && last.body.redditClickId === '999000111', JSON.stringify(last && last.body));

  // ===== Journey 3: cookies blocked on landing page -> link fallback still carries the ID to the web app =====
  await ctx.close();
  ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  page = await ctx.newPage();
  await page.route('**/__noop', (r) => r.abort());
  await page.goto('https://neuromart.ai:8444/?rdt_cid=555');
  await ctx.clearCookies();           // simulate cookie blocking / deletion after landing
  await page.click('#cta');
  await page.waitForURL(/528web\.neuromart\.ai:8443\/register/);
  await page.waitForTimeout(1500);
  const arrived = await page.evaluate(() => JSON.parse(decodeURIComponent((document.cookie.split('; ').find((c) => c.startsWith('__528_attr=')) || '=%7B%7D').split('=')[1])));
  ok('fallback: ID passed on the CTA link is captured by the web app', arrived.redditClickId === '555', JSON.stringify(arrived));
  await browser.close();
  const failed = out.filter((o) => !o.pass).length;
  console.log(`\n${out.length - failed}/${out.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('journey crashed:', e.message); process.exit(2); });
