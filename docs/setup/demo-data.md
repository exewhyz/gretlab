---
title: Demo data
description: One command builds an organization of each kind with a few months of realistic activity and a sign-in for every role.
---

The demo builds seven organizations (a school, a college, a university with the college affiliated
to it, a coaching institute, a cohort program, a company and a community) with a few months of
realistic activity: registers, timetables, leave, exams and report cards, fees and receipts,
placements, NIRF and NAAC inputs, university registration and results, payroll, alumni, research,
assignments, quizzes, a lab exam, projects, peer review, contests with ratings, courses with
checkpoints, the library, transport, the hostel, training, events and more. Dates are relative to
today, and the same command builds the same data every time.

## Run it

```bash
pnpm --filter @workspace/db demo
```

On its own, this only shows what's in the database and what each choice would do, and changes
nothing. Then choose the password the demo accounts will share and pass it as `DEMO_PASSWORD` with
one of:

| Choice | What it does |
| --- | --- |
| `--add=<database name>` | Puts the demo **beside real data**. It takes out what an earlier demo made, then builds it again. Nothing else is touched. |
| `--remove=<database name>` | Takes out only what the demo made. |
| `--wipe=<database name>` | Empties the whole database first, for a database of demo data alone. |

```bash
DEMO_PASSWORD='<a password you choose>' pnpm --filter @workspace/db demo --add=<database name>
```

The password must pass the app's own password rules (at least 10 characters, not a common one); it's
checked before anything changes, and it isn't printed afterwards. The database name must be typed
exactly.

### Beside real data (`--add`)

- It knows the demo by its organizations' addresses (`greenwood`, `northfield`,
  `deccan-university`, `apex`, `launchpad`, `acme`, `osclub`) and its accounts' `.demo.invalid`
  addresses. If one of those addresses belongs to an organization with anyone outside the demo's
  addresses, it refuses and changes nothing.
- It makes nothing that reaches past the demo organizations: no platform staff (who could look
  inside your real organizations) and no contest open to everyone. It uses the problem library
  that's already there; its students' practice on it shows on the public leaderboard and in the
  problems' acceptance rates until you remove the demo.
- If it stops part-way, it takes out what it made.
- Fee receipts and transfer certificates are kept sealed, as the app keeps them. To make them, run
  the command with the site's own `NEXTAUTH_SECRET` set; without it they're left out and the command
  says so.
- Left empty on purpose: anything sent to an outside service (payments, webhooks, text messages,
  single sign-on, LMS links, uploaded files), the landing page's partners and quotes, the daily
  challenge, solution posts, and the platform's own settings.

### A database of demo data alone (`--wipe`)

It empties every table except configuration (settings, language settings, runners, LTI keys, kind
decisions and email wording), re-imports the problem library and builds the organizations, with
platform staff and a platform contest too. Running it again replaces everything.

:::caution
`--wipe` deletes everyone's data in that database. Use it on a demo or local database, never on one
with real people in it. For a database with real people, use `--add`.
:::

## Signing in

When it finishes, the command prints the demo accounts to try, one per role, with how to sign in.
They're printed on your own machine only, and they're deliberately not listed in these docs. Demo
addresses can't receive mail, so the demo never emails anyone.

Platform owners still come from `ADMIN_EMAILS`.
