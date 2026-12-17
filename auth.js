import { createHmac } from 'node:crypto';
import { auth } from 'express-openid-connect';

export function authConfig(env = process.env) {
  const { AUTH0_DOMAIN, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET, AUTH0_SECRET, AUTH0_BASE_URL } = env;
  if (![AUTH0_DOMAIN, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET, AUTH0_SECRET, AUTH0_BASE_URL].every(Boolean)) return null;
  const base = new URL(AUTH0_BASE_URL);
  if (base.origin !== AUTH0_BASE_URL || !(base.protocol === 'https:' ||
      (base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname)))) {
    throw new Error('AUTH0_BASE_URL must be the site origin without a trailing slash. Use HTTPS outside local development.');
  }
  if (!/^[a-z0-9.-]+$/i.test(AUTH0_DOMAIN)) throw new Error('Use only the host name for AUTH0_DOMAIN.');
  return {
    issuerBaseURL: 'https://' + AUTH0_DOMAIN,
    baseURL: base.origin,
    clientID: AUTH0_CLIENT_ID,
    clientSecret: AUTH0_CLIENT_SECRET,
    secret: AUTH0_SECRET,
    authRequired: false,
    auth0Logout: true,
    authorizationParams: { response_type: 'code', response_mode: 'query', scope: 'openid profile email' },
    session: { name: 'marginP3', cookie: { httpOnly: true, sameSite: 'Lax', secure: base.protocol === 'https:' } },
    routes: { login: '/api/auth/login', callback: '/api/auth/callback', logout: false },
  };
}

export function mountAuth(app, config) {
  // Keep the existing /api/* hosting rule and the SDK callback path identical.
  if (config) {
    // Detect a switched account in another tab without exposing the Auth0 subject.
    app.locals.libraryKey = sub => createHmac('sha256', config.secret).update('library:' + sub).digest('base64url');
    app.use(auth(config));
    // Only public identifiers. The browser sends registration directly to Auth0.
    app.get('/api/auth/registration', (_req,res) => res.json({
      issuer:config.issuerBaseURL, clientId:config.clientID
    }));
    app.get('/api/auth/google', (req,res) => res.oidc.login({
      returnTo:config.baseURL, authorizationParams:{connection:'google-oauth2'}
    }));
    app.get('/api/auth/signup', (req, res) => res.oidc.login({
      returnTo: config.baseURL,
      authorizationParams: { screen_hint: 'signup' },
    }));
    app.post('/api/auth/logout', (req, res) => {
      if (req.get('origin') !== config.baseURL) return res.sendStatus(403);
      return res.oidc.logout({ returnTo: config.baseURL + '/' });
    });
  }
  app.get('/api/auth/session', (req, res) => {
    const user = req.oidc?.isAuthenticated() && req.oidc.user;
    res.json({
      configured: Boolean(config),
      ...(user && app.locals.aiEnabled && {aiEnabled:true}),
      ...(user && { libraryKey: app.locals.libraryKey(user.sub) }),
      user: user ? { name: user.nickname || user.name || user.email || 'Account', email: user.email || '' } : null,
    });
  });
  if (!config) app.use('/api/auth', (req, res) => res.status(503).json({ error: 'Auth0 is not configured.' }));
  app.use('/api/auth', (error, req, res, next) => {
    // Callback parameters and provider responses must not appear in the UI or logs.
    const reason = req.path === '/logout' ? 'logout' : 'login';
    res.redirect(303, '/?authError=' + reason);
  });
}

export function requireOwner(req, res, next) {
  const owner = req.oidc?.isAuthenticated() && req.oidc.user.sub;
  if (!owner) return res.status(401).json({ error: 'Sign in to access your library.' });
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('origin') !== req.app.locals.origin) {
    return res.status(403).json({ error: 'Open Margin to update your library.' });
  }
  if (req.get('X-Margin-Library') !== req.app.locals.libraryKey(owner)) {
    return res.status(412).json({ error: 'Your account changed. Reopen your library.' });
  }
  res.locals.ownerId = owner;
  next();
}
