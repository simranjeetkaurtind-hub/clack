# Clack

Clack draws what you explain on a call. This is the Coditas Lab version: people sign in with Potato and the app opens at the same address.

`public/app` is built from the Clack source with `lab/build.py`. Do not edit it by hand.

Run it with `npm start`, then open http://localhost:3000.

## Sign-in with Potato

People sign in with Potato when `POTATO_CLIENT_ID` and `POTATO_CLIENT_SECRET` are set. Without them the page is open. Only `@coditas.com` accounts get in, and a sign-in lasts 7 days.

1. Register the app at https://potato.coditas.org/register-app with the callback URL `https://clack.coditas.net/auth/callback`.
2. Set `POTATO_CLIENT_ID` and `POTATO_CLIENT_SECRET` on the app's Environment tab in Coditas Lab.
3. Deploy again.

Potato's addresses come from its published OpenID settings at `POTATO_URL`. To set them by hand, use `POTATO_AUTHORIZE_URL`, `POTATO_TOKEN_URL` and `POTATO_USERINFO_URL`.

## Claude

Clear phrases are drawn by built-in rules in the browser. Looser sentences and pasted instructions need Claude, which works when `ANTHROPIC_API_KEY` is set to a Claude API key that Coditas pays for. To add it, set the value on the app's Environment tab and list `ANTHROPIC_API_KEY` under `secrets` in `lab.yml`. A name listed without a value makes the deploy fail.

The key stays on the server. Only signed-in people can use it, only for drawing, with at most 60 requests a minute each. `CLACK_LIVE_MODEL` and `CLACK_CAREFUL_MODEL` change the models.

Run the tests with `npm test`.
