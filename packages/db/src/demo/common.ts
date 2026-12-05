import { createHash, randomBytes } from "node:crypto"

import { and, eq, inArray, sql } from "drizzle-orm"

import { auditLog, notifications, orgApiKeys, orgInvites, orgRoles, organizations, referralCodes, subscriptions, users } from "../index.ts"
import { ACCOUNTS, at, db, insertAll, int, pick } from "./shared.ts"

/*
 * What every demo organization has, whatever its kind: a plan record (custom, with no limits,
 * as organizations from before billing have), an invite link, an activity log, and for the
 * accounts printed at the end, a bell with a few notifications. The school gets an API key
 * (its secret is thrown away: nobody can use it), and every owner their referral code.
 */

const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
const code = () => Array.from(randomBytes(8), (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join("")

const ACTIVITY = [
  ["org.settings", "Changed the organization's settings: modules"],
  ["group.create", "Made a group"],
  ["invite.create", "Made an invite link"],
  ["role.assign", "Gave a role"],
  ["member.approve", "Approved a request to join"],
  ["notice.create", "Posted a notice"],
  ["assignment.publish", "Published an assignment"],
  ["attendance.take", "Took a register"],
] as const

export async function buildCommon(slugs: string[]) {
  const orgs = await db.select({ id: organizations.id, slug: organizations.slug, name: organizations.name }).from(organizations).where(inArray(organizations.slug, slugs))
  const owners = (await db.execute(sql`
    select distinct on (r.org_id) r.org_id, u.id, u.name, u.email from role_assignments ra
    join org_roles r on r.id = ra.role_id join users u on u.id = ra.user_id
    where r.system_key = 'owner' and r.org_id = any(${sql.param(orgs.map((o) => o.id))}::uuid[])
    order by r.org_id, u.created_at`)) as unknown as { org_id: string; id: string; name: string; email: string }[]
  const ownerOf = (orgId: string) => owners.find((o) => o.org_id === orgId)!

  await insertAll(subscriptions, orgs.map((o) => ({ orgId: o.id, status: "custom", notes: "Demo organization: no plan limits.", updatedAt: at(-100) })))

  const members = await db.select({ id: orgRoles.id, orgId: orgRoles.orgId }).from(orgRoles).where(and(inArray(orgRoles.orgId, orgs.map((o) => o.id)), eq(orgRoles.systemKey, "member")))
  await insertAll(orgInvites, orgs.map((o) => ({ orgId: o.id, token: randomBytes(18).toString("base64url"), label: "New members", roleId: members.find((m) => m.orgId === o.id)?.id ?? null, maxUses: 200, uses: int(3, 40), expiresAt: at(30), createdBy: ownerOf(o.id).id, createdAt: at(-20) })))

  await insertAll(auditLog, orgs.flatMap((o) => {
    const owner = ownerOf(o.id)
    return ACTIVITY.map(([action, summary], i) => ({ orgId: o.id, actorId: owner.id, actorLabel: `${owner.name} <${owner.email}>`, action, category: action.split(".")[0]!, summary, detail: {}, ip: "", userAgent: "", support: false, createdAt: at(-60 + i * 7, int(9, 17)) }))
  }))

  const school = orgs.find((o) => o.slug === "greenwood")
  if (school) {
    const secret = `glk_${randomBytes(5).toString("hex")}_${randomBytes(24).toString("base64url")}`
    await db.insert(orgApiKeys).values({ orgId: school.id, name: "Timetable display in the staff room", prefix: secret.split("_")[1]!, hash: createHash("sha256").update(secret).digest("hex"), permissions: ["org.members.view"], createdBy: ownerOf(school.id).id, lastUsedAt: at(-1, 8), createdAt: at(-45) })
  }

  await insertAll(referralCodes, owners.map((o) => ({ code: code(), kind: "personal" as const, ownerId: o.id, createdAt: at(-90) })))

  // The bell, for the accounts printed at the end.
  const people = await db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.email, ACCOUNTS.map((a) => a.email)))
  const bell = [
    { kind: "notice", title: "New notice", body: "Check the notice board for this week's timings.", href: "/home" },
    { kind: "event_update", title: "An event you're going to has moved", body: "It now starts an hour later.", href: "/calendar" },
    { kind: "marks", title: "Your marks are out", body: "See your results.", href: "/home" },
  ]
  await insertAll(notifications, people.flatMap((p) => bell.slice(0, int(1, 3)).map((b, i) => ({ userId: p.id, ...b, readAt: i === 0 ? at(-1) : null, createdAt: at(-i * 2 - 1, int(8, 18)) }))).concat(
    people.slice(0, 1).map((p) => ({ userId: p.id, kind: pick(["notice"]), title: "Welcome to the demo", body: "Everything here is example data.", href: "/home", readAt: null, createdAt: at(0, 7) }))
  ))
  console.log(`  every demo organization: a plan record, an invite link, ${orgs.length * ACTIVITY.length} activity entries; ${people.length} accounts' notifications`)
}
