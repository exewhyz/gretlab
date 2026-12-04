/**
 * Alumni. This part: graduates join the register (marked graduated on their record, and through
 * promotion) with their passing year and branch, the migration's backfill, the module and who may
 * see the register, adding one alumnus and a list (all or nothing, accounts and memberships made,
 * the already-registered skipped), the welcome notice, the activity log, and the office's page on
 * a laptop and a phone.
 *   node e2e/alumni.mjs http://localhost:3100 /tmp/gretlab-e2e/
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync } from "node:fs"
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
  psql(`delete from organizations where slug = 'alu-college'`)
  psql(`delete from users where email like 'alu-%'`)
}
cleanup()
psql(`insert into users(email,name,role) values ('admin@example.com','Admin','admin') on conflict (email) do nothing`)
for (const h of ["alu-o", "alu-off", "alu-t", "alu-g1", "alu-g2", "alu-s", "alu-old", "alu-x"]) psql(`insert into users(email,name,role,handle) values ('${h}@example.com','${h} Name','student','${h}')`)
const uid = (h) => psql(`select id from users where email='${h}@example.com'`)
const session = (email) => encode({ token: { email }, secret: SECRET })
const client = async (email) => {
  const cookie = `next-auth.session-token=${await session(email)}`
  return async (path, { method, body } = {}) => {
    const res = await fetch(BASE + "/api/v1" + path, { method: method ?? (body === undefined ? "GET" : "POST"), headers: { cookie, origin: BASE, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
}
const [admin, owner, office, teacher, g1c, g2c, studentc, outsider] = await Promise.all(["admin@example.com", "alu-o@example.com", "alu-off@example.com", "alu-t@example.com", "alu-g1@example.com", "alu-g2@example.com", "alu-s@example.com", "alu-x@example.com"].map(client))

try {
  await admin("/admin/organizations", { body: { name: "Alu College", slug: "alu-college", type: "college", ownerEmail: "alu-o@example.com" } })
  const O = "/orgs/alu-college", A = `${O}/alumni`
  const orgId = psql(`select id from organizations where slug='alu-college'`)
  const cse = (await owner(`${O}/groups`, { body: { name: "CSE" } })).json
  const secA = (await owner(`${O}/groups`, { body: { name: "Batch A", parentId: cse.id } })).json
  for (const h of ["alu-off", "alu-t", "alu-g1", "alu-g2", "alu-s"]) psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid(h)}','active','created')`)
  const roles = (await owner(`${O}/roles`)).json
  await owner(`${O}/members/${uid("alu-t")}/roles`, { body: { roleId: roles.find((r) => r.systemKey === "teacher").id, groupId: secA.id } })
  const officeRole = (await owner(`${O}/roles`, { body: { name: "Alumni desk", permissions: ["alumni.manage"] } })).json
  await owner(`${O}/members/${uid("alu-off")}/roles`, { body: { roleId: officeRole.id, groupId: null } })
  const y1 = (await owner(`${O}/academic-years`, { body: { name: "2025-2026", startsOn: "2025-06-01", endsOn: "2026-05-31", isCurrent: true } })).json
  const y2 = (await owner(`${O}/academic-years`, { body: { name: "2026-2027", startsOn: "2026-06-01", endsOn: "2027-05-31" } })).json
  for (const h of ["alu-g1", "alu-g2", "alu-s"]) {
    psql(`insert into student_records(org_id,user_id,admission_no,admitted_on) values ('${orgId}','${uid(h)}','${h}','2022-06-01')`)
    psql(`insert into enrolments(org_id,year_id,user_id,group_id) values ('${orgId}','${y1.id}','${uid(h)}','${secA.id}')`)
    psql(`insert into group_members(group_id,user_id) values ('${secA.id}','${uid(h)}')`)
  }

  // ---------- the module
  check("the register is 404 while Alumni is off", (await office(`${A}/register`)).status === 404)
  check("a college can switch Alumni on", (await owner(O, { method: "PATCH", body: { modules: { alumni: true } } })).status === 200)
  check("a teacher can't read the register", (await teacher(`${A}/register`)).status === 403)
  check("the alumni desk can", (await office(`${A}/register`)).json?.total === 0)

  // ---------- graduates join on their own
  check("a student is marked graduated", (await owner(`${O}/students/${uid("alu-g1")}/status`, { body: { status: "graduated" } })).status === 200)
  const g1 = (await office(`${A}/register?q=alu-g1`)).json?.items?.[0]
  check("…and is in the register with the year's passing year and their branch", g1?.passingYear === 2026 && g1.branch === "CSE" && g1.source === "graduated", JSON.stringify(g1))
  check("…and is welcomed to the network", psql(`select count(*) from notifications where user_id='${uid("alu-g1")}' and kind='alumni_welcome'`) === "1")
  const promoted = (await owner(`${O}/academic-years/promotion`, { body: { fromYearId: y1.id, toYearId: y2.id, sections: { [secA.id]: "graduate" }, exceptions: { [uid("alu-s")]: "repeat" }, apply: true } })).json
  check("promotion graduates a batch", promoted?.counts?.graduated === 1, JSON.stringify(promoted?.counts))
  const reg = (await office(`${A}/register`)).json
  check("…who join the register; the one repeating doesn't", reg?.total === 2 && reg.items.some((a) => a.email === "alu-g2@example.com" && a.passingYear === 2026) && !reg.items.some((a) => a.email === "alu-s@example.com"), JSON.stringify(reg?.items?.map((a) => a.email)))
  check("…and are welcomed", psql(`select count(*) from notifications where user_id='${uid("alu-g2")}' and kind='alumni_welcome'`) === "1")

  // ---------- the migration's backfill: someone graduated before the module existed
  psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid("alu-old")}','active','created')`)
  const old = psql(`insert into academic_years(org_id,name,starts_on,ends_on) values ('${orgId}','2018-2019','2018-06-01','2019-05-31') returning id`).split("\n")[0]
  psql(`insert into enrolments(org_id,year_id,user_id,group_id,status) values ('${orgId}','${old}','${uid("alu-old")}','${secA.id}','graduated')`)
  const migration = readFileSync(ROOT + "packages/db/migrations/0119_alumni.sql", "utf8")
  psql(migration.slice(migration.lastIndexOf("--> statement-breakpoint") + "--> statement-breakpoint".length).replace(/^--.*$/gm, ""))
  check("the migration's backfill adds earlier graduates with their year and branch", psql(`select passing_year||'|'||branch from alumni where user_id='${uid("alu-old")}'`) === "2019|CSE")

  // ---------- the office adds alumni
  check("someone without Add alumni can't", (await teacher(`${A}/register`, { body: { email: "alu-x@example.com", name: "X", passingYear: 2010 } })).status === 403)
  check("a bad year is refused", (await office(`${A}/register`, { body: { email: "alu-x@example.com", name: "X", passingYear: 1800 } })).status === 400)
  const one = await office(`${A}/register`, { body: { email: "ALU-n0@example.com", name: "Alu New Zero", passingYear: 2012, branch: "ECE" } })
  check("the office adds one alumnus", one.status === 200)
  check("…an account made for them and an active membership with no class", psql(`select m.status||'|'||coalesce(u.name,'') from org_members m join users u on u.id=m.user_id where m.org_id='${orgId}' and u.email='alu-n0@example.com'`) === "active|Alu New Zero" && psql(`select count(*) from group_members where user_id='${uid("alu-n0")}'`) === "0")
  check("…once", (await office(`${A}/register`, { body: { email: "alu-n0@example.com", name: "Again", passingYear: 2012 } })).json?.error?.code === "already_alumnus")
  const bad = (await office(`${A}/register/import`, { body: { text: "alu-n1@example.com, Alu N1, 2015, CSE\nnot-an-email, X, 2015\nalu-n2@example.com, Alu N2, 1800\nalu-n1@example.com, Again, 2015" } })).json
  check("a list with mistakes adds nothing and names each line", bad?.added === 0 && bad.problems.map((p) => p.line).join() === "2,3,4" && psql(`select count(*) from users where email='alu-n1@example.com'`) === "0", JSON.stringify(bad))
  const good = (await office(`${A}/register/import`, { body: { text: "email, name, year, branch\nalu-n1@example.com, Alu N1, 2015, CSE\nalu-n2@example.com\tAlu N2\t2016\nalu-g1@example.com, Alu G1, 2026, CSE\n" } })).json
  check("a good list adds the new ones and skips those already in", good?.added === 2 && good.skipped === 1, JSON.stringify(good))
  check("…welcomed once each", psql(`select count(*) from notifications where kind='alumni_welcome' and user_id in ('${uid("alu-n1")}','${uid("alu-n2")}')`) === "2" && psql(`select count(*) from notifications where user_id='${uid("alu-g1")}' and kind='alumni_welcome'`) === "1")
  const filtered = (await office(`${A}/register?year=2015`)).json
  check("the register filters by batch and lists batches and branches", filtered?.total === 1 && filtered.items[0].email === "alu-n1@example.com" && filtered.years.includes(2026) && filtered.branches.includes("ECE"), JSON.stringify(filtered?.years))
  check("…and searches", (await office(`${A}/register?q=Zero`)).json?.total === 1)
  check("adding is in the activity log", psql(`select count(*) from audit_log where org_id='${orgId}' and action in ('alumni.add','alumni.import')`) === "2")

  // ---------- profiles and the directory
  check("an alumnus starts unlisted", (await g1c(`${A}/me`)).json?.profile?.listed === false)
  check("a student sees nobody while nobody is listed", (await studentc(A)).json?.total === 0)
  check("a teacher who's neither alumnus nor student can't open the directory", (await teacher(A)).status === 403)
  check("someone outside the college gets nothing", (await outsider(A)).status === 404)
  check("a student has no alumni profile", (await studentc(`${A}/me`)).json?.error?.code === "not_alumnus")
  const profile = { company: "Infosys", role: "Engineer", city: "Bengaluru", higherStudies: "", linkedin: "https://www.linkedin.com/in/alu-g1", note: "Happy to mentor", phone: "+91 98450 12345", listed: true, contactable: false }
  check("a LinkedIn address that isn't LinkedIn is refused", (await g1c(`${A}/me`, { method: "PUT", body: { ...profile, linkedin: "https://evil.example.com/x" } })).status === 400)
  check("an alumnus saves their profile and lists themselves", (await g1c(`${A}/me`, { method: "PUT", body: profile })).json?.profile?.inTouch === true)
  check("…the phone stored sealed", !psql(`select coalesce(phone,'') from alumni where user_id='${uid("alu-g1")}'`).includes("98450"))
  const seen = (await studentc(A)).json
  const card = seen?.items?.[0]
  check("a student sees the listed alumnus with their work, not their contact details", seen?.total === 1 && card?.company === "Infosys" && card.city === "Bengaluru" && card.email === null && card.phone === null, JSON.stringify(card))
  check("…nor anyone unlisted", !seen?.items?.some((a) => a.name.startsWith("alu-g2")))
  await g1c(`${A}/me`, { method: "PUT", body: { ...profile, contactable: true } })
  const contact = (await g2c(A)).json?.items?.find((a) => a.company === "Infosys")
  check("contactable: another alumnus sees email and phone", contact?.email === "alu-g1@example.com" && contact.phone === "+91 98450 12345", JSON.stringify(contact))
  check("an unlisted alumnus still sees themselves, marked", (await g2c(A)).json?.items?.some((a) => a.me && !a.listed))
  check("the directory searches by company", (await studentc(`${A}?q=infos`)).json?.total === 1 && (await studentc(`${A}?q=nowhere`)).json?.total === 0)
  const officeDir = (await office(A)).json
  check("the office sees everyone, listed or not", officeDir?.office === true && officeDir.total === 6)
  check("the register counts the one in touch and listed", (await office(`${A}/register`)).json?.counts?.inTouch === 1 && (await office(`${A}/register`)).json?.counts?.listed === 1)
  const home = (await g1c(`${O}/home`)).json
  check("an alumnus's home has an alumni view", home?.views?.includes("alumni") && home.alumni?.listed === true && home.alumni.directory === 1, JSON.stringify(home?.views))
  check("a student's home doesn't", !(await studentc(`${O}/home`)).json?.views?.includes("alumni"))

  // ---------- the page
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
    const p = await open("alu-off@example.com", 1440)
    await p.goto(`${BASE}${O}/manage/alumni`)
    await p.getByTestId("alumni-row").first().waitFor({ timeout: 30000 })
    check("Alumni is in the desk's sidebar", await p.getByRole("link", { name: "Alumni", exact: true }).first().isVisible())
    await p.getByRole("button", { name: "Add an alumnus" }).click()
    const dlg = p.getByRole("dialog")
    await dlg.getByLabel("Email").fill("alu-n3@example.com")
    await dlg.getByLabel("Name").fill("Alu N3")
    await dlg.getByLabel("Passing year").fill("2011")
    await dlg.getByRole("button", { name: "Add" }).click()
    await dlg.waitFor({ state: "hidden", timeout: 15000 })
    check("an alumnus is added from the page", psql(`select passing_year from alumni where user_id='${uid("alu-n3")}'`) === "2011")
    await p.getByLabel("Batch").selectOption("2026")
    await p.waitForFunction(() => document.querySelectorAll('[data-testid="alumni-row"]').length === 2, null, { timeout: 15000 })
    check("the batch filter narrows the list", (await p.getByTestId("alumni-row").count()) === 2)
    await p.screenshot({ path: SHOTS + "alumni-register.png", fullPage: true })
    const gp = await open("alu-g2@example.com", 1440)
    await gp.goto(`${BASE}${O}`)
    await gp.getByTestId("alumni-home").waitFor({ timeout: 30000 })
    check("an alumnus's home shows their profile and the network", (await gp.getByTestId("alumni-home").innerText()).includes("Not in the directory"))
    check("…with Alumni network in the sidebar", await gp.getByRole("link", { name: "Alumni network" }).first().isVisible())
    await gp.screenshot({ path: SHOTS + "alumni-home.png", fullPage: true })
    await gp.getByRole("link", { name: "Fill in your profile" }).click()
    await gp.getByTestId("alumni-profile").waitFor({ timeout: 30000 })
    await gp.getByLabel("Company").fill("TCS")
    await gp.getByLabel("City").fill("Pune")
    await gp.getByRole("checkbox", { name: "List me in the alumni directory" }).click()
    await gp.getByRole("button", { name: "Save profile" }).click()
    await gp.getByText("Profile saved.").first().waitFor({ timeout: 15000 })
    check("an alumnus fills in and lists their profile from the page", psql(`select company||'|'||listed from alumni where user_id='${uid("alu-g2")}'`) === "TCS|true")
    await gp.screenshot({ path: SHOTS + "alumni-profile.png", fullPage: true })
    const sp = await open("alu-s@example.com", 390)
    await sp.goto(`${BASE}${O}/alumni`)
    await sp.getByTestId("alumni-card").first().waitFor({ timeout: 30000 })
    check("a student browses the directory on a phone", (await sp.getByTestId("alumni-card").count()) === 2)
    check("…without sideways scrolling", await sp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    await sp.screenshot({ path: SHOTS + "alumni-directory-phone.png", fullPage: true })
    const phone = await open("alu-off@example.com", 390)
    await phone.goto(`${BASE}${O}/manage/alumni`)
    await phone.getByTestId("alumni-row").first().waitFor({ timeout: 30000 })
    check("the register on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    await phone.screenshot({ path: SHOTS + "alumni-register-phone.png", fullPage: true })
    check("no page errors", errors.length === 0, errors.join(" | "))
  } finally {
    await browser.close()
  }
} finally {
  cleanup()
}

console.log(failures ? `\n${failures} alumni check(s) failed` : "\nAll alumni checks passed")
process.exit(failures ? 1 : 0)
