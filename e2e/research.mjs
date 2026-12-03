/**
 * Research records, against a fake OpenAlex (:3193) and Crossref (:3192). This part: the module
 * (colleges and universities, off until switched on), who adds records (teachers, their own; not
 * students), records of every kind and their checks, the DOI lookup (OpenAlex, then Crossref,
 * then neither; only the DOI ever sent), a DOI recorded once, co-authors sharing one record, a
 * teacher's edit sending a verified record back, deleting, the activity log, and the page on a
 * laptop and a phone.
 *   node e2e/research.mjs http://localhost:3100 /tmp/gretlab-e2e/
 */
import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { createServer } from "node:http"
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

// ---------- a fake OpenAlex and Crossref, remembering every request
const asked = []
const OPENALEX = {
  "10.1145/3368089.3409758": {
    doi: "https://doi.org/10.1145/3368089.3409758",
    title: "Deep learning for code review",
    publication_year: 2024,
    type: "article",
    type_crossref: "journal-article",
    primary_location: { source: { display_name: "Journal of Systems and Software", issn_l: "0164-1212", type: "journal" } },
    authorships: [{ author: { display_name: "Res Teacher One" } }, { author: { display_name: "Someone Elsewhere" } }],
    cited_by_count: 42,
  },
}
const CROSSREF = {
  "10.1007/978-3-030-58452-8_12": {
    DOI: "10.1007/978-3-030-58452-8_12",
    type: "book-chapter",
    title: ["Teaching programming at scale"],
    "container-title": ["Lecture Notes in Computer Science"],
    ISBN: ["9783030584511"],
    issued: { "date-parts": [[2023, 9, 1]] },
    author: [{ given: "Res", family: "Teacher Two" }],
    "is-referenced-by-count": 7,
  },
}
const fake = (port, handler) =>
  new Promise((resolve) => {
    const server = createServer((req, res) => {
      asked.push({ port, url: req.url, headers: req.headers })
      const body = handler(decodeURIComponent(req.url ?? ""))
      res.writeHead(body ? 200 : 404, { "content-type": "application/json" })
      res.end(JSON.stringify(body ?? { error: "not found" }))
    })
    server.listen(port, "127.0.0.1", () => resolve(server))
  })
