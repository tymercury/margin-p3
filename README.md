# Margin

[Open Margin](https://margin-p3-tymercury.vercel.app) · DESN31927 Project 3, System Design Remix · Yinman Tang

Paste a source link and choose a discipline. Add a project or a design note now or later. Search the note or filter by project to find it later. The landing page explains the workflow and links to three original, read-only design studies. Signing in opens a separate personal library.

## How it works

- The browser loads public examples from `public/samples.js`. Private data comes from the Express API in `app.js`.
- The main registration page sends email and password directly from the browser to Auth0’s database signup endpoint. The password stays out of the Margin API and MongoDB. Users sign in via Universal Login after email registration. Google, sign-in and the alternate hosted signup page use the existing Auth0 redirect flow. Auth0 controls its own inline warnings on that alternate page.
- The eight-character rule appears on focus. The Margin form checks length on blur and submit. Auth0 applies the configured password policy independently.
- After a public link is entered, /api/preview requests that page and a supported social image without sending account cookies. It checks each destination and limits response sizes. Pinterest can put its main image late in the HTML, so the reader accepts up to 2 MiB. Behance gallery links use the public project embed and its cover sizes. The server uses htmlparser2 and sharp to extract a title and make a small WebP. This request reveals the requested link to its source. Use public URLs only.
- The grey title comes from page metadata, the first main heading, a readable URL path or the site name. Saving waits for the current preview lookup to finish or time out. Press Tab in Title or select the suggestion to edit it first. A manually typed title takes priority. The image can be replaced or removed. Pages that block previews get site initials unless a custom image is chosen. Saved WebP images use the same session and owner checks as notes. Older Pinterest and Behance entries without a thumbnail retry on display. Edit and save to store a recovered preview. An explicit removal stays removed.
- `auth.js` handles the Auth0 redirects, callback and sign-out. Express reads the verified subject from the session. The API ignores owner fields from forms and scopes reads, edits, removal and undo to that subject.
- The library key from `GET /api/auth/session` goes in the `X-Margin-Library` header. This catches account changes between tabs. The session determines ownership independently.
- MongoDB stores references in `margin_p3.references`. The version field guards against overwriting newer edits. Remove sets a deletion date. Undo restores the row while the notification is open. Removed records remain in storage.
- Design scope includes one optional project per reference. There is no shared workspace, public profile or permanent erase action.

## Optional AI

After pasting a public link, choose **Suggest with AI**. Margin uses the visible preview first. With no preview it can use public page metadata or a short opening paragraph. [Gemma 4](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) suggests a title, one of six disciplines and an editable visual description. The [prompt and validator](ai.js) restrict the response to those fields. Review the suggestion. The model can mistake a brand application for an editorial poster. If a page withholds its image, paste or drop a cropped screenshot in the form, or choose a file. Select **Use image with AI** for an image-based suggestion. The original link stays attached.

The sample library matches local descriptions, including colours, shapes and typography. Try “orange”, “big letter” and “blue flower”. Keyword search uses the same word variants locally. **Search by meaning** sends the query and uncached reference titles, disciplines and visual descriptions to Cloudflare [BGE-M3](https://developers.cloudflare.com/workers-ai/models/bge-m3/). Express selects only active references for the signed-in owner, then ranks them by cosine similarity with a 0.18 bonus when the query also matches locally. This is an ordering of the library, so even weak matches can appear lower down. Visual details missing from the text cannot be matched reliably. Use Edit and Suggest with AI to add descriptions to older links.

AI requests exclude the note, project field and account details. Choosing AI on a preview sends a resized, re-encoded copy of the displayed image to Cloudflare, including an image you supplied. Avoid sensitive information in queries and titles. Neither action runs automatically. If the provider times out or reaches its limit, manual entry and keyword search remain available. In-memory cache and request limits are per server instance.

### Try the workflow

1. Save the three original study images from [Flora](https://margin-p3-tymercury.vercel.app/studies/flora.webp), [Forma](https://margin-p3-tymercury.vercel.app/studies/forma.webp) and [Type](https://margin-p3-tymercury.vercel.app/studies/type.webp). Use Suggest with AI for each and leave the design note blank.
2. Review Forma’s discipline. Choose Branding to retain the context of the exhibition identity.
3. Search for “蓝色花朵封面” (blue flower cover), then click Search by meaning. Compare the first result with keyword search. Try “black serif letters on cream”. Outputs may vary.

## Local setup

1. Use Node 24 and pnpm. Run `pnpm install --frozen-lockfile`.
2. Copy `.env.example` to `.env` for a fresh checkout. Generate a session secret with `openssl rand -hex 32`. Keep all credentials out of Git and public files.
3. Create an Auth0 Regular Web Application. Enable Username-Password-Authentication and Google for this application. Set the database password minimum to 8 characters to match the form. Enter the domain (host only), client ID and client secret as shown in the example. Set the following URLs.

| Setting | Development |
| --- | --- |
| Allowed Callback URLs | http://127.0.0.1:5051/api/auth/callback |
| Allowed Logout URLs | http://127.0.0.1:5051/ |
| AUTH0_BASE_URL | http://127.0.0.1:5051 |

4. Set MONGODB_URI to a MongoDB connection string with read and write access to margin_p3. No P2 data migration or seed script is required.
5. For optional AI, set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_AI_TOKEN from the [Workers AI REST setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/). Restrict the token to Workers AI in this account. Use server-side secrets in deployment. Leave both blank to hide AI controls.
6. Run `pnpm start` and open http://127.0.0.1:5051. Restart after changing the environment. The sample library works without Auth0.

## Verification

Use the standard Node 24 distribution with its native sharp dependency. Run `pnpm run build` and `pnpm test`. The SDK tests use a simulated identity provider. To include the MongoDB integration test, run `pnpm run test:db` with a configured .env. The test uses a random test collection and drops only that collection afterwards. It checks two identities, invalid input, conflicting edits, removal, undo and persistence across sessions.

The [Atlas test results](test/atlas-results.md) show what MongoDB stored at seven points in the same test. The test reads both documents directly after each action. A 204 response to a removal request alone cannot tell you whether a document changed.

To check the UI, sign in, save a link without a note or title, select Add a note, write one, reload and search for a word from the note. Edit, remove and restore it. Sign out and confirm only the sample library appears. A different account should have its own library.

## Hosting

The Vercel entry point is api/index.js. Deploy to a separate project, set the five AUTH0 variables and MONGODB_URI in the production environment, and use a fresh production session secret. Add the HTTPS origin plus /api/auth/callback and / to the corresponding Auth0 allowlists. This deployment uses Node 24 with NODE_OPTIONS set to `--experimental-require-module` for the OpenID client dependency. The public health check at /api/health pings MongoDB. Guest access to /api/references should return 401.

## Credits

- [Margin P2](https://github.com/tymercury/margin-reference-library) supplied the original library interface and shared CRUD workflow.
- [Auth0 Express quickstart](https://auth0.com/docs/quickstart/webapp/express) and [SDK examples](https://github.com/auth0/express-openid-connect/blob/master/EXAMPLES.md) informed the login and session flow.
- [Mongoose validation](https://mongoosejs.com/docs/validation.html) informed the model checks. [Atomic updates](https://mongoosejs.com/docs/tutorials/findoneandupdate.html) informed version checking.
- [Raindrop.io](https://raindrop.io/) informed the order of the introduction and demo. [Open Graph](https://ogp.me/) describes the public title and cover metadata. [Auth0 Authentication API](https://auth0.com/docs/api/authentication) documents registration.
- Classmates reported confusion about the initial library, early password warnings, text-only records and manual naming. These observations informed the second iteration. A follow-up test showed that requiring a note and naming untitled pages slowed saving. Users can now add notes later and accept a fallback title on save. An optional suggestion now helps with untitled pages. Search by meaning can rank references without a personal note.
- Codex assisted with research, diagrams, implementation, browser testing, deployment and documentation. The designer defined personal ownership, chose Auth0, directed the login revisions and retained the P2 visual style.
