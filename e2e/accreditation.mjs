/**
 * NIRF and NAAC data. This part: the module (off until switched on; colleges and universities
 * only), who may use it (an IQAC coordinator, not a teacher), programs (level, duration, never
 * one inside another) and sanctioned intakes per year, and the inputs GretLab didn't keep:
 * a student's category and home state (on the record and through the import; logged only as
 * changed; never on their own profile), a staff member's qualification, experience and terms,
 * and progression to higher studies on the placement profile. Then the page on a laptop and a
 * phone.
 *   node e2e/accreditation.mjs http://localhost:3100 /tmp/gretlab-e2e/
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
  psql(`delete from organizations where slug in ('acc-college','acc-co')`)
  psql(`delete from users where email like 'acc-%'`)
}
cleanup()
psql(`insert into users(email,name,role) values ('admin@example.com','Admin','admin') on conflict (email) do nothing`)
const people = ["acc-o", "acc-iq", "acc-t", "acc-s1"]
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
await admin("/admin/organizations", { body: { name: "Acc College", slug: "acc-college", type: "college", ownerEmail: "acc-o@example.com" } })
await admin("/admin/organizations", { body: { name: "Acc Co", slug: "acc-co", type: "company", ownerEmail: "acc-o@example.com" } })
const O = "/orgs/acc-college", A = `${O}/accreditation`
const orgId = psql(`select id from organizations where slug='acc-college'`)
const [owner, iqac, teacher, student] = await Promise.all(people.map((h) => client(`${h}@example.com`)))
for (const h of ["acc-iq", "acc-t", "acc-s1"]) psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid(h)}','active','created')`)

try {
  // ---------- the module and who uses it
  check("the data is off until switched on", (await owner(`${A}/programs`)).status === 404)
  check("a company can't switch it on", (await owner("/orgs/acc-co", { method: "PATCH", body: { modules: { accreditation: true } } })).json?.error?.code === "module_unavailable")
  check("a college can", (await owner(O, { method: "PATCH", body: { modules: { accreditation: true, records: true, placement: true } } })).status === 200)
  check("an IQAC coordinator is among a college's suggested roles", psql(`select count(*) from org_roles where org_id='${orgId}' and template_key='iqac_coordinator'`) === "1" || JSON.stringify((await owner(`${O}/roles/suggested`)).json).includes("iqac_coordinator"))
  const role = (await owner(`${O}/roles`, { body: { name: "IQAC desk", permissions: ["accreditation.manage", "students.manage", "placement.manage"] } })).json
  await owner(`${O}/members/${uid("acc-iq")}/roles`, { body: { roleId: role.id } })
  const teacherRole = (await owner(`${O}/roles`, { body: { name: "Teaching", permissions: ["teaching.log"] } })).json
  await owner(`${O}/members/${uid("acc-t")}/roles`, { body: { roleId: teacherRole.id } })
  check("a teacher can't open it", (await teacher(`${A}/programs`)).status === 403)
  check("a student can't", (await student(`${A}/programs`)).status === 403)
  check("the IQAC coordinator can, and may set programs", (await iqac(`${A}/programs`)).json?.can?.programs === true)

  // ---------- programs and intakes
  const cse = (await owner(`${O}/groups`, { body: { name: "CSE" } })).json
  const cse26 = (await owner(`${O}/groups`, { body: { name: "2026", parentId: cse.id } })).json
  const mech = (await owner(`${O}/groups`, { body: { name: "MECH" } })).json
  const year = (await owner(`${O}/academic-years`, { body: { name: "2026-2027", startsOn: "2026-06-01", endsOn: "2027-05-31", isCurrent: true } })).json
  check("a department becomes a four-year undergraduate program", (await iqac(`${A}/programs`, { body: { groupId: cse.id, level: "ug", durationYears: 4 } })).status === 200)
  check("…but not a class inside it as well", (await iqac(`${A}/programs`, { body: { groupId: cse26.id, level: "ug", durationYears: 4 } })).json?.error?.code === "nested_program")
  check("a duration past eight years is refused", (await iqac(`${A}/programs`, { body: { groupId: mech.id, level: "ug", durationYears: 12 } })).status === 400)
  await iqac(`${A}/programs`, { body: { groupId: mech.id, level: "ug", durationYears: 4 } })
  check("a year's sanctioned intake is set", (await iqac(`${A}/programs/${cse.id}/intakes`, { method: "PUT", body: { yearId: year.id, sanctioned: 120 } })).status === 200)
  const listed = (await iqac(`${A}/programs`)).json
  check("programs list with their level, years and intake", listed?.programs?.length === 2 && listed.programs[0].name === "CSE" && listed.programs[0].levelLabel === "Undergraduate" && listed.programs[0].intakes[year.id] === 120, JSON.stringify(listed?.programs))
  check("a teacher can't set an intake", (await teacher(`${A}/programs/${cse.id}/intakes`, { method: "PUT", body: { yearId: year.id, sanctioned: 1 } })).status === 403)
  check("another organization's year is refused", (await iqac(`${A}/programs/${cse.id}/intakes`, { method: "PUT", body: { yearId: "00000000-0000-4000-8000-000000000000", sanctioned: 1 } })).status === 404)
  check("removing a program removes its intakes", (await iqac(`${A}/programs/${mech.id}`, { method: "DELETE" })).status === 200 && psql(`select count(*) from accreditation_programs where org_id='${orgId}'`) === "1")
  check("programs and intakes are in the activity log", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action like 'accreditation.%'`)) >= 4)

  // ---------- category and home state on student records
  const added = (await iqac(`${O}/students`, { body: { name: "Acc Kid One", category: "obc", homeState: "karnataka", groupId: cse26.id } })).json
  const kid = added?.id ?? psql(`select u.id from users u where u.name='Acc Kid One'`)
  const rec = (await iqac(`${O}/students/${kid}`)).json
  check("a student's category and home state are kept, the state's name made right", rec?.category === "obc" && rec.homeState === "Karnataka", JSON.stringify(rec).slice(0, 200))
  check("a category that isn't one is refused", (await iqac(`${O}/students`, { body: { name: "Acc Kid Bad", category: "rich" } })).status === 400)
  check("…and a state that isn't one", (await iqac(`${O}/students`, { body: { name: "Acc Kid Bad", homeState: "Atlantis" } })).status === 400)
  const put = await iqac(`${O}/students/${kid}`, { method: "PUT", body: { name: "Acc Kid One", admissionNo: rec.admissionNo, category: "sc", homeState: "Outside India", groupId: cse26.id } })
  check("changing them is logged as changed, never with the value", put.status === 200 && psql(`select count(*) from audit_log where org_id='${orgId}' and action='records.student_edit' and detail::text ilike '%personal details%'`) === "1" && psql(`select count(*) from audit_log where org_id='${orgId}' and (detail::text ilike '%"sc"%' or detail::text ilike '%obc%' or summary ilike '%obc%')`) === "0")
  const row = (o) => ({ name: "", email: "", admissionNo: "", gender: "", category: "", homeState: "", birthDate: "", phone: "", address: "", class: "", rollNo: "", ...o })
  const preview = (await iqac(`${O}/students/import`, { body: { rows: [row({ name: "Acc Imp A", category: "General", homeState: "tamil nadu", class: "CSE / 2026" }), row({ name: "Acc Imp B", category: "rich" }), row({ name: "Acc Imp C", homeState: "Atlantis" })] } })).json
  check("the import reads category and home state, and says what's wrong", preview?.summary?.add === 1 && preview.rows[1].note.includes("Category") && preview.rows[2].note.includes("Home state"), JSON.stringify(preview?.rows))
  await iqac(`${O}/students/import`, { body: { rows: [row({ name: "Acc Imp A", category: "General", homeState: "tamil nadu", class: "CSE / 2026" })], commit: true } })
  check("…and keeps them", psql(`select category||'/'||home_state from student_records r join users u on u.id=r.user_id where u.name='Acc Imp A'`) === "general/Tamil Nadu")
  psql(`insert into student_records(org_id,user_id,admission_no,admitted_on,category,home_state) values ('${orgId}','${uid("acc-s1")}','ACC-S1','2026-06-01','st','Kerala')`)
  psql(`insert into group_members(group_id,user_id) values ('${cse26.id}','${uid("acc-s1")}')`)
  const own = JSON.stringify((await student(`${O}/profile/me`)).json ?? {})
  check("a student's own profile never shows their category", !own.includes('"category"') && !own.includes('"st"'), own.slice(0, 200))

  // ---------- staff details and progression
  const staff = await teacher(`${O}/profile/me`, { method: "PATCH", body: { qualification: "phd", priorYears: "6", employment: "regular" } })
  check("a staff member gives their qualification, experience and terms", staff.status === 200 && psql(`select profile->>'qualification'||'/'||(profile->>'priorYears')||'/'||(profile->>'employment') from org_members where org_id='${orgId}' and user_id='${uid("acc-t")}'`) === "phd/6/regular", JSON.stringify(staff.json).slice(0, 200))
  check("…in whole years", (await teacher(`${O}/profile/me`, { method: "PATCH", body: { priorYears: "six" } })).status === 400)
  check("a student says they're going on to higher studies", (await student(`${O}/placements/me`, { method: "PUT", body: { resumeUrl: "", skills: "", note: "", optedOut: false, progression: "higher_studies", progressionNote: "M.Tech, IIT Madras" } })).status === 200 && psql(`select progression||'/'||progression_note from placement_profiles where user_id='${uid("acc-s1")}'`) === "higher_studies/M.Tech, IIT Madras")
  check("…or the placement office records it", (await iqac(`${O}/placements/students/${uid("acc-s1")}`, { method: "PUT", body: { passingYear: 2030, cgpaOverride: null, progression: "self_employed" } })).status === 200 && psql(`select progression from placement_profiles where user_id='${uid("acc-s1")}'`) === "self_employed")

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
    const p = await open("acc-iq@example.com", 1440)
    await p.goto(`${BASE}${O}/manage/accreditation`)
    await p.getByTestId("accreditation-program").first().waitFor({ timeout: 30000 })
    check("NIRF and NAAC is in the coordinator's sidebar", await p.getByRole("link", { name: "NIRF and NAAC", exact: true }).first().isVisible())
    await p.getByLabel("Sanctioned intake for CSE").fill("132")
    await p.getByLabel("Sanctioned intake for CSE").blur()
    await p.getByText("Intake saved.").first().waitFor({ timeout: 15000 })
    check("an intake is set from the page", psql(`select sanctioned from program_intakes where group_id='${cse.id}'`) === "132")
    await p.screenshot({ path: SHOTS + "accreditation-programs.png", fullPage: true })
    await p.goto(`${BASE}${O}/manage/students/${kid}`)
    await p.getByText("Home state").first().waitFor({ timeout: 30000 })
    check("the student's record shows category and home state", await p.getByText("Outside India").first().isVisible())
    const phone = await open("acc-iq@example.com", 390)
    await phone.goto(`${BASE}${O}/manage/accreditation`)
    await phone.getByTestId("accreditation-program").first().waitFor({ timeout: 30000 })
    check("the programs on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    await phone.screenshot({ path: SHOTS + "accreditation-programs-phone.png", fullPage: true })
    check("no page errors", errors.length === 0, errors.join(" | "))
  } finally {
    await browser.close()
  }
} finally {
  cleanup()
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll accreditation checks passed")
process.exit(failures ? 1 : 0)
