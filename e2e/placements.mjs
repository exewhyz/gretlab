/**
 * The placement cell. This part: the module (off until switched on; colleges and universities
 * only), who may run it (a placement officer, not a teacher), companies (duplicates, a company
 * with drives can't go), drives (classes of this organization only, closing after opening, a
 * stale save refused, rounds keeping their ids, opening, closing, completing, deleting), the
 * offer policy; students (the office's list, passing-out years for a class, a CGPA by hand, a
 * student's standing and profile, eligibility with its reasons, applying in the window, once,
 * withdrawing, eligible students told once when a drive first opens), the activity log, and
 * the office's and students' pages on a laptop and a phone.
 *   node e2e/placements.mjs http://localhost:3100 /tmp/gretlab-e2e/
 */
import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"

const ROOT = new URL("../", import.meta.url).pathname
const { chromium } = createRequire(ROOT + "package.json")("playwright")
const { encode } = createRequire(ROOT + "apps/web/")("next-auth/jwt")
const BASE = process.argv[2] ?? "http://localhost:3100"
const SHOTS = process.argv[3] ?? "/tmp/gretlab-e2e/"
const SECRET = process.env.NEXTAUTH_SECRET ?? "e2e-only-secret"
const DB = process.env.E2E_DB ?? "gretlab_test"
mkdirSync(SHOTS, { recursive: true })

let failures = 0
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || detail === "" ? "" : "  -- " + String(detail).slice(0, 300)}`)
  if (!ok) failures++
}
const psql = (q) => execFileSync("docker", ["compose", "-f", ROOT + "docker-compose.yml", "exec", "-T", "postgres", "psql", "-U", "gretlab", "-d", DB, "-Atqc", q]).toString().trim()

const cleanup = () => {
  psql(`delete from organizations where slug in ('plc-college','plc-co')`)
  psql(`delete from users where email like 'plc-%'`)
}
cleanup()
psql(`insert into users(email,name,role) values ('admin@example.com','Admin','admin') on conflict (email) do nothing`)
const people = ["plc-o", "plc-po", "plc-t", "plc-s1", "plc-s2", "plc-s3"]
for (const h of people) psql(`insert into users(email,name,role,handle) values ('${h}@example.com','${h} Name','student','${h}')`)
const uid = (h) => psql(`select id from users where email='${h}@example.com'`)
const session = (email) => encode({ token: { email }, secret: SECRET })
const client = async (email) => {
  const cookie = `next-auth.session-token=${await session(email)}`
  return async (path, { method, body } = {}) => {
    const res = await fetch(BASE + "/api/v1" + path, { method: method ?? (body === undefined ? "GET" : "POST"), headers: { cookie, origin: BASE, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
}
const admin = await client("admin@example.com")
await admin("/admin/organizations", { body: { name: "Plc College", slug: "plc-college", type: "college", ownerEmail: "plc-o@example.com" } })
await admin("/admin/organizations", { body: { name: "Plc Co", slug: "plc-co", type: "company", ownerEmail: "plc-o@example.com" } })
const O = "/orgs/plc-college", P = `${O}/placements`
const orgId = psql(`select id from organizations where slug='plc-college'`)
const [owner, officer, teacher] = await Promise.all(people.slice(0, 3).map((h) => client(`${h}@example.com`)))
for (const h of ["plc-po", "plc-t", "plc-s1", "plc-s2", "plc-s3"]) psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid(h)}','active','created')`)
const cse = (await owner(`${O}/groups`, { body: { name: "CSE" } })).json
const mech = (await owner(`${O}/groups`, { body: { name: "MECH" } })).json
const otherOrgGroup = (await owner("/orgs/plc-co/groups", { body: { name: "Elsewhere" } })).json

