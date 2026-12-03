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
import { mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"

const ROOT = new URL("../", import.meta.url).pathname
const { chromium } = createRequire(ROOT + "package.json")("playwright")
const { encode } = createRequire(ROOT + "apps/web/")("next-auth/jwt")
const { PDFDocument } = createRequire(ROOT + "apps/web/")("pdf-lib")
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
const graduates = ["acc-g1", "acc-g2", "acc-g3"]
for (const h of [...people, ...graduates]) psql(`insert into users(email,name,role,handle) values ('${h}@example.com','${h} Name','student','${h}')`)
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

  // ---------- the NIRF tables
  check("the institution's state must be one of India's", (await iqac(`${A}/settings`, { method: "PUT", body: { state: "Atlantis" } })).json?.error?.code === "bad_state")
  check("…and is set", (await iqac(`${A}/settings`, { method: "PUT", body: { state: "Tamil Nadu" } })).json?.settings?.state === "Tamil Nadu")
  // A batch admitted in July 2023 to the four-year program, due to graduate at the end of 2026-2027.
  for (const [i, h] of graduates.entries()) {
    psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid(h)}','active','created')`)
    psql(`insert into student_records(org_id,user_id,admission_no,admitted_on,gender) values ('${orgId}','${uid(h)}','ACC-G${i}','2023-07-15','${i === 0 ? "female" : "male"}')`)
    psql(`insert into enrolments(org_id,year_id,user_id,group_id,status) values ('${orgId}','${year.id}','${uid(h)}','${cse26.id}','${i < 2 ? "graduated" : "active"}')`)
  }
  const company = (await iqac(`${O}/placements/companies`, { body: { name: "Acc Corp" } })).json
  const drive = (await iqac(`${O}/placements/drives`, { body: { companyId: company.id, title: "Hiring", kind: "full_time", ctc: 10, opensAt: new Date(Date.now() - 86_400_000).toISOString(), closesAt: new Date(Date.now() + 86_400_000).toISOString(), audience: [], rounds: [] } })).json
  for (const [h, ctc] of [["acc-g1", 10], ["acc-g2", 7]]) psql(`insert into placement_applications(org_id,drive_id,student_id,status,offer_ctc,offered_on) values ('${orgId}','${drive.id}','${uid(h)}','accepted',${ctc},'2026-12-01')`)
  psql(`insert into placement_profiles(org_id,user_id,progression) values ('${orgId}','${uid("acc-g3")}','higher_studies')`)
  // A published exam: one paper, Acc Kid One passes it, Acc Imp A doesn't.
  const subject = psql(`insert into subjects(org_id,name) values ('${orgId}','Maths') returning id`)
  const exam = psql(`insert into term_exams(org_id,year_id,name,published_at) values ('${orgId}','${year.id}','Mid-semester',now()) returning id`)
  const paper = psql(`insert into exam_papers(org_id,exam_id,group_id,subject_id,max_marks,pass_marks) values ('${orgId}','${exam}','${cse26.id}','${subject}',100,40) returning id`)
  psql(`insert into exam_marks(paper_id,user_id,marks) values ('${paper}','${kid}',55), ('${paper}','${psql(`select u.id from users u where u.name='Acc Imp A'`)}',30)`)
  const nirf = (await iqac(`${A}/nirf`)).json
  const all = (rows) => rows?.find((r) => r.total)
  const cseRow = nirf?.strength?.find((r) => r.program === "CSE")
  check("student strength by program: the year's enrolled students and the sanctioned intake", cseRow?.students === 5 && cseRow.sanctioned === 120 && all(nirf.strength)?.students === 5, JSON.stringify(nirf?.strength).slice(0, 300))
  check("…by gender, state and category", cseRow?.male === 2 && cseRow.female === 1 && cseRow.withinState === 1 && cseRow.outsideIndia === 1 && cseRow.stateNotGiven === 3 && cseRow.sc === 1 && cseRow.sociallyChallenged === 1 && cseRow.general === 1 && cseRow.categoryNotGiven === 3, JSON.stringify(cseRow))
  const out = nirf?.outcomes?.find((r) => r.program === "CSE")
  check("graduation outcomes: the batch due this year, in time, placed, median package, higher studies", out?.admitted === 3 && out.inTime === 2 && out.inTimePercent === 66.7 && out.placed === 2 && out.medianCtc === 8.5 && out.higherStudies === 1, JSON.stringify(nirf?.outcomes))
  check("faculty: teaching staff with PhD, experience, and students per faculty", nirf?.faculty?.faculty === 1 && nirf.faculty.phd === 1 && nirf.faculty.phdPercent === 100 && nirf.faculty.averageExperience === 6 && nirf.faculty.studentsPerFaculty === 5, JSON.stringify(nirf?.faculty))
  const res = nirf?.results?.find((r) => r.program === "CSE")
  check("results: of those who sat published exams, who passed everything", res?.appeared === 2 && res.passed === 1 && res.passPercent === 50, JSON.stringify(nirf?.results))
  check("what's missing: categories and home states not given", nirf?.missing?.noCategory === 3 && nirf.missing.noHomeState === 3 && nirf.missing.noState === false, JSON.stringify(nirf?.missing))
  const csvRes = await fetch(`${BASE}/api/v1${A}/nirf?format=csv&table=strength`, { headers: { cookie: `next-auth.session-token=${await session("acc-iq@example.com")}` } })
  const csvText = await csvRes.text()
  check("each table downloads as CSV", csvRes.status === 200 && csvText.startsWith('"Program","Level","Sanctioned intake"') && csvText.includes('"CSE","Undergraduate","120","5"'), csvText.slice(0, 200))
  check("a teacher can't read the tables", (await teacher(`${A}/nirf`)).status === 403)
  check("a year from another organization is refused", (await iqac(`${A}/nirf?year=00000000-0000-4000-8000-000000000000`)).status === 404)

  // ---------- the NAAC metrics
  // Six applications for this year, a register with one present, one absent and one excused,
  // feedback in two rounds (one with too few answers to count), and a class with a course outcome.
  for (let i = 0; i < 6; i++) psql(`insert into admission_applications(org_id,year_id,number,applicant_id,student_name,birth_date,parent_name,phone) values ('${orgId}','${year.id}','APP-${i}','${uid("acc-o")}','Child ${i}','2008-01-01','Parent','sealed')`)
  const imp = psql(`select u.id from users u where u.name='Acc Imp A'`)
  const register = psql(`insert into teaching_sessions(org_id,group_id,teacher_id,day,minutes,kind) values ('${orgId}','${cse26.id}','${uid("acc-t")}','2026-09-01',0,'register') returning id`)
  psql(`insert into attendance(session_id,user_id,present,status) values ('${register}','${kid}',true,'present'), ('${register}','${imp}',false,'absent'), ('${register}','${uid("acc-s1")}',false,'excused')`)
  const cs = psql(`insert into class_subjects(org_id,group_id,subject_id) values ('${orgId}','${cse26.id}','${subject}') returning id`)
  const q = `[{"id":"clear","kind":"rating","text":"Explains clearly"}]`
  const counted = psql(`insert into feedback_rounds(org_id,title,questions,opens_at,closes_at) values ('${orgId}','Mid-term','${q}','2026-10-01','2026-10-10') returning id`)
  const thin = psql(`insert into feedback_rounds(org_id,title,questions,opens_at,closes_at) values ('${orgId}','Thin','${q}','2026-11-01','2026-11-10') returning id`)
  for (const [who, r] of [[kid, 4], [imp, 5], [uid("acc-s1"), 3]]) psql(`insert into feedback_responses(round_id,student_id,class_subject_id,teacher_id,answers) values ('${counted}','${who}','${cs}','${uid("acc-t")}','{"clear":${r}}')`)
  for (const who of [kid, imp]) psql(`insert into feedback_responses(round_id,student_id,class_subject_id,teacher_id,answers) values ('${thin}','${who}','${cs}','${uid("acc-t")}','{"clear":1}')`)
  psql(`insert into course_outcomes(org_id,group_id,code,title) values ('${orgId}','${cse26.id}','CO1','Writes programs')`)
  const naac = (await iqac(`${A}/naac`)).json
  const metric = (key) => naac?.metrics?.find((m) => m.key === key)
  check("enrolment against sanctioned seats: this year's admissions", metric("enrolment")?.value === "2.5%" && metric("enrolment").detail === "3 admitted, 120 sanctioned", JSON.stringify(metric("enrolment")))
  check("applications per seat, from Admissions", metric("demand")?.value === "0.1" && metric("demand").detail === "6 applications", JSON.stringify(metric("demand")))
  check("admitted to reserved categories", metric("reserved")?.value === "66.7%", JSON.stringify(metric("reserved")))
  check("students per full-time teacher, PhD share and experience, as in NIRF", metric("ratio")?.value === "5" && metric("phd")?.value === "100%" && metric("experience")?.value === "6 years")
  check("pass percentage", metric("pass")?.value === "50%")
  check("average attendance, excused not counted", metric("attendance")?.value === "50%" && metric("attendance").detail === "2 marks", JSON.stringify(metric("attendance")))
  check("placement and progression of the outgoing batch", metric("placement")?.value === "66.7%" && metric("progression")?.value === "33.3%", JSON.stringify([metric("placement"), metric("progression")]))
  check("student satisfaction: rounds with too few answers left out", metric("satisfaction")?.value === "4 / 5" && metric("satisfaction").detail === "3 answers in 1 feedback round", JSON.stringify(metric("satisfaction")))
  check("a class whose grades the reader may not see is left out of outcomes, and said so", metric("outcomes")?.detail === "1 class whose grades you may not see left out", JSON.stringify(metric("outcomes")))
  const naacCsv = await fetch(`${BASE}/api/v1${A}/naac?format=csv`, { headers: { cookie: `next-auth.session-token=${await session("acc-iq@example.com")}` } })
  check("the metrics download as CSV", naacCsv.status === 200 && (await naacCsv.text()).includes('"2.6.3","Pass percentage","50%"'))
  check("a teacher can't read them", (await teacher(`${A}/naac`)).status === 403)

  // ---------- research in the figures (verified records only, within their windows)
  check("no research section while research records are off", (await iqac(`${A}/nirf`)).json?.research === null)
  await owner(O, { method: "PATCH", body: { modules: { research: true } } })
  const research = (kind, title, year, extra = "", status = "verified") =>
    psql(`insert into research_outputs(org_id,kind,title,year,status${extra ? "," + extra.split("|")[0] : ""}) values ('${orgId}','${kind}','${title}',${year},'${status}'${extra ? "," + extra.split("|")[1] : ""}) returning id`)
  research("journal", "In UGC CARE", 2024, `indexed,citations|'["ugc_care"]',10`)
  research("conference", "A conference paper", 2025, "citations|4")
  research("journal", "Too old", 2019, "citations|99")
  research("journal", "Not verified yet", 2024, "citations|50", "submitted")
  research("patent", "A patent", 2024, `details|'{"status":"granted","publishedOn":"2024-03-01","grantedOn":"2025-02-01"}'`)
  research("project", "A funded project", 2023, `details|'{"agency":"DST","agencyType":"government","role":"pi","startsOn":"2023-07-01","received":{"2023-24":600000,"2024-25":300000,"2020-21":100000}}'`)
  research("consultancy", "Consultancy", 2025, `details|'{"client":"Acme","received":{"2025-26":150000}}'`)
  const phd = research("phd", "A scholar thesis", 2024, `details|'{"scholar":"R. Kumar","status":"registered","registeredOn":"2024-08-01"}'`)
  psql(`insert into research_authors(output_id,user_id) values ('${phd}','${uid("acc-t")}')`)
  const rr = (await iqac(`${A}/nirf`)).json?.research
  const rrow = (key) => rr?.rows?.find((r) => r.key === key)
  check("NIRF's research: verified publications of the last three years, per faculty member", rrow("publications")?.value === "2" && rrow("publications").detail.startsWith("2 per faculty member, 2023 to 2025"), JSON.stringify(rr).slice(0, 400))
  check("…their citations", rrow("citations")?.value === "14" && rrow("citations").detail === "7 per publication")
  check("…patents published and granted", rrow("patents")?.value === "1 published, 1 granted")
  check("…research funding received in the three financial years, a year per faculty member", rrow("funding")?.value === "₹9,00,000" && rrow("funding").detail.startsWith("₹3,00,000 a year per faculty member, 2023-24 to 2025-26"), JSON.stringify(rrow("funding")))
  check("…and consultancy", rrow("consultancy")?.value === "₹1,50,000" && rrow("consultancy").detail.startsWith("₹50,000 a year"))
  const naacR = (await iqac(`${A}/naac`)).json
  const m = (key) => naacR?.metrics?.find((x) => x.key === key)
  check("NAAC's criterion 3: papers in UGC CARE per teacher over five years", m("research_papers")?.value === "1" && m("research_papers").detail === "1 paper, 2021 to 2025", JSON.stringify(m("research_papers")))
  check("…books, chapters and proceedings, projects and grants, PhD scholars per guide, consultancy", m("research_books")?.value === "1" && m("research_projects")?.value === "1" && m("research_projects").detail.includes("₹9,00,000") && m("research_phd")?.value === "1" && m("research_consultancy")?.value === "₹1,50,000", JSON.stringify([m("research_books"), m("research_projects"), m("research_phd"), m("research_consultancy")]))
  const rcsv = await fetch(`${BASE}/api/v1${A}/nirf?format=csv&table=research`, { headers: { cookie: `next-auth.session-token=${await session("acc-iq@example.com")}` } })
  check("the research table downloads as CSV", rcsv.status === 200 && (await rcsv.text()).includes('"Patents published and granted","1 published, 1 granted"'))

  // ---------- the year's pack as a PDF
  check("a teacher can't make the pack", (await teacher(`${A}/pack`, { body: { yearId: year.id } })).status === 403)
  const packJob = (await iqac(`${A}/pack`, { body: { yearId: year.id } })).json?.job
  let packed = null
  for (let i = 0; i < 120 && !packed; i++) {
    await new Promise((r) => setTimeout(r, 250))
    const j = (await iqac(`/jobs/${packJob}`)).json
    if (j?.status === "done" || j?.status === "failed") packed = j
  }
  check("the pack is made in the background", packed?.status === "done" && packed.file?.name === "nirf-naac-2026-2027.pdf", JSON.stringify(packed).slice(0, 300))
  const pdfRes = await fetch(`${BASE}/api/v1/jobs/${packJob}/file`, { headers: { cookie: `next-auth.session-token=${await session("acc-iq@example.com")}` } })
  const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer())
  writeFileSync(SHOTS + "accreditation-pack.pdf", pdfBytes)
  const pdf = await PDFDocument.load(pdfBytes).catch(() => null)
  check("…a PDF with the year's tables and metrics", pdfRes.status === 200 && pdf?.getPageCount() >= 2 && pdf.getTitle() === "NIRF and NAAC data, 2026-2027: Acc College", `${pdfRes.status} ${pdf?.getPageCount()} ${pdf?.getTitle()}`)
  check("…and the download is logged", psql(`select count(*) from audit_log where org_id='${orgId}' and action='accreditation.download'`) === "1")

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
    await p.getByTestId("nirf-strength").first().waitFor({ timeout: 30000 })
    check("the NIRF tables open first, with what's missing", await p.getByTestId("nirf-missing").isVisible())
    await p.screenshot({ path: SHOTS + "accreditation-nirf.png", fullPage: true })
    await p.getByRole("tab", { name: "NAAC" }).click()
    await p.getByTestId("naac-metric").first().waitFor({ timeout: 30000 })
    check("the NAAC metrics show on their tab, criterion 3 included", (await p.getByTestId("naac-metric").count()) === 17)
    await p.screenshot({ path: SHOTS + "accreditation-naac.png", fullPage: true })
    await p.getByRole("tab", { name: "Programs" }).click()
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
    await phone.getByTestId("nirf-strength").first().waitFor({ timeout: 30000 })
    check("the NIRF tables on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    await phone.screenshot({ path: SHOTS + "accreditation-nirf-phone.png", fullPage: true })
    await phone.getByRole("tab", { name: "Programs" }).click()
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
