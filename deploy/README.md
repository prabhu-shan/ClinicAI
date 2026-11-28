# Hosting the shared copy

You do not need this to try Nalam. `docker compose up --build` in the folder above is enough.

This folder is for the one hosted copy at <https://nalam.kansovhq.com>. It holds the Sarvam and Claude keys, serves the live demo, and does the speech and AI jobs for copies that were started with no keys.

## How it runs

The server runs other sites too, so Nalam follows the same pattern as they do:

- **The app:** Node, as a systemd service ([nalam.service](nalam.service)), listening on `127.0.0.1:4410` only, under its own user with write access to its data folder and nothing else.
- **The public address and HTTPS:** an nginx site ([nginx.conf](nginx.conf)) in front of it, with a certificate from certbot.
- **Settings:** `/opt/nalam/.env`, readable only by the service. It is never committed.

## Set it up

1. Put the code in `/opt/nalam/app` and install its packages.

   ```bash
   sudo useradd --system --home /opt/nalam --shell /usr/sbin/nologin nalam
   ```

   ```bash
   sudo mkdir -p /opt/nalam/app /opt/nalam/data && sudo git clone https://github.com/prabhu-shan/ClinicAI.git /opt/nalam/app
   ```

   ```bash
   cd /opt/nalam/app && sudo npm ci --omit=dev && sudo chown -R nalam:nalam /opt/nalam/data
   ```

2. Create `/opt/nalam/.env`, then make it private (`chmod 600`, owned by `nalam`).

   ```bash
   CLINIC_NAME=Nalam Demo Clinic
   PORT=4410
   HOST=127.0.0.1
   DATA_DIR=/opt/nalam/data
   ANTHROPIC_API_KEY=...
   SARVAM_API_KEY=...
   SHARE_KEYS=on
   TRUST_PROXY=1
   DAILY_BUDGET_RUPEES=500
   VISITOR_DAILY_CALLS=300
   ```

3. Start the service. The commands are at the top of [nalam.service](nalam.service).

4. Add the nginx site and HTTPS. The commands are at the top of [nginx.conf](nginx.conf).

5. Check it.

   ```bash
   curl https://nalam.kansovhq.com/api/shared/status
   ```

   `{"speech":true,"ai":true}` means keyless copies can now use it.

## Day to day

| To do this | Do this on the server |
|---|---|
| See what it is doing | `journalctl -u nalam -f` |
| Restart after changing code or `.env` | `sudo systemctl restart nalam` |
| Stop every paid call at once | Add `PAID_SERVICES=off` to `.env`, then restart |
| Change the daily budget | Change `DAILY_BUDGET_RUPEES` in `.env`, then restart |
| Clear the demo visits and today's count | Stop the service, delete the files in `/opt/nalam/data`, start it |

When the budget for the day is used up, the hosted copy and every keyless copy drop to browser speech and the built-in rules until the next day, and say so on the home screen.

The live demo has no logins, so anyone who opens it can see the visits entered there. Use made-up patients only.

## With Docker instead

On a server that has Docker, [docker-compose.yml](docker-compose.yml) runs the same thing in a container on the same port: `docker compose -f deploy/docker-compose.yml up -d --build`, with `.env` in the repository folder.