const servers = await Promise.all([
  fake(3193, (url) => OPENALEX[url.replace(/^\/works\/doi:/, "")]),
  fake(3192, (url) => {
    const work = CROSSREF[url.replace(/^\/works\//, "")]
    return work ? { message: work } : null
  }),
])

const cleanup = () => {
  psql(`delete from organizations where slug in ('res-college','res-co')`)
  psql(`delete from users where email like 'res-%'`)
}
cleanup()
psql(`insert into users(email,name,role) values ('admin@example.com','Admin','admin') on conflict (email) do nothing`)
const people = ["res-o", "res-t1", "res-t2", "res-s", "res-rc"]
for (const h of people) psql(`insert into users(email,name,role,handle) values ('${h}@example.com','${h === "res-t1" ? "Res Teacher One" : h === "res-t2" ? "Res Teacher Two" : h + " Name"}','student','${h}')`)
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
await admin("/admin/organizations", { body: { name: "Res College", slug: "res-college", type: "college", ownerEmail: "res-o@example.com" } })
await admin("/admin/organizations", { body: { name: "Res Co", slug: "res-co", type: "company", ownerEmail: "res-o@example.com" } })
const O = "/orgs/res-college", R = `${O}/research`
const orgId = psql(`select id from organizations where slug='res-college'`)
const [owner, t1, t2, student, rc] = await Promise.all(people.map((h) => client(`${h}@example.com`)))
for (const h of ["res-t1", "res-t2", "res-s", "res-rc"]) psql(`insert into org_members(org_id,user_id,status,joined_via) values ('${orgId}','${uid(h)}','active','created')`)

try {
  // ---------- the module and who adds records
  check("research records are off until switched on", (await t1(`${R}/mine`)).status === 404)
  check("a company can't switch them on", (await owner("/orgs/res-co", { method: "PATCH", body: { modules: { research: true } } })).json?.error?.code === "module_unavailable")
  check("a college can", (await owner(O, { method: "PATCH", body: { modules: { research: true } } })).status === 200)
  const teaching = (await owner(`${O}/roles`, { body: { name: "Lecturer", permissions: ["teaching.log"] } })).json
  for (const h of ["res-t1", "res-t2"]) await owner(`${O}/members/${uid(h)}/roles`, { body: { roleId: teaching.id } })
  check("a teacher opens their records", (await t1(`${R}/mine`)).json?.can?.own === true)
  check("a student can't", (await student(`${R}/mine`)).status === 403)

  // ---------- the DOI lookup
  const found = (await t1(`${R}/lookup?doi=${encodeURIComponent("https://doi.org/10.1145/3368089.3409758")}`)).json
  check("a DOI is looked up in OpenAlex, pasted as a link", found?.result === "found" && found.work?.title === "Deep learning for code review" && found.work.kind === "journal" && found.work.citations === 42 && found.doi === "10.1145/3368089.3409758", JSON.stringify(found).slice(0, 300))
  const chapter = (await t1(`${R}/lookup?doi=10.1007/978-3-030-58452-8_12`)).json
  check("…and in Crossref when OpenAlex doesn't know it", chapter?.result === "found" && chapter.work?.kind === "chapter" && chapter.work.isbn === "9783030584511", JSON.stringify(chapter).slice(0, 300))
  check("…a DOI neither knows is said so", (await t1(`${R}/lookup?doi=10.5555/nothing.here`)).json?.result === "missing")
  check("…and something that isn't a DOI is refused", (await t1(`${R}/lookup?doi=hello`)).json?.error?.code === "bad_doi")
  check("only the DOI is ever sent: no names, no email", asked.length >= 4 && asked.every((a) => /^\/works\/(doi:)?10\./.test(decodeURIComponent(a.url)) && !JSON.stringify(a.headers).includes("@") && !decodeURIComponent(a.url).includes("Res")), JSON.stringify(asked.map((a) => a.url)))

  // ---------- records of every kind
  const paper = (await t1(`${R}/mine`, { body: { kind: "journal", title: "Deep learning for code review", year: 2024, doi: "10.1145/3368089.3409758", venue: "Journal of Systems and Software", indexed: ["scopus", "ugc_care"], authors: ["Res Teacher One", "Res Teacher Two"], coAuthors: [uid("res-t2")] } })).json
  check("a teacher adds a journal article, waiting to be verified", paper?.status === "submitted" && paper.doi === "10.1145/3368089.3409758", JSON.stringify(paper).slice(0, 200))
  check("a DOI is recorded once in the college", (await t2(`${R}/mine`, { body: { kind: "journal", title: "The same paper", doi: "https://doi.org/10.1145/3368089.3409758" } })).json?.error?.code === "duplicate_doi")
  const t2mine = (await t2(`${R}/mine`)).json
  check("a co-author sees the shared record among theirs", t2mine?.records?.length === 1 && t2mine.records[0].id === paper.id && t2mine.records[0].people.length === 2, JSON.stringify(t2mine?.records).slice(0, 200))
  check("a co-author must be a member here", (await t1(`${R}/mine`, { body: { kind: "book", title: "A book", coAuthors: [uid("res-o").replace(/.$/, "0")] } })).json?.error?.code === "bad_coauthor")
  const patent = await t1(`${R}/mine`, { body: { kind: "patent", title: "A judging sandbox", year: 2025, details: { number: "202541012345", status: "published", filedOn: "2025-01-10", publishedOn: "2025-07-04" } } })
  check("a patent with its number, status and dates", patent.status === 200 && patent.json.details.status === "published", JSON.stringify(patent.json).slice(0, 200))
  check("a project needs its funding agency", (await t1(`${R}/mine`, { body: { kind: "project", title: "AI tutor", details: { agency: "", agencyType: "government", role: "pi" } } })).status === 400)
  const project = await t1(`${R}/mine`, { body: { kind: "project", title: "AI tutor for programming", year: 2024, details: { agency: "DST SERB", agencyType: "government", role: "pi", sanctioned: 2500000, startsOn: "2024-06-01", received: { "2024-25": 1500000, "2025-26": 600000 } } } })
  check("a funded project with the money received by financial year", project.status === 200 && project.json.details.received["2024-25"] === 1500000)
  check("money must be by financial year", (await t1(`${R}/mine`, { body: { kind: "consultancy", title: "Code audit", details: { client: "Acme", received: { "last year": 5 } } } })).status === 400)
  check("consultancy and a PhD scholar", (await t1(`${R}/mine`, { body: { kind: "consultancy", title: "Code audit for Acme", year: 2025, details: { client: "Acme", received: { "2025-26": 300000 } } } })).status === 200 && (await t1(`${R}/mine`, { body: { kind: "phd", title: "Program repair with LLMs", details: { scholar: "R. Kumar", status: "registered", registeredOn: "2024-08-01" } } })).status === 200)
  check("a student can't add one", (await student(`${R}/mine`, { body: { kind: "book", title: "Mine" } })).status === 403)

  // ---------- editing and deleting
  psql(`update research_outputs set status='verified', verified_at=now() where id='${paper.id}'`)
  check("a verified record can't be deleted by its author", (await t1(`${R}/records/${paper.id}`, { method: "DELETE" })).json?.error?.code === "verified")
  const edited = (await t2(`${R}/records/${paper.id}`, { method: "PUT", body: { kind: "journal", title: "Deep learning for code review (extended)", year: 2024, doi: "10.1145/3368089.3409758", authors: ["Res Teacher One", "Res Teacher Two"], coAuthors: [uid("res-t1")] } })).json
  check("a co-author's change to a verified record sends it back to the research cell", edited?.status === "submitted" && edited.title.endsWith("(extended)"), JSON.stringify(edited).slice(0, 200))
  check("…keeping both teachers on it", psql(`select count(*) from research_authors where output_id='${paper.id}'`) === "2")
  check("someone not on a record can't change it", (await student(`${R}/records/${patent.json.id}`, { method: "PUT", body: { kind: "patent", title: "x", details: { status: "filed" } } })).status === 403 && (await t2(`${R}/records/${patent.json.id}`, { method: "DELETE" })).status === 404)
  check("its author deletes one waiting to be verified", (await t1(`${R}/records/${patent.json.id}`, { method: "DELETE" })).status === 200)
  check("every change is in the activity log", Number(psql(`select count(*) from audit_log where org_id='${orgId}' and action='research.record'`)) >= 6)

  // ---------- the research cell
  const cellRole = (await owner(`${O}/roles`, { body: { name: "Research cell", permissions: ["research.manage"] } })).json
  await owner(`${O}/members/${uid("res-rc")}/roles`, { body: { roleId: cellRole.id } })
  check("a teacher can't open the research cell", (await t1(R)).status === 403)
  const queue = (await rc(R)).json
  check("the research cell sees every record, those waiting first", queue?.total === 4 && queue.counts.submitted === 4 && queue.items.every((r) => r.status === "submitted"), JSON.stringify(queue?.counts))
  check("…and searches them by an author's name", (await rc(`${R}?q=${encodeURIComponent("Teacher Two")}`)).json?.total === 1)
  check("…or filters by kind", (await rc(`${R}?kind=project`)).json?.items?.[0]?.title === "AI tutor for programming")
  check("a teacher can't verify", (await t1(`${R}/records/${paper.id}/review`, { body: { action: "verify" } })).status === 403)
  const verified = (await rc(`${R}/records/${paper.id}/review`, { body: { action: "verify" } })).json
  check("the research cell verifies a record", verified?.status === "verified" && Boolean(verified.verifiedAt))
  check("…and both authors are told", psql(`select count(*) from notifications where kind='research' and title like 'Verified:%' and user_id in ('${uid("res-t1")}','${uid("res-t2")}')`) === "2")
  check("returning needs a note", (await rc(`${R}/records/${project.json.id}/review`, { body: { action: "return", note: "" } })).status === 400)
  const back = (await rc(`${R}/records/${project.json.id}/review`, { body: { action: "return", note: "Attach the sanction letter." } })).json
  check("…and a record returned carries it to its author", back?.status === "returned" && psql(`select body from notifications where kind='research' and title like 'Returned:%' and user_id='${uid("res-t1")}'`) === "Attach the sanction letter.")
  check("the author sees why on their page", (await t1(`${R}/mine`)).json?.records?.find((r) => r.id === project.json.id)?.note === "Attach the sanction letter.")
  const cellEdit = (await rc(`${R}/records/${paper.id}`, { method: "PUT", body: { kind: "journal", title: "Deep learning for code review (extended)", year: 2024, doi: "10.1145/3368089.3409758", indexed: ["scopus"], authors: ["Res Teacher One", "Res Teacher Two"] } })).json
  check("the research cell's edit keeps it verified and keeps its authors", cellEdit?.status === "verified" && psql(`select count(*) from research_authors where output_id='${paper.id}'`) === "2", JSON.stringify(cellEdit).slice(0, 200))
  const csvRes = await fetch(`${BASE}/api/v1${R}?format=csv&status=verified`, { headers: { cookie: `next-auth.session-token=${await session("res-rc@example.com")}` } })
  const csvText = await csvRes.text()
  check("the list downloads as CSV, filtered", csvRes.status === 200 && csvText.split("\r\n").filter(Boolean).length === 2 && csvText.includes('"Deep learning for code review (extended)"') && csvText.includes("Res Teacher One; Res Teacher Two"), csvText.slice(0, 300))
  check("reviews and downloads are in the activity log", psql(`select count(*) from audit_log where org_id='${orgId}' and action in ('research.review','research.export')`) === "3")

  // ---------- citation counts
  OPENALEX["10.1145/3368089.3409758"].cited_by_count = 50
  check("a teacher can't refresh citations", (await t1(`${R}/citations`, { method: "POST" })).status === 403)
  const citeJob = (await rc(`${R}/citations`, { method: "POST" })).json?.job
  let cited = null
  for (let i = 0; i < 80 && !cited; i++) {
    await new Promise((r) => setTimeout(r, 250))
    const j = (await rc(`/jobs/${citeJob}`)).json
    if (j?.status === "done" || j?.status === "failed") cited = j
  }
  check("the research cell refreshes every DOI's citations in the background", cited?.status === "done" && cited.result?.summary === "1 citation count refreshed.", JSON.stringify(cited).slice(0, 300))
  check("…the count as OpenAlex now gives it", psql(`select citations from research_outputs where id='${paper.id}'`) === "50")
  // Counts read 40 days ago, and no refresh this week: the cron queues one, once.
  psql(`update research_outputs set citations_at = now() - interval '40 days' where org_id='${orgId}'`)
  psql(`delete from jobs where org_id='${orgId}' and kind='research.citations'`)
  const cron = async () => (await (await fetch(`${BASE}/api/cron/outbox`, { method: "POST", headers: { authorization: "Bearer e2e-cron-secret-0123456789" } })).json().catch(() => null))?.citations
  const queued = await cron()
  check("the weekly cron refreshes counts over 30 days old, with nobody's name on the job", queued >= 1 && psql(`select count(*) from jobs where org_id='${orgId}' and kind='research.citations' and created_by is null`) === "1", String(queued))
  await cron()
  check("…once a week", psql(`select count(*) from jobs where org_id='${orgId}' and kind='research.citations'`) === "1")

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
    const p = await open("res-t2@example.com", 1440)
    await p.goto(`${BASE}${O}/manage/research/mine`)
    await p.getByTestId("research-record").first().waitFor({ timeout: 30000 })
    check("My research is in a teacher's sidebar", await p.getByRole("link", { name: "My research", exact: true }).first().isVisible())
    await p.getByRole("button", { name: "Add a record" }).click()
    const sheet = p.getByTestId("research-sheet")
    await sheet.getByLabel("Kind").selectOption("chapter")
    await sheet.getByLabel("DOI (optional)").fill("10.1007/978-3-030-58452-8_12")
    await sheet.getByRole("button", { name: "Look it up" }).click()
    await p.getByTestId("doi-note").waitFor({ timeout: 15000 })
    check("looking a DOI up fills the form", (await sheet.getByLabel("Title").inputValue()) === "Teaching programming at scale")
    await sheet.getByRole("button", { name: "Save" }).click()
    await p.getByText("Teaching programming at scale").first().waitFor({ timeout: 15000 })
    check("a chapter is added from the page", psql(`select kind||'/'||isbn from research_outputs where org_id='${orgId}' and doi='10.1007/978-3-030-58452-8_12'`) === "chapter/9783030584511")
    await p.getByTestId("research-record").filter({ hasText: "Deep learning for code review" }).getByRole("button", { name: "Edit" }).click()
    await p.getByTestId("research-sheet").getByRole("button", { name: "Save" }).click()
    await p.getByTestId("research-sheet").waitFor({ state: "detached", timeout: 15000 })
    check("a co-author's save from the page keeps everyone on the record", psql(`select count(*) from research_authors where output_id='${paper.id}'`) === "2")
    await p.screenshot({ path: SHOTS + "research-mine.png", fullPage: true })
    const cp = await open("res-rc@example.com", 1440)
    await cp.goto(`${BASE}${O}/manage/research`)
    await cp.getByTestId("research-review").first().waitFor({ timeout: 30000 })
    check("Research is in the research cell's sidebar", await cp.getByRole("link", { name: "Research", exact: true }).first().isVisible())
    await cp.getByTestId("research-review").filter({ hasText: "Teaching programming at scale" }).getByRole("button", { name: "Return" }).click()
    await cp.getByRole("dialog").getByLabel("What to fix").fill("Add the ISBN of the volume.")
    await cp.getByRole("button", { name: "Return it" }).click()
    await cp.getByRole("dialog").waitFor({ state: "hidden", timeout: 15000 })
    check("the research cell returns a record from the page", psql(`select status||'/'||note from research_outputs where org_id='${orgId}' and doi='10.1007/978-3-030-58452-8_12'`) === "returned/Add the ISBN of the volume.")
    await cp.getByTestId("research-review").filter({ hasText: "Code audit for Acme" }).getByRole("button", { name: "Verify" }).click()
    await cp.getByText("Verified.").first().waitFor({ timeout: 15000 })
    check("…and verifies one", psql(`select status from research_outputs where org_id='${orgId}' and title='Code audit for Acme'`) === "verified")
    await cp.screenshot({ path: SHOTS + "research-cell.png", fullPage: true })
    const phone = await open("res-t1@example.com", 390)
    await phone.goto(`${BASE}${O}/manage/research/mine`)
    await phone.getByTestId("research-record").first().waitFor({ timeout: 30000 })
    check("the page on a phone, without sideways scrolling", await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    await phone.screenshot({ path: SHOTS + "research-mine-phone.png", fullPage: true })
    check("no page errors", errors.length === 0, errors.join(" | "))
  } finally {
    await browser.close()
  }
} finally {
  cleanup()
  for (const s of servers) s.close()
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll research checks passed")
process.exit(failures ? 1 : 0)
