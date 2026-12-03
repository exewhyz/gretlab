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
for (const h of ["pay-o", "pay-x"]) psql(`insert into users(email,name,role,handle) values ('${h}@example.com','${h} Name','student','${h}')`)
const session = (email) => encode({ token: { email }, secret: SECRET })
const client = async (email) => {
  const cookie = `next-auth.session-token=${await session(email)}`
  return async (path, { method, body } = {}) => {
    const res = await fetch(BASE + "/api/v1" + path, { method: method ?? (body === undefined ? "GET" : "POST"), headers: { cookie, origin: BASE, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
}
const [admin, owner, someone] = await Promise.all(["admin@example.com", "pay-o@example.com", "pay-x@example.com"].map(client))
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
