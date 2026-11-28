# Hosting the shared copy

You do not need this to try Nalam. `docker compose up --build` in the folder above is enough.

This folder is for the one hosted copy at <https://nalam.kansovhq.com>. It holds the Sarvam and Claude keys, serves the live demo, and does the speech and AI jobs for copies that were started with no keys.

## What the server needs

- Docker with the compose plugin.
- nginx and certbot. The app is published on `127.0.0.1:3210` only; nginx gives it the public address and HTTPS.
- A DNS `A` record for `nalam.kansovhq.com` pointing at the server.

## Set it up

1. Get the code onto the server and go into its folder.

   ```bash
   git clone <this repository's address> nalam && cd nalam
   ```

2. Create `.env` in that folder. It stays on the server and is never committed.

   ```bash
   CLINIC_NAME=Demo Clinic
   ANTHROPIC_API_KEY=...
   SARVAM_API_KEY=...
   DAILY_BUDGET_RUPEES=500
   VISITOR_DAILY_CALLS=300
   ```

   ```bash
   chmod 600 .env
   ```

3. Start the app.

   ```bash
   docker compose -f deploy/docker-compose.yml up -d --build
   ```

4. Add the nginx site and HTTPS. The commands are at the top of [nginx.conf](nginx.conf).

5. Check it.

   ```bash
   curl https://nalam.kansovhq.com/api/shared/status
   ```

   `{"speech":true,"ai":true}` means keyless copies can now use it.

## Day to day

| To do this | Do this on the server |
|---|---|
| Update to the latest code | `git pull`, then the start command from step 3 |
| See what it is doing | `docker compose -f deploy/docker-compose.yml logs -f` |
| Stop every paid call at once | Add `PAID_SERVICES=off` to `.env`, then the start command from step 3 |
| Change the daily budget | Change `DAILY_BUDGET_RUPEES` in `.env`, then the start command from step 3 |
| Replace a key | Change it in `.env`, then the start command from step 3 |
| Clear the demo visits and today's count | `docker compose -f deploy/docker-compose.yml down -v`, then the start command from step 3 |

When the budget for the day is used up, the hosted copy and every keyless copy drop to browser speech and the built-in rules until the next day, and say so on the home screen.

The live demo has no logins, so anyone who opens it can see the visits entered there. Use made-up patients only.
