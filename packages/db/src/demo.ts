/**
 * Demo data: one organization of each kind with realistic people and a few months of
 * activity. Every demo account signs in with the same password, chosen by whoever builds it
 * (DEMO_PASSWORD, never written down in the code or docs), and is on the .invalid domain, so
 * no email ever goes out to it.
 *
 *   pnpm --filter @workspace/db demo                 shows what it would do; changes nothing
 *   DEMO_PASSWORD='…' pnpm --filter @workspace/db demo --add=<database>
 *       beside real data: takes out what an earlier demo made, then makes it again. Nothing
 *       else is touched, and nothing platform-wide is made (no platform staff, no contest
 *       open to everyone).
 *   pnpm --filter @workspace/db demo --remove=<database>
 *       takes out only what the demo made
 *   DEMO_PASSWORD='…' pnpm --filter @workspace/db demo --wipe=<database>
 *       a database of demo data alone: everything is deleted first
 *
 * The database's name must be typed exactly, so it can't run against the wrong one by
 * accident. --wipe keeps configuration (settings, language settings, judge runners, LTI
 * signing keys, organization-kind decisions and email wording); everything else, accounts and
 * the problem library included, is deleted, and the library is imported again from
 * seed-data/content.json. --add and --remove refuse if a demo organization's address belongs
 * to an organization with anyone outside the demo's addresses.
 */
import { execFileSync } from "node:child_process"

import { and, eq, isNull, sql } from "drizzle-orm"

import { emailTemplates, orgKindPolicies, problems } from "./index.ts"
import { passwordProblem } from "@workspace/judge"

import { ACCOUNTS, DEMO_PASSWORD, DOMAIN, db, reserveHandles } from "./demo/shared.ts"

const KEEP = new Set([
  "settings",
  "language_configs",
  "runners",
  "lti_keys",
  "org_kind_policies",
  "email_templates",
])

const url = new URL(process.env.DATABASE_URL ?? "postgres://localhost/unknown")
const [{ name } = { name: "" }] = (await db.execute<{ name: string }>(sql`select current_database() as name`)) as unknown as {
  name: string
}[]
const count = async (table: string) =>
  Number(((await db.execute<{ n: string }>(sql.raw(`select count(*) as n from "${table}"`))) as unknown as { n: string }[])[0]?.n ?? 0)

console.log(`Database: ${name} on ${url.hostname}${url.port ? `:${url.port}` : ""}`)
console.log(`  ${await count("users")} accounts, ${await count("organizations")} organizations, ${await count("submissions")} submissions, ${await count("problems")} problems`)

const arg = (flag: string) => process.argv.find((a) => a.startsWith(`--${flag}=`))?.slice(flag.length + 3)
const mode = arg("wipe") !== undefined ? "wipe" : arg("add") !== undefined ? "add" : arg("remove") !== undefined ? "remove" : null
const typed = mode ? arg(mode) : undefined

/** The demo's organizations, by address: --add and --remove touch these and nothing else. */
const DEMO_SLUGS = ["greenwood", "northfield", "apex", "launchpad", "acme", "osclub", "deccan-university"]
const rows = <T,>(r: unknown) => r as T[]
const found = rows<{ id: string; slug: string }>(
  await db.execute(sql`select id, slug from organizations where slug = any(${sql.param(DEMO_SLUGS)}::text[])`)
)
// An organization at a demo address with anyone outside the demo's addresses isn't the demo's.
const notOurs = rows<{ slug: string }>(
  await db.execute(sql`
    select distinct o.slug from organizations o
    join org_members m on m.org_id = o.id join users u on u.id = m.user_id
    where o.slug = any(${sql.param(DEMO_SLUGS)}::text[]) and u.email not like ${"%." + DOMAIN}`)
).map((r) => r.slug)
const demoAccounts = Number(
  rows<{ n: string }>(await db.execute(sql`select count(*) as n from users where email like ${"%." + DOMAIN}`))[0]?.n ?? 0
)

if (!mode || typed !== name) {
  console.log(
    `  demo data now: ${found.length} demo organizations, ${demoAccounts} demo accounts` +
      (notOurs.length ? `\n  not the demo's (real members): ${notOurs.join(", ")}` : "") +
      `\n\nNothing changed. Run again with one of:\n\n` +
      `  --add=${name}\n      beside real data: takes out what an earlier demo made, then makes it again\n` +
      `  --remove=${name}\n      takes out only what the demo made\n` +
      `  --wipe=${name}\n      deletes EVERYTHING (except settings, languages, runners, LTI keys, kind\n` +
      `      decisions and email wording), then fills it with demo data\n`
  )
  process.exit(0)
}
if (mode !== "wipe" && notOurs.length) {
  console.error(`\nNothing changed. These addresses belong to organizations with real members: ${notOurs.join(", ")}.\n`)
  process.exit(1)
}

// The demo accounts' password comes from the person running this, and must pass the app's
// own rules (it's signed in with through the normal form). Checked before anything changes.
const problem = mode === "remove" ? null : DEMO_PASSWORD ? passwordProblem(DEMO_PASSWORD) : "There's none."
if (problem) {
  console.error(
    `\nNothing changed. Choose the demo accounts' password and pass it as DEMO_PASSWORD:\n\n` +
      `  DEMO_PASSWORD='<new password>' pnpm --filter @workspace/db demo --${mode}=${name}\n\n` +
      `${problem}\n`
  )
  process.exit(1)
}

const t0 = Date.now()

/**
 * Takes out what the demo made: its organizations (with everything inside them; their own
 * problems outlive an organization, so they go by id), then its accounts.
 */
