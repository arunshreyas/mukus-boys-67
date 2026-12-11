# National examination demonstration

Use an isolated development database with the validated 3,000-question bank, its 40 setters and five existing trustees. Configure the same Clerk instance and database for the web server and scheduler. Use real, separate Clerk accounts for the three voting devices. Keep private runtime configuration on the supervised centre hosts.

## Prepare once

```bash
npm ci
npx prisma migrate deploy
npx prisma generate
npm run bank:validate
npm run users:provision
npm run centres:credentials
npm run workstations:provision
npm run demo:setup
```

The last command prepares credentials for existing CTR-001 and CTR-002, their first workstations and a trusted package-signing public key in `data/centre-runtime/demo/`. It uses seeded development keys and creates no examination. Running it again rotates both runtime API tokens. Use the generated files from the same invocation.

Link the existing trustee rows once using the Clerk Dashboard user IDs for the designated staff accounts. In each command replace the shell variable with the corresponding real Clerk user ID.

```bash
npm run trustee:bootstrap -- --email trustee.01@ghostpaper.local --clerk-id "$TRUSTEE_01_CLERK_ID"
npm run trustee:bootstrap -- --email trustee.02@ghostpaper.local --clerk-id "$TRUSTEE_02_CLERK_ID"
npm run trustee:bootstrap -- --email trustee.03@ghostpaper.local --clerk-id "$TRUSTEE_03_CLERK_ID"
```

Link the two centre operator accounts under Trustee → User Provisioning if they need the central recovery console. The supervised LAN operator uses the local operator credential. For the GP1 relay, use a separate connected device with the operator’s recovery access. Put the exam and both LAN servers on HTTPS addresses trusted by the devices. For the LAN runtime set `CENTRE_RUNTIME_TLS_CERT_FILE` and `CENTRE_RUNTIME_TLS_KEY_FILE` on each centre host. If copying generated configuration between hosts, update the two PEM paths in each centre's environment file.

## Hosted rehearsal on Vercel Preview

Deploy the central Next.js app with `vercel deploy --target preview` and use the Clerk development instance used by the five trustee accounts. Git pushes to `main` keep the laptops’ source current while the deployed rehearsal stays on its verified Preview URL. The build generates Prisma Client. Set the existing demo database URL and its matching question key, commitment and package signing keys, trustee share wrap key, and trusted-time signing and seal keys in the Preview environment. Add the centre token digest mapping as `CENTRE_RUNTIME_CREDENTIALS_JSON`. Copy only the JSON value from the Mac's private central environment file into Vercel.

Set `EXAM_DEMO_SCHEDULE=1` in Preview for the short synthetic rehearsal and server-generated demo trustee signatures. Each approval still requires a separate active Clerk trustee account. The deployment records the signing source in the audit trail. Production retains the standard schedule and requires external trustee signatures. Keep the scheduler on the Mac or an always-on worker with the same database and cryptographic settings. Do not put the database or Clerk secrets on centre laptops.

Set `CENTRAL_URL` to the deployed HTTPS origin. Each separate centre laptop can use port 3000 for its own local `/operator` and `/terminal`. For the offline demo, stage CTR-002 first, then disconnect its network and relay the GP1 token from the connected Mac.

## Start central services

From the repository root, in separate shells:

```bash
npm run dev -- --hostname 0.0.0.0
npm run scheduler:run -- --watch
```

Use a supervised worker process on the central host for the duration of the demo. The database stores the queue and its outcomes.

## Schedule and stage

1. As Trustee 01 on the MacBook, open **Trustee → Examinations** and schedule the sitting. Choose **Use quick test times** for release about twelve minutes from now, start three minutes later and a two-minute sitting. Preparation queues immediately in demo mode.
2. Open the examination overview and import the sample roster for CTR-001 and CTR-002 before starting the runtimes. For a one-centre rehearsal, remove the CTR-002 row first. Save the two issued result lookup codes privately. Copy the exam ID from the overview URL.
3. Start the centre runtimes using their own files. Set `CENTRAL_URL` to the reachable HTTPS web origin (or a loopback HTTP origin for a single-host rehearsal), `EXAM_ID` to the new exam ID, and each `CENTRE_*_LAN_IP` to the host's LAN address. The runtimes poll for the package, verify it and acknowledge it even if they start before distribution.

