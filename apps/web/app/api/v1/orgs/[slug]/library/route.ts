import { route, ApiError } from "@/lib/api/route"
import { orgLibrary, orgLibraryPage } from "@/features/library/org"
import { libraryQuerySchema } from "@/features/library/server"

/**
 * The college's library: its own content and what the platform shares with it. With ?page, a
 * page of one kind, filtered in the database; without, everything at once.
 */
export const GET = route({ access: "user" }, ({ user, params, query }) => {
  if (!query.get("page")) return orgLibrary(params.slug ?? "", user)
  const f = libraryQuerySchema.safeParse(Object.fromEntries(query))
  if (!f.success)
    throw new ApiError(400, "invalid_query", "A filter that isn't one.")
  return orgLibraryPage(params.slug ?? "", user, f.data)
})