async function removeDemo() {
  const ids = rows<{ id: string }>(
    await db.execute(sql`select id from organizations where slug = any(${sql.param(DEMO_SLUGS)}::text[])`)
  ).map((o) => o.id)
  await db.transaction(async (tx) => {
    const own = rows<{ id: string }>(
      await tx.execute(sql`select id from problems where org_id = any(${sql.param(ids)}::uuid[])`)
    ).map((r) => r.id)
    await tx.execute(sql`delete from organizations where id = any(${sql.param(ids)}::uuid[])`)
    await tx.execute(sql`delete from problems where id = any(${sql.param(own)}::uuid[])`)
    // Rows that outlive their account (the owner is set to null) go with it.
    await tx.execute(sql`delete from referral_codes where owner_id in (select id from users where email like ${"%." + DOMAIN})`)
    await tx.execute(sql`delete from users where email like ${"%." + DOMAIN}`)
  })
  console.log(`  took out ${ids.length} demo organizations and the demo accounts`)
}

if (mode === "remove") {
  console.log(`\nTaking the demo out of ${name}…`)
  await removeDemo()
  console.log(`Done in ${Math.round((Date.now() - t0) / 1000)} s.`)
  process.exit(0)
}

if (mode === "add") {
  console.log(`\nAdding the demo to ${name}, beside what's there…`)
  if (found.length || demoAccounts) await removeDemo()
  await reserveHandles()
} else {
  // ---------- wipe
  console.log(`\nWiping ${name}…`)
  // Kept tables that point at accounts: set aside, put back after without the account.
  const policies = await db.select().from(orgKindPolicies)
  const wording = await db.select().from(emailTemplates)
  const tables = (
    (await db.execute<{ t: string }>(
      sql`select tablename as t from pg_tables where schemaname = 'public'`
    )) as unknown as { t: string }[]
  )
    .map((r) => r.t)
    .filter((t) => !KEEP.has(t))
  await db.transaction(async (tx) => {
    // Quietly: Postgres notes each kept table the cascade reaches; they're put back below.
    await tx.execute(sql`set local client_min_messages = warning`)
    await tx.execute(sql.raw(`truncate ${tables.map((t) => `"${t}"`).join(", ")} restart identity cascade`))
  })
  if (policies.length) await db.insert(orgKindPolicies).values(policies.map((p) => ({ ...p, updatedBy: null }))).onConflictDoNothing()
  if (wording.length) await db.insert(emailTemplates).values(wording.map((w) => ({ ...w, updatedBy: null }))).onConflictDoNothing()
  console.log(`  emptied ${tables.length} tables`)

}

// ---------- the problem library: seed.ts, in a process of its own (it exits when done).
// Beside real data, the library that's there is used as it is.
if (mode === "wipe") {
  console.log("Importing the problem library…")
  execFileSync(process.execPath, [...process.execArgv, new URL("./seed.ts", import.meta.url).pathname], {
    stdio: "inherit",
    env: process.env,
  })
}
const library = await db
  .select({ id: problems.id, slug: problems.slug })
  .from(problems)
  .where(and(isNull(problems.orgId), eq(problems.published, true), eq(problems.listed, true)))
  .orderBy(problems.unitId, problems.position)
if (library.length < 20) {
  console.error(`\nThe problem library has ${library.length} problems; the demo needs at least 20. Import it first (db:seed).\n`)
  process.exit(1)
}

// ---------- organizations
const { buildSchool } = await import("./demo/school.ts")
const { buildCollege } = await import("./demo/college.ts")
const { buildCollegeExtras } = await import("./demo/college-more.ts")
const { buildCollegeErp } = await import("./demo/college-erp.ts")
const { buildUniversity } = await import("./demo/university.ts")
const { buildCoaching } = await import("./demo/coaching.ts")
const { buildCohort } = await import("./demo/cohort.ts")
const { buildCompany } = await import("./demo/company.ts")
const { buildCommunity } = await import("./demo/community.ts")
const { buildSchoolCoding } = await import("./demo/coding.ts")
const { buildHolidays } = await import("./demo/holidays.ts")
const { buildSchoolLab } = await import("./demo/school-lab.ts")
const { buildCourseWork } = await import("./demo/course-work.ts")
const { buildCommon } = await import("./demo/common.ts")

console.log("Making the demo organizations…")
try {
  const school = await buildSchool()
  await buildSchoolCoding(school, library)
  await buildSchoolLab(school, library)
  const college = await buildCollege()
  await buildCollegeExtras(college)
  await buildCollegeErp(college)
  await buildUniversity(college)
  await buildCoaching()
  await buildCohort(library.slice(0, 12))
  await buildCompany()
  await buildCourseWork()
  await buildCommunity()
  await buildHolidays()
  await buildCommon(DEMO_SLUGS)
} catch (e) {
  // Never leave half a demo beside real data: take out what was made, then say why.
  if (mode === "add") {
    console.error("\nThe demo stopped part-way; taking out what it made…")
    await removeDemo()
  }
  throw e
}

// The password isn't printed: whoever ran this chose it, and terminal output gets pasted around.
console.log(`\nDone in ${Math.round((Date.now() - t0) / 1000)} s. Every account below signs in with its email and the DEMO_PASSWORD you chose.`)
let last = ""
for (const a of ACCOUNTS) {
  if (a.org !== last) console.log(`\n${a.org}`)
  last = a.org
  console.log(`  ${a.role.padEnd(44)} ${a.email}`)
}
console.log("\nYour own Google account becomes the platform admin when you sign in (ADMIN_EMAILS).")
process.exit(0)
