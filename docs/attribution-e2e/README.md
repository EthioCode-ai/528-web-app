# Attribution end-to-end journey (marketing page -> register -> login -> checkout)

Real Chromium, real production build of this app, TLS on `*.neuromart.ai` (host-mapped to localhost so the
`Domain=.neuromart.ai` cookie behaves exactly as in production), and a mock API that records what the backend would receive.

1. `openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout /tmp/e2e/key.pem -out /tmp/e2e/cert.pem -subj "/CN=neuromart.ai" -addext "subjectAltName=DNS:neuromart.ai,DNS:528web.neuromart.ai,DNS:api.neuromart.ai"`
2. Build with `NEXT_PUBLIC_API_URL=https://api.neuromart.ai:9443/api npx next build`, then `npx next start -p 3000`.
3. `node servers.js` (mock API :9443, TLS front for the app :8443, marketing page with the snippet :8444).
4. `node journey.js` (needs `playwright`; unset `HTTPS_PROXY` if your environment sets one). Paths inside the scripts assume /tmp/e2e.
Result at time of writing: 8/8 checks pass.
