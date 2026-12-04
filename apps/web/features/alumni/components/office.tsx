"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useState } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"

import { Figure, Figures } from "@/components/figures"
import {
  Field,
  FormMessage,
  SelectInput,
  TextArea,
  TextInput,
} from "@/components/form"
import {
  Card,
  Loading,
  PageTitle,
  Pager,
  PercentBar,
  Table,
} from "@/features/admin/components/shell"
import type { alumniFigures } from "@/features/alumni/figures"
import type { alumniRegister, importAlumni } from "@/features/alumni/server"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { useDebounced } from "@/lib/use-debounced"

import { AlumniPosts } from "./posts"

type Register = ApiResult<typeof alumniRegister>
type Imported = ApiResult<typeof importAlumni>

/** Manage › Alumni: the register (and, as they come, posts and figures). */
export function AlumniOffice({ slug }: { slug: string }) {
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>Alumni</PageTitle>
      <Tabs defaultValue="register" className="min-w-0">
        <TabsList>
          <TabsTrigger value="register">Register</TabsTrigger>
          <TabsTrigger value="posts">Posts</TabsTrigger>
          <TabsTrigger value="figures">Figures</TabsTrigger>
        </TabsList>
        <TabsContent value="register" className="min-w-0 pt-4">
          <RegisterTab slug={slug} />
        </TabsContent>
        <TabsContent value="posts" className="min-w-0 pt-4">
          <AlumniPosts slug={slug} />
        </TabsContent>
        <TabsContent value="figures" className="min-w-0 pt-4">
          <FiguresTab slug={slug} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function RegisterTab({ slug }: { slug: string }) {
  const [q, setQ] = useState("")
  const [year, setYear] = useState("")
  const [branch, setBranch] = useState("")
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState<"one" | "list" | null>(null)
  const search = useDebounced(q)
  const params = new URLSearchParams({ page: String(page) })
  if (search) params.set("q", search)
  if (year) params.set("year", year)
  if (branch) params.set("branch", branch)
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["org", slug, "alumni", "register", params.toString()],
    queryFn: () => api<Register>(`/orgs/${slug}/alumni/register?${params}`),
    placeholderData: keepPreviousData,
  })
  if (!data) return <Loading error={error} />
  const c = data.counts
  return (
    <div className="grid min-w-0 gap-3 *:min-w-0">
      <Figures>
        <Figure label="Alumni" value={String(c.total)} />
        <Figure label="In touch this year" value={String(c.inTouch)} />
        <Figure label="In the directory" value={String(c.listed)} />
      </Figures>
      <div className="flex flex-wrap items-end gap-2">
        <TextInput
          className="w-full sm:w-72"
          aria-label="Search alumni"
          placeholder="Search by name, email, company or city"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(1)
          }}
        />
        <SelectInput
          className="w-full sm:w-40"
          aria-label="Batch"
          value={year}
          onChange={(e) => {
            setYear(e.target.value)
            setPage(1)
          }}
        >
          <option value="">Every batch</option>
          {data.years
            .filter((y): y is number => y !== null)
            .map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
        </SelectInput>
        {data.branches.length > 0 && (
          <SelectInput
            className="w-full sm:w-48"
            aria-label="Branch"
            value={branch}
            onChange={(e) => {
              setBranch(e.target.value)
              setPage(1)
            }}
          >
            <option value="">Every branch</option>
            {data.branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </SelectInput>
        )}
        {data.can.add && (
          <div className="flex gap-2 sm:ml-auto">
            <Button size="sm" onClick={() => setAdding("one")}>
              Add an alumnus
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAdding("list")}
            >
              Add from a list
            </Button>
          </div>
        )}
      </div>
      {data.total === 0 ? (
        <p className="text-body-sm text-body">
          {search || year || branch
            ? "Nobody matches."
            : "No alumni yet. Students marked graduated join the register on their own; add older batches here."}
        </p>
      ) : (
        <div className={isPlaceholderData ? "opacity-60" : undefined}>
          <Table headers={["Name", "Batch", "Now", "City", "Contact", ""]}>
            {data.items.map((a) => (
              <tr key={a.userId} data-testid="alumni-row">
                <td>
                  <span className="text-ink">{a.name}</span>
                  {a.branch && (
                    <span className="block text-caption">{a.branch}</span>
                  )}
                </td>
                <td className="tabular-nums">{a.passingYear ?? "—"}</td>
                <td>
                  {a.company || a.role ? (
                    <>
                      {a.role}
                      {a.role && a.company ? ", " : ""}
                      {a.company}
                    </>
                  ) : a.higherStudies ? (
                    a.higherStudies
                  ) : (
                    <span className="text-caption">Not told yet</span>
                  )}
                </td>
                <td>{a.city || "—"}</td>
                <td className="text-caption">
                  {a.email}
                  {a.phone && <span className="block">{a.phone}</span>}
                </td>
                <td className="text-right whitespace-nowrap">
                  {a.inTouch && <Badge variant="secondary">In touch</Badge>}{" "}
                  {a.listed && <Badge variant="outline">Listed</Badge>}
                </td>
              </tr>
            ))}
          </Table>
        </div>
      )}
      <Pager
        page={data.page}
        pages={data.pages}
        total={data.total}
        perPage={data.perPage}
        onPage={setPage}
      />
      {adding === "one" && (
        <AddDialog slug={slug} onDone={() => setAdding(null)} />
      )}
      {adding === "list" && (
        <ImportDialog slug={slug} onDone={() => setAdding(null)} />
      )}
    </div>
  )
}

