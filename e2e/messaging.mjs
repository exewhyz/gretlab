/**
 * SMS and WhatsApp (Twilio). This part: a person's own number (a code texted from GretLab's
 * account, wrong and expired codes, too many tries, once a minute and five an hour, numbers
 * Twilio refuses), opting in to SMS and WhatsApp (consent recorded), the number sealed at
 * rest, removing it, the activity log, and the Text messages section on a laptop and a phone.
 * Accounts: GretLab's (Dashboard › Messaging: switched on, an allowance, wording) and an
 * organization's choice (off, GretLab's, or its own Twilio with sealed keys), and test sends.
 * A fake Twilio on :3194 knows GretLab's account (ACe2e) and the college's own, and records
 * every message. Sending: events off until both the platform and the college switch them on,
 * a class notice by SMS and WhatsApp to those who opted in (and its copy to a parent), the
 * person's own choice, delivery reports and STOP (signed, a forged one refused), retries,
 * Twilio's opt-out code, the allowance on GretLab's account (skipped past it, billing told
 * once), and the college's own account with no allowance.
 *   node e2e/messaging.mjs http://localhost:3100 /tmp/gretlab-e2e/
 */
import { execFileSync } from "node:child_process"
import { createHmac } from "node:crypto"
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

// ---------- a fake Twilio
const OWN_SID = `AC${"c".repeat(32)}`, OWN_TOKEN = "college-own-token-123"
const ACCOUNTS = { ACe2e: "e2e-twilio-token", [OWN_SID]: OWN_TOKEN }
const sent = []
/** Numbers Twilio refuses, with the error code it gives. */
const refuse = { "+919999999999": { status: 400, code: 21211, message: "Invalid 'To' Phone Number" } }
const fake = createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    const m = req.url.match(/^\/2010-04-01\/Accounts\/([^/]+)\/Messages\.json$/)
    const auth = Buffer.from((req.headers.authorization ?? "").replace(/^Basic /, ""), "base64").toString()
    if (req.method !== "POST" || !m || ACCOUNTS[m[1]] === undefined || auth !== `${m[1]}:${ACCOUNTS[m[1]]}`) {
      res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ code: 20003, message: "Authenticate", status: 401 }))
      return
    }
    const form = Object.fromEntries(new URLSearchParams(body))
    const to = (form.To ?? "").replace(/^whatsapp:/, "")
    if (refuse[to]) {
      const r = refuse[to]
      res.writeHead(r.status, { "content-type": "application/json" }).end(JSON.stringify({ code: r.code, message: r.message, status: r.status }))
      return
    }
    const sid = `SM${String(sent.length + 1).padStart(32, "0")}`
    sent.push({ account: m[1], sid, ...form })
    res.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ sid, status: "queued" }))
  })
})
await new Promise((r) => fake.listen(3194, "127.0.0.1", r))
const lastTo = (to) => [...sent].reverse().find((s) => s.To === to)
const codeIn = (to) => lastTo(to)?.Body?.match(/\b(\d{6})\b/)?.[1]

const cleanup = () => {
  psql(`delete from organizations where slug = 'msg-college'`)
  psql(`delete from users where email like 'msg-%'`)
  psql(`delete from settings where key like 'messaging.%'`)
}
cleanup()
const people = ["msg-a", "msg-b", "msg-c", "msg-d", "msg-o", "msg-t", "msg-e"]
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
const [a, b, c] = await Promise.all(people.slice(0, 3).map((h) => client(`${h}@example.com`)))
// Lets the next code go out at once (the minute between codes is tested once, below).
const unwait = (h) => psql(`update message_numbers set code_sent_at = now() - interval '2 minutes' where user_id='${uid(h)}'`)

