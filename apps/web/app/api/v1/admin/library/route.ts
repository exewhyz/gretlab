import { route, ApiError } from "@/lib/api/route"
import {
  getLibrary,
  libraryPage,
  libraryQuerySchema,
} from "@/features/library/server"

/**
 * The platform's library: its problems and questions, collections and sharing. With ?page, a
 * page of one kind, searched and filtered in the database (?kind, ?q, ?collection, ?source,
 * ?detail, ?status); without, everything at once.
 */
export const GET = route(
  { access: ["platform.library.create", "platform.library.edit"] },
  ({ user, query }) => {
    if (!query.get("page")) return getLibrary(null, user.id)
    const f = libraryQuerySchema.safeParse(Object.fromEntries(query))
    if (!f.success)
      throw new ApiError(400, "invalid_query", "A filter that isn't one.")
    return libraryPage(null, user.id, f.data)
  }
)
