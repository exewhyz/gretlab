/**
 * Fees students pay their institution (the finance module). This part: the module (off until a
 * college switches it on, never for a company), fee heads (duplicates, removing one a plan uses),
 * plans (checks, another organization's classes, stale saves, deleting), the settings (prefix,
 * GSTIN, the institution's own Razorpay keys: sealed, never sent back, kept when left empty),
 * who may set up (an accountant who only collects may not), the activity log, and the Setup
 * screen on a laptop and a phone.
 *   node e2e/fees.mjs http://localhost:3100 /tmp/gretlab-e2e/
 */
import { execFileSync } from "node:child_process"
import { createHmac, randomBytes } from "node:crypto"
import { createServer } from "node:http"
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
// ---------- a fake Razorpay that knows only the college's own keys
const FEE_KEY = "rzp_test_feecollege", FEE_SECRET = "fee-secret-123", FEE_HOOK = "fee-hook-456"
const orders = []
const fake = createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    if (req.method !== "POST" || req.url !== "/v1/orders" || req.headers.authorization !== `Basic ${Buffer.from(`${FEE_KEY}:${FEE_SECRET}`).toString("base64")}`) {
      res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: { description: "Authentication failed" } }))
      return
    }
    const order = { id: `order_${randomBytes(7).toString("hex")}`, ...JSON.parse(body), status: "created" }
    orders.push(order)
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(order))
  })
})
await new Promise((r) => fake.listen(3197, "127.0.0.1", r))
const hmac = (secret, text) => createHmac("sha256", secret).update(text).digest("hex")

const cleanup = () => {
  psql(`delete from organizations where slug in ('fee-college','fee-co','fee-other')`)
  psql(`delete from users where email like 'fee-%'`)
}
cleanup()
psql(`insert into users(email,name,role) values ('admin@example.com','Admin','admin') on conflict (email) do nothing`)
const people = ["fee-o", "fee-acct", "fee-t", "fee-s1", "fee-s2", "fee-out", "fee-o2"]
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
await admin("/admin/organizations", { body: { name: "Fee College", slug: "fee-college", type: "college", ownerEmail: "fee-o@example.com" } })
await admin("/admin/organizations", { body: { name: "Fee Co", slug: "fee-co", type: "company", ownerEmail: "fee-o@example.com" } })
await admin("/admin/organizations", { body: { name: "Fee Other", slug: "fee-other", type: "college", ownerEmail: "fee-o2@example.com" } })
const O = "/orgs/fee-college"
const orgId = psql(`select id from organizations where slug='fee-college'`)
const [owner, acct, teacher, , , outsider, otherOwner] = await Promise.all(people.map((h) => client(`${h}@example.com`)))
const dept = (await owner(`${O}/groups`, { body: { name: "CSE" } })).json
const batch = (await owner(`${O}/groups`, { body: { name: "2026-A", parentId: dept.id } })).json
const otherGroup = (await otherOwner(`/orgs/fee-other/groups`, { body: { name: "Elsewhere" } })).json
for (const h of ["fee-acct", "fee-t", "fee-s1", "fee-s2"]) psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid(h)}','active','created')`)
const year = psql(`insert into academic_years(org_id,name,starts_on,ends_on,is_current) values ('${orgId}','2026-27','2026-06-01','2027-05-31',true) returning id`).split("\n")[0]
const acctRole = (await owner(`${O}/roles`, { body: { name: "Fee counter", permissions: ["fees.collect"] } })).json
await owner(`${O}/members/${uid("fee-acct")}/roles`, { body: { roleId: acctRole.id } })

// ---------- the module
check("fees are off until switched on", (await owner(`${O}/fees/setup`)).status === 404)
check("a company can't switch them on", (await owner("/orgs/fee-co", { method: "PATCH", body: { modules: { finance: true } } })).json?.error?.code === "module_unavailable")
check("a college can", (await owner(O, { method: "PATCH", body: { modules: { finance: true } } })).status === 200)
const setup = async (who = owner) => (await who(`${O}/fees/setup`)).json

