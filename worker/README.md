# Anonymous feedback relay

The site is static, so it holds no credentials. This Cloudflare Worker files a visitor's feedback as an issue in this repository, without them needing an account. Until it is deployed and named in `web/feedback.js`, the form offers only "Continue on GitHub".

Issues are authored by your GitHub App (not by you), so you are notified of them.

## Set up (once, about 15 minutes)

1. **Labels** the form uses beyond GitHub's defaults:

   ```sh
   gh label create love --color d1437a --description "Show some love"
   gh label create anonymous --color cfd3d7 --description "Sent without an account"
   ```

2. **GitHub App**: [create one](https://github.com/settings/apps/new). Any name (say "Schoolside feedback"), your site as homepage, **Webhook → Active unticked**, **Repository permissions → Issues: Read and write** and nothing else, installable **only on this account**. Then:
   - note its **Client ID**;
   - **Generate a private key** (a `.pem` file downloads);
   - **Install App** on the `schoolside` repository only, and note the **installation ID** (the number at the end of the address of the page you land on).

3. **Turnstile** (Cloudflare dashboard → Turnstile → Add widget): hostname `jgalego.github.io`, mode "Managed". Note the **site key** and **secret key**.

4. **Deploy**. Put the client ID and installation ID into [`wrangler.jsonc`](wrangler.jsonc), then:

   ```sh
   cd worker
   npx wrangler@4 login
   npx wrangler@4 deploy
   npx wrangler@4 secret put TURNSTILE_SECRET        # paste the secret key
   npx wrangler@4 secret put GITHUB_PRIVATE_KEY < /path/to/the-key.pem
   ```

   Then delete the `.pem` file, or keep it somewhere safe. Never commit it.

5. **Switch it on**: put the Worker's address (printed by `deploy`) and the Turnstile **site key** into `RELAY` in [`../web/feedback.js`](../web/feedback.js), commit and push.

6. **Check** by sending one from the live site: the issue should appear, authored by the app, with its labels.

## What stops abuse

Only requests from the site's origin; a Turnstile check; 2 a minute per visitor and 10 a minute overall (approximate, per Cloudflare location); `DAILY_LIMIT` anonymous issues a day; size limits; and everything a visitor typed is put in a code block, so it cannot mention people, create links or load images. Anyone can still write something unpleasant in a public issue: delete it from the issue's page.

To switch anonymous feedback off, empty `RELAY` and push, or run `npx wrangler@4 delete`.
