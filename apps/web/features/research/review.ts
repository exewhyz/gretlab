import {
  getDb,
  researchAuthors,
  researchOutputs,
  sql,
  users,
  type User,
} from "@workspace/db"
import { RESEARCH_KIND_LABEL, RESEARCH_KINDS } from "@workspace/judge"
import { z } from "zod"

import { notify } from "@/features/notifications/server"
import { writeAudit } from "@/features/orgs/server"
import { ApiError, notFound } from "@/lib/api/route"
import { likeTerm, paged, type PageQuery } from "@/lib/api/paging"
import { orgPages } from "@/lib/paths"

import type { reviewSchema } from "./schemas"
import { peopleOn, researchContext } from "./server"

/*
 * The research cell (Manage › Research): every record of the organization, waiting ones first,
 * filtered and searched in SQL a page at a time; verifying them, or returning them with a note
 * (everyone on the record is told); and the list as CSV.
 */

const { and, asc, desc, eq, sql: raw } = { ...sql, sql: sql.sql }

export const researchQuerySchema = z.object({
  kind: z.enum(RESEARCH_KINDS).optional(),
  status: z.enum(["submitted", "verified", "returned"]).optional(),
  year: z.coerce.number().int().min(1950).max(2100).optional(),
})

async function cell(slug: string, user: User, write: boolean) {
  const r = await researchContext(slug, user)
  if (!(write ? r.can.verify : r.can.view))
    throw new ApiError(
      403,
      "forbidden",
      "The research cell's pages aren't part of your role."
    )
  return r
}

function whereOf(
  orgId: string,
  q: z.infer<typeof researchQuerySchema>,
  text?: string
) {
  return and(
    eq(researchOutputs.orgId, orgId),
    q.kind ? eq(researchOutputs.kind, q.kind) : undefined,
    q.status ? eq(researchOutputs.status, q.status) : undefined,
    q.year ? eq(researchOutputs.year, q.year) : undefined,
    text
      ? raw`(${researchOutputs.title} ilike ${likeTerm(text)}
          or coalesce(${researchOutputs.doi}, '') ilike ${likeTerm(text)}
          or exists (select 1 from ${researchAuthors} a join ${users} u on u.id = a.user_id
            where a.output_id = ${researchOutputs.id}
              and (u.name ilike ${likeTerm(text)} or u.email ilike ${likeTerm(text)})))`
      : undefined
  )
}

/** Every record, 50 a page: those waiting first (oldest first), then the newest changed. */
export async function listResearch(
  slug: string,
  user: User,
  query: PageQuery & z.infer<typeof researchQuerySchema>
) {
  const { ctx, can } = await cell(slug, user, false)
  const db = getDb()
  const where = whereOf(ctx.org.id, query, query.q)
  const [page, counts] = await Promise.all([
    paged({
      page: query.page ?? 1,
      perPage: 50,
      count: async () =>
        (
          await db
            .select({ n: raw<number>`count(*)::int` })
            .from(researchOutputs)
            .where(where)
        )[0]!.n,
      rows: (limit, offset) =>
        db
          .select()
          .from(researchOutputs)
          .where(where)
          .orderBy(
            raw`(${researchOutputs.status} = 'submitted') desc`,
            raw`case when ${researchOutputs.status} = 'submitted' then ${researchOutputs.updatedAt} end asc`,
            desc(researchOutputs.updatedAt)
          )
          .limit(limit)
          .offset(offset),
    }),
    db
      .select({
        status: researchOutputs.status,
        n: raw<number>`count(*)::int`,
      })
      .from(researchOutputs)
      .where(eq(researchOutputs.orgId, ctx.org.id))
      .groupBy(researchOutputs.status),
  ])
  const people = await peopleOn(page.items.map((r) => r.id))
  const n = (s: string) => counts.find((c) => c.status === s)?.n ?? 0
  return {
    ...page,
    can,
    counts: {
      submitted: n("submitted"),
      verified: n("verified"),
      returned: n("returned"),
    },
    items: page.items.map((r) => ({
      ...r,
      kindLabel: RESEARCH_KIND_LABEL[r.kind],
      people: people.get(r.id) ?? [],
    })),
  }
}