// ---------- fee heads
const tuition = (await owner(`${O}/fees/heads`, { body: { name: "Tuition", gstRate: 0, appliesTo: "everyone" } })).json
const hostel = (await owner(`${O}/fees/heads`, { body: { name: "Hostel", gstRate: 0, appliesTo: "hostel" } })).json
check("fee heads are added", Boolean(tuition?.id && hostel?.id) && (await setup()).heads.length === 2, JSON.stringify(tuition))
check("…each name once, in any case", (await owner(`${O}/fees/heads`, { body: { name: "TUITION", gstRate: 0, appliesTo: "everyone" } })).json?.error?.code === "head_taken")
check("a GST rate above 28% is refused", (await owner(`${O}/fees/heads`, { body: { name: "Lab", gstRate: 40, appliesTo: "everyone" } })).status === 400)
check("an accountant who only collects can't set up", (await acct(`${O}/fees/heads`, { body: { name: "Exam", gstRate: 0, appliesTo: "everyone" } })).status === 403)
check("…but can open the Fees area", (await acct(`${O}/fees/setup`)).status === 200)
check("a teacher can't open it", (await teacher(`${O}/fees/setup`)).status === 403)
check("an outsider can't either", [403, 404].includes((await outsider(`${O}/fees/setup`)).status))

// ---------- plans
const instalment = (over = {}) => ({ id: "t1", label: "Term 1", dueOn: "2026-07-10", lines: [{ headId: tuition.id, amount: 30000 }, { headId: hostel.id, amount: 20000 }], fine: { amount: 500, graceDays: 5 }, ...over })
const planBody = (over = {}) => ({ yearId: year, name: "B.Tech 1st year", audience: [dept.id], instalments: [instalment(), instalment({ id: "t2", label: "Term 2", dueOn: "2026-12-10", fine: null })], ...over })
const bad = await owner(`${O}/fees/plans`, { body: planBody({ instalments: [instalment({ dueOn: "2026-02-30" })] }) })
check("a plan with a day that doesn't exist is refused, saying which", bad.status === 400 && bad.json?.error?.message === "Term 1: the due day isn't a real date.", JSON.stringify(bad.json))
check("…and one for another organization's classes", (await owner(`${O}/fees/plans`, { body: planBody({ audience: [otherGroup.id] }) })).json?.error?.code === "bad_audience")
const plan = (await owner(`${O}/fees/plans`, { body: planBody() })).json
check("a plan is made for chosen classes, in instalments", Boolean(plan?.id) && plan.instalments.length === 2 && plan.audience[0] === dept.id, JSON.stringify(plan).slice(0, 200))
const edited = await owner(`${O}/fees/plans/${plan.id}`, { method: "PUT", body: { ...planBody({ name: "B.Tech first year" }), expectedUpdatedAt: plan.updatedAt } })
check("…changed with the version it opened at", edited.status === 200 && edited.json?.name === "B.Tech first year")
const stale = await owner(`${O}/fees/plans/${plan.id}`, { method: "PUT", body: { ...planBody(), expectedUpdatedAt: plan.updatedAt } })
check("…and an older version is refused", stale.json?.error?.code === "edited_elsewhere", JSON.stringify(stale.json))
check("a head a plan uses can't be removed", (await owner(`${O}/fees/heads/${hostel.id}`, { method: "DELETE" })).json?.error?.code === "head_in_use")
const spare = (await owner(`${O}/fees/plans`, { body: planBody({ name: "Spare" }) })).json
check("a plan nobody has paid on can be deleted", (await owner(`${O}/fees/plans/${spare.id}`, { method: "DELETE" })).status === 200 && psql(`select count(*) from fee_plans where id='${spare.id}'`) === "0")

