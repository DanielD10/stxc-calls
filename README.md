# STXC call list

Private call list for South Texas Construction By Design: every Medicare/Medicaid nursing home in Texas, ranked by how likely it is to need repair and renovation work, with shared call tracking.

- **Sign-in:** one team passcode per phone (cookie lasts a year). Only a salted SHA-256 hash is stored, in Vercel env vars `CALLS_PASS_SALT` and `CALLS_PASS_HASH`.
- **Shared progress:** statuses, notes and emails live in one private Vercel Blob file (`leads.json`). Writes use ETags, so two people saving at once don't overwrite each other.
- **Data:** `public/data.json`, built from the CMS Provider Data Catalog (nursing home Provider Information, Fire Safety and Health Deficiencies, Ownership), release of Nov 1, 2026.
- **Email:** drafts an intro email and opens it in Gmail, Yahoo Mail or the phone's mail app, or copies it. Nothing is sent from the server.

## Files
- `middleware.js` keeps everything behind the passcode.
- `api/login.js`, `api/logout.js` sign in and out.
- `api/leads.js` reads and saves calls (checks the cookie again).
- `public/` the app, sign-in page, data and home-screen icon.

## Change the passcode
Make a new salt and hash (`sha256(salt + ":" + passcode)`), update both env vars in Vercel, redeploy. Everyone signs in again.

## Test
`npm install && npm test`
