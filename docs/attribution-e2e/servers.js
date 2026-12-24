const https = require('https'), http = require('http'), fs = require('fs');
const opts = { key: fs.readFileSync('/tmp/e2e/key.pem'), cert: fs.readFileSync('/tmp/e2e/cert.pem') };
const calls = []; // what the "backend" saw
let user = null;

// --- mock backend (https://api.neuromart.ai:9443) ---
https.createServer(opts, (req, res) => {
  const cors = { 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const path = req.url.replace(/^\/api/, '').split('?')[0];
    const json = (code, obj) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (path === '/__calls') return json(200, calls);
    const parsed = body ? JSON.parse(body) : null;
    calls.push({ method: req.method, path, auth: !!req.headers.authorization, body: parsed });
    const u = { id: 7, email: 'e2e@example.com', first_name: 'E', last_name: 'Two', subscription_tier: 'free', email_verified: true };
    if (path === '/auth/register' || path === '/auth/login') return json(200, { token: 'tok-e2e', user: u });
    if (path === '/auth/me') return json(200, u);
    if (path === '/attribution') return json(200, { saved: true });
    if (path === '/stripe/prices') return json(200, ['scholar','elite'].flatMap((tier) => [['monthly','month',1,2999],['annual','year',1,24999]].map(([n,i,c,a]) => ({ id: `price_${tier}_${n}`, tier, plan: `${tier}_${n}`, unit_amount: a, interval: i, interval_count: c, currency: 'usd' }))));
    if (path === '/stripe/create-checkout-session') return json(200, { url: 'https://checkout.stripe.test/c/pay' });
    json(200, {});
  });
}).listen(9443);

// --- web app TLS front (https://528web.neuromart.ai:8443 -> next start :3000) ---
https.createServer(opts, (req, res) => {
  const p = http.request({ host: '127.0.0.1', port: 3000, path: req.url, method: req.method, headers: { ...req.headers, host: 'localhost:3000' } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p);
}).listen(8443);

// --- marketing page (https://neuromart.ai:8444) with the real snippet ---
const snippet = fs.readFileSync('/home/claude/528-web-app/docs/marketing-site-attribution-snippet.html', 'utf8');
https.createServer(opts, (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<!doctype html><title>528 AI</title><h1>Marketing</h1><a id="cta" href="https://528web.neuromart.ai:8443/register">Start free</a>${snippet}`);
}).listen(8444);
console.log('servers up');
