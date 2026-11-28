/**
 * SMS and WhatsApp (Twilio). This part: a person's own number (a code texted from GretLab's
 * account, wrong and expired codes, too many tries, once a minute and five an hour, numbers
 * Twilio refuses), opting in to SMS and WhatsApp (consent recorded), the number sealed at
 * rest, removing it, the activity log, and the Text messages section on a laptop and a phone.
 * A fake Twilio on :3194 knows GretLab's account (ACe2e) and records every message.
 *   node e2e/messaging.mjs http://localhost:3100 /tmp/gretlab-e2e/
 */
import { execFileSync } from "node:child_process"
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
const ACCOUNTS = { ACe2e: "e2e-twilio-token" }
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

const cleanup = () => psql(`delete from users where email like 'msg-%'`)
cleanup()
const people = ["msg-a", "msg-b", "msg-c", "msg-d"]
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
    const p = await open("msg-d@example.com", 1440)
    await p.goto(`${BASE}/notifications`)
    await p.getByTestId("text-messages").waitFor({ timeout: 30000 })
    await p.getByLabel("Mobile number").fill("98765 00020")
    await p.getByRole("button", { name: "Text me a code" }).click()
    await p.getByLabel("Code").waitFor({ timeout: 15000 })
    await p.getByLabel("Code").fill(codeIn("+919876500020"))
    await p.getByRole("button", { name: "Confirm" }).click()
    await p.getByTestId("my-number").waitFor({ timeout: 15000 })
    check("a person confirms their number on Notification settings", (await p.getByTestId("my-number").textContent()) === "+919876500020")
    await p.getByRole("switch", { name: "SMS" }).click()
    await p.getByText(/You agreed to these messages/).waitFor({ timeout: 15000 })
    check("…and switches SMS on", psql(`select sms_on from message_numbers where user_id='${uid("msg-d")}'`) === "t")
    await p.screenshot({ path: SHOTS + "messaging-number.png", fullPage: true })
    const phone = await open("msg-d@example.com", 390)
    await phone.goto(`${BASE}/notifications`)
    await phone.getByTestId("my-number").waitFor({ timeout: 30000 })
    check("the section on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    await phone.screenshot({ path: SHOTS + "messaging-number-phone.png", fullPage: true })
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