function AddDialog({ slug, onDone }: { slug: string; onDone: () => void }) {
  const client = useQueryClient()
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [year, setYear] = useState("")
  const [branch, setBranch] = useState("")
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/alumni/register`, {
        body: { email, name, passingYear: Number(year), branch },
      }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["org", slug, "alumni"] })
      onDone()
    },
    meta: { success: "Added to the alumni register.", quiet: true },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add an alumnus</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <Field label="Email">
            <TextInput
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Name">
            <TextInput
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Passing year">
              <TextInput
                inputMode="numeric"
                required
                pattern="\d{4}"
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </Field>
            <Field label="Branch" help="Optional">
              <TextInput
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
              />
            </Field>
          </div>
          {save.error && (
            <FormMessage message={{ text: save.error.message, kind: "err" }} />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ImportDialog({ slug, onDone }: { slug: string; onDone: () => void }) {
  const client = useQueryClient()
  const [text, setText] = useState("")
  const run = useMutation({
    mutationFn: () =>
      api<Imported>(`/orgs/${slug}/alumni/register/import`, {
        body: { text },
      }),
    onSuccess: (r) => {
      if (r.problems.length === 0)
        client.invalidateQueries({ queryKey: ["org", slug, "alumni"] })
    },
    meta: { quiet: true },
  })
  const r = run.data
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add alumni from a list</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <p className="text-body-sm text-body">
            One person a line: email, name, passing year and optionally the
            branch, separated by commas or tabs (paste from a spreadsheet).
            Every line is checked first; nothing is added while any is wrong.
            Each new alumnus is told they&apos;re in the network.
          </p>
          <Field label="Alumni">
            <TextArea
              mono
              rows={10}
              placeholder={"asha@example.com, Asha Rao, 2019, CSE"}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          {run.error && (
            <FormMessage message={{ text: run.error.message, kind: "err" }} />
          )}
          {r && r.problems.length > 0 && (
            <div className="grid gap-1" data-testid="alumni-problems">
              <p className="text-body-sm text-ink">
                Nothing was added. Fix these lines:
              </p>
              <ul className="list-disc pl-5 text-body-sm text-body">
                {r.problems.slice(0, 20).map((p) => (
                  <li key={p.line}>
                    Line {p.line}: {p.error}
                  </li>
                ))}
                {r.problems.length > 20 && (
                  <li>and {r.problems.length - 20} more</li>
                )}
              </ul>
            </div>
          )}
          {r && r.problems.length === 0 && (
            <FormMessage
              message={{
                text: `Added ${r.added}${r.skipped ? `; ${r.skipped} already in the register` : ""}.`,
                kind: "ok",
              }}
            />
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDone}>
            {r && r.problems.length === 0 ? "Done" : "Cancel"}
          </Button>
          <Button
            onClick={() => run.mutate()}
            disabled={run.isPending || !text.trim()}
          >
            Add these
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type FiguresData = ApiResult<typeof alumniFigures>

function FiguresTab({ slug }: { slug: string }) {
  const { data, error } = useQuery({
    queryKey: ["org", slug, "alumni", "figures"],
    queryFn: () => api<FiguresData>(`/orgs/${slug}/alumni/figures`),
  })
  if (!data) return <Loading error={error} />
  const t = data.totals
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0" data-testid="alumni-figures">
      <Figures>
        <Figure label="Alumni" value={String(t.total)} />
        <Figure label="In touch this year" value={String(t.inTouch)} />
        <Figure label="In the directory" value={String(t.listed)} />
        <Figure label="Working" value={String(t.working)} />
        <Figure label="Higher studies" value={String(t.higherStudies)} />
      </Figures>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="grid gap-3">
            <h2 className="text-title-sm text-ink">By batch</h2>
            {data.byBatch.length === 0 ? (
              <p className="text-body-sm text-body">No alumni yet.</p>
            ) : (
              <Table headers={["Batch", "Alumni", "In touch"]}>
                {data.byBatch.map((b) => (
                  <tr key={b.year ?? "none"}>
                    <td className="tabular-nums">{b.year ?? "Not known"}</td>
                    <td className="tabular-nums">{b.count}</td>
                    <td>
                      <PercentBar
                        value={
                          b.count ? Math.round((b.inTouch / b.count) * 100) : 0
                        }
                      />
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </Card>
        <Card>
          <div className="grid gap-3">
            <h2 className="text-title-sm text-ink">Where they work</h2>
            {data.companies.length === 0 ? (
              <p className="text-body-sm text-body">Nobody has said yet.</p>
            ) : (
              <Table headers={["Company", "Alumni"]}>
                {data.companies.map((c) => (
                  <tr key={c.company}>
                    <td>{c.company}</td>
                    <td className="tabular-nums">{c.count}</td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </Card>
      </div>
      <a
        href={`/api/v1/orgs/${slug}/alumni/register?format=csv`}
        className="w-fit text-body-sm text-primary underline-offset-2 hover:underline"
      >
        Download the register (CSV)
      </a>
    </div>
  )
}