```bash
node --env-file=data/centre-runtime/demo/CTR-001.env --import tsx scripts/centre-local-server.ts \
  --central-url "$CENTRAL_URL" --exam-id "$EXAM_ID" --host "$CENTRE_001_LAN_IP" --port 4100

node --env-file=data/centre-runtime/demo/CTR-002.env --import tsx scripts/centre-local-server.ts \
  --central-url "$CENTRAL_URL" --exam-id "$EXAM_ID" --host "$CENTRE_002_LAN_IP" --port 4200
```

The default paths isolate exam and centre state. Open each runtime's `/operator` and `/terminal` from a registered workstation browser. On the iPad use CTR-002's LAN URL. The respective runtime environment file contains the operator credential and first workstation login. Confirm attendance locally.

## Single-Mac rehearsal on port 3000

With the central app running via `npm run dev`, schedule an exam and import the roster. Then start both runtimes with one command:

```bash
npm run centres:demo -- YOUR_EXAM_ID
```

On the Mac, use the same localhost hostname for all pages:

| Centre | Operator | Candidate terminal |
| --- | --- | --- |
| CTR-001 | `http://127.0.0.1:3000/demo-centres/CTR-001/operator` | `http://127.0.0.1:3000/demo-centres/CTR-001/terminal` |
| CTR-002 | `http://127.0.0.1:3000/demo-centres/CTR-002/operator` | `http://127.0.0.1:3000/demo-centres/CTR-002/terminal` |

These development URLs forward to the on-device runtimes. For a physical offline test, the student still opens the terminal on the disconnected centre laptop itself. That centre runtime can listen on port 3000 on its own laptop if the port is free.

## Release, sit, and publish

1. Wait for the overview to show 500 encrypted packages and the two real verified downloads. Keep the other 498 centres at their actual status.
2. Isolate CTR-002's **runtime host** from the central origin while retaining LAN access from the iPad. For a shared laptop use a separate VM or equivalent network isolation for CTR-002, or run it on a separate LAN host. Verify that the host cannot reach the central origin and that the iPad can still reach the LAN terminal. If only connectivity flags change, describe the exercise as simulated.
3. Open the same overview from the MacBook and the two phones. Authenticate separately and approve the frozen commitment once per trustee. After quorum but before release time, use the connected operator’s release recovery action or the relay command below to show that an early request is denied.
4. At release time CTR-001 unlocks automatically. From a separate connected device signed in as CTR-002's operator, retrieve the GP1 token under **Offline release and package recovery**, or use the relay command below. Relay it privately to the iPad or centre operator and enter it in CTR-002's LAN operator console. This is a manual demonstration of an alternate channel.
5. On each workstation, authenticate the registered device, then sign in using the candidate's roll number and full name. Wait for the start window. Answer, refresh, verify the saved response and countdown, then submit.
6. Restore CTR-002's path to the central origin. At or after the deadline, both runtimes automatically send their final batches. Wait for two confirmed synchronisations and the evaluated results in the trustee overview. Publish, then verify both results through `/terminal/results`.

### GP1 relay from the trusted central demo host

When centre operators use local credentials only, run this on the connected MacBook that generated the isolated demo files. The CTR-002 credential scopes the request to CTR-002. Run before release for the rejection check and again at release time for private relay.

```bash
node --env-file=data/centre-runtime/demo/CTR-002.env --import tsx -e '
  const { createCentreCentralClient } = require("./services/centre-runtime/central-sync.ts");
  const [url, examId] = process.argv.slice(1);
  const request = createCentreCentralClient(url, process.env.CENTRE_RUNTIME_AUTH_TOKEN);
  request(`/api/v1/exams/${encodeURIComponent(examId)}/release`, { channel: "OFFLINE_SMS_COMPACT" })
    .then(({ release }) => console.log(release.compactPayload))
    .catch((error) => { console.error(error.message); process.exitCode = 1; });
' "$CENTRAL_URL" "$EXAM_ID"
```

## Verification and environment limits

```bash
npm test
npm run centre-exam:isolated
npx tsc --noEmit
npm run lint
npm run build
```

The isolated suite uses a synthetic database and simulated centre connectivity. The development trusted-time authority runs with development custody. The production collusion-resistance claim requires separately operated trusted time and independent key custody, and real offline delivery requires an approved alternate transport. Provision managed workstations and validate offline image assets before a deployment. The centre hosts must protect their clocks, credentials and runtime state. Supervising the worker keeps it running across browser closures. Inspect any job left running after an abrupt worker termination before attempting recovery.
