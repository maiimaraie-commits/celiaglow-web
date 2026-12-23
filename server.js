'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DIST_DIR = path.join(__dirname, 'dist');
const INDEX_FILE = path.join(DIST_DIR, 'index.html');

app.disable('x-powered-by');

// Basic hardening headers for a staff-only clinic portal.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'celiaglow-clinic' });
});

// Runtime configuration: read from the environment on every request so the
// branch environment variables saved in AppJet Settings take effect without
// a rebuild. The anon key is a public client key; no service-role key is used.
/**
 * Accepts the Supabase project base URL as well as the REST/Auth endpoint URLs
 * (e.g. https://<ref>.supabase.co/rest/v1) and returns the project base URL,
 * because the Supabase client builds its Auth and REST paths from that base.
 */
function normalizeSupabaseUrl(value) {
  let url = String(value || '').trim().replace(/\/+$/, '');
  url = url.replace(/\/(rest|auth)\/v\d+$/i, '');
  return url.replace(/\/+$/, '');
}

app.get('/api/config', (req, res) => {
  const rawUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();

  let urlLooksValid = false;
  try {
    const parsed = new URL(rawUrl);
    urlLooksValid = parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    urlLooksValid = false;
  }

  const configured = Boolean(rawUrl && supabaseAnonKey && urlLooksValid);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    configured,
    supabaseUrl: configured ? rawUrl : '',
    supabaseAnonKey: configured ? supabaseAnonKey : '',
    // Non-secret diagnostics: presence flags only, never the values.
    diagnostics: {
      urlPresent: Boolean(rawUrl),
      keyPresent: Boolean(supabaseAnonKey),
      urlLooksValid,
    },
  });
});

app.use(
  express.static(DIST_DIR, {
    index: false,
    setHeaders(res, filePath) {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  })
);

// SPA fallback for client-side routes.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'not_found' });
  }
  if (!fs.existsSync(INDEX_FILE)) {
    return res
      .status(503)
      .type('text/plain; charset=utf-8')
      .send('التطبيق لم يُبنَ بعد. شغّل npm run build أولاً.');
  }
  res.setHeader('Cache-Control', 'no-cache');
  return res.sendFile(INDEX_FILE);
});

app.listen(PORT, HOST, () => {
  console.log(`CeliaGlow Clinic portal listening on http://${HOST}:${PORT}`);
});