try {
  // ---------- the module and who runs it
  check("placements are off until switched on", (await owner(`${P}/drives`)).status === 404)
  check("a company can't switch them on", (await owner("/orgs/plc-co", { method: "PATCH", body: { modules: { placement: true } } })).json?.error?.code === "module_unavailable")
  check("a college can", (await owner(O, { method: "PATCH", body: { modules: { placement: true } } })).status === 200)
  const suggested = (await owner(`${O}/roles/suggested`)).json
  const officerTemplate = (suggested?.templates ?? suggested ?? []).find?.((t) => t.key === "placement_officer")
  check("a Placement officer role is suggested (or already made) for a college", Boolean(officerTemplate) || psql(`select count(*) from org_roles where org_id='${orgId}' and template_key='placement_officer'`) === "1", JSON.stringify(suggested).slice(0, 200))
  const role = (await owner(`${O}/roles`, { body: { name: "Placement desk", permissions: ["placement.manage", "contests.manage"] } })).json
  await owner(`${O}/members/${uid("plc-po")}/roles`, { body: { roleId: role.id } })
  check("a teacher can't open the placement office", (await teacher(`${P}/drives`)).status === 403)
  check("the placement officer can", (await officer(`${P}/drives`)).json?.can?.drives === true)

  // ---------- companies
  const acme = (await officer(`${P}/companies`, { body: { name: "Acme Systems", website: "https://acme.example", sector: "IT services", contact: "Priya, hr@acme.example" } })).json
  check("a company is added", Boolean(acme?.id), JSON.stringify(acme))
  check("…once by name, in any case", (await officer(`${P}/companies`, { body: { name: "ACME systems" } })).json?.error?.code === "duplicate")
  check("a bad website is refused", (await officer(`${P}/companies`, { body: { name: "Beta", website: "not a site" } })).status === 400)
  const beta = (await officer(`${P}/companies`, { body: { name: "Beta Labs" } })).json
  check("a company is renamed", (await officer(`${P}/companies/${beta.id}`, { method: "PUT", body: { name: "Beta Labs Pvt Ltd" } })).json?.name === "Beta Labs Pvt Ltd")

  // ---------- drives
  const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString()
  const driveBody = (over = {}) => ({
    companyId: acme.id,
    title: "Campus hiring 2027",
    role: "Software engineer",
    kind: "full_time",
    ctc: 12,
    opensAt: day(-1),
    closesAt: day(7),
    audience: [cse.id],
    passingYear: 2027,
    minCgpa: 7,
    maxBacklogs: 0,
    rounds: [
      { name: "Online coding test", kind: "contest", minScore: 200, top: null },
      { name: "Interview", kind: "recorded" },
    ],
    ...over,
  })
  check("a drive for another organization's classes is refused", (await officer(`${P}/drives`, { body: driveBody({ audience: [otherOrgGroup.id] }) })).json?.error?.code === "bad_audience")
  check("…and one closing before it opens", (await officer(`${P}/drives`, { body: driveBody({ closesAt: day(-2) }) })).status === 400)
  const drive = (await officer(`${P}/drives`, { body: driveBody() })).json
  check("a drive is added as a draft, its rounds given ids", drive?.status === "draft" && drive.rounds.length === 2 && drive.rounds.every((r) => r.id), JSON.stringify(drive).slice(0, 200))
  const firstRound = drive.rounds[0].id
  const edited = await officer(`${P}/drives/${drive.id}`, { method: "PUT", body: driveBody({ title: "Campus hiring 2027 (SDE)", rounds: [{ id: firstRound, name: "Coding test", kind: "contest", minScore: 250, top: null }, { id: drive.rounds[1].id, name: "Interview", kind: "recorded" }, { name: "HR", kind: "recorded" }], expectedUpdatedAt: drive.updatedAt }) })
  check("a drive is changed, its rounds keeping their ids", edited.json?.title === "Campus hiring 2027 (SDE)" && edited.json.rounds[0].id === firstRound && edited.json.rounds[0].minScore === 250 && edited.json.rounds.length === 3, JSON.stringify(edited.json).slice(0, 200))
  check("…and an older version is refused", (await officer(`${P}/drives/${drive.id}`, { method: "PUT", body: driveBody({ expectedUpdatedAt: drive.updatedAt }) })).json?.error?.code === "edited_elsewhere")
  check("a company with drives can't be deleted", (await officer(`${P}/companies/${acme.id}`, { method: "DELETE" })).json?.error?.code === "in_use")
  check("…one without can", (await officer(`${P}/companies/${beta.id}`, { method: "DELETE" })).status === 200)
  check("a drive opens", (await officer(`${P}/drives/${drive.id}/status`, { body: { status: "open" } })).json?.status === "open")
  const list = (await officer(`${P}/drives`)).json
  check("the drives list shows it with its company and package", list?.drives?.[0]?.company === "Acme Systems" && list.drives[0].ctc === 12 && list.drives[0].status === "open")
  const spare = (await officer(`${P}/drives`, { body: driveBody({ title: "Spare", companyId: acme.id, audience: [mech.id] }) })).json
  check("a drive nobody applied to can be deleted", (await officer(`${P}/drives/${spare.id}`, { method: "DELETE" })).status === 200)
  check("a teacher can't add a drive", (await teacher(`${P}/drives`, { body: driveBody() })).status === 403)

  // ---------- the offer policy
  check("the offer policy starts at one offer, dream drives at 1.5×", (await officer(`${P}/settings`)).json?.settings?.mode === "one")
  check("…and can be changed", (await officer(`${P}/settings`, { method: "PUT", body: { mode: "one", dreamMultiple: 2 } })).json?.settings?.dreamMultiple === 2)
  check("every step is in the activity log", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action like 'placement.%'`)) >= 9)

  // ---------- students: standing, eligibility, applying
  const [s1, s2] = await Promise.all(["plc-s1", "plc-s2"].map((h) => client(`${h}@example.com`)))
  for (const h of ["plc-s1", "plc-s2"]) psql(`insert into group_members(group_id,user_id) values ('${cse.id}','${uid(h)}')`)
  const mine = async (c) => (await c(`${P}/me`)).json
  const first = (await mine(s1))?.drives?.find((d) => d.id === drive.id)
  check("a student sees the open drive for their class, not eligible yet, saying why", first && !first.eligible && first.reasons.some((r) => r.includes("class of 2027")) && first.reasons.some((r) => r.includes("CGPA")), JSON.stringify(first?.reasons))
  check("…with no CGPA on record and their coding record", (await mine(s1))?.standing?.cgpa === null && (await mine(s1))?.coding?.solved === 0)
  check("the office lists a class's students", (await officer(`${P}/students?groupId=${cse.id}`)).json?.total === 2)
  check("a teacher can't", (await teacher(`${P}/students`)).status === 403)
  check("a student can't", (await s1(`${P}/students`)).status === 403)
  check("the office sets a passing-out year for a whole class", (await officer(`${P}/students/passing-year`, { body: { groupId: cse.id, passingYear: 2027 } })).json?.students === 2)
  check("…and a CGPA by hand for a student without results", (await officer(`${P}/students/${uid("plc-s1")}`, { method: "PUT", body: { passingYear: 2027, cgpaOverride: 8.2 } })).status === 200)
  await officer(`${P}/students/${uid("plc-s2")}`, { method: "PUT", body: { passingYear: 2027, cgpaOverride: 6.5 } })
  check("…not for someone who isn't a student here", (await officer(`${P}/students/${uid("plc-t")}`, { method: "PUT", body: { passingYear: 2027, cgpaOverride: 9 } })).status === 404)
  const now1 = (await mine(s1))
  check("the student is now eligible, their CGPA marked as set by the office", now1?.drives?.find((d) => d.id === drive.id)?.eligible === true && now1.standing.cgpa === 8.2 && now1.standing.cgpaFrom === "office" && now1.standing.passingYear === 2027, JSON.stringify(now1?.standing))
  const two = (await mine(s2))?.drives?.find((d) => d.id === drive.id)
  check("a student under the CGPA bar is told so", two && !two.eligible && two.reasons.some((r) => r.includes("6.50")), JSON.stringify(two?.reasons))
  check("…and can't apply", (await s2(`${P}/drives/${drive.id}/application`, { method: "POST" })).json?.error?.code === "not_eligible")
  check("an eligible student applies", (await s1(`${P}/drives/${drive.id}/application`, { method: "POST" })).json?.status === "in_process")
  check("…once", (await s1(`${P}/drives/${drive.id}/application`, { method: "POST" })).json?.error?.code === "already_applied")
  const applied = (await mine(s1))?.drives?.find((d) => d.id === drive.id)?.application
  check("their application shows its round", applied?.status === "in_process" && applied.roundName === "Coding test" && applied.canWithdraw === true, JSON.stringify(applied))
  check("the drives list counts the applicant", (await officer(`${P}/drives`)).json?.drives?.find((d) => d.id === drive.id)?.applicants === 1)
  check("they withdraw", (await s1(`${P}/drives/${drive.id}/application`, { method: "DELETE" })).json?.status === "withdrawn")
  check("…and can't withdraw twice", (await s1(`${P}/drives/${drive.id}/application`, { method: "DELETE" })).json?.error?.code === "cant_withdraw")
  check("…or apply again", (await s1(`${P}/drives/${drive.id}/application`, { method: "POST" })).json?.error?.code === "already_applied")
  const past = (await officer(`${P}/drives`, { body: driveBody({ title: "Last year's", opensAt: day(-5), closesAt: day(-1), passingYear: null, minCgpa: null, maxBacklogs: null }) })).json
  await officer(`${P}/drives/${past.id}/status`, { body: { status: "open" } })
  check("applying after the window closes is refused", (await s2(`${P}/drives/${past.id}/application`, { method: "POST" })).json?.error?.code === "closed")
  check("…and a drive whose window closed isn't listed for students who didn't apply", !(await mine(s2))?.drives?.some((d) => d.id === past.id))

  // ---------- the profile
  check("a résumé link must be a full https address", (await s1(`${P}/me`, { method: "PUT", body: { resumeUrl: "my resume" } })).status === 400)
  check("a student saves their profile", (await s1(`${P}/me`, { method: "PUT", body: { resumeUrl: "https://drive.example/cv.pdf", skills: "Java, SQL", note: "", optedOut: false } })).status === 200 && psql(`select skills from placement_profiles where user_id='${uid("plc-s1")}'`) === "Java, SQL")
  check("…keeping what the office set", psql(`select passing_year||'/'||cgpa_override from placement_profiles where user_id='${uid("plc-s1")}'`) === "2027/8.2")
  await s2(`${P}/me`, { method: "PUT", body: { optedOut: true } })
  check("a student who opts out is told why they can't apply", (await mine(s2))?.drives?.find((d) => d.id === drive.id)?.reasons?.[0] === "You've opted out of placements.")
  await s2(`${P}/me`, { method: "PUT", body: { optedOut: false } })
  check("the office sees profiles with CGPA and résumé", (await officer(`${P}/students?q=plc-s1`)).json?.items?.[0]?.resumeUrl === "https://drive.example/cv.pdf")

  // ---------- telling eligible students when a drive opens
  const fresh = (await officer(`${P}/drives`, { body: driveBody({ title: "Analyst hiring", ctc: 9 }) })).json
  check("a draft drive takes no applications", (await s1(`${P}/drives/${fresh.id}/application`, { method: "POST" })).json?.error?.code === "not_open")
  check("nobody is told about a draft", psql(`select count(*) from notifications where kind='placement' and title like '%Analyst hiring%' and user_id in ('${uid("plc-s1")}','${uid("plc-s2")}')`) === "0")
  await officer(`${P}/drives/${fresh.id}/status`, { body: { status: "open" } })
  let told = "0"
  for (let i = 0; i < 40 && told === "0"; i++) {
    await new Promise((r) => setTimeout(r, 250))
    told = psql(`select count(*) from notifications where kind='placement' and title like '%Analyst hiring%' and user_id='${uid("plc-s1")}'`)
  }
  check("an eligible student is told when a drive opens", told === "1")
  check("…and one under the bar isn't", psql(`select count(*) from notifications where kind='placement' and title like '%Analyst hiring%' and user_id='${uid("plc-s2")}'`) === "0")
  check("…nor the office or teachers", psql(`select count(*) from notifications where kind='placement' and title like '%Analyst hiring%' and user_id in ('${uid("plc-po")}','${uid("plc-t")}')`) === "0")
  await officer(`${P}/drives/${fresh.id}/status`, { body: { status: "closed" } })
  await officer(`${P}/drives/${fresh.id}/status`, { body: { status: "open" } })
  await new Promise((r) => setTimeout(r, 1500))
  check("…once: reopening doesn't tell them again", psql(`select count(*) from notifications where kind='placement' and title like '%Analyst hiring%' and user_id='${uid("plc-s1")}'`) === "1")
  check("applying and withdrawing are in the activity log", psql(`select count(*) from audit_log where org_id='${orgId}' and action='placement.apply'`) === "2")

  // ---------- the pages
  const browser = await chromium.launch()
  const errors = []
  try {
    const open = async (email, width) => {
      const ctx = await browser.newContext({ viewport: { width, height: 900 } })
      await ctx.addCookies([{ name: "next-auth.session-token", value: await session(email), url: BASE }])
      const p = await ctx.newPage()
      p.on("pageerror", (e) => errors.push(e.message.slice(0, 200)))
      return p
    }
    const p = await open("plc-po@example.com", 1440)
    await p.goto(`${BASE}${O}/manage/placements`)
    await p.getByTestId("placement-drive").first().waitFor({ timeout: 30000 })
    check("Placements is in the officer's sidebar", await p.getByRole("link", { name: "Placements", exact: true }).first().waitFor({ timeout: 15000 }).then(() => true, () => false))
    await p.screenshot({ path: SHOTS + "placements-drives.png", fullPage: true })
    await p.getByRole("tab", { name: "Companies" }).click()
    await p.getByRole("button", { name: "Add company" }).click()
    await p.getByLabel("Name").fill("Gamma Tech")
    await p.getByRole("button", { name: "Save" }).click()
    await p.getByText("Gamma Tech").waitFor({ timeout: 15000 })
    check("a company is added from the page", psql(`select count(*) from placement_companies where org_id='${orgId}' and name='Gamma Tech'`) === "1")
    await p.goto(`${BASE}${O}/manage/placements/drives/${drive.id}`)
    await p.getByRole("tab", { name: "Details" }).click()
    await p.getByTestId("drive-round").first().waitFor({ timeout: 30000 })
    await p.getByLabel("Location (optional)").fill("Bengaluru")
    await p.getByRole("button", { name: "Save", exact: true }).click()
    await p.getByText("Drive saved.").first().waitFor({ timeout: 15000 })
    check("a drive is changed from its page", psql(`select location from placement_drives where id='${drive.id}'`) === "Bengaluru")
    await p.screenshot({ path: SHOTS + "placements-drive.png", fullPage: true })
    const phone = await open("plc-po@example.com", 390)
    await phone.goto(`${BASE}${O}/manage/placements/drives/${drive.id}`)
    await phone.getByRole("tab", { name: "Details" }).click()
    await phone.getByTestId("drive-round").first().waitFor({ timeout: 30000 })
    const wide = await phone.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 6).map((e) => `${e.tagName}.${String(e.className).slice(0, 80)} ${Math.round(e.getBoundingClientRect().right)}`))
    check("the drive page on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), wide.join(" | "))
    await phone.screenshot({ path: SHOTS + "placements-drive-phone.png", fullPage: true })
    const sp = await open("plc-s1@example.com", 1440)
    await sp.goto(`${BASE}${O}/placements`)
    await sp.getByTestId("student-drive").first().waitFor({ timeout: 30000 })
    check("Placements is in the student's sidebar", await sp.getByRole("link", { name: "Placements", exact: true }).first().isVisible())
    check("the page shows their CGPA and where it came from", await sp.getByText("set by the placement office").first().isVisible())
    await sp.getByRole("button", { name: "Apply" }).first().click()
    await sp.getByText("In process").first().waitFor({ timeout: 15000 })
    check("a student applies from the page", psql(`select status from placement_applications where drive_id='${fresh.id}' and student_id='${uid("plc-s1")}'`) === "in_process")
    await sp.screenshot({ path: SHOTS + "placements-student.png", fullPage: true })
    const sphone = await open("plc-s2@example.com", 390)
    await sphone.goto(`${BASE}${O}/placements`)
    await sphone.getByTestId("not-eligible").first().waitFor({ timeout: 30000 })
    check("a student not eligible sees why, on a phone, without sideways scrolling", (await sphone.getByText("6.50").count()) > 0 && (await sphone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)))
    await sphone.screenshot({ path: SHOTS + "placements-student-phone.png", fullPage: true })
    await p.goto(`${BASE}${O}/manage/placements`)
    await p.getByRole("tab", { name: "Students" }).click()
    await p.getByTestId("placement-student").first().waitFor({ timeout: 30000 })
    await p.getByRole("button", { name: "Edit plc-s2 Name" }).click()
    await p.getByLabel("CGPA set by hand (optional)").fill("7.4")
    await p.getByRole("button", { name: "Save", exact: true }).click()
    await p.getByRole("dialog").waitFor({ state: "hidden", timeout: 15000 })
    check("the office sets a CGPA from the page", psql(`select cgpa_override from placement_profiles where user_id='${uid("plc-s2")}'`) === "7.4")
    await p.screenshot({ path: SHOTS + "placements-students.png", fullPage: true })
    check("no page errors", errors.length === 0, errors.join(" | "))
  } finally {
    await browser.close()
  }

  // ---------- rounds: a coding test, a cut-off, an interview from a list, offers
  const s3 = await client("plc-s3@example.com")
  psql(`insert into group_members(group_id,user_id) values ('${cse.id}','${uid("plc-s3")}')`)
  const rd = (await officer(`${P}/drives`, { body: driveBody({ title: "Platform team", ctc: 14, passingYear: null, minCgpa: null, maxBacklogs: null, rounds: [{ name: "Coding round", kind: "contest" }, { name: "Interview", kind: "recorded" }] }) })).json
  await officer(`${P}/drives/${rd.id}/status`, { body: { status: "open" } })
  const [r0, r1] = rd.rounds.map((r) => r.id)
  for (const c of [s1, s2, s3]) await c(`${P}/drives/${rd.id}/application`, { method: "POST" })
  const A = `${P}/drives/${rd.id}`
  check("the office lists the applicants, all at the first round", (await officer(`${A}/applicants`)).json?.rounds?.[0]?.at === 3)
  check("a teacher can't see them", (await teacher(`${A}/applicants`)).status === 403)
  check("a student can't move anyone on", (await s1(`${A}/applicants/outcome`, { body: { studentIds: [uid("plc-s1")], action: "advance", roundId: r0 } })).status === 403)
  check("a recorded round has no contest", (await officer(`${A}/rounds/${r1}/contest`, { body: { startsAt: day(-1), minutes: 60 } })).json?.error?.code === "not_a_contest_round")
  check("a cut-off needs the round's contest first", (await officer(`${A}/rounds/${r0}/cutoff`, { body: { minScore: 50, top: null } })).json?.error?.code === "no_contest")
  const test = (await officer(`${A}/rounds/${r0}/contest`, { body: { startsAt: new Date(Date.now() + 3_600_000).toISOString(), minutes: 60 } })).json
  check("the office makes the round's contest, a draft tied to the drive", Boolean(test?.slug) && psql(`select published||'/'||placement_round_id from contests where id='${test.id}'`) === `false/${r0}`, JSON.stringify(test))
  check("…once", (await officer(`${A}/rounds/${r0}/contest`, { body: { startsAt: day(1), minutes: 60 } })).json?.error?.code === "has_contest")
  check("a cut-off waits for the contest to end", (await officer(`${A}/rounds/${r0}/cutoff`, { body: { minScore: 50, top: null } })).json?.error?.code === "not_ended")
  // The office publishes it with a problem; it's run (ended) with two scores on its board.
  const problemId = psql(`select id from problems where published and org_id is null limit 1`)
  psql(`insert into contest_problems(contest_id,problem_id,label,position) values ('${test.id}','${problemId}','A',0)`)
  psql(`update contests set published=true, starts_at=now()-interval '2 hours', ends_at=now()-interval '1 hour' where id='${test.id}'`)
  for (const h of ["plc-s1", "plc-s2"]) psql(`insert into contest_participants(contest_id,user_id) values ('${test.id}','${uid(h)}')`)
  for (const [h, score] of [["plc-s1", 100], ["plc-s2", 40]]) psql(`insert into submissions(user_id,problem_id,contest_id,kind,language,entry,files,time_limit_ms,memory_limit_mb,status,verdict,score,created_at) values ('${uid(h)}','${problemId}','${test.id}','submit','python','main.py','[]',1000,256,'done','${score === 100 ? "AC" : "WA"}',${score},now()-interval '90 minutes')`)
  check("applicants at the round can open its contest", (await s1(`/contests/${test.slug}/leaderboard`)).status === 200 && (await s3(`/contests/${test.slug}/leaderboard`)).status === 200)
  check("…a member who didn't apply can't", (await teacher(`/contests/${test.slug}/leaderboard`)).status === 404)
  const cut = (await officer(`${A}/rounds/${r0}/cutoff`, { body: { minScore: 50, top: null } })).json
  check("the cut-off moves on those at or above it, and not those below or absent", cut?.through === 1 && cut.notThrough === 2, JSON.stringify(cut))
  check("…each keeping their score", psql(`select status||'/'||round||'/'||(results->'${r0}'->>'score') from placement_applications where drive_id='${rd.id}' and student_id='${uid("plc-s1")}'`) === "in_process/1/100" && psql(`select status||'/'||(results->'${r0}'->>'score') from placement_applications where drive_id='${rd.id}' and student_id='${uid("plc-s2")}'`) === "not_selected/40")
  check("…and the cut-off is kept on the round", (await officer(`${A}/applicants`)).json?.rounds?.[0]?.minScore === 50)
  check("those through and those not are told", psql(`select count(*) from notifications where kind='placement' and title like '%through to Interview%' and user_id='${uid("plc-s1")}'`) === "1" && psql(`select count(*) from notifications where kind='placement' and title like '%not shortlisted%' and user_id='${uid("plc-s3")}'`) === "1")
  check("someone not shortlisted can still see the test they took", (await s2(`/contests/${test.slug}/leaderboard`)).status === 200)
  check("the student sees where they are", (await mine(s1))?.drives?.find((d) => d.id === rd.id)?.application?.roundName === "Interview")
  check("an interview list naming someone who isn't at the round is refused whole", (await officer(`${A}/rounds/${r1}/import`, { body: { text: "plc-s1@example.com\nplc-s2@example.com", others: "reject" } })).json?.error?.code === "unknown_applicants" && psql(`select status from placement_applications where drive_id='${rd.id}' and student_id='${uid("plc-s1")}'`) === "in_process")
  const iv = (await officer(`${A}/rounds/${r1}/import`, { body: { text: "Email\n\"PLC-S1@example.com\"", others: "reject" } })).json
  check("who cleared the interview comes from a list; the last round selects them", iv?.cleared === 1 && psql(`select status from placement_applications where drive_id='${rd.id}' and student_id='${uid("plc-s1")}'`) === "selected", JSON.stringify(iv))
  check("offers go only to the selected", (await officer(`${A}/offers`, { body: { studentIds: [uid("plc-s1"), uid("plc-s2")], offeredOn: new Date().toISOString().slice(0, 10) } })).json?.offered === 1)
  check("…at the drive's package", psql(`select offer_ctc from placement_applications where drive_id='${rd.id}' and student_id='${uid("plc-s1")}'`) === "14")
  check("the student is told and sees the offer", psql(`select count(*) from notifications where kind='placement' and title like '%made you an offer%' and user_id='${uid("plc-s1")}'`) === "1" && (await mine(s1))?.drives?.find((d) => d.id === rd.id)?.application?.status === "offered")
  check("only the student answers their own offer", (await s2(`${A}/application`, { method: "PUT", body: { decision: "accept" } })).json?.error?.code === "no_offer")
  check("they accept it", (await s1(`${A}/application`, { method: "PUT", body: { decision: "accept" } })).json?.status === "accepted")
  check("…once", (await s1(`${A}/application`, { method: "PUT", body: { decision: "decline" } })).json?.error?.code === "no_offer")
  const placedMe = await mine(s1)
  check("placed, under the one-offer policy only dream drives are open to them", placedMe?.standing?.bestOfferCtc === 14 && placedMe.drives.find((d) => d.id === fresh.id)?.reasons?.some((r) => r.includes("You're placed")), JSON.stringify(placedMe?.drives?.find((d) => d.id === fresh.id)?.reasons))
  const dream = (await officer(`${P}/drives`, { body: driveBody({ title: "Research lab", ctc: 30, passingYear: null, minCgpa: null, maxBacklogs: null, rounds: [] }) })).json
  await officer(`${P}/drives/${dream.id}/status`, { body: { status: "open" } })
  check("…and a dream drive is", (await mine(s1))?.drives?.find((d) => d.id === dream.id)?.eligible === true)
  await s3(`${P}/drives/${dream.id}/application`, { method: "POST" })
  check("on a drive without rounds the office selects directly", (await officer(`${P}/drives/${dream.id}/applicants/outcome`, { body: { studentIds: [uid("plc-s3")], action: "advance", roundId: null } })).json?.moved === 1 && psql(`select status from placement_applications where drive_id='${dream.id}' and student_id='${uid("plc-s3")}'`) === "selected")
  await officer(`${P}/drives/${dream.id}/offers`, { body: { studentIds: [uid("plc-s3")], ctc: 32, offeredOn: "2026-12-01" } })
  check("the office records a student's answer for them", (await officer(`${P}/drives/${dream.id}/applicants/${uid("plc-s3")}/decision`, { body: { decision: "decline" } })).json?.status === "declined")
  check("rounds and offers are in the activity log", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action in ('placement.round','placement.offer')`)) >= 6)

  // ---------- the recruiter's CSV and the placement record
  const text = async (email, path) => {
    const res = await fetch(BASE + "/api/v1" + path, { headers: { cookie: `next-auth.session-token=${await session(email)}`, origin: BASE } })
    return { status: res.status, text: await res.text() }
  }
  await s1(`${P}/me`, { method: "PUT", body: { resumeUrl: "https://drive.example/cv.pdf", skills: "=HYPERLINK(\"http://evil\")", note: "", optedOut: false } })
  psql(`insert into student_records(org_id,user_id,admission_no,admitted_on) values ('${orgId}','${uid("plc-s1")}','PLC001','2023-07-01') on conflict do nothing`)
  const plain = await text("plc-po@example.com", `${A}/export`)
  const head = plain.text.split("\r\n")[0]
  check("the recruiter's CSV has each applicant with their standing, rounds and offer", plain.status === 200 && head.includes('"CGPA"') && head.includes('"Coding round"') && head.includes('"Offer (LPA)"') && plain.text.includes('"PLC001"') && plain.text.includes('"8.20"') && plain.text.includes('"Cleared (100)"'), plain.text.slice(0, 400))
  check("…with no phone numbers unless asked", !head.includes("Phone") && (await text("plc-po@example.com", `${A}/export?phone=1`)).text.split("\r\n")[0].includes('"Phone"'))
  check("…and a formula in a student's own words made safe", plain.text.includes(`"'=HYPERLINK(""http://evil"")"`), plain.text.slice(0, 600))
  check("…for a round or a status only", (await text("plc-po@example.com", `${A}/export?status=accepted`)).text.trim().split("\r\n").length === 2)
  check("a teacher can't download it", (await text("plc-t@example.com", `${A}/export`)).status === 403)
  const exportJob = (await officer(`${A}/export`, { body: { phone: false } })).json?.job
  let exported = null
  for (let i = 0; i < 80 && !exported; i++) {
    await new Promise((r) => setTimeout(r, 250))
    const j = (await officer(`/jobs/${exportJob}`)).json
    if (j?.status === "done" || j?.status === "failed") exported = j
  }
  check("the CSV is made as a background job for drives of any size", exported?.status === "done" && /3 applicants exported/.test(exported.result?.summary ?? ""), JSON.stringify(exported).slice(0, 300))
  check("…the same file as the direct download", (await text("plc-po@example.com", `/jobs/${exportJob}/file`)).text === plain.text)
  check("every download is in the activity log", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action='placement.export'`)) >= 4 && psql(`select count(*) from audit_log where org_id='${orgId}' and action='placement.export' and summary like '%with phone numbers%'`) === "1")
  const record = (await officer(`${P}/record?year=2027`)).json
  const cseRow = record?.branches?.find((b) => b.name === "CSE")
  check("the placement record of a passing-out year, by branch", record?.year === 2027 && cseRow?.eligible === 2 && cseRow.placed === 1 && cseRow.placedPercent === 50 && cseRow.highest === 14 && cseRow.median === 14 && cseRow.average === 14 && record.total?.placed === 1, JSON.stringify(record).slice(0, 400))
  check("…with its companies' offers", record?.companies?.[0]?.name === "Acme Systems" && record.companies[0].accepted === 1 && record.companies[0].highest === 14, JSON.stringify(record?.companies))
  check("…a year without students records nothing", (await officer(`${P}/record?year=2031`)).json?.total === null)
  check("…and as CSV", /"All","2","2","1","50"/.test((await text("plc-po@example.com", `${P}/record?year=2027&format=csv`)).text))
  check("a teacher can't see the record", (await teacher(`${P}/record`)).status === 403)

  // ---------- the applicants' page
  const browser2 = await chromium.launch()
  try {
    const ctx2 = await browser2.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx2.addCookies([{ name: "next-auth.session-token", value: await session("plc-po@example.com"), url: BASE }])
    const op = await ctx2.newPage()
    const errs = []
    op.on("pageerror", (e) => errs.push(e.message.slice(0, 200)))
    await op.goto(`${BASE}${O}/manage/placements/drives/${rd.id}`)
    await op.getByTestId("applicant").first().waitFor({ timeout: 30000 })
    check("the drive opens on its applicants, with each round", (await op.getByTestId("applicant-round").count()) === 2 && (await op.getByTestId("applicant").count()) === 3)
    check("…their scores and the offer", await op.getByText("Cleared · 100").first().isVisible() && await op.getByText("₹14.0 LPA").first().isVisible())
    await op.screenshot({ path: SHOTS + "placements-applicants.png", fullPage: true })
    const quick = (await officer(`${P}/drives`, { body: driveBody({ title: "Walk-in", ctc: 5, passingYear: null, minCgpa: null, maxBacklogs: null, rounds: [] }) })).json
    await officer(`${P}/drives/${quick.id}/status`, { body: { status: "open" } })
    await s2(`${P}/drives/${quick.id}/application`, { method: "POST" })
    await op.goto(`${BASE}${O}/manage/placements/drives/${quick.id}`)
    await op.getByRole("checkbox", { name: "Choose plc-s2 Name" }).click()
    await op.getByTestId("picked-bar").getByRole("button", { name: "Move on" }).click()
    await op.getByText("Selected", { exact: true }).last().waitFor({ timeout: 15000 })
    check("the office chooses an applicant and moves them on from the page", psql(`select status from placement_applications where drive_id='${quick.id}' and student_id='${uid("plc-s2")}'`) === "selected")
    await op.goto(`${BASE}${O}/manage/placements/drives/${dream.id}`)
    await op.getByTestId("applicant").first().waitFor({ timeout: 30000 })
    await op.getByRole("tab", { name: "Details" }).click()
    await op.getByTestId("drive-round").waitFor({ state: "detached", timeout: 2000 }).catch(() => {})
    check("its details are a tab away", await op.getByLabel("Title").isVisible())
    const ph = await (await browser2.newContext({ viewport: { width: 390, height: 900 } })).newPage()
    await ph.context().addCookies([{ name: "next-auth.session-token", value: await session("plc-po@example.com"), url: BASE }])
    await ph.goto(`${BASE}${O}/manage/placements/drives/${rd.id}`)
    await ph.getByTestId("applicant").first().waitFor({ timeout: 30000 })
    const wide2 = await ph.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 6).map((e) => `${e.tagName}.${String(e.className).slice(0, 80)} ${Math.round(e.getBoundingClientRect().right)}`))
    check("the applicants on a phone, without sideways scrolling", await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), wide2.join(" | "))
    await ph.screenshot({ path: SHOTS + "placements-applicants-phone.png", fullPage: true })
    await op.goto(`${BASE}${O}/manage/placements/drives/${rd.id}`)
    await op.getByRole("button", { name: "Download for the recruiter" }).click()
    await op.getByRole("dialog").getByRole("button", { name: "Download CSV" }).click()
    check("the recruiter's CSV downloads from the page, with its progress", await op.getByText(/applicants exported/).first().waitFor({ timeout: 30000 }).then(() => true, () => false))
    await op.keyboard.press("Escape")
    await op.goto(`${BASE}${O}/manage/placements`)
    await op.getByRole("tab", { name: "Record" }).click()
    await op.getByTestId("record-branch").first().waitFor({ timeout: 30000 })
    check("the record shows on the office's page", await op.getByText("50%").first().isVisible())
    await op.screenshot({ path: SHOTS + "placements-record.png", fullPage: true })
    check("no page errors on the applicants' page", errs.length === 0, errs.join(" | "))
  } finally {
    await browser2.close()
  }
} finally {
  cleanup()
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll placement checks passed")
process.exit(failures ? 1 : 0)
