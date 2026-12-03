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
const people = ["plc-o", "plc-po", "plc-t", "plc-s1", "plc-s2"]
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
for (const h of ["plc-po", "plc-t", "plc-s1", "plc-s2"]) psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid(h)}','active','created')`)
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
    await p.getByTestId("drive-round").first().waitFor({ timeout: 30000 })
    await p.getByLabel("Location (optional)").fill("Bengaluru")
    await p.getByRole("button", { name: "Save", exact: true }).click()
    await p.getByText("Drive saved.").first().waitFor({ timeout: 15000 })
    check("a drive is changed from its page", psql(`select location from placement_drives where id='${drive.id}'`) === "Bengaluru")
    await p.screenshot({ path: SHOTS + "placements-drive.png", fullPage: true })
    const phone = await open("plc-po@example.com", 390)
    await phone.goto(`${BASE}${O}/manage/placements/drives/${drive.id}`)
    await phone.getByTestId("drive-round").first().waitFor({ timeout: 30000 })
    check("the drive page on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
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
} finally {
  cleanup()
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll placement checks passed")
process.exit(failures ? 1 : 0)
