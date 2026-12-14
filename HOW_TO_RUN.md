# How to run the Gulf of Mexico demo

The app runs at **http://127.0.0.1:8720**. Its database is a local Postgres container, `gom-ops-postgres`, on port **5440**.

## What you need

- **Windows** with **Docker Desktop**, running.
- **Node.js 20 or later** (`node -v`).
- **Git** to clone the repo.
- The **AWS CLI**, with access to the `forge` profile. Only Ask Discover and the agent button need it; every other page works without AWS.

## First time on a machine

```
git clone https://github.com/uzair-khan-ATS/discover-oilrig-demo.git
cd discover-oilrig-demo
```

Then double-click **`Setup demo.cmd`**. It takes about a minute and:

1. creates `.env` and `real\.env` from their `.example` files, if they are missing;
2. creates the Postgres container `gom-ops-postgres` on 127.0.0.1:5440 (or starts it, if it already exists);
3. restores the database from `db\gom_operations.dump` (10 tables, 37,163 rows);
4. installs the app's packages (`npm ci` in `gom\`).

It ends with "Done." If it says "Setup failed", start Docker Desktop and run it again.

## Before each demo

1. Start **Docker Desktop**.
2. Sign in to AWS for the agent. It expires after some hours, so do it shortly before the meeting:
   ```
   aws sso login --profile forge
   ```
3. Double-click **`Start Discover demo (Gulf of Mexico).cmd`**. It starts the database container and the app, and opens the browser. Keep the black window open while presenting; closing it stops the app.
4. Run the check below, then follow `DEMO_PREP.md`.

## Check it works (2 minutes)

- The sidebar's bottom left says **Agent live**.
- **Overview** shows "4 decisions need attention across 99 standing platform complexes".
- **Estate map** draws the Gulf with platforms and wells, and **Play** runs from 1950.
- **Process & what-if** lists Plan review, Well drilling and Structure decommissioning.
- **Knowledge graph** draws its graph.
- **Ask Discover**: click the **Incident learning** chip, then send. An answer arrives in about 30–120 seconds.

## Stop

Close the app's black window. To stop the database too:

```
docker stop gom-ops-postgres
```

## When something goes wrong

| What you see | What to do |
|---|---|
| **Agent off** in the sidebar, or "Failed to resolve AWS credentials" in an answer | Run `aws sso login --profile forge`, then close and restart the app. The app retries the AWS sign-in on its own, but an expired session needs a new login. |
| The black window says **Postgres not reachable** | Docker Desktop isn't running, or the container is stopped. Start Docker, then the start script again. |
| **"password authentication failed"** | The container was created with a different password than `real\.env` holds. Reset it: `docker rm -f gom-ops-postgres` and `docker volume rm gom-ops-postgres-pgdata`, then run `Setup demo.cmd` again. The data comes back from the dump. |
| **Port 8720 already in use** | An old copy of the app is running. Close its window, or in PowerShell: `Get-NetTCPConnection -LocalPort 8720 \| % { Stop-Process -Id $_.OwningProcess -Force }` |
| **Port 5440 already in use** | Another database uses the port. Change `PGPORT` in `real\.env`, then reset the container as in the password row. |
| Pages are blank or show old content | Hard-refresh the browser (Ctrl+F5). |
| The fonts look plain | The page loads Inter from Google Fonts. Offline, it falls back to system fonts. Harmless. |

## On a Mac or Linux

The `.cmd` scripts are Windows-only. The same steps by hand:

```
cp -n .env.example .env; cp -n real/.env.example real/.env
set -a; . real/.env; set +a
docker run -d --name gom-ops-postgres -p 127.0.0.1:$PGPORT:5432 -e POSTGRES_USER=$PGUSER \
  -e POSTGRES_PASSWORD=$PGPASSWORD -e POSTGRES_DB=$PGDATABASE -v gom-ops-postgres-pgdata:/var/lib/postgresql/data postgres:16-alpine
until docker exec gom-ops-postgres pg_isready -U $PGUSER -d $PGDATABASE; do sleep 2; done
docker cp db/gom_operations.dump gom-ops-postgres:/tmp/d.dump
docker exec gom-ops-postgres pg_restore -U $PGUSER -d $PGDATABASE --clean --if-exists --no-owner /tmp/d.dump
(cd gom && npm ci)
aws sso login --profile forge
cd gom && NODE_OPTIONS="--dns-result-order=ipv4first" node server.js
```

Then open http://127.0.0.1:8720.

## If you change the data

After reloading or editing the database, save it back to the repo so the next run gets it:

```
docker exec gom-ops-postgres pg_dump -U ascend -Fc -Z 9 gom_operations > db/gom_operations.dump
git add db/gom_operations.dump && git commit -m "Refresh the database dump" && git push
```

After rebuilding anything in `gom/data/`, commit that folder too.
