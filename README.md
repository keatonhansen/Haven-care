# Haven Care

Senior-living care management: resident records, eMAR (medication pass and monthly MAR), and the security rules a care app needs. Built on Convex + React/TypeScript. **This build holds fake data only. Do not enter real residents until the app has had a proper security and HIPAA review.**

## What's in it

- **Resident records**: list, search, filter, create, edit, face sheet print. SSN, date of birth and diagnoses are masked; revealing one is logged.
- **Medication orders**: scheduled and PRN, allergy check (name match) with a nurse/admin override reason, stop with confirm.
- **Med pass**: doses for the current shift with Given / Refused / Held, late at 60 min, missed at 4 h, no recording more than 60 min early, PRN follow-ups. Controlled drugs need a second staff member's PIN as witness.
- **Monthly MAR**: per resident, per month, printable.
- **Staff**: invite codes (one-time, hashed), role defaults plus per-person allow/block overrides, two-step sign-in reset.
- **Security**: username + password, TOTP two-step sign-in, 4-digit PIN for quick unlock, idle lock at 10 min, 12-hour session cap, 5 wrong PINs end the session, append-only audit log with CSV export, break-glass access (1 hour, reason of 15+ characters, alerts leadership).

## Run it on your own Convex account

You need Node 20+ and a free Convex account.

```bash
npm install
npx convex dev          # first run: log in, create a project; it writes .env.local with VITE_CONVEX_URL
```

Leave that running (it pushes the backend and replaces the stand-in files in `convex/_generated/` with real typed ones). In a second terminal:

```bash
npx convex run seed:run # fake residents, orders and one invite code per role. Copy the codes it prints.
npm run dev:frontend    # opens the app at http://localhost:5173
```

Sign-in needs no extra keys: Convex Auth v2 signs its tokens with the deployment's own key (`CONVEX_CLOUD_URL` is set by Convex).

### First sign-in

1. Create an account with any username and password.
2. Enter one of the invite codes from the seed (e.g. the admin one, "Eve Director").
3. Scan the QR code with an authenticator app (Google Authenticator, 1Password, Authy), enter the 6-digit code.
4. Pick a 4-digit PIN. You'll use it to unlock after the idle lock and to witness controlled drugs.

Repeat in a private window with the Med Tech and Nurse codes to try witnessing and role limits. The seed also makes a second community ("Red Cliffs Lodge") so break-glass can be tried.

### Deploy

```bash
npx convex deploy       # production backend
npm run build           # static frontend in dist/
```

Host `dist/` anywhere static (Vercel, Netlify, Cloudflare Pages) with `VITE_CONVEX_URL` set to the production URL that `convex deploy` prints. Run `npx convex run --prod seed:run` only if you want fake data in production.

## Tests

```bash
npm test                # 37 backend tests (convex-test): security, residents, eMAR
npm run typecheck
```

### Click through the app with no Convex account

`npm run harness` runs the real backend functions in memory (convex-test) behind a small local server, and serves the real React app at http://localhost:5199 with a stand-in Convex client. Pick who you are with `?as=`: `admin`, `nurse`, `medtech`, `medtech2`, `caregiver`, `sales`, `corporate`, or `newbie` (signed up, no role yet). Two-step sign-in still applies: get a code from http://127.0.0.1:3211/totp?as=admin, and invite codes from http://127.0.0.1:3211/codes. Data is fake and resets when you stop it. It's for trying screens, not a substitute for the real `npx convex dev`.

## Known limits (honest list)

- Convex doesn't give functions the caller's IP address, so the audit log has no IP.
- Anyone with Convex dashboard access can edit or delete audit rows; the append-only rule covers the app, not the dashboard. Limit dashboard access.
- Printing with Ctrl+P instead of the Print button can't be detected or logged.
- Viewing the med pass screen is not logged per resident (recording a dose is).
- Allergy check matches drug names only; no drug-class cross-reactivity (e.g. penicillin vs amoxicillin).
- Missed doses (over 4 h late) can still be recorded as given; the record keeps the late flag, but there's no extra confirmation.
- The new-order start date and audit log times use the device's time zone, not the community's.
- Changing a staff override doesn't count as activity for the idle timer (minor).
- The frontend was typechecked against stand-in generated types. The first `npx convex dev` produces the real ones; run `npm run typecheck` then and fix anything it reports.
- Not reviewed for HIPAA. No BAA with Convex or your host is in place.