/** Verifies a record, or returns it with a note; everyone on it is told. */
export async function reviewOutput(
  slug: string,
  user: User,
  id: string,
  input: z.infer<typeof reviewSchema>
) {
  const { ctx } = await cell(slug, user, true)
  if (!z.uuid().safeParse(id).success) throw notFound("Record not found")
  const db = getDb()
  const [row] = await db
    .update(researchOutputs)
    .set(
      input.action === "verify"
        ? {
            status: "verified",
            note: "",
            verifiedBy: user.id,
            verifiedAt: new Date(),
          }
        : {
            status: "returned",
            note: input.note,
            verifiedBy: null,
            verifiedAt: null,
          }
    )
    .where(
      and(eq(researchOutputs.id, id), eq(researchOutputs.orgId, ctx.org.id))
    )
    .returning()
  if (!row) throw notFound("Record not found")
  const on = await db
    .select({ userId: researchAuthors.userId })
    .from(researchAuthors)
    .where(eq(researchAuthors.outputId, id))
    .orderBy(asc(researchAuthors.position))
  const title = row.title.length > 80 ? `${row.title.slice(0, 77)}…` : row.title
  await notify(
    on.map((a) => a.userId).filter((u) => u !== user.id),
    {
      kind: "research",
      orgId: ctx.org.id,
      href: orgPages(ctx.org.slug).manage("/research/mine"),
      ...(input.action === "verify"
        ? {
            title: `Verified: ${title}`,
            body: "It now counts in the college's figures.",
          }
        : { title: `Returned: ${title}`, body: input.note }),
    }
  )
  await writeAudit(
    ctx,
    "research.review",
    `${input.action === "verify" ? "Verified" : "Returned"} ${RESEARCH_KIND_LABEL[row.kind].toLowerCase()}: ${row.title.slice(0, 120)}`
  )
  return row
}

/** The filtered list as CSV, every row (records number in the thousands at most). */
export async function researchCsv(
  slug: string,
  user: User,
  query: { q?: string } & z.infer<typeof researchQuerySchema>
) {
  const { ctx } = await cell(slug, user, false)
  const rows = await getDb()
    .select()
    .from(researchOutputs)
    .where(whereOf(ctx.org.id, query, query.q))
    .orderBy(desc(researchOutputs.year), asc(researchOutputs.title))
  const people = await peopleOn(rows.map((r) => r.id))
  const cell_ = (v: unknown) => {
    let text = v === null || v === undefined ? "" : String(v)
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return `"${text.replaceAll('"', '""')}"`
  }
  const money = (d: Record<string, unknown>) =>
    Object.entries((d.received ?? {}) as Record<string, number>)
      .map(([y, a]) => `${y}: ${a}`)
      .join("; ")
  const lines: unknown[][] = [
    [
      "Kind",
      "Title",
      "Year",
      "Status",
      "Our people",
      "Authors as published",
      "Venue",
      "DOI",
      "ISSN",
      "ISBN",
      "Indexed",
      "Citations",
      "Details",
      "Received (₹ by financial year)",
      "Evidence",
    ],
    ...rows.map((r) => {
      const d = r.details
      const details =
        r.kind === "patent"
          ? `${d.status ?? ""} ${d.number ?? ""}`.trim()
          : r.kind === "project"
            ? `${d.agency ?? ""} (${d.agencyType ?? ""}, ${d.role ?? ""}), sanctioned ${d.sanctioned ?? 0}`
            : r.kind === "consultancy"
              ? String(d.client ?? "")
              : r.kind === "phd"
                ? `${d.scholar ?? ""}, ${d.status ?? ""}`
                : ""
      return [
        RESEARCH_KIND_LABEL[r.kind],
        r.title,
        r.year ?? "",
        r.status,
        (people.get(r.id) ?? []).map((p) => p.name).join("; "),
        r.authors.join("; "),
        r.venue,
        r.doi ?? "",
        r.issn,
        r.isbn,
        r.indexed.join("; "),
        r.citations ?? "",
        details,
        money(d),
        r.evidence,
      ]
    }),
  ]
  await writeAudit(
    ctx,
    "research.export",
    `Downloaded ${rows.length} research records`
  )
  return {
    filename: `research-records.csv`,
    body: lines.map((l) => l.map(cell_).join(",")).join("\r\n") + "\r\n",
  }
}
