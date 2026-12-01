// Member sign-in for the iPhone website (docs/MEMBER-PWA-REQUIREMENTS.md §3.2).
// A request with `X-Client: web` gets its refresh token as an HttpOnly cookie
// instead of in the reply body, so page scripts never see it and Safari's
// 7-day storage clean-up can't remove it. One cookie per society; it travels
// only to /api/v1/member-auth/*. The Android app sends no X-Client header and
// keeps the token in the body, exactly as before (WEB-AUTH-5).
const { isSecureRequest } = require('./staffSessions');

const COOKIE_PATH = '/api/v1/member-auth';
const MAX_AGE_MS = 365 * 24 * 3600 * 1000; // matches REFRESH_TOKEN_DAYS
const TOKEN_RE = /^[0-9a-f]{64}$/;

function isWeb(req) {
  return String(req.headers['x-client'] || '').trim().toLowerCase() === 'web';
}

// `__Secure-` behind HTTPS (nginx sets X-Forwarded-Proto), plain on http dev/CI
function cookieName(req, slug) {
  return `${isSecureRequest(req) ? '__Secure-' : ''}esm_m_${slug}`;
}

function cookieOptions(req) {
  return { httpOnly: true, secure: isSecureRequest(req), sameSite: 'strict', path: COOKIE_PATH };
}

// WEB-AUTH-4: the custom X-Client header already forces a CORS pre-flight for
// any cross-origin attempt (and CORS never allows credentials); Fetch
// Metadata rejects the rest. Same-origin pages always pass.
function sameOriginGuard(req, res) {
  if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') {
    res.status(403).json({ error: 'Cross-site request rejected' });
    return false;
  }
  if (!req.tenant) {
    res.status(400).json({ error: 'Society required' });
    return false;
  }
  return true;
}

function readToken(req) {
  const jar = req.cookies || {};
  const slug = req.tenant;
  const raw = jar[`__Secure-esm_m_${slug}`] || jar[`esm_m_${slug}`];
  return typeof raw === 'string' && TOKEN_RE.test(raw) ? raw : null;
}

function setToken(res, req, token) {
  res.cookie(cookieName(req, req.tenant), token, { ...cookieOptions(req), maxAge: MAX_AGE_MS });
}

function clearToken(res, req) {
  res.clearCookie(cookieName(req, req.tenant), cookieOptions(req));
}

// The reply for login / set-pin / refresh: the token goes in the body for the
// app, or into the cookie (and not the body) for the website
function sessionReply(req, res, body, refreshToken) {
  if (isWeb(req)) {
    setToken(res, req, refreshToken);
    return res.json(body);
  }
  return res.json({ ...body, refresh_token: refreshToken });
}

module.exports = { isWeb, sameOriginGuard, readToken, setToken, clearToken, sessionReply, COOKIE_PATH };
