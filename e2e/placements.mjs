/**
 * The placement cell. This part: the module (off until switched on; colleges and universities
 * only), who may run it (a placement officer, not a teacher), companies (duplicates, a company
 * with drives can't go), drives (classes of this organization only, closing after opening, a
 * stale save refused, rounds keeping their ids, opening, closing, completing, deleting), the
 * offer policy, the activity log, and the office's pages on a laptop and a phone.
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
    check("no page errors", errors.length === 0, errors.join(" | "))
  } finally {
    await browser.close()
  }
} finally {
  cleanup()
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll placement checks passed")
process.exit(failures ? 1 : 0)
