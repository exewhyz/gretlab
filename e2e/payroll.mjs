/**
 * Staff payroll. This part: the platform's payroll rules by financial year (only platform staff
 * with "Manage payroll rules"; checked before anyone runs on them; refused when malformed; a year
 * added as an unchecked copy; logged), the module (for kinds with staff, not communities), and
 * the rules page on a laptop and a phone.
 *   node e2e/payroll.mjs http://localhost:3100 /tmp/gretlab-e2e/
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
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

const savedRules = psql(`select value::text from settings where key='payroll.rules'`)
const cleanup = () => {
  psql(`delete from organizations where slug in ('pay-college','pay-club')`)
  psql(`delete from users where email like 'pay-%'`)
  if (savedRules) psql(`update settings set value='${savedRules.replaceAll("'", "''")}'::jsonb where key='payroll.rules'`)
  else psql(`delete from settings where key='payroll.rules'`)
}
cleanup()
psql(`insert into users(email,name,role) values ('admin@example.com','Admin','admin') on conflict (email) do nothing`)
for (const h of ["pay-o", "pay-x", "pay-acc", "pay-ap", "pay-t", "pay-s"]) psql(`insert into users(email,name,role,handle) values ('${h}@example.com','${h} Name','student','${h}')`)
const session = (email) => encode({ token: { email }, secret: SECRET })
const client = async (email) => {
  const cookie = `next-auth.session-token=${await session(email)}`
  return async (path, { method, body } = {}) => {
    const res = await fetch(BASE + "/api/v1" + path, { method: method ?? (body === undefined ? "GET" : "POST"), headers: { cookie, origin: BASE, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
}
const [admin, owner, someone, acc, approver, teacher, student] = await Promise.all(["admin@example.com", "pay-o@example.com", "pay-x@example.com", "pay-acc@example.com", "pay-ap@example.com", "pay-t@example.com", "pay-s@example.com"].map(client))
const uid = (h) => psql(`select id from users where email='${h}@example.com'`)
await admin("/admin/organizations", { body: { name: "Pay College", slug: "pay-college", type: "college", ownerEmail: "pay-o@example.com" } })
await admin("/admin/organizations", { body: { name: "Pay Club", slug: "pay-club", type: "community", ownerEmail: "pay-o@example.com" } })

try {
  // ---------- the platform's rules
  check("someone without the permission can't read the payroll rules", (await someone("/admin/payroll-rules")).status === 403)
  const rules = (await admin("/admin/payroll-rules")).json
  check("the rules start with this year and next, unchecked", rules?.years?.join(",") === "2026-27,2025-26" && rules.rules["2026-27"].checked === false && rules.rules["2026-27"].pf.wageCeiling === 15000, JSON.stringify(rules?.years))
  const year = rules.rules["2026-27"]
  const bad = structuredClone(year)
  bad.tax.new.slabs.at(-1).upTo = 9999999
  check("a regime whose last slab has an upper end is refused", (await admin("/admin/payroll-rules/2026-27", { method: "PUT", body: bad })).status === 400)
  const good = { ...structuredClone(year), checked: true, note: "Checked against the EPFO and ESIC notifications." }
  good.pf.wageCeiling = 25000
  check("platform staff change and check a year", (await admin("/admin/payroll-rules/2026-27", { method: "PUT", body: good })).status === 200)
  const after = (await admin("/admin/payroll-rules")).json?.rules?.["2026-27"]
  check("…kept as a setting", after?.checked === true && after.pf.wageCeiling === 25000)
  check("checking a year is logged by name", psql(`select count(*) from audit_log where org_id is null and action='payroll.rules' and summary='Checked the payroll rules for 2026-27'`) === "1")
  check("a year is added as an unchecked copy", (await admin("/admin/payroll-rules", { body: { fy: "2027-28", from: "2026-27" } })).status === 200 && (await admin("/admin/payroll-rules")).json?.rules?.["2027-28"]?.checked === false)
  check("…once", (await admin("/admin/payroll-rules", { body: { fy: "2027-28", from: "2026-27" } })).json?.error?.code === "exists")

  // ---------- the module
  check("a community can't switch payroll on", (await owner("/orgs/pay-club", { method: "PATCH", body: { modules: { payroll: true } } })).json?.error?.code === "module_unavailable")
  check("a college can", (await owner("/orgs/pay-college", { method: "PATCH", body: { modules: { payroll: true } } })).status === 200)

  // ---------- pay setup
  const orgId = psql(`select id from organizations where slug='pay-college'`)
  const P = "/orgs/pay-college/payroll"
  for (const h of ["pay-acc", "pay-ap", "pay-t", "pay-s"]) psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid(h)}','active','created')`)
  const role = async (name, permissions, h) => {
    const r = (await owner("/orgs/pay-college/roles", { body: { name, permissions } })).json
    await owner(`/orgs/pay-college/members/${uid(h)}/roles`, { body: { roleId: r.id } })
  }
  await role("Payroll desk", ["payroll.prepare"], "pay-acc")
  await role("Approver", ["payroll.approve"], "pay-ap")
  await role("Lecturer", ["teaching.log"], "pay-t")
  check("a teacher can't open payroll", (await teacher(`${P}/structures`)).status === 403)
  check("a structure needs Basic", (await acc(`${P}/structures`, { body: { name: "Bad", components: [{ key: "hra", name: "HRA", type: "earning", calc: "fixed", pf: false, esi: true, taxable: true, prorated: true }] } })).status === 400)
  const comp = (key, name, o = {}) => ({ key, name, type: "earning", calc: "fixed", pf: false, esi: true, taxable: true, prorated: true, ...o })
  const structure = (await acc(`${P}/structures`, { body: { name: "Teaching staff", components: [comp("basic", "Basic", { pf: true }), comp("da", "DA", { calc: "percent_of_basic", percent: 50, pf: true }), comp("hra", "HRA", { calc: "percent_of_basic", percent: 40 }), comp("special", "Special allowance"), comp("canteen", "Canteen", { type: "deduction", esi: false, taxable: false, prorated: false })] } })).json
  check("the accountant adds a salary structure", Boolean(structure?.id), JSON.stringify(structure).slice(0, 200))
  check("…with each key once", (await acc(`${P}/structures`, { body: { name: "Twice", components: [comp("basic", "Basic"), comp("basic", "Basic again")] } })).status === 400)
  const staff = (await acc(`${P}/staff`)).json
  check("the staff list holds the staff, not students", staff?.total === 4 && !staff.items.some((p) => p.email === "pay-s@example.com"), JSON.stringify(staff?.items?.map((p) => p.email)))
  check("an approver can't set pay", (await approver(`${P}/staff/${uid("pay-t")}`, { method: "PUT", body: { structureId: structure.id, amounts: { basic: 1 }, fromDate: "2026-04-01" } })).status === 403)
  check("a bad PAN is refused", (await acc(`${P}/staff/${uid("pay-t")}`, { method: "PUT", body: { structureId: structure.id, amounts: { basic: 30000 }, pan: "12345", fromDate: "2026-04-01" } })).status === 400)
  check("a student isn't paid", (await acc(`${P}/staff/${uid("pay-s")}`, { method: "PUT", body: { structureId: structure.id, amounts: { basic: 30000 }, fromDate: "2026-04-01" } })).status === 404)
  const set = await acc(`${P}/staff/${uid("pay-t")}`, { method: "PUT", body: { structureId: structure.id, amounts: { basic: 30000, special: 5000, canteen: 500 }, regime: "new", gender: "female", pan: "abcde1234f", account: "123456789012", ifsc: "sbin0001234", uan: "100200300400", fromDate: "2026-04-01" } })
  check("a teacher's pay is set", set.status === 200, JSON.stringify(set.json))
  const row = (await acc(`${P}/staff?q=pay-t`)).json?.items?.[0]
  check("…their monthly gross worked out from Basic", row?.pay?.gross === 62000, JSON.stringify(row?.pay))
  check("…PAN and account shown only as their last four", row?.pay?.pan === "••••234F" && row.pay.account === "••••9012" && row.pay.ifsc === "SBIN0001234")
  check("…and stored sealed", !psql(`select pan||account||uan from staff_pay where user_id='${uid("pay-t")}'`).includes("ABCDE") && !psql(`select account from staff_pay where user_id='${uid("pay-t")}'`).includes("123456789012"))
  await acc(`${P}/staff/${uid("pay-t")}`, { method: "PUT", body: { structureId: structure.id, amounts: { basic: 32000, special: 5000, canteen: 500 }, gender: "female", ifsc: "SBIN0001234", fromDate: "2026-04-01" } })
  check("an empty PAN keeps the one on file", (await acc(`${P}/staff?q=pay-t`)).json?.items?.[0]?.pay?.pan === "••••234F")
  check("pay changes are logged without amounts or numbers", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action='payroll.pay'`)) === 2 && psql(`select count(*) from audit_log where org_id='${orgId}' and (detail::text like '%ABCDE%' or detail::text like '%9012%' or detail::text like '%32000%' or summary like '%32000%')`) === "0")
  check("a structure staff are paid by can't be deleted", (await acc(`${P}/structures/${structure.id}`, { method: "DELETE" })).json?.error?.code === "in_use")
  const saved = (await acc(`${P}/settings`, { method: "PUT", body: { state: "Karnataka", pfBasis: "ceiling", payDay: 1, debitAccount: "998877665544" } })).json
  check("the payroll settings are kept, the account paid from sealed", saved?.settings?.state === "Karnataka" && saved.settings.debitAccount === "••••5544" && !psql(`select module_settings::text from organizations where id='${orgId}'`).includes("998877665544"))

  // ---------- a month's run
  const waitJob = async (who, id) => {
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 250))
      const j = (await who(`/jobs/${id}`)).json
      if (j?.status === "done" || j?.status === "failed") return j
    }
    return null
  }
  check("a month whose year has no rules is refused", (await acc(`${P}/runs`, { body: { month: "2029-04" } })).json?.error?.code === "no_rules")
  check("…and one whose rules aren't checked yet", (await acc(`${P}/runs`, { body: { month: "2027-05" } })).json?.error?.code === "rules_unchecked")
  check("a teacher can't prepare payroll", (await teacher(`${P}/runs`, { body: { month: "2026-04" } })).status === 403)
  // The teacher took two days' unpaid leave and was absent a day in April.
  psql(`insert into leave_requests(org_id,user_id,kind,type,starts_on,ends_on,days,status) values ('${orgId}','${uid("pay-t")}','staff','unpaid','2026-04-06','2026-04-07',2,'approved')`)
  psql(`insert into staff_attendance(org_id,user_id,day,status) values ('${orgId}','${uid("pay-t")}','2026-04-15','absent')`)
  const april = (await acc(`${P}/runs`, { body: { month: "2026-04" } })).json
  const aprilJob = await waitJob(acc, april?.job)
  check("the accountant prepares April in the background", aprilJob?.status === "done" && aprilJob.result?.summary === "1 person prepared.", JSON.stringify(aprilJob).slice(0, 300))
  const run = (await acc(`${P}/runs/${april.run.id}`)).json
  const t = run?.items?.find((l) => l.userId === uid("pay-t"))
  check("…the teacher paid for 27 of 30 days (two days' unpaid leave and an absence)", t?.payableDays === 27 && t.unpaidDays === 3, JSON.stringify(t).slice(0, 200))
  check("…earnings prorated: gross ₹59,220", t?.gross === 59220)
  check("…PF on wages capped at the year's ceiling (₹25,000), the pension share on ₹15,000", t?.detail?.pfEmployee === 3000 && t.detail.employer.pf === 3000 && t.detail.employer.eps === 1250 && t.detail.employer.epf === 1750, JSON.stringify(t?.detail?.employer))
  check("…not covered by ESI over ₹21,000; Karnataka's professional tax; no TDS under ₹12 lakh", t?.detail?.esiCovered === false && t.detail.pt === 200 && t.tds === 0)
  check("…net pay ₹55,520", t?.deductions === 3700 && t.net === 55520)
  check("the month's totals", run?.run?.status === "prepared" && run.run.totals.staff === 1 && run.run.totals.gross === 59220 && run.run.totals.net === 55520, JSON.stringify(run?.run?.totals))
  const adjusted = await acc(`${P}/runs/${april.run.id}/lines/${uid("pay-t")}`, { method: "PUT", body: { adjustments: [{ name: "Bonus", type: "earning", amount: 10000, reason: "Results" }] } })
  check("a line is adjusted with a bonus", adjusted.status === 200 && (await acc(`${P}/runs/${april.run.id}?q=pay-t`)).json?.items?.[0]?.net === 65520)
  check("an adjustment needs a reason", (await acc(`${P}/runs/${april.run.id}/lines/${uid("pay-t")}`, { method: "PUT", body: { adjustments: [{ name: "Bonus", type: "earning", amount: 10, reason: "" }] } })).status === 400)
  check("the accountant can't approve", (await acc(`${P}/runs/${april.run.id}/approve`, { method: "POST" })).status === 403)
  await owner(`${P}/runs/${april.run.id}/lines/${uid("pay-t")}`, { method: "PUT", body: { adjustments: [{ name: "Bonus", type: "earning", amount: 10000, reason: "Results" }] } })
  check("whoever last prepared or adjusted a month can't approve it", (await owner(`${P}/runs/${april.run.id}/approve`, { method: "POST" })).json?.error?.code === "own_run")
  const approved = (await approver(`${P}/runs/${april.run.id}/approve`, { method: "POST" })).json
  check("someone else approves it", approved?.status === "approved")
  check("…and it's locked", (await acc(`${P}/runs/${april.run.id}/lines/${uid("pay-t")}`, { method: "PUT", body: { adjustments: [] } })).json?.error?.code === "approved" && (await acc(`${P}/runs`, { body: { month: "2026-04" } })).json?.error?.code === "approved")
  check("preparing and approving are in the activity log", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action in ('payroll.run','payroll.approve')`)) >= 4)
  const may = (await acc(`${P}/runs`, { body: { month: "2026-05" } })).json
  await waitJob(acc, may?.job)
  const mayLine = (await acc(`${P}/runs/${may.run.id}?q=pay-t`)).json?.items?.[0]
  check("May's tax projection carries April's approved pay, the bonus once", mayLine?.detail?.projected?.annualTaxable === 793020, JSON.stringify(mayLine?.detail?.projected))
  // Pay before payroll here (an earlier employer, or months paid outside GretLab) counts toward the year's tax.
  check("pay earlier in the year needs a financial year", (await acc(`${P}/staff/${uid("pay-t")}`, { method: "PUT", body: { structureId: structure.id, amounts: { basic: 32000, special: 5000, canteen: 500 }, gender: "female", ifsc: "SBIN0001234", fromDate: "2026-04-01", priorFy: "26-27", priorTaxable: 300000, priorTds: 10000 } })).status === 400)
  check("the office records pay from earlier in the year", (await acc(`${P}/staff/${uid("pay-t")}`, { method: "PUT", body: { structureId: structure.id, amounts: { basic: 32000, special: 5000, canteen: 500 }, gender: "female", ifsc: "SBIN0001234", fromDate: "2026-04-01", priorFy: "2026-27", priorTaxable: 300000, priorTds: 10000 } })).status === 200 && (await acc(`${P}/staff?q=pay-t`)).json?.items?.[0]?.pay?.prior?.taxable === 300000)
  check("…logged without the amounts", psql(`select count(*) from audit_log where org_id='${orgId}' and action='payroll.pay' and (summary like '%300000%' or detail::text like '%300000%')`) === "0")
  await waitJob(acc, (await acc(`${P}/runs`, { body: { month: "2026-05" } })).json?.job)
  const withPrior = (await acc(`${P}/runs/${may.run.id}?q=pay-t`)).json?.items?.[0]
  check("May's projection adds the year's earlier pay", withPrior?.detail?.projected?.annualTaxable === 793020 + 300000, JSON.stringify(withPrior?.detail?.projected))
  await acc(`${P}/staff/${uid("pay-t")}`, { method: "PUT", body: { structureId: structure.id, amounts: { basic: 32000, special: 5000, canteen: 500 }, gender: "female", ifsc: "SBIN0001234", fromDate: "2026-04-01", priorFy: "2025-26", priorTaxable: 300000, priorTds: 10000 } })
  await waitJob(acc, (await acc(`${P}/runs`, { body: { month: "2026-05" } })).json?.job)
  check("…only in its own financial year", (await acc(`${P}/runs/${may.run.id}?q=pay-t`)).json?.items?.[0]?.detail?.projected?.annualTaxable === 793020)

  // ---------- outputs: payslips, the bank file, the register and the statutory summaries
  const fetchAs = async (email, path) => {
    const res = await fetch(BASE + "/api/v1" + path, { headers: { cookie: `next-auth.session-token=${await session(email)}` } })
    const bytes = new Uint8Array(await res.arrayBuffer())
    return { status: res.status, type: res.headers.get("content-type") ?? "", text: new TextDecoder().decode(bytes), bytes }
  }
  const { PDFDocument } = createRequire(ROOT + "apps/web/")("pdf-lib")
  check("approving tells the staff paid that their payslip is ready", psql(`select count(*) from notifications where user_id='${uid("pay-t")}' and kind='payslip'`) === "1")
  const mine = (await teacher(`${P}/mine`)).json
  check("staff see their own approved payslips, not drafts", mine?.payslips?.length === 1 && mine.payslips[0].month === "2026-04" && mine.payslips[0].net === 65520, JSON.stringify(mine).slice(0, 200))
  check("a student has no payslips", (await student(`${P}/mine`)).json?.payslips?.length === 0)
  const slip = await fetchAs("pay-t@example.com", `${P}/runs/${april.run.id}/payslips/me`)
  const slipDoc = slip.status === 200 ? await PDFDocument.load(slip.bytes).catch(() => null) : null
  check("a staff member downloads their own payslip as a PDF", slip.type === "application/pdf" && slipDoc?.getPageCount() === 1 && slipDoc.getTitle()?.startsWith("Payslip for April 2026"), `${slip.status} ${slip.type}`)
  check("…not a draft month's", (await fetchAs("pay-t@example.com", `${P}/runs/${may.run.id}/payslips/me`)).status === 404)
  check("…nor a colleague's", (await fetchAs("pay-t@example.com", `${P}/runs/${april.run.id}/payslips/${uid("pay-ap")}`)).status === 404)
  check("the accountant reads anyone's, a draft month's too", (await fetchAs("pay-acc@example.com", `${P}/runs/${may.run.id}/payslips/${uid("pay-t")}`)).type === "application/pdf")
  check("a draft month gives no files", (await acc(`${P}/runs/${may.run.id}/files/bank`)).json?.error?.code === "not_approved")
  check("a teacher can't download the files", (await fetchAs("pay-t@example.com", `${P}/runs/${april.run.id}/files/bank`)).status === 403)
  check("an unknown file is refused", (await fetchAs("pay-acc@example.com", `${P}/runs/${april.run.id}/files/salaries`)).status === 404)
  const bank = await fetchAs("pay-acc@example.com", `${P}/runs/${april.run.id}/files/bank`)
  check("the bank file has the full account, IFSC, net pay and the account paid from", bank.type.startsWith("text/csv") && bank.text.includes("123456789012") && bank.text.includes("SBIN0001234") && bank.text.includes("65520") && bank.text.includes("998877665544"), bank.text.slice(0, 300))
  psql(`update users set name='=HYPERLINK("x") pay-t' where email='pay-t@example.com'`)
  const register = await fetchAs("pay-acc@example.com", `${P}/runs/${april.run.id}/files/register`)
  psql(`update users set name='pay-t Name' where email='pay-t@example.com'`)
  check("the salary register has PAN, UAN, earnings, deductions and net pay", register.text.includes("ABCDE1234F") && register.text.includes("100200300400") && register.text.includes("Basic") && register.text.includes("65520"), register.text.slice(0, 400))
  check("…with names that look like formulas made safe", register.text.includes(`"'=HYPERLINK`) && !register.text.includes(`"=HYPERLINK`), register.text.split("\n")[1]?.slice(0, 80))
  const pf = await fetchAs("pay-acc@example.com", `${P}/runs/${april.run.id}/files/pf`)
  check("the PF summary: UAN, EPF and EPS wages, both shares", pf.text.includes("100200300400") && pf.text.includes("25000") && pf.text.includes("15000") && pf.text.includes("1250"), pf.text)
  const ecr = await fetchAs("pay-acc@example.com", `${P}/runs/${april.run.id}/files/ecr`)
  check("the PF ECR file is EPFO's text: UAN, name in capitals, wages, shares, unpaid days", ecr.type.startsWith("text/plain") && ecr.text.trim() === "100200300400#~#PAY T NAME#~#69220#~#25000#~#15000#~#15000#~#3000#~#1250#~#1750#~#3#~#0", ecr.text)
  check("…and its download is logged", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action='payroll.download' and summary like '%PF ECR file%'`)) === 1)
  // ---------- year end: Form 16 Part B and the 24Q data
  check("a TAN that isn't one is refused", (await acc(`${P}/settings`, { method: "PUT", body: { state: "Karnataka", pfBasis: "ceiling", payDay: 1, tan: "12345", employerPan: "" } })).status === 400)
  check("the employer's TAN and PAN are kept", (await acc(`${P}/settings`, { method: "PUT", body: { state: "Karnataka", pfBasis: "ceiling", payDay: 1, tan: "blra12345b", employerPan: "AAATN1234F" } })).json?.settings?.tan === "BLRA12345B")
  const ye = (await acc(`${P}/year-end`)).json
  const yeT = ye?.items?.find((x) => x.name === "pay-t Name")
  check("year end lists who was paid in the year, with pay and TDS", ye?.fy === "2026-27" && yeT?.months === 1 && yeT.gross === 69220, JSON.stringify(ye).slice(0, 300))
  check("a teacher can't open year end", (await teacher(`${P}/year-end`)).status === 403)
  const f16 = await fetchAs("pay-acc@example.com", `${P}/form16/2026-27/${uid("pay-t")}`)
  const f16Doc = f16.status === 200 ? await PDFDocument.load(f16.bytes).catch(() => null) : null
  if (f16.status === 200) writeFileSync(SHOTS + "form16-part-b.pdf", f16.bytes)
  check("the office downloads a person's Form 16 Part B", f16.type === "application/pdf" && f16Doc?.getTitle()?.startsWith("Form 16 Part B, 2026-27"), `${f16.status} ${f16.type}`)
  check("…logged", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and summary like 'Downloaded Form 16 Part B%'`)) === 1)
  check("staff download their own", (await fetchAs("pay-t@example.com", `${P}/form16/2026-27/me`)).type === "application/pdf")
  check("…not a colleague's", (await fetchAs("pay-t@example.com", `${P}/form16/2026-27/${uid("pay-ap")}`)).status === 404)
  check("…nor a year with no pay", (await fetchAs("pay-t@example.com", `${P}/form16/2024-25/me`)).status === 404)
  check("My payslips offers each year's Form 16", (await teacher(`${P}/mine`)).json?.years?.includes("2026-27"))
  const q1 = await fetchAs("pay-acc@example.com", `${P}/tds-return?fy=2026-27&quarter=1&part=deductees`)
  check("24Q Annexure I: each payment under section 192, paid on the pay day, with the PAN", q1.type.startsWith("text/csv") && q1.text.includes('"ABCDE1234F","pay-t Name","192","01/05/2026","69220","0","01/05/2026"'), q1.text.slice(0, 400))
  check("…a quarter with nothing approved is not found", (await fetchAs("pay-acc@example.com", `${P}/tds-return?fy=2026-27&quarter=3&part=deductees`)).status === 404)
  check("Annexure II goes with the fourth quarter only", (await acc(`${P}/tds-return?fy=2026-27&quarter=1&part=salary`)).json?.error?.code === "fourth_quarter")
  const q4 = await fetchAs("pay-acc@example.com", `${P}/tds-return?fy=2026-27&quarter=4&part=salary`)
  check("24Q Annexure II: each person's year, as Form 16 works it out", q4.text.includes('"ABCDE1234F","pay-t Name","01/04/2026","30/04/2026","New (115BAC)","69220"'), q4.text.slice(0, 500))
  check("…each download logged", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and summary like 'Downloaded the 24Q%'`)) === 2)
  // ---------- gratuity and statutory bonus
  const G = `${P}/staff/${uid("pay-t")}/gratuity`
  const short = (await acc(G, { body: { leftOn: "2026-11-30", reason: "leaving" } })).json
  check("gratuity isn't due on leaving under five years", short?.eligible === false && short.amount === 0 && short.wage === 48000 && short.joinedFrom === "pay start", JSON.stringify(short))
  check("…but is on death: seven months counts as a year", (await acc(G, { body: { leftOn: "2026-11-30", reason: "death" } })).json?.amount === 27692)
  psql(`update org_members set profile = coalesce(profile, '{}'::jsonb) || '{"joinedOn":"2018-06-01"}' where org_id='${orgId}' and user_id='${uid("pay-t")}'`)
  const long = (await acc(G, { body: { leftOn: "2026-11-30", reason: "leaving" } })).json
  check("from the staff details' start date: 15/26 of basic and DA for each of 8 years", long?.joinedFrom === "staff details" && long.years === 8 && long.amount === 221538 && long.taxFree === 221538, JSON.stringify(long))
  check("a teacher can't work it out", (await teacher(G, { body: { leftOn: "2026-11-30", reason: "leaving" } })).status === 403)
  check("leaving before joining is refused", (await acc(G, { body: { leftOn: "2010-01-01", reason: "leaving" } })).json?.error?.code === "bad_date")
  const addG = await acc(G, { body: { leftOn: "2026-11-30", reason: "leaving", runId: may.run.id } })
  const mayG = (await acc(`${P}/runs/${may.run.id}?q=pay-t`)).json?.items?.[0]
  const gAdj = mayG?.adjustments?.find((a) => a.name === "Gratuity")
  check("gratuity is added to a prepared month, tax-free", addG.json?.added === true && gAdj?.amount === 221538 && gAdj.taxable === false && mayG.gross >= 221538 && mayG.detail.taxable < 221538, JSON.stringify(mayG?.adjustments))
  check("…logged", psql(`select count(*) from audit_log where org_id='${orgId}' and action='payroll.gratuity'`) === "1")
  await acc(`${P}/runs/${may.run.id}/lines/${uid("pay-t")}`, { method: "PUT", body: { adjustments: [] } })
  check("an approved month can't take it", (await acc(G, { body: { leftOn: "2026-11-30", reason: "leaving", runId: april.run.id } })).json?.error?.code === "approved")
  const liability = (await acc(`${P}/gratuity`)).json
  const lt = liability?.people?.find((x) => x.name === "pay-t Name")
  check("the gratuity liability: what each has earned so far", liability?.rules === true && lt?.vested === true && lt.years >= 9 && lt.amount === Math.round((48000 * 15 * lt.years) / 26) && liability.total >= lt.amount, JSON.stringify(lt))
  const settingsBody = { state: "Karnataka", pfBasis: "ceiling", payDay: 1, tan: "BLRA12345B", employerPan: "AAATN1234F" }
  check("statutory bonus is off until switched on", (await acc(`${P}/bonus`, { body: { fy: "2026-27" } })).json?.error?.code === "bonus_off")
  await acc(`${P}/settings`, { method: "PUT", body: { ...settingsBody, bonusEnabled: true, bonusPercent: 25 } })
  check("…a percent outside the Act's range is refused", (await acc(`${P}/bonus`, { body: { fy: "2026-27" } })).json?.error?.code === "bad_percent")
  await acc(`${P}/settings`, { method: "PUT", body: { ...settingsBody, bonusEnabled: true, bonusPercent: 8.33 } })
  const bonus = (await acc(`${P}/bonus`, { body: { fy: "2026-27" } })).json
  const bt = bonus?.people?.find((x) => x.name === "pay-t Name")
  check("…pay above the Act's limit earns no bonus", bonus?.percent === 8.33 && bt?.eligibleMonths === 0 && bt.amount === 0, JSON.stringify(bonus))
  check("…so there's nothing to add", (await acc(`${P}/bonus`, { body: { fy: "2026-27", runId: may.run.id } })).json?.error?.code === "not_due")
  const pt = await fetchAs("pay-acc@example.com", `${P}/runs/${april.run.id}/files/pt`)
  check("the professional tax summary names the state", pt.text.includes("Karnataka") && pt.text.includes("200"), pt.text)
  check("the ESI summary has nobody above ESI's ceiling", (await fetchAs("pay-acc@example.com", `${P}/runs/${april.run.id}/files/esi`)).text.trim().split("\n").length === 1)
  check("the TDS summary has the PAN", (await fetchAs("pay-acc@example.com", `${P}/runs/${april.run.id}/files/tds`)).text.includes("ABCDE1234F"))
  check("every download is logged, without numbers", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action='payroll.download'`)) >= 6 && psql(`select count(*) from audit_log where org_id='${orgId}' and action='payroll.download' and (detail::text like '%9012%' or summary like '%9012%')`) === "0")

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
    const p = await open("admin@example.com", 1440)
    await p.goto(`${BASE}/admin/payroll-rules`)
    await p.getByTestId("payroll-rules").waitFor({ timeout: 30000 })
    // The sidebar loads beside the page: wait for it rather than reading it the moment the page shows.
    check("Payroll rules is in the dashboard's sidebar", await p.getByRole("link", { name: "Payroll rules", exact: true }).first().waitFor({ timeout: 15000 }).then(() => true, () => false))
    await p.getByLabel("Financial year").selectOption("2027-28")
    await p.getByText("Not checked: nobody can run payroll on these").waitFor({ timeout: 15000 })
    await p.getByLabel("Cess (%)").fill("5")
    await p.getByRole("button", { name: "Save 2027-28" }).click()
    await p.getByText("Payroll rules for 2027-28 saved.").first().waitFor({ timeout: 15000 })
    check("a year's figure is changed from the page", (await admin("/admin/payroll-rules")).json?.rules?.["2027-28"]?.tax?.cessRate === 5)
    await p.screenshot({ path: SHOTS + "payroll-rules.png", fullPage: true })
    const ap = await open("pay-acc@example.com", 1440)
    await ap.goto(`${BASE}/orgs/pay-college/manage/payroll`)
    await ap.getByTestId("payroll-run").first().waitFor({ timeout: 30000 })
    await ap.screenshot({ path: SHOTS + "payroll-months.png", fullPage: true })
    await ap.getByRole("link", { name: "May 2026" }).click()
    await ap.getByTestId("payroll-line").first().waitFor({ timeout: 30000 })
    await ap.getByRole("button", { name: "Adjust pay-t Name" }).click()
    await ap.getByRole("button", { name: "Add an adjustment" }).click()
    const dlg = ap.getByRole("dialog")
    await dlg.getByLabel("Name").fill("Canteen recovery")
    await dlg.getByLabel("Is").selectOption("deduction")
    await dlg.getByLabel("Amount (₹)").fill("750")
    await dlg.getByLabel("Why").fill("Old dues")
    await dlg.getByRole("button", { name: "Save" }).click()
    await dlg.waitFor({ state: "hidden", timeout: 15000 })
    check("a line is adjusted from the month's page", (await acc(`${P}/runs/${may.run.id}?q=pay-t`)).json?.items?.[0]?.adjustments?.[0]?.amount === 750)
    await ap.screenshot({ path: SHOTS + "payroll-month.png", fullPage: true })
    const apr = await open("pay-ap@example.com", 1440)
    await apr.goto(`${BASE}/orgs/pay-college/manage/payroll/runs/${may.run.id}`)
    await apr.getByTestId("payroll-line").first().waitFor({ timeout: 30000 })
    await apr.getByRole("button", { name: "Approve", exact: true }).click()
    await apr.getByRole("alertdialog").getByRole("button", { name: "Approve and lock" }).click()
    await apr.getByText("Approved. The month is locked.").first().waitFor({ timeout: 15000 })
    check("the approver approves May from the page", psql(`select status from payroll_runs where id='${may.run.id}'`) === "approved")
    await apr.getByTestId("payroll-files").waitFor({ timeout: 15000 })
    check("an approved month offers its files and each payslip", await apr.getByRole("link", { name: "Bank transfer (CSV)" }).isVisible() && await apr.getByRole("link", { name: "Payslip for pay-t Name" }).isVisible())
    await apr.screenshot({ path: SHOTS + "payroll-month-approved.png", fullPage: true })
    const tp = await open("pay-t@example.com", 390)
    await tp.goto(`${BASE}/orgs/pay-college/payslips`)
    await tp.getByTestId("my-payslip").first().waitFor({ timeout: 30000 })
    check("My payslips lists April and May for the teacher", (await tp.getByTestId("my-payslip").count()) === 2)
    check("…on a phone, without sideways scrolling", await tp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    await tp.screenshot({ path: SHOTS + "payroll-my-payslips-phone.png", fullPage: true })
    await ap.goto(`${BASE}/orgs/pay-college/manage/payroll`)
    await ap.getByRole("tab", { name: "Staff pay" }).click()
    await ap.getByTestId("payroll-staff").first().waitFor({ timeout: 30000 })
    check("Payroll is in the accountant's sidebar", await ap.getByRole("link", { name: "Payroll", exact: true }).first().isVisible())
    await ap.getByRole("button", { name: "Set pay-ap Name's pay" }).click()
    const sheet = ap.getByTestId("pay-sheet")
    await sheet.getByLabel("Basic").fill("40000")
    await sheet.getByRole("button", { name: "Save" }).click()
    await sheet.waitFor({ state: "detached", timeout: 15000 })
    check("the accountant sets someone's pay from the page", psql(`select amounts->>'basic' from staff_pay where user_id='${uid("pay-ap")}'`) === "40000")
    await ap.screenshot({ path: SHOTS + "payroll-staff.png", fullPage: true })
    await ap.getByRole("tab", { name: "Structures" }).click()
    await ap.getByTestId("salary-structure").first().waitFor({ timeout: 15000 })
    await ap.screenshot({ path: SHOTS + "payroll-structures.png", fullPage: true })
    await ap.getByRole("tab", { name: "Staff pay" }).click()
    await ap.getByRole("button", { name: "Gratuity for pay-t Name" }).click()
    await ap.getByRole("dialog").getByRole("button", { name: "Work it out" }).click()
    await ap.getByTestId("gratuity-quote").waitFor({ timeout: 15000 })
    check("the office works out gratuity from the staff list", (await ap.getByTestId("gratuity-quote").innerText()).includes("Gratuity"))
    await ap.screenshot({ path: SHOTS + "payroll-gratuity.png", fullPage: true })
    await ap.keyboard.press("Escape")
    await ap.getByRole("tab", { name: "Year end" }).click()
    await ap.getByTestId("year-end-row").first().waitFor({ timeout: 30000 })
    check("the Year end tab lists the year's staff with their Form 16", await ap.getByRole("link", { name: "Form 16 Part B for pay-t Name" }).isVisible())
    await ap.waitForTimeout(400)
    await ap.screenshot({ path: SHOTS + "payroll-year-end.png", fullPage: true })
    const aphone = await open("pay-acc@example.com", 390)
    await aphone.goto(`${BASE}/orgs/pay-college/manage/payroll/runs/${may.run.id}`)
    await aphone.getByTestId("payroll-line").first().waitFor({ timeout: 30000 })
    check("payroll on a phone, without sideways scrolling", await aphone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    const phone = await open("admin@example.com", 390)
    await phone.goto(`${BASE}/admin/payroll-rules`)
    await phone.getByTestId("payroll-rules").waitFor({ timeout: 30000 })
    check("the rules page on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    await phone.screenshot({ path: SHOTS + "payroll-rules-phone.png", fullPage: true })
    check("no page errors", errors.length === 0, errors.join(" | "))
  } finally {
    await browser.close()
  }
} finally {
  cleanup()
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll payroll checks passed")
process.exit(failures ? 1 : 0)
