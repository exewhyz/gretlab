/**
 * Staff payroll. This part: the platform's payroll rules by financial year (only platform staff
 * with "Manage payroll rules"; checked before anyone runs on them; refused when malformed; a year
 * added as an unchecked copy; logged), the module (for kinds with staff, not communities), and
 * the rules page on a laptop and a phone.
 *   node e2e/payroll.mjs http://localhost:3100 /tmp/gretlab-e2e/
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
    check("Payroll rules is in the dashboard's sidebar", await p.getByRole("link", { name: "Payroll rules", exact: true }).first().isVisible())
    await p.getByLabel("Financial year").selectOption("2027-28")
    await p.getByText("Not checked: nobody can run payroll on these").waitFor({ timeout: 15000 })
    await p.getByLabel("Cess (%)").fill("5")
    await p.getByRole("button", { name: "Save 2027-28" }).click()
    await p.getByText("Payroll rules for 2027-28 saved.").first().waitFor({ timeout: 15000 })
    check("a year's figure is changed from the page", (await admin("/admin/payroll-rules")).json?.rules?.["2027-28"]?.tax?.cessRate === 5)
    await p.screenshot({ path: SHOTS + "payroll-rules.png", fullPage: true })
    const ap = await open("pay-acc@example.com", 1440)
    await ap.goto(`${BASE}/orgs/pay-college/manage/payroll`)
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
    const aphone = await open("pay-acc@example.com", 390)
    await aphone.goto(`${BASE}/orgs/pay-college/manage/payroll`)
    await aphone.getByTestId("payroll-staff").first().waitFor({ timeout: 30000 })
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
