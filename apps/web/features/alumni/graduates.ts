import { getDb, sql } from "@workspace/db"

/*
 * Graduates become alumni (the owner's decisions, 4 December 2026): in the same transaction that
 * marks them graduated, with the academic year's passing year and the name of the top group above
 * the class they left. Recorded whether or not the Alumni module is on, so the register is whole
 * when it's switched on. Imports nothing from other features: records and promotion call it.
 */

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0]

export async function recordGraduates(
  tx: Tx,
  orgId: string,
  yearEndsOn: string,
  people: { userId: string; groupId: string | null }[]
) {
  if (people.length === 0) return
  const q = sql.sql
  await tx.execute(q`
    with start as (
      select p.u, p.g from unnest(${q.param(people.map((p) => p.userId))}::uuid[],
        ${q.param(people.map((p) => p.groupId))}::uuid[]) as p(u, g)
    ),
    tops as (
      select s.u, (
        with recursive chain as (
          select id, parent_id, name from org_groups where id = s.g
          union all
          select g.id, g.parent_id, g.name from chain join org_groups g on g.id = chain.parent_id
        )
        select name from chain where parent_id is null limit 1
      ) as branch
      from start s
    )
    insert into alumni (org_id, user_id, passing_year, branch, source)
    select ${orgId}, t.u, ${Number(yearEndsOn.slice(0, 4))}, coalesce(t.branch, ''), 'graduated'
    from tops t
    on conflict (org_id, user_id) do update
      set passing_year = excluded.passing_year, branch = excluded.branch
      where alumni.source = 'graduated'`)
}
