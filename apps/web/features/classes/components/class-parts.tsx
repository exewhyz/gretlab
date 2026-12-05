"use client"

import type { classOverview } from "@/features/classes/server"
import type { ApiResult } from "@/lib/api/types"

/*
 * A class: one group someone teaches, with everything about it in tabs. Teachers see
 * and act on all of it; students see their side of the same tabs.
 */

export interface Reach {
  kind: "class" | "above" | "narrow" | "org"
  label: string
}

export type Overview = ApiResult<typeof classOverview>

export function ReachChip({ reach }: { reach: Reach }) {
  if (reach.kind === "class") return null
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-body">
      {reach.label}
    </span>
  )
}
