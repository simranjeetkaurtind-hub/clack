# Clack

The start page for Clack, made for Coditas Lab. Its button opens the app on Claude, where each person uses their own Claude account.

Run it with `npm start`, then open http://localhost:3000.

## Sign-in with Potato

People sign in with Potato when `POTATO_CLIENT_ID` and `POTATO_CLIENT_SECRET` are set. Without them the page is open. Only `@coditas.com` accounts get in, and a sign-in lasts 7 days.

1. Register the app at https://potato.coditas.org/register-app with the callback URL `https://clack.coditas.net/auth/callback`.
2. Set `POTATO_CLIENT_ID` and `POTATO_CLIENT_SECRET` on the app's Environment tab in Coditas Lab.
3. Deploy again.

Potato's addresses come from its published OpenID settings at `POTATO_URL`. To set them by hand, use `POTATO_AUTHORIZE_URL`, `POTATO_TOKEN_URL` and `POTATO_USERINFO_URL`.

Run the tests with `npm test`.
