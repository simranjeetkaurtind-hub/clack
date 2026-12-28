# Clack

The start page for Clack, made for Coditas Lab. Its button opens the app on Claude, where each person uses their own Claude account.

Run it with `npm start`, then open http://localhost:3000.

## Sign-in with Potato

People sign in with Potato when `POTATO_CLIENT_ID` and `POTATO_CLIENT_SECRET` are set. Without them the page is open. Only `@coditas.com` accounts get in, and a sign-in lasts 7 days.

1. Ask a lab admin for a Potato client with the redirect address `https://clack.coditas.net`.
2. Add both names under `secrets:` in `lab.yml` and set their values on the app's Environment tab.
3. Deploy again.

Potato's addresses come from its published OpenID settings at `POTATO_URL`. To set them by hand, use `POTATO_AUTHORIZE_URL`, `POTATO_TOKEN_URL` and `POTATO_USERINFO_URL`.

Run the tests with `npm test`.
