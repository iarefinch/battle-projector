# Running on our own hosting

The same site as on GitHub Pages, plus a small **save service** (`api/`, PHP 8.3+ with SQLite) that lets players
log in and save games, table photos and edits to units and rules for everyone. Every push to `main` that passes
the checks is copied to the hosting over SSH by `.github/workflows/deploy.yml`.

Without the service (GitHub Pages, or opened from disk) every page still works: the login button doesn't show,
edits stay in the browser and games come from the repo.

## One-time setup

You need SSH access to the hosting and a folder for the site (best a subdomain of its own, e.g.
`battle.example.ch`, with HTTPS switched on).

1. **Pick the site's folder** on the hosting, e.g. `/home/user/www/battle.example.ch`. It must be **empty** (or hold
   an earlier Battle Projector deploy): the deploy refuses any other folder, so it can't overwrite another site.
2. **Make a deploy key** on your computer, used only for this:
   ```
   ssh-keygen -t ed25519 -f battle-deploy -C "battle-projector deploy" -N ""
   ```
   Add the contents of `battle-deploy.pub` to the server's `~/.ssh/authorized_keys` (or the hosting panel's SSH keys).
3. **Tell GitHub where to deploy**: repo → Settings → Secrets and variables → Actions → New repository secret:

   | Secret | Value |
   | --- | --- |
   | `DEPLOY_HOST` | the SSH host, e.g. `ssh.example.ch` |
   | `DEPLOY_USER` | your SSH user name |
   | `DEPLOY_KEY` | the whole contents of the private key file `battle-deploy` |
   | `DEPLOY_PATH` | the folder from step 1 |
   | `DEPLOY_PORT` | only if SSH isn't on port 22 |

4. **Deploy**: repo → Actions → Deploy → Run workflow (later, every push does it).
5. **Settings on the server** (over SSH, in the site's folder). Keep the data outside the web folder:
   ```
   cp api/config.example.php api/config.local.php
   nano api/config.local.php        # set storage_dir, e.g. /home/user/battle-projector-storage
   ```
6. **Make accounts** (yourself as admin, then each player):
   ```
   php api/bin/users.php add Adam --admin
   php api/bin/users.php add Bea
   php api/bin/users.php list
   ```
   Each asks for a password (10 characters or more). Players can change theirs after logging in.
7. Open the site and **Log in** (top right of the link bar).

## What's stored where

| What | Where |
| --- | --- |
| Code, repo games, datasheets, rules | The repo; copied over on every deploy |
| Accounts, saved games, shared edits | `storage_dir/battle-projector.sqlite` |
| Login sessions | `storage_dir/sessions/` |
| Uploaded photos (resized, re-encoded as JPEG without camera data) | `storage_dir/photos/<game id>/` |
| Server settings | `api/config.local.php` |

Deploys never touch `storage/`, `api/config.local.php`, `.well-known/`, `.user.ini` or a top-level `.htaccess`.

## Who can do what

| | Anyone | Player | Admin |
| --- | --- | --- | --- |
| View games, units, rules, photos | ✓ | ✓ | ✓ |
| Save games, upload photos, edit units and rules for everyone | | ✓ | ✓ |
| Delete a saved game or photo | | their own | any |
| Download all shared edits or games, clear shared edits | | | ✓ |
| Changelog; links to the roadmap, the code and its docs | | | ✓ |

`data/.htaccess` stops the changelog file being read directly; `api/changelog.php` checks the login and hands it over. The
links are only hidden (`.admin-only`): the repo and its GitHub Pages copy are public for as long as the repo is.

## Moving shared edits into the repo

Shared edits show to everyone straight away, but they live in the database. To make them permanent:

1. As admin, on the Units or Rules page: **Download for the repo** (a changes bundle).
2. `node tools/apply-changes.js battle-projector-changes-<date>.json`, check with `node tools/armies.js`, push
   (or send me the file).
3. Once the push is live: **Clear (after applying)**.

## Backups

Copy `storage_dir` (database and photos). As admin, `api/export.php?what=games` downloads every saved game and
`api/export.php?what=changes` every shared edit.

## Security notes

- Passwords are hashed (`password_hash`); failed logins are limited to 10 per 15 minutes per IP address.
- Session cookies are HTTP-only, SameSite=Lax, and Secure on HTTPS. Use HTTPS.
- Every write needs the `X-Battle-Projector` header that only the site's own pages send, which blocks cross-site
  request forgery.
- Only `data/rules/rules.json` and `data/armies/*` can be edited through the service; game files are size-limited and
  checked; photos must be real images and are re-encoded.
- `api/lib/`, `api/bin/`, the config files and the storage folder carry Apache `Require all denied` rules. On
  **nginx**, deny them in the server block instead:
  ```
  location ~ ^/(api/(lib|bin)/|api/config|storage/|data/changelog\.json) { deny all; }
  ```

## Developing locally

```
BP_STORAGE_DIR=/tmp/bp php -S 127.0.0.1:8000
BP_STORAGE_DIR=/tmp/bp php api/bin/users.php add Me --admin
```
`node --test tests/api.test.js` runs the service's tests against PHP's built-in server.
