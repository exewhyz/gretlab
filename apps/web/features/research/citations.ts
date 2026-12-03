import { getDb, researchOutputs, sql, type User } from "@workspace/db"

import { enqueue, kickJobs } from "@/features/jobs/server"
import { writeAudit } from "@/features/orgs/server"
import { ApiError } from "@/lib/api/route"

import { citationsOf } from "./lookup"
import { researchContext } from "./server"

/*
 * Citation counts (NIRF's quality of publications reads them), refreshed from OpenAlex or Crossref
 * by a background job (`research.citations`): 30 DOIs a step, 6 asked at once, in id order. The
 * research cell starts one for every DOI; the cron starts one a week for each organization with
 * counts over 30 days old. A DOI neither service answers keeps its count and is tried next time.
 */

const { and, asc, eq, gt, isNotNull, sql: raw } = { ...sql, sql: sql.sql }

export const CITATION_STEP = 30
const AT_ONCE = 6

const stale = (days: number) =>
  days === 0
    ? undefined
    : raw`(${researchOutputs.citationsAt} is null
        or ${researchOutputs.citationsAt} < now() - make_interval(days => ${days}))`

/** One step: the next records with a DOI after `after`, their counts read and saved. */
export async function refreshCitationsPart(
  orgId: string,
  after: string | null,
  minAgeDays: number,
  size = CITATION_STEP
) {
  const db = getDb()
  const where = and(
    eq(researchOutputs.orgId, orgId),
    isNotNull(researchOutputs.doi),
    stale(minAgeDays)
  )
  const [rows, [count]] = await Promise.all([
    db
      .select({ id: researchOutputs.id, doi: researchOutputs.doi })
      .from(researchOutputs)
      .where(and(where, after ? gt(researchOutputs.id, after) : undefined))
      .orderBy(asc(researchOutputs.id))
      .limit(size),
    db
      .select({ n: raw<number>`count(*)::int` })
      .from(researchOutputs)
      .where(where),
  ])
  let updated = 0
  for (let i = 0; i < rows.length; i += AT_ONCE) {
    const counts = await Promise.all(
      rows.slice(i, i + AT_ONCE).map(async (r) => ({
        id: r.id,
        citations: await citationsOf(r.doi!),
      }))
    )
    for (const c of counts) {
      if (c.citations === null) continue
      await db
        .update(researchOutputs)
        .set({ citations: c.citations, citationsAt: new Date() })
        .where(eq(researchOutputs.id, c.id))
      updated++
    }
  }
  return {
    seen: rows.length,
    updated,
    total: count?.n ?? 0,
    next: rows.at(-1)?.id ?? after,
    done: rows.length < size,
  }
}

/** The research cell refreshes every DOI's count now. */
export async function startCitationRefresh(slug: string, user: User) {
  const { ctx, can } = await researchContext(slug, user)
  if (!can.verify)
    throw new ApiError(
      403,
      "forbidden",
      "Refreshing citations is the research cell's."
    )
  const job = await enqueue(getDb(), {
    kind: "research.citations",
    orgId: ctx.org.id,
    userId: user.id,
    input: { minAgeDays: 0 },
  })
  kickJobs()
  await writeAudit(ctx, "research.citations", "Refreshed citation counts")
  return { job }
}

/**
 * From the cron: a refresh for each organization with counts over 30 days old (or never read),
 * unless one ran for it in the last week. Returns how many were queued.
 */
export async function queueWeeklyCitations() {
  const orgs = await getDb().execute<{ org_id: string }>(raw`
    select distinct o.org_id from research_outputs o
    where o.doi is not null
      and (o.citations_at is null or o.citations_at < now() - interval '30 days')
      and not exists (
        select 1 from jobs j where j.kind = 'research.citations' and j.org_id = o.org_id
          and j.created_at > now() - interval '7 days')`)
  for (const { org_id } of orgs)
    await enqueue(getDb(), {
      kind: "research.citations",
      orgId: org_id,
      userId: null,
      input: { minAgeDays: 30 },
    })
  return orgs.length
}