// ---------- settings
check("a key ID that isn't Razorpay's is refused", (await owner(`${O}/fees/settings`, { method: "PUT", body: { prefix: "FC", gstin: "", razorpay: { keyId: "nope", keySecret: "x", webhookSecret: "y" } } })).json?.error?.code === "bad_key")
const saved = await owner(`${O}/fees/settings`, { method: "PUT", body: { prefix: "fc", gstin: "", razorpay: { keyId: "rzp_test_feecollege", keySecret: "fee-secret-123", webhookSecret: "fee-hook-456" } } })
check("the settings are saved, the secrets never sent back", saved.status === 200 && saved.json?.prefix === "FC" && saved.json?.razorpay?.keyId === "rzp_test_feecollege" && !JSON.stringify(saved.json).includes("fee-secret-123"), JSON.stringify(saved.json))
const stored = psql(`select fee_settings::text from organizations where id='${orgId}'`)
check("…and sealed at rest", !stored.includes("fee-secret-123") && !stored.includes("fee-hook-456"), stored.slice(0, 200))
await owner(`${O}/fees/settings`, { method: "PUT", body: { prefix: "FC", gstin: "29ABCDE1234F1Z5", razorpay: { keyId: "rzp_test_feecollege", keySecret: "", webhookSecret: "" } } })
check("left empty, the saved secrets are kept", psql(`select fee_settings->'razorpay'->>'keySecret' from organizations where id='${orgId}'`) === JSON.parse(stored).razorpay.keySecret)
check("…and the setup screen never sees them", !JSON.stringify(await setup()).includes(JSON.parse(stored).razorpay.keySecret))
check("an accountant can't change the settings", (await acct(`${O}/fees/settings`, { method: "PUT", body: { prefix: "X", gstin: "", razorpay: null } })).status === 403)
check("changes are in the activity log", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action like 'fees.%'`)) >= 6)

// ---------- a student's fees and the counter
const batchB = (await owner(`${O}/groups`, { body: { name: "2026-B", parentId: dept.id } })).json
await owner(`${O}/groups/${batch.id}/members`, { body: { userIds: [uid("fee-s1")] } })
await owner(`${O}/groups/${batchB.id}/members`, { body: { userIds: [uid("fee-s2")] } })
const fees = async (who, h) => (await who(`${O}/fees/students/${uid(h)}`))
const s1 = (await fees(owner, "fee-s1")).json
const l1 = s1?.plans?.[0]?.ledger
check("a student's plan reaches them through their batch's department", s1?.plans?.length === 1 && s1.plans[0].id === plan.id, JSON.stringify(s1).slice(0, 200))
check("…a day scholar isn't charged the hostel head", l1?.instalments?.[0]?.gross === 30000, JSON.stringify(l1?.instalments?.[0]))
check("…a term past its grace carries the late fine and is overdue", l1?.instalments?.[0]?.fine === 500 && l1.instalments[0].overdue && l1.instalments[0].balance === 30500)
check("…and a later term isn't overdue yet", l1?.instalments?.[1]?.overdue === false && l1.instalments[1].balance === 30000)
const collect = (who, h, body) => who(`${O}/fees/students/${uid(h)}/payments`, { body: { planId: plan.id, mode: "cash", reference: "", ...body } })
const cash = await collect(acct, "fee-s1", { amount: 10000 })
check("the counter collects cash and numbers the receipt", cash.status === 200 && cash.json?.receiptNo === "FC/2026-27/000001", JSON.stringify(cash.json))
check("a cheque needs its number", (await collect(acct, "fee-s1", { amount: 1000, mode: "cheque" })).json?.error?.code === "reference_needed")
const cheque = await collect(acct, "fee-s1", { amount: 20500, mode: "cheque", reference: "123456 SBI" })
check("…and the next receipt follows on", cheque.json?.receiptNo === "FC/2026-27/000002", JSON.stringify(cheque.json))
const after = (await fees(owner, "fee-s1")).json.plans[0].ledger
check("the oldest dues are paid first, the fine last", after.instalments[0].balance === 0 && after.instalments[1].balance === 30000)
const over = await collect(acct, "fee-s1", { amount: 30001 })
check("more than is owed is refused, saying how much is", over.json?.error?.message === "That's more than is owed: ₹30,000 at most.", JSON.stringify(over.json))
check("a teacher can't collect", (await collect(teacher, "fee-s1", { amount: 100 })).status === 403)
const batchRole = (await owner(`${O}/roles`, { body: { name: "Batch B fees", permissions: ["fees.collect"] } })).json
await owner(`${O}/members/${uid("fee-t")}/roles`, { body: { roleId: batchRole.id, groupId: batchB.id } })
check("a collector for one batch can't collect for another", (await collect(teacher, "fee-s1", { amount: 100 })).status === 403)
check("…but can for their own", (await collect(teacher, "fee-s2", { amount: 100 })).status === 200)
const twice = await Promise.all([collect(acct, "fee-s2", { amount: 30400 }), collect(acct, "fee-s2", { amount: 30400 })])
check("two counters can't take the same dues together", twice.filter((r) => r.status === 200).length === 1 && twice.some((r) => r.json?.error?.code === "bad_amount"), JSON.stringify(twice.map((r) => r.json)))
const chequeId = psql(`select id from fee_payments where receipt_no='FC/2026-27/000002'`)
check("cancelling needs a reason", (await owner(`${O}/fees/payments/${chequeId}/cancel`, { body: { reason: "" } })).status === 400)
check("a bounced cheque is cancelled", (await owner(`${O}/fees/payments/${chequeId}/cancel`, { body: { reason: "Cheque bounced" } })).status === 200)
const back = (await fees(owner, "fee-s1")).json.plans[0]
check("…its number kept, the dues owed again", back.ledger.instalments[0].balance === 20500 && back.payments.find((p) => p.id === chequeId)?.status === "cancelled" && psql(`select receipt_no from fee_payments where id='${chequeId}'`) === "FC/2026-27/000002")
const pdf = await fetch(`${BASE}/api/v1${O}/fees/payments/${cash.json.id}/receipt`, { headers: { cookie: `next-auth.session-token=${await session("fee-o@example.com")}` } })
const bytes = Buffer.from(await pdf.arrayBuffer())
check("the receipt is a PDF", pdf.status === 200 && pdf.headers.get("content-type") === "application/pdf" && bytes.subarray(0, 4).toString() === "%PDF", `${pdf.status} ${pdf.headers.get("content-type")}`)
const peek = async (who) => (await fetch(`${BASE}/api/v1${O}/fees/payments/${cash.json.id}/receipt`, { headers: { cookie: `next-auth.session-token=${await session(who)}` } })).status
check("…that a collector for another batch, or an outsider, can't read", (await peek("fee-t@example.com")) === 404 && [403, 404].includes(await peek("fee-out@example.com")))
check("…and is kept sealed as issued", !psql(`select receipt from fee_payments where id='${cash.json.id}'`).includes("fee-s1"))
check("a plan with payments can't be deleted", (await owner(`${O}/fees/plans/${plan.id}`, { method: "DELETE" })).json?.error?.code === "plan_has_payments")
check("collecting and cancelling are in the activity log", psql(`select count(*) from audit_log where org_id='${orgId}' and action in ('fees.collect','fees.cancel')`) === "5")

// ---------- concessions
const concede = (who, h, body) => who(`${O}/fees/students/${uid(h)}/concessions`, { body: { planId: plan.id, headId: null, percent: null, amount: null, reason: "merit", note: "", ...body } })
check("a collector without Give concessions can't give one", (await concede(teacher, "fee-s2", { headId: tuition.id, percent: 50 })).status === 403)
check("a percent and an amount together are refused", (await concede(owner, "fee-s2", { percent: 10, amount: 100 })).status === 400)
const half = await concede(owner, "fee-s2", { headId: tuition.id, percent: 50, reason: "scholarship", note: "State merit" })
check("a scholarship of half the tuition is given", half.status === 200, JSON.stringify(half.json))
const withHalf = (await fees(owner, "fee-s2")).json.plans[0]
check("…and comes off the tuition in every term", withHalf.ledger.instalments.map((i) => i.concession).join() === "15000,15000", withHalf.ledger.instalments.map((i) => i.concession).join())
await concede(owner, "fee-s2", { amount: 1000, reason: "sibling" })
const withBoth = (await fees(owner, "fee-s2")).json.plans[0]
check("an amount off the whole plan comes off what's left, oldest term first", withBoth.ledger.instalments.map((i) => i.concession).join() === "16000,15000", withBoth.ledger.instalments.map((i) => i.concession).join())
for (const c of withBoth.concessions) await owner(`${O}/fees/concessions/${c.id}`, { method: "DELETE" })
check("removing them puts the fees back", (await fees(owner, "fee-s2")).json.plans[0].ledger.instalments.every((i) => i.concession === 0))
check("concessions are in the activity log", psql(`select count(*) from audit_log where org_id='${orgId}' and action='fees.concession'`) === "4")
await concede(owner, "fee-s2", { headId: tuition.id, percent: 25, reason: "staff_ward" })

// ---------- paying online, into the college's own Razorpay
const s1Api = await client("fee-s1@example.com")
const parent = await client("fee-out@example.com")
const s1Owes = (await fees(owner, "fee-s1")).json.plans[0].ledger.balance
const pay = (who, body) => who(`${O}/fees/pay`, { body: { studentId: uid("fee-s1"), planId: plan.id, ...body } })
check("someone who isn't the student or their parent can't pay", (await pay(parent, { amount: 1000 })).status === 404)
psql(`insert into guardians(org_id,parent_id,student_id,relation) values ('${orgId}','${uid("fee-out")}','${uid("fee-s1")}','father')`)
check("a linked parent can't pay while Parent accounts is off", (await pay(parent, { amount: 1000 })).status === 404)
await owner(O, { method: "PATCH", body: { modules: { finance: true, parents: true } } })
check("more than is owed can't be paid online either", (await pay(s1Api, { amount: s1Owes + 1 })).json?.error?.code === "bad_amount")
const order = (await pay(s1Api, { amount: 2000 })).json
check("a student starts paying: an order in the college's own account, at most what's owed", order?.orderId?.startsWith("order_") && order.keyId === FEE_KEY && orders.at(-1)?.amount === 200000, JSON.stringify(order))
const confirm = (who, body) => who(`${O}/fees/pay/confirm`, { body })
check("a forged checkout signature is refused", (await confirm(s1Api, { orderId: order.orderId, paymentId: "pay_x1", signature: hmac("wrong", `${order.orderId}|pay_x1`) })).json?.error?.code === "bad_signature")
const paid = (await confirm(s1Api, { orderId: order.orderId, paymentId: "pay_x1", signature: hmac(FEE_SECRET, `${order.orderId}|pay_x1`) })).json
check("…the right one applies it, with the next receipt number", paid?.paid === true && /^FC\/2026-27\/\d{6}$/.test(paid.receiptNo), JSON.stringify(paid))
const again = (await confirm(s1Api, { orderId: order.orderId, paymentId: "pay_x1", signature: hmac(FEE_SECRET, `${order.orderId}|pay_x1`) })).json
check("…once: confirming again changes nothing", again?.receiptNo === paid.receiptNo && psql(`select count(*) from fee_payments where razorpay_order_id='${order.orderId}' and status='paid'`) === "1")
check("…and the student owes that much less", (await fees(owner, "fee-s1")).json.plans[0].ledger.balance === s1Owes - 2000)
const byParent = (await pay(parent, { amount: 1500 })).json
check("a linked parent pays for their child", byParent?.orderId?.startsWith("order_"), JSON.stringify(byParent))
const event = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_x2", order_id: byParent.orderId } } } })
const hook = (body, signature) => fetch(`${BASE}/api/razorpay/fees/fee-college`, { method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": signature }, body })
check("the college's webhook refuses a forged signature", (await hook(event, hmac("wrong", event))).status === 400)
check("…and applies a payment on its own", (await hook(event, hmac(FEE_HOOK, event))).status === 200 && psql(`select status from fee_payments where razorpay_order_id='${byParent.orderId}'`) === "paid")
await hook(event, hmac(FEE_HOOK, event))
check("…once, however often it's sent", psql(`select count(distinct receipt_no) from fee_payments where razorpay_order_id='${byParent.orderId}'`) === "1" && (await fees(owner, "fee-s1")).json.plans[0].ledger.balance === s1Owes - 3500)
check("online payments are logged as Razorpay's, in the college's log", psql(`select count(*) from audit_log where org_id='${orgId}' and action='fees.paid' and actor_label='Razorpay'`) === "2")

// ---------- students and parents
const mine = await s1Api(`${O}/fees/mine/me`)
check("a student sees their own fees", mine.status === 200 && mine.json?.plans?.length === 1 && mine.json.online === true, JSON.stringify(mine.json).slice(0, 160))
check("…without who collected them", !JSON.stringify(mine.json).includes("collectedBy"))
const s2Api = await client("fee-s2@example.com")
check("…and not another student's", (await s2Api(`${O}/fees/mine/${uid("fee-s1")}`)).status === 404)
check("a linked parent sees their child's", (await parent(`${O}/fees/mine/${uid("fee-s1")}`)).status === 200)
check("…but no other child's", (await parent(`${O}/fees/mine/${uid("fee-s2")}`)).status === 404)
const s2Mine = (await s2Api(`${O}/fees/mine/me`)).json
check("staff's note on a concession isn't shown to the student", s2Mine?.plans?.[0]?.concessions?.length === 1 && !("note" in s2Mine.plans[0].concessions[0]))
const receiptFor = async (who) => (await fetch(`${BASE}/api/v1${O}/fees/payments/${cash.json.id}/receipt`, { headers: { cookie: `next-auth.session-token=${await session(who)}` } })).status
check("the student and their parent download the receipt; another student can't", (await receiptFor("fee-s1@example.com")) === 200 && (await receiptFor("fee-out@example.com")) === 200 && (await receiptFor("fee-s2@example.com")) === 404)
// The counter's receipts came before the parent was linked; the two online ones after.
const paidNotes = Number(psql(`select count(*) from notifications where user_id='${uid("fee-s1")}' and kind='fee_paid'`))
const parentNotes = Number(psql(`select count(*) from notifications where user_id='${uid("fee-out")}' and kind='child_update'`))
check("a received payment is announced to the student, a copy to their parent", paidNotes === 4 && parentNotes === 2, `student ${paidNotes}, parent ${parentNotes}`)
const cronRun = async () => (await (await fetch(`${BASE}/api/cron/outbox`, { method: "POST", headers: { authorization: "Bearer e2e-cron-secret-0123456789" } })).json().catch(() => null))?.fees
const firstRun = await cronRun()
const dueNotes = () => Number(psql(`select count(*) from notifications where user_id='${uid("fee-s1")}' and kind='fee_due'`))
check("the daily run reminds students of what's owed", firstRun?.sent > 0 && dueNotes() >= 1, JSON.stringify(firstRun))
check("…naming the term and how late it is", /Term 1 is overdue/.test(psql(`select title from notifications where user_id='${uid("fee-s1")}' and kind='fee_due' order by created_at desc limit 1`)))
const before = dueNotes()
await cronRun()
check("…once: running again sends nothing new", dueNotes() === before)

// ---------- reports
const report = async (who, q) => (await who(`${O}/fees/reports?${q}`))
const coll = (await report(owner, "kind=collection")).json
const paidTotal = Number(psql(`select coalesce(sum(amount),0) from fee_payments where org_id='${orgId}' and status='paid'`))
check("collection this month adds up the paid receipts, not the cancelled one", coll?.total === paidTotal && coll.rows.every((r) => r.receiptNo !== "FC/2026-27/000002"), `${coll?.total} vs ${paidTotal}`)
check("…split by mode and by fee head", coll?.byMode?.some((m) => m.label === "Cash") && coll.byMode.some((m) => m.label === "Online (Razorpay)") && coll.byHead.some((h) => h.label === "Tuition"), JSON.stringify(coll?.byMode))
check("a range with nothing in it is empty", (await report(owner, "kind=collection&from=2020-01-01&to=2020-01-31")).json?.count === 0)
check("a range the wrong way round is refused", (await report(owner, "kind=collection&from=2026-12-01&to=2026-11-01")).json?.error?.code === "bad_range")
// Dues come from the kept table: everyone's, worked out by a background job (nightly, or now).
const started = (await owner(`${O}/fees/reports/dues`, { method: "POST" })).json?.job
for (let i = 0; i < 60; i++) {
  const j = (await owner(`/jobs/${started}`)).json
  if (["done", "failed", "cancelled"].includes(j?.status)) break
  await new Promise((r) => setTimeout(r, 500))
}
check("Refresh works everyone's dues out in the background", (await owner(`/jobs/${started}`)).json?.status === "done")
check("a teacher with no fee role can't start it", (await s2Api(`${O}/fees/reports/dues`, { method: "POST" })).status === 403)
check("…kept as one row per student and plan owed", Number(psql(`select count(*) from fee_dues where org_id='${orgId}'`)) >= 2 && psql(`select count(*) from fee_dues where org_id='${orgId}' and owed <= 0`) === "0")
const dues = (await report(owner, "kind=dues")).json
check("dues list who owes, the most overdue first", dues?.rows?.length === 2 && dues.rows[0].overdue >= dues.rows[1].overdue && dues.overdue > 0, JSON.stringify(dues).slice(0, 200))
check("…a class narrows it", (await report(owner, `kind=dues&groupId=${batchB.id}`)).json?.rows?.map((r) => r.email).join() === "fee-s2@example.com")
check("…and overdue only leaves out who isn't late yet", (await report(owner, "kind=dues&overdueOnly=true")).json?.rows?.every((r) => r.overdue > 0))
check("…it says when it was worked out, and pages", Boolean(dues?.asOf) && dues.page === 1 && dues.pages === 1)
check("…search finds a student", (await report(owner, "kind=dues&q=fee-s2")).json?.rows?.map((r) => r.email).join() === "fee-s2@example.com")
const owedBefore = (await report(owner, "kind=dues&q=fee-s2")).json?.rows?.[0]?.owed
await collect(owner, "fee-s2", { amount: 1000 })
check("a payment shows in dues at once, without a refresh", (await report(owner, "kind=dues&q=fee-s2")).json?.rows?.[0]?.owed === owedBefore - 1000, String(owedBefore))
const conc = (await report(owner, "kind=concessions")).json
check("concessions are listed with their reason", conc?.count === 1 && conc.rows[0].reason === "Staff ward", JSON.stringify(conc))
check("a collector for one batch sees only that batch", (await report(teacher, "kind=dues")).json?.rows?.every((r) => r.email === "fee-s2@example.com"))
check("a teacher with no fee role sees no report", (await report(s2Api, "kind=dues")).status === 403)
check("an unknown report is refused", (await report(owner, "kind=everything")).status === 400)
psql(`update users set name='=HYPERLINK("x")' where email='fee-s2@example.com'`)
const csv = await fetch(`${BASE}/api/v1${O}/fees/reports?kind=dues&format=csv`, { headers: { cookie: `next-auth.session-token=${await session("fee-o@example.com")}` } })
const csvText = await csv.text()
check("reports download as CSV, with formulas made safe", csv.headers.get("content-type")?.startsWith("text/csv") && csvText.startsWith('"Student"') && csvText.includes(`"'=HYPERLINK(""x"")"`), csvText.slice(0, 200))
psql(`update users set name='fee-s2 Name' where email='fee-s2@example.com'`)

// ---------- the Setup screen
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
  const p = await open("fee-o@example.com", 1440)
  await p.goto(`${BASE}${O}/manage/fees`)
  await p.getByRole("tab", { name: "Setup" }).click()
  await p.getByTestId("fee-head").first().waitFor({ timeout: 30000 })
  check("the Setup screen lists the heads and plans", (await p.getByTestId("fee-head").count()) === 2 && (await p.getByTestId("fee-plan").count()) === 1)
  check("…and Fees is in the sidebar", (await p.getByRole("navigation", { name: "Organization" }).innerText()).includes("Fees"))
  await p.getByRole("button", { name: "Add a fee head" }).click()
  await p.getByLabel("Name").fill("Exam")
  await p.getByRole("button", { name: "Add", exact: true }).click()
  await p.getByTestId("fee-head").nth(2).waitFor({ timeout: 15000 })
  check("a head is added from the page", psql(`select count(*) from fee_heads where org_id='${orgId}'`) === "3")
  await p.getByRole("button", { name: "Edit B.Tech first year" }).click()
  await p.getByTestId("fee-plan-sheet").waitFor({ timeout: 15000 })
  check("a plan opens in a sheet with its instalments", (await p.getByTestId("fee-instalment").count()) === 2)
  await p.screenshot({ path: SHOTS + "fees-plan-sheet.png" })
  await p.getByRole("button", { name: "Add an instalment" }).click()
  check("…and can take another", (await p.getByTestId("fee-instalment").count()) === 3)
  await p.keyboard.press("Escape")
  await p.screenshot({ path: SHOTS + "fees-setup.png", fullPage: true })
  await p.getByRole("tab", { name: "Students" }).click()
  await p.getByLabel("Search students").fill("fee-s1")
  await p.getByRole("button", { name: "Fees of fee-s1 Name" }).click()
  await p.getByTestId("student-fees").getByTestId("ledger-row").first().waitFor({ timeout: 15000 })
  check("a student's fees open in a sheet, with their receipts", (await p.getByTestId("fee-receipt").count()) === 4)
  p.context().on("page", (popup) => popup.close().catch(() => {}))
  await p.getByRole("button", { name: "Collect" }).click()
  await p.getByLabel("Amount (₹)").fill("500")
  await p.getByRole("button", { name: "Collect and print receipt" }).click()
  await p.getByTestId("fee-receipt").nth(4).waitFor({ timeout: 15000 })
  check("…with what concessions it has, and Give a concession", (await p.getByTestId("concessions").count()) === 1 && (await p.getByRole("button", { name: "Give a concession" }).count()) === 1)
  check("collecting from the page adds the receipt", psql(`select count(*) from fee_payments where student_id='${uid("fee-s1")}' and status='paid'`) === "4")
  await p.keyboard.press("Escape")
  await p.getByRole("tab", { name: "Reports" }).click()
  await p.getByTestId("report-row").first().waitFor({ timeout: 15000 })
  await p.getByRole("button", { name: "Dues and defaulters" }).click()
  await p.getByTestId("fee-report").getByText("Days late").waitFor({ timeout: 15000 })
  check("the Reports tab shows collection, then dues", (await p.getByTestId("fee-report").innerText()).includes("Overdue"))
  await p.screenshot({ path: SHOTS + "fees-reports.png", fullPage: true })
  await p.screenshot({ path: SHOTS + "fees-student.png" })
  const phone = await open("fee-o@example.com", 390)
  await phone.goto(`${BASE}${O}/manage/fees`)
  await phone.getByRole("tab", { name: "Setup" }).click()
  await phone.getByTestId("fee-head").first().waitFor({ timeout: 30000 })
  const sp = await open("fee-s1@example.com", 390)
  await sp.goto(`${BASE}${O}/fees/me`)
  await sp.getByTestId("my-instalment").first().waitFor({ timeout: 30000 })
  check("the student's Fees page: instalments, receipts, and Pay online", (await sp.getByTestId("my-receipt").count()) >= 3 && (await sp.getByTestId("pay-fees").count()) === 1)
  check("…on a phone, without sideways scrolling", await sp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await sp.screenshot({ path: SHOTS + "fees-mine-phone.png", fullPage: true })
  const sl = await open("fee-s1@example.com", 1440)
  await sl.goto(`${BASE}${O}/fees/me`)
  await sl.getByTestId("my-instalment").first().waitFor({ timeout: 30000 })
  check("…and Fees is in the student's sidebar", (await sl.getByRole("link", { name: "Fees" }).count()) > 0)
  await sl.screenshot({ path: SHOTS + "fees-mine.png", fullPage: true })
  check("the Setup screen on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await phone.screenshot({ path: SHOTS + "fees-setup-phone.png", fullPage: true })
  check("no page errors", errors.length === 0, errors.join(" | "))
} finally {
  await browser.close()
  fake.close()
  cleanup()
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll fee checks passed")
process.exit(failures ? 1 : 0)
