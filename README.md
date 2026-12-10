# TradeX Full-Stack Starter — Free-hosting edition

This version replaces local SQLite storage with Supabase PostgreSQL and is prepared for Render's free Node web service.

## What is included
- Express backend and responsive TradeX frontend
- User registration/login with bcrypt password hashing
- Server-side admin-only subscription price settings
- Admin-only manual signal publishing endpoint
- Supabase PostgreSQL persistence for users, settings and signals
- Render Blueprint file (`render.yaml`)

## Important limitations
- This is a development starter, not a production-ready financial service.
- No live NSE/BSE market data, automatic signal engine, payment gateway or paid-access enforcement is connected.
- No claim of 90% signal accuracy is made. Validate with historical backtests, out-of-sample data and paper trading.
- Before selling stock-specific recommendations in India, obtain legal/regulatory advice on SEBI requirements and data-provider redistribution rights.
- Render free web services may sleep when idle and have limited resources. Supabase free projects have quotas and may pause after inactivity. Free tiers can change.
- Arrange a security review before public launch: CSRF protections, email verification, password reset, MFA, monitoring, backup/restore and secure admin setup are still needed.

## A. Create the Supabase database
1. Create a free project at https://supabase.com/.
2. Open **SQL Editor** in the Supabase dashboard.
3. Open `supabase-schema.sql` from this project, copy all of it, paste it into a new SQL query and click **Run**.
4. Open **Project Settings → API** (or **Data API / API Keys**, depending on dashboard layout).
5. Copy the Project URL and the `service_role` secret key. Keep the service-role key private. Never put it in frontend files or share it publicly.

## B. Put the code on GitHub
1. Create a GitHub account and a new private repository.
2. Upload the contents of this project folder (not the ZIP itself) to the repository.
3. Ensure `server.js`, `package.json`, `render.yaml`, and `supabase-schema.sql` are at the repository root.

## C. Deploy on Render
1. Create a Render account at https://render.com/ and connect GitHub.
2. Choose **New → Blueprint** and select the TradeX repository. Render reads `render.yaml`.
3. During setup, enter `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a long random `ADMIN_SETUP_KEY` when prompted.
4. Deploy. Open the generated `onrender.com` URL. Check `/api/health`; it should report `database: connected`.

If Blueprint setup is not offered, create **New → Web Service**, select the repository, choose Node, set build command `npm install`, start command `npm start`, and add the environment variables listed above. Choose the Free instance if available.

## D. Create the first admin account
Use the deployed website URL and your one-time setup key. Replace the values below; do not share the key or password:

```bash
curl -X POST 'https://YOUR-APP.onrender.com/api/setup/first-admin' \
  -H 'Content-Type: application/json' \
  -H 'x-setup-key: YOUR_ADMIN_SETUP_KEY' \
  -d '{"email":"you@example.com","password":"Use-A-Unique-Password-14chars"}'
```

After success, remove `ADMIN_SETUP_KEY` from Render's environment variables and redeploy. Then sign in using the admin email/password. Admin endpoints are protected by the role in the signed session token.

## API endpoints
- `GET /api/health`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/me`
- `GET /api/settings/pricing`
- `PUT /api/admin/pricing` (admin only)
- `GET /api/signals`
- `POST /api/admin/signals` (admin only)

## Run locally
1. Install Node.js 20+.
2. Copy `.env.example` to `.env` and fill all four required values.
3. Run `npm install`, then `npm start`.
4. Open `http://localhost:3000`.
