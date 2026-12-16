# Margin

[Open Margin](https://margin-p3-tymercury.vercel.app) · DESN31927 Project 3, System Design Remix · Yinman Tang

Save design references with an original source, a note, a discipline and an optional project. Search the note or filter by project to find it later. The three public examples are read-only. Signing in opens a separate personal library.

## How it works

- The browser loads public examples from `public/samples.js`. Private data comes from the Express API in `app.js`.
- `auth.js` handles Auth0 login, registration, callback and sign-out. Express reads the verified subject from the session. The API ignores owner fields from forms and scopes reads, edits, removal and undo to that subject.
- The library key from `GET /api/auth/session` goes in the `X-Margin-Library` header. This catches account changes between tabs. The session determines ownership independently.
- MongoDB stores references in `margin_p3.references`. The version field guards against overwriting newer edits. Remove sets a deletion date. Undo restores the row while the notification is open. Removed records remain in storage.
- Design scope includes one optional project per reference. There is no shared workspace, public profile or permanent erase action.

## Local setup

1. Use Node 24 and pnpm. Run `pnpm install --frozen-lockfile`.
2. Copy `.env.example` to `.env` for a fresh checkout. Generate a session secret with `openssl rand -hex 32`. Keep all credentials out of Git and public files.
3. Create an Auth0 Regular Web Application. Enable its email and password database connection. Enter the domain (host only), client ID and client secret as shown in the example. Set the following URLs.

| Setting | Development |
| --- | --- |
| Allowed Callback URLs | http://127.0.0.1:5051/api/auth/callback |
| Allowed Logout URLs | http://127.0.0.1:5051/ |
| AUTH0_BASE_URL | http://127.0.0.1:5051 |

4. Set MONGODB_URI to a MongoDB connection string with read and write access to margin_p3. No P2 data migration or seed script is required.
5. Run `pnpm start` and open http://127.0.0.1:5051. Restart after changing the environment. The sample library works without Auth0.

## Verification

Run `pnpm run build` and `pnpm test`. The SDK tests use a simulated identity provider. To include the MongoDB integration test, run `pnpm run test:db` with a configured .env. The test uses a random test collection and drops only that collection afterwards. It checks two identities, invalid input, conflicting edits, removal, undo and persistence across sessions.

To check the UI, sign in, save a link with a note, reload and search for a word from the note. Edit, remove and restore it. Sign out and confirm only the sample library appears. A different account should have its own library.

## Hosting

The Vercel entry point is api/index.js. Deploy to a separate project, set the five AUTH0 variables and MONGODB_URI in the production environment, and use a fresh production session secret. Add the HTTPS origin plus /api/auth/callback and / to the corresponding Auth0 allowlists. This deployment uses Node 24 with NODE_OPTIONS set to `--experimental-require-module` for the OpenID client dependency. The public health check at /api/health pings MongoDB. Guest access to /api/references should return 401.

## Credits

- [Margin P2](https://github.com/tymercury/margin-reference-library) supplied the original library interface and shared CRUD workflow.
- [Auth0 Express quickstart](https://auth0.com/docs/quickstart/webapp/express) and [SDK examples](https://github.com/auth0/express-openid-connect/blob/master/EXAMPLES.md) informed the login and session flow.
- [Mongoose validation](https://mongoosejs.com/docs/validation.html) informed the model checks. [Atomic updates](https://mongoosejs.com/docs/tutorials/findoneandupdate.html) informed version checking.
- Codex assisted with research, diagrams, implementation, browser testing, deployment and documentation. The designer defined personal ownership, chose Auth0, directed the login revisions and retained the P2 visual style.