try {
  // ---------- a number and its code
  check("codes can be sent here", (await a("/me/messaging")).json?.canVerify === true)
  check("what isn't a mobile number is refused", (await a("/me/messaging/number", { body: { phone: "12345" } })).json?.error?.code === "bad_phone")
  const asked = await a("/me/messaging/number", { body: { phone: "98765 00001" } })
  check("a code is texted from GretLab's account to the number, as E.164", asked.json?.sentTo === "+919876500001" && /^\d{6}$/.test(codeIn("+919876500001") ?? "") && lastTo("+919876500001").account === "ACe2e", JSON.stringify(asked.json))
  check("…and asking again at once is refused", (await a("/me/messaging/number", { body: { phone: "9876500001" } })).json?.error?.code === "too_soon")
  check("the number waits for its code", (await a("/me/messaging")).json?.pending === "+919876500001")
  check("opting in before confirming is refused", (await a("/me/messaging", { method: "PUT", body: { sms: true, whatsapp: false } })).json?.error?.code === "no_number")
  check("a wrong code is refused", (await a("/me/messaging/verify", { body: { code: "000000" === codeIn("+919876500001") ? "111111" : "000000" } })).json?.error?.code === "wrong_code")
  const ok = await a("/me/messaging/verify", { body: { code: codeIn("+919876500001") } })
  check("the right code confirms the number", ok.json?.phone === "+919876500001" && ok.json.sms === false, JSON.stringify(ok.json))
  check("…sealed at rest", !psql(`select coalesce(phone,'') from message_numbers where user_id='${uid("msg-a")}'`).includes("9876500001") && psql(`select length(phone_hash) from message_numbers where user_id='${uid("msg-a")}'`) === "64")
  check("…and the code can't be used again", (await a("/me/messaging/verify", { body: { code: codeIn("+919876500001") } })).json?.error?.code === "no_code")

  // ---------- opting in
  const on = await a("/me/messaging", { method: "PUT", body: { sms: true, whatsapp: false } })
  check("opting in to SMS records consent", on.json?.sms === true && on.json.whatsapp === false && Boolean(on.json.consentedAt))
  check("…and WhatsApp too", (await a("/me/messaging", { method: "PUT", body: { sms: true, whatsapp: true } })).json?.whatsapp === true)
  check("both are in the activity log", Number(psql(`select count(*) from audit_log where org_id is null and action in ('account.phone','account.messaging') and actor_id='${uid("msg-a")}'`)) >= 3)
  // A new number starts with nothing on.
  unwait("msg-a")
  await a("/me/messaging/number", { body: { phone: "+91 98765 00002" } })
  const changed = await a("/me/messaging/verify", { body: { code: codeIn("+919876500002") } })
  check("a new number starts with SMS and WhatsApp off", changed.json?.phone === "+919876500002" && changed.json.sms === false && changed.json.whatsapp === false, JSON.stringify(changed.json))

  // ---------- refusals and limits
  check("a number Twilio can't text is said plainly", (await b("/me/messaging/number", { body: { phone: "9999999999" } })).json?.error?.message === "That number can't receive text messages.")
  await b("/me/messaging/number", { body: { phone: "9876500003" } })
  let last
  for (let i = 0; i < 6; i++) last = await b("/me/messaging/verify", { body: { code: "123456" === codeIn("+919876500003") ? "654321" : "123456" } })
  check("after five wrong codes, no more tries", last.json?.error?.code === "too_many_tries", JSON.stringify(last.json))
  const before = sent.length
  let limited
  for (let i = 0; i < 6; i++) {
    unwait("msg-c")
    limited = await c("/me/messaging/number", { body: { phone: `98765000${10 + i}` } })
  }
  check("at most five codes an hour", limited.status === 429 && sent.length - before === 5, `${limited.status} ${sent.length - before}`)
  psql(`update message_numbers set code_expires = now() - interval '1 minute' where user_id='${uid("msg-c")}'`)
  check("an expired code is refused", (await c("/me/messaging/verify", { body: { code: codeIn("+919876500014") ?? "000000" } })).json?.error?.code === "no_code")

  // ---------- removing
  check("removing the number", (await a("/me/messaging", { method: "DELETE" })).status === 200 && (await a("/me/messaging")).json?.phone === null)

  // ---------- accounts and settings
  psql(`insert into users(email,name,role) values ('admin@example.com','Admin','admin') on conflict (email) do nothing`)
  const admin = await client("admin@example.com")
  const [owner, staff] = await Promise.all(["msg-o", "msg-t"].map((h) => client(`${h}@example.com`)))
  await admin("/admin/organizations", { body: { name: "Msg College", slug: "msg-college", type: "college", ownerEmail: "msg-o@example.com" } })
  const O = "/orgs/msg-college", orgId = psql(`select id from organizations where slug='msg-college'`)
  psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid("msg-t")}','active','created')`)
  const grp = (await owner(`${O}/groups`, { body: { name: "CSE" } })).json
  for (const h of ["msg-a", "msg-b", "msg-c"]) psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid(h)}','active','created')`)
  await owner(`${O}/groups/${grp.id}/members`, { body: { userIds: ["msg-a", "msg-b", "msg-c"].map(uid) } })
  const am = (await admin("/admin/messaging")).json
  check("Dashboard › Messaging shows GretLab's account, off at first", am?.account?.smsFrom === "+15005550006" && am.enabled === false && am.events.length === 8, JSON.stringify(am).slice(0, 200))
  check("someone without the permission can't open it", (await owner("/admin/messaging")).status === 403)
  let om = (await owner(`${O}/messaging`)).json
  check("an organization starts with text messages off", om?.mode === "off" && om.platform.available === false)
  check("…and can't choose GretLab's account while it's off", (await owner(`${O}/messaging`, { method: "PUT", body: { mode: "platform" } })).json?.error?.code === "platform_off")
  check("a member without settings can't see them", (await staff(`${O}/messaging`)).status === 403)
  check("wording for an event that can't go by text is refused", (await admin("/admin/messaging", { method: "PUT", body: { enabled: true, perStudent: 3, templates: { "staff.weekly_digest": { sms: "hi" } } } })).status === 400)
  const WA = `HX${"a".repeat(32)}`
  const turnedOn = await admin("/admin/messaging", { method: "PUT", body: { enabled: true, perStudent: 3, templates: { ...am.templates, "parent.absence": { sms: "{{org}}: {{title}}. {{body}}", contentSid: WA } } } })
  check("the platform switches its account on with an allowance and its wording", turnedOn.json?.enabled === true && turnedOn.json.perStudent === 3 && turnedOn.json.templates["parent.absence"].contentSid === WA, JSON.stringify(turnedOn.json?.error ?? "").slice(0, 200))
  check("…on the platform's activity log", Number(psql(`select count(*) from audit_log where org_id is null and action='platform.messaging'`)) >= 1)
  const chose = await owner(`${O}/messaging`, { method: "PUT", body: { mode: "platform" } })
  check("the college chooses GretLab's account: three students, nine messages a month", chose.json?.mode === "platform" && chose.json.usage.students === 3 && chose.json.usage.allowance === 9, JSON.stringify(chose.json?.usage ?? chose.json))
  psql(`update organizations set plan_features = '["core","coding"]'::jsonb where id='${orgId}'`)
  check("with a plan that hasn't text messages, GretLab's account can't be chosen", (await owner(`${O}/messaging`)).json?.platform?.inPlan === false && (await owner(`${O}/messaging`, { method: "PUT", body: { mode: "platform" } })).json?.error?.code === "not_in_plan")
  psql(`update organizations set plan_features = '["core","coding","messages"]'::jsonb where id='${orgId}'`)
  check("…and with it in the plan, it can", (await owner(`${O}/messaging`, { method: "PUT", body: { mode: "platform" } })).status === 200)
  psql(`update organizations set plan_features = null where id='${orgId}'`)
  check("a test needs the person's own confirmed number", (await owner(`${O}/messaging/test`, { body: { channel: "sms" } })).json?.error?.code === "no_number")
  await owner("/me/messaging/number", { body: { phone: "9876500030" } })
  await owner("/me/messaging/verify", { body: { code: codeIn("+919876500030") } })
  const t1 = await owner(`${O}/messaging/test`, { body: { channel: "sms" } })
  check("a test SMS goes from GretLab's account to the person's number", t1.json?.sent === true && lastTo("+919876500030").account === "ACe2e" && lastTo("+919876500030").Body.startsWith("Msg College:"), JSON.stringify(t1.json))
  const t2 = await owner(`${O}/messaging/test`, { body: { channel: "whatsapp" } })
  const waSent = lastTo("whatsapp:+919876500030")
  check("a test WhatsApp uses an approved template", t2.json?.sent === true && waSent?.ContentSid === WA && waSent.From === "whatsapp:+14155238886" && JSON.parse(waSent.ContentVariables)["1"] === "Msg College", JSON.stringify(waSent))
  // Its own account.
  check("a wrong Account SID is refused", (await owner(`${O}/messaging`, { method: "PUT", body: { mode: "own", own: { sid: "AC123", authToken: "x", smsFrom: "+15005550007" } } })).status === 400)
  check("…and an own account needs its token", (await owner(`${O}/messaging`, { method: "PUT", body: { mode: "own", own: { sid: OWN_SID, authToken: "", smsFrom: "+15005550007" } } })).json?.error?.code === "no_token")
  const mine = await owner(`${O}/messaging`, { method: "PUT", body: { mode: "own", own: { sid: OWN_SID, authToken: OWN_TOKEN, smsFrom: "+15005550007", whatsappFrom: "" }, templates: { "fees.update": { sms: "{{org}} fees: {{title}}", contentSid: "" } } } })
  check("the college uses its own Twilio account", mine.json?.mode === "own" && mine.json.own.sid === OWN_SID && mine.json.own.hasToken === true && mine.json.templates["fees.update"].sms === "{{org}} fees: {{title}}", JSON.stringify(mine.json).slice(0, 200))
  check("…its token is sealed and never sent back", !psql(`select messaging::text from organizations where id='${orgId}'`).includes(OWN_TOKEN) && !JSON.stringify(mine.json).includes(OWN_TOKEN))
  check("…and gives the addresses to set in Twilio", mine.json?.webhooks?.status?.endsWith("/api/twilio/status/msg-college"))
  await owner(`${O}/messaging`, { method: "PUT", body: { mode: "own", own: { sid: OWN_SID, authToken: "", smsFrom: "+15005550007", whatsappFrom: "" } } })
  const t3 = await owner(`${O}/messaging/test`, { body: { channel: "sms" } })
  check("left empty, the token is kept, and a test goes from the college's own account", t3.json?.sent === true && lastTo("+919876500030").account === OWN_SID && lastTo("+919876500030").From === "+15005550007", JSON.stringify(t3.json))
  check("…a WhatsApp test without a WhatsApp sender is refused plainly", (await owner(`${O}/messaging/test`, { body: { channel: "whatsapp" } })).status >= 400)
  check("the choices are on the college's activity log, the token only as changed", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action='org.messaging'`)) >= 4 && !psql(`select string_agg(detail::text, ' ') from audit_log where org_id='${orgId}' and action='org.messaging'`).includes(OWN_TOKEN))

  // ---------- sending
  const wait = async (test, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (test()) return true
    return test()
  }
  const cron = () => fetch(`${BASE}/api/cron/outbox`, { method: "POST", headers: { authorization: "Bearer e2e-cron-secret-0123456789" } }).then((r) => r.json())
  const rows = (where = "true") => psql(`select count(*) from message_outbox where org_id='${orgId}' and ${where}`)
  const verify = async (who, phone, sms, whatsapp) => {
    await who("/me/messaging/number", { body: { phone } })
    await who("/me/messaging/verify", { body: { code: codeIn(normalize(phone)) } })
    await who("/me/messaging", { method: "PUT", body: { sms, whatsapp } })
  }
  const normalize = (p) => `+91${p.replace(/\D/g, "").slice(-10)}`
  const d = await client("msg-d@example.com")
  for (const h of ["msg-a", "msg-b"]) psql(`update message_numbers set code_sent_at = null where user_id='${uid(h)}'`)
  psql(`delete from message_numbers where user_id in ('${uid("msg-a")}','${uid("msg-b")}')`)
  await verify(a, "9876500040", true, true)
  await verify(b, "9876500041", true, false)
  await verify(d, "9876500020", true, false)
  // msg-d is msg-a's parent.
  await owner(O, { method: "PATCH", body: { modules: { parents: true } } })
  psql(`insert into guardians(org_id,parent_id,student_id,relation) values ('${orgId}','${uid("msg-d")}','${uid("msg-a")}','mother')`)
  await owner(`${O}/messaging`, { method: "PUT", body: { mode: "platform" } })
  const notice = (text) => owner(`${O}/classes/${grp.id}/stream`, { body: { text } })
  const sentBefore = sent.length
  await notice("Nothing by text yet")
  await new Promise((r) => setTimeout(r, 1500))
  check("events don't go by text until switched on", rows() === "0" && sent.length === sentBefore)
  await admin("/admin/notifications", { method: "PUT", body: { "class.notice": { sms: true, whatsapp: true } } })
  await notice("Still nothing by text")
  await new Promise((r) => setTimeout(r, 1000))
  check("…nor when only the platform has", rows() === "0")
  check("the college switches a notice on for SMS and WhatsApp", (await owner(`${O}/notifications`, { method: "PUT", body: { "class.notice": { sms: true, whatsapp: true } } })).status === 200)
  const tpl = (await admin("/admin/messaging")).json.templates
  await admin("/admin/messaging", { method: "PUT", body: { enabled: true, perStudent: 3, templates: { ...tpl, "class.notice": { sms: "{{org}}: {{title}}. {{body}} {{link}}", contentSid: WA } } } })
  await notice("Lab moved to Friday")
  check("a class notice goes out by text", await wait(() => sent.filter((m) => m.Body?.includes("Lab moved") || m.ContentVariables?.includes("Lab moved")).length >= 3), JSON.stringify(sent.slice(-4)))
  const smsA = lastTo("+919876500040"), waA = lastTo("whatsapp:+919876500040"), smsB = lastTo("+919876500041"), smsD = lastTo("+919876500020")
  check("…an SMS in the platform's wording, with the link", smsA?.Body?.startsWith("Msg College: ") && smsA.Body.includes("http://localhost:3100/") && smsA.account === "ACe2e", JSON.stringify(smsA))
  check("…a WhatsApp message from the approved template", waA?.ContentSid === WA && JSON.parse(waA.ContentVariables)["1"] === "Msg College", JSON.stringify(waA))
  check("…SMS only to someone who opted in to SMS only", Boolean(smsB?.Body?.includes("Lab moved")) && !lastTo("whatsapp:+919876500041"))
  check("…a parent's copy names the child, on the parent's own number", Boolean(smsD?.Body?.includes("msg-a Name")), JSON.stringify(smsD))
  check("…nothing to someone without a confirmed number", !sent.some((m) => m.To === "+919876500014" && m.Body?.includes("Lab moved")))
  check("…and the numbers are stored sealed", !psql(`select string_agg("to", ' ') from message_outbox where org_id='${orgId}'`).includes("9876500040"))
  await wait(() => rows(`status='sent'`) === "4")
  check("each is recorded sent, with Twilio's SID", rows(`status='sent' and provider_sid is not null`) === "4", rows(`status='sent'`))
  // Delivery reports and STOP.
  const signed = (url, form, token = "e2e-twilio-token") => createHmac("sha1", token).update(url + Object.keys(form).sort().map((k) => k + form[k]).join("")).digest("base64")
  const callback = (path, form, sig) => fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sig ?? signed(`http://localhost:3100${path}`, form) }, body: new URLSearchParams(form) })
  const statusForm = { MessageSid: smsA.sid, MessageStatus: "delivered", AccountSid: "ACe2e" }
  check("a forged delivery report is refused", (await callback("/api/twilio/status/platform", statusForm, "bad")).status === 403 && psql(`select status from message_outbox where provider_sid='${smsA.sid}'`) === "sent")
  check("Twilio's delivery report marks it delivered", (await callback("/api/twilio/status/platform", statusForm)).status === 204 && psql(`select status from message_outbox where provider_sid='${smsA.sid}'`) === "delivered")
  check("…but not from another account's address", (await callback("/api/twilio/status/msg-college", { MessageSid: smsB.sid, MessageStatus: "delivered" }, signed("http://localhost:3100/api/twilio/status/msg-college", { MessageSid: smsB.sid, MessageStatus: "delivered" }, OWN_TOKEN))).status === 204 && psql(`select status from message_outbox where provider_sid='${smsB.sid}'`) === "sent")
  const stop = await callback("/api/twilio/inbound/platform", { From: "+919876500041", Body: " stop " })
  check("replying STOP by SMS turns SMS off", stop.status === 200 && psql(`select sms_on from message_numbers where user_id='${uid("msg-b")}'`) === "f")
  await callback("/api/twilio/inbound/platform", { From: "whatsapp:+919876500040", Body: "STOP" })
  check("…and on WhatsApp turns WhatsApp off, SMS stays", psql(`select sms_on || ',' || whatsapp_on from message_numbers where user_id='${uid("msg-a")}'`) === "true,false")
  check("a forged STOP changes nothing", (await callback("/api/twilio/inbound/platform", { From: "+919876500040", Body: "STOP" }, "bad")).status === 403 && psql(`select sms_on from message_numbers where user_id='${uid("msg-a")}'`) === "t")
  // A person's own choice.
  await a("/me/notifications", { method: "PATCH", body: { events: { "class.notice": false } } })
  await notice("Opted out of notices")
  await new Promise((r) => setTimeout(r, 1500))
  check("someone who turned the event off gets no text", !sent.some((m) => m.To === "+919876500040" && m.Body?.includes("Opted out")))
  await a("/me/notifications", { method: "PATCH", body: { events: { "class.notice": true } } })
  // Retries and Twilio's opt-out code.
  refuse["+919876500040"] = { status: 503, code: null, message: "Service unavailable" }
  await notice("Try again later")
  check("a temporary failure is tried again later", await wait(() => rows(`status='queued' and attempts=1 and error is not null`) === "1"), rows(`status='queued'`))
  delete refuse["+919876500040"]
  psql(`update message_outbox set next_attempt_at = now() where org_id='${orgId}' and status='queued'`)
  const ran = await cron()
  check("…and the cron sends it", ran.texts?.sent >= 1 && sent.some((m) => m.To === "+919876500040" && m.Body?.includes("Try again")), JSON.stringify(ran.texts))
  refuse["+919876500040"] = { status: 400, code: 21610, message: "Attempt to send to unsubscribed recipient" }
  await notice("After they unsubscribed")
  check("Twilio's unsubscribed code fails it and turns SMS off", await wait(() => psql(`select sms_on from message_numbers where user_id='${uid("msg-a")}'`) === "f") && rows(`status='failed' and error_code=21610`) === "1")
  delete refuse["+919876500040"]
  // The allowance on GretLab's account: three students, one each a month.
  await admin("/admin/messaging", { method: "PUT", body: { enabled: true, perStudent: 1, templates: { ...tpl, "class.notice": { sms: "{{org}}: {{title}}. {{body}} {{link}}", contentSid: WA } } } })
  await notice("Past the allowance")
  check("past the month's allowance, messages are skipped, never sent", await wait(() => rows(`status='skipped'`) !== "0") && !sent.some((m) => m.Body?.includes("Past the allowance")), rows(`status='skipped'`))
  check("…and whoever manages billing is told", await wait(() => psql(`select count(*) from notifications where user_id='${uid("msg-o")}' and title like 'This month''s text messages are used up%'`) === "1"))
  await notice("Past it again")
  await new Promise((r) => setTimeout(r, 1500))
  check("…once", psql(`select count(*) from notifications where user_id='${uid("msg-o")}' and title like 'This month''s text messages are used up%'`) === "1")
  check("the platform sees the college's month on Dashboard › Messaging", ((await admin("/admin/messaging")).json.usage ?? []).some((u) => u.slug === "msg-college" && u.skipped > 0 && u.sms > 0))
  const mon = (await admin("/admin/monitoring")).json
  check("Monitoring has a text messages line", mon?.messages?.sentLastDay >= 4 && mon.messages.skippedLastDay >= 1 && !mon.problems.some((p) => p.key === "messages_failing"), JSON.stringify(mon?.messages))
  // Its own account: no allowance.
  await owner(`${O}/messaging`, { method: "PUT", body: { mode: "own", own: { sid: OWN_SID, authToken: "", smsFrom: "+15005550007", whatsappFrom: "" } } })
  await notice("From our own account")
  check("on its own account, the college sends past GretLab's allowance", await wait(() => sent.some((m) => m.account === OWN_SID && m.Body?.includes("From our own account"))))
  check("…from its own sender, with its delivery reports sent to its own address", sent.find((m) => m.Body?.includes("From our own account"))?.StatusCallback === "http://localhost:3100/api/twilio/status/msg-college")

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
    const p = await open("msg-e@example.com", 1440)
    await p.goto(`${BASE}/notifications`)
    await p.getByTestId("text-messages").waitFor({ timeout: 30000 })
    await p.getByLabel("Mobile number").fill("98765 00021")
    await p.getByRole("button", { name: "Text me a code" }).click()
    await p.getByLabel("Code").waitFor({ timeout: 15000 })
    await p.getByLabel("Code").fill(codeIn("+919876500021"))
    await p.getByRole("button", { name: "Confirm" }).click()
    await p.getByTestId("my-number").waitFor({ timeout: 15000 })
    check("a person confirms their number on Notification settings", (await p.getByTestId("my-number").textContent()) === "+919876500021")
    await p.getByRole("switch", { name: "SMS" }).click()
    await p.getByText(/You agreed to these messages/).waitFor({ timeout: 15000 })
    check("…and switches SMS on", psql(`select sms_on from message_numbers where user_id='${uid("msg-e")}'`) === "t")
    await p.screenshot({ path: SHOTS + "messaging-number.png", fullPage: true })
    const phone = await open("msg-e@example.com", 390)
    await phone.goto(`${BASE}/notifications`)
    await phone.getByTestId("my-number").waitFor({ timeout: 30000 })
    check("the section on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    await phone.screenshot({ path: SHOTS + "messaging-number-phone.png", fullPage: true })
    const sp = await open("msg-o@example.com", 1440)
    await sp.goto(`${BASE}${O}/manage/settings`)
    await sp.getByTestId("org-messaging").waitFor({ timeout: 30000 })
    check("Settings has the Text messages card, on the college's own account", await sp.getByRole("radio", { name: "Our own Twilio account" }).isChecked())
    await sp.getByRole("radio", { name: "GretLab's account" }).click()
    await sp.getByRole("button", { name: "Save" }).last().click()
    await sp.getByText("Text message settings saved.").first().waitFor({ timeout: 15000 })
    check("…and switches to GretLab's account from the page", psql(`select messaging->>'mode' from organizations where id='${orgId}'`) === "platform")
    await sp.getByTestId("org-messaging").screenshot({ path: SHOTS + "messaging-org.png" })
    const ap = await open("admin@example.com", 1440)
    await ap.goto(`${BASE}/admin/messaging`)
    await ap.getByTestId("platform-account").waitFor({ timeout: 30000 })
    check("Messaging is in the dashboard's sidebar", await ap.getByRole("link", { name: "Messaging", exact: true }).first().waitFor({ timeout: 15000 }).then(() => true, () => false))
    await ap.screenshot({ path: SHOTS + "messaging-admin.png", fullPage: true })
    // The Notifications pages: SMS and WhatsApp columns.
    await sp.goto(`${BASE}${O}/manage/notifications`)
    await sp.getByTestId("policy-fees.update").waitFor({ timeout: 30000 })
    check("an organization can't text an event the platform hasn't allowed", await sp.getByRole("checkbox", { name: "Fees: SMS" }).isDisabled())
    check("…an event that can't go by text has no box", (await sp.getByLabel("Bus and hostel: not by SMS").count()) === 1)
    await ap.goto(`${BASE}/admin/notifications`)
    await ap.getByTestId("policy-fees.update").waitFor({ timeout: 30000 })
    await ap.getByRole("checkbox", { name: "Fees: SMS" }).click()
    await ap.getByRole("button", { name: "Save" }).click()
    await ap.getByText("Saved.").first().waitFor({ timeout: 15000 })
    check("the platform allows fees by SMS from its page", (await admin("/admin/notifications")).json.events.find((e) => e.event === "fees.update")?.own?.sms === true)
    await ap.screenshot({ path: SHOTS + "messaging-policy-platform.png", fullPage: true })
    await sp.reload()
    await sp.getByTestId("policy-fees.update").waitFor({ timeout: 30000 })
    await sp.getByRole("checkbox", { name: "Fees: SMS" }).click()
    await sp.getByRole("button", { name: "Save" }).click()
    await sp.getByText("Saved.").first().waitFor({ timeout: 15000 })
    check("…and the college switches it on from its own", (await owner(`${O}/notifications`)).json.events.find((e) => e.event === "fees.update")?.own?.sms === true)
    await sp.screenshot({ path: SHOTS + "messaging-policy-org.png", fullPage: true })
    const app = await open("admin@example.com", 390)
    await app.goto(`${BASE}/admin/messaging`)
    await app.getByTestId("platform-account").waitFor({ timeout: 30000 })
    check("Dashboard › Messaging on a phone, without sideways scrolling", await app.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    check("no page errors", errors.length === 0, errors.join(" | "))
  } finally {
    await browser.close()
  }
} finally {
  fake.close()
  cleanup()
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll messaging checks passed")
process.exit(failures ? 1 : 0)
