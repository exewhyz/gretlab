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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"

import {
  Check,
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
} from "@/features/admin/components/shell"
import type {
  alumniDirectory,
  myAlumniProfile,
} from "@/features/alumni/directory"
import { api } from "@/lib/api/client"
import type { ApiResult } from "@/lib/api/types"
import { useDebounced } from "@/lib/use-debounced"

import { AlumniPosts } from "./posts"

type Directory = ApiResult<typeof alumniDirectory>
type Profile = ApiResult<typeof myAlumniProfile>["profile"]

/** The alumni network: the directory, and an alumnus's own profile. */
export function AlumniNetwork({ slug, tab }: { slug: string; tab?: string }) {
  const [current, setCurrent] = useState(
    tab === "profile" || tab === "directory" ? tab : "posts"
  )
  const dir = useDirectory(slug)
  const isAlumnus = dir.data?.isAlumnus
  return (
    <div className="grid min-w-0 gap-4 *:min-w-0">
      <PageTitle>Alumni</PageTitle>
      <Tabs value={current} onValueChange={setCurrent} className="min-w-0">
        <TabsList>
          <TabsTrigger value="posts">Posts</TabsTrigger>
          <TabsTrigger value="directory">Directory</TabsTrigger>
          {(isAlumnus || tab === "profile") && (
            <TabsTrigger value="profile">My profile</TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="posts" className="min-w-0 pt-4">
          <AlumniPosts slug={slug} />
        </TabsContent>
        <TabsContent value="directory" className="min-w-0 pt-4">
          <DirectoryTab dir={dir} />
        </TabsContent>
        <TabsContent value="profile" className="min-w-0 pt-4">
          <ProfileTab slug={slug} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function useDirectory(slug: string) {
  const [q, setQ] = useState("")
  const [year, setYear] = useState("")
  const [branch, setBranch] = useState("")
  const [page, setPage] = useState(1)
  const search = useDebounced(q)
  const params = new URLSearchParams({ page: String(page) })
  if (search) params.set("q", search)
  if (year) params.set("year", year)
  if (branch) params.set("branch", branch)
  const query = useQuery({
    queryKey: ["org", slug, "alumni", "directory", params.toString()],
    queryFn: () => api<Directory>(`/orgs/${slug}/alumni?${params}`),
    placeholderData: keepPreviousData,
  })
  return {
    ...query,
    q,
    year,
    branch,
    filtered: Boolean(search || year || branch),
    setQ: (v: string) => {
      setQ(v)
      setPage(1)
    },
    setYear: (v: string) => {
      setYear(v)
      setPage(1)
    },
    setBranch: (v: string) => {
      setBranch(v)
      setPage(1)
    },
    setPage,
  }
}

function DirectoryTab({ dir }: { dir: ReturnType<typeof useDirectory> }) {
  const data = dir.data
  if (!data) return <Loading error={dir.error} />
  return (
    <div className="grid min-w-0 gap-3 *:min-w-0">
      <p className="text-body-sm text-body">
        {data.office
          ? "You see every alumnus, listed or not, with their contact details."
          : "Alumni who chose to be listed. Email and phone show only for those who said they can be contacted."}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <TextInput
          className="w-full sm:w-72"
          aria-label="Search the directory"
          placeholder="Search by name, company, role or city"
          value={dir.q}
          onChange={(e) => dir.setQ(e.target.value)}
        />
        <SelectInput
          className="w-full sm:w-40"
          aria-label="Batch"
          value={dir.year}
          onChange={(e) => dir.setYear(e.target.value)}
        >
          <option value="">Every batch</option>
          {data.years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </SelectInput>
        {data.branches.length > 0 && (
          <SelectInput
            className="w-full sm:w-48"
            aria-label="Branch"
            value={dir.branch}
            onChange={(e) => dir.setBranch(e.target.value)}
          >
            <option value="">Every branch</option>
            {data.branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </SelectInput>
        )}
      </div>
      {data.items.length === 0 ? (
        <p className="text-body-sm text-body">
          {dir.filtered ? "Nobody matches." : "Nobody is in the directory yet."}
        </p>
      ) : (
        <div
          className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-3 ${dir.isPlaceholderData ? "opacity-60" : ""}`}
        >
          {data.items.map((a) => (
            <Card key={a.userId}>
              <article
                className="grid min-w-0 gap-1.5"
                data-testid="alumni-card"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-title-sm text-ink">{a.name}</h2>
                  {a.me && (
                    <Badge variant="outline">
                      {a.listed ? "You" : "You (not listed)"}
                    </Badge>
                  )}
                </div>
                <p className="text-caption">
                  {a.passingYear ? `Batch of ${a.passingYear}` : "Alumnus"}
                  {a.branch ? ` · ${a.branch}` : ""}
                </p>
                {(a.role || a.company) && (
                  <p className="text-body-sm text-ink">
                    {[a.role, a.company].filter(Boolean).join(", ")}
                  </p>
                )}
                {a.higherStudies && (
                  <p className="text-body-sm text-body">{a.higherStudies}</p>
                )}
                {a.city && <p className="text-body-sm text-body">{a.city}</p>}
                {a.note && (
                  <p className="text-body-sm break-words text-body">{a.note}</p>
                )}
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm">
                  {a.linkedin && (
                    <a
                      href={a.linkedin}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-primary underline-offset-2 hover:underline"
                    >
                      LinkedIn
                    </a>
                  )}
                  {a.email && (
                    <a
                      href={`mailto:${a.email}`}
                      className="break-all text-primary underline-offset-2 hover:underline"
                    >
                      {a.email}
                    </a>
                  )}
                  {a.phone && <span className="text-body">{a.phone}</span>}
                </div>
              </article>
            </Card>
          ))}
        </div>
      )}
      <Pager
        page={data.page}
        pages={data.pages}
        total={data.total}
        perPage={data.perPage}
        onPage={dir.setPage}
      />
    </div>
  )
}

function ProfileTab({ slug }: { slug: string }) {
  const { data, error } = useQuery({
    queryKey: ["org", slug, "alumni", "me"],
    queryFn: () => api<{ profile: Profile }>(`/orgs/${slug}/alumni/me`),
  })
  if (!data) return <Loading error={error} />
  return <ProfileForm slug={slug} profile={data.profile} />
}

function ProfileForm({ slug, profile }: { slug: string; profile: Profile }) {
  const client = useQueryClient()
  const [f, setF] = useState({
    company: profile.company,
    role: profile.role,
    city: profile.city,
    higherStudies: profile.higherStudies,
    linkedin: profile.linkedin,
    note: profile.note,
    phone: profile.phone ?? "",
    listed: profile.listed,
    contactable: profile.contactable,
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value })
  const save = useMutation({
    mutationFn: () =>
      api(`/orgs/${slug}/alumni/me`, { method: "PUT", body: f }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["org", slug, "alumni"] })
      client.invalidateQueries({ queryKey: ["org", slug, "home"] })
    },
    meta: { success: "Profile saved.", quiet: true },
  })
  return (
    <Card>
      <form
        className="grid max-w-2xl gap-4"
        data-testid="alumni-profile"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <p className="text-body-sm text-body">
          {profile.passingYear ? `Batch of ${profile.passingYear}` : "Alumnus"}
          {profile.branch ? `, ${profile.branch}` : ""}. The alumni office sees
          this profile; others see it only if you choose below.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Company">
            <TextInput value={f.company} onChange={set("company")} />
          </Field>
          <Field label="Role">
            <TextInput value={f.role} onChange={set("role")} />
          </Field>
          <Field label="City">
            <TextInput value={f.city} onChange={set("city")} />
          </Field>
          <Field
            label="Higher studies"
            help="Where and what, if you're studying"
          >
            <TextInput
              value={f.higherStudies}
              onChange={set("higherStudies")}
            />
          </Field>
          <Field label="LinkedIn">
            <TextInput
              type="url"
              placeholder="https://www.linkedin.com/in/…"
              value={f.linkedin}
              onChange={set("linkedin")}
            />
          </Field>
          <Field label="Phone" help="Only shown if you can be contacted">
            <TextInput type="tel" value={f.phone} onChange={set("phone")} />
          </Field>
        </div>
        <Field
          label="A note"
          help="What you'd help students with: mentoring, referrals, talks"
        >
          <TextArea rows={3} value={f.note} onChange={set("note")} />
        </Field>
        <div className="grid gap-2">
          <Check
            label="List me in the alumni directory"
            checked={f.listed}
            onCheckedChange={(v) =>
              setF({ ...f, listed: v, contactable: v && f.contactable })
            }
          />
          <p className="pl-6 text-caption">
            Other alumni and current students see your name, batch, branch,
            work, city, note and LinkedIn.
          </p>
          <Check
            label="Show my email and phone there too"
            checked={f.contactable}
            disabled={!f.listed}
            onCheckedChange={(v) => setF({ ...f, contactable: v })}
          />
        </div>
        {save.error && (
          <FormMessage message={{ text: save.error.message, kind: "err" }} />
        )}
        <div>
          <Button type="submit" disabled={save.isPending}>
            Save profile
          </Button>
        </div>
      </form>
    </Card>
  )
}
