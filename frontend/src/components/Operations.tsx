"use client";
import { useState, useEffect, FormEvent, Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight, Download, ChevronRight, X } from "lucide-react";
import { api, statuses, stamp } from "../lib/api";
import { Gate, useAccess, PrivateAccess } from "./Shell";
type Item = Record<string, any>;
const pages: Record<string, string> = {
  agents: "Providers",
  leads: "Leads",
  reports: "Reports",
  distribution: "Distribution",
  alerts: "Notifications",
  settings: "Workspace settings",
};
const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
export default function Operations() {
  return (
    <Suspense fallback="Loading…">
      <Gate>
        <Workspace />
      </Gate>
    </Suspense>
  );
}
function Workspace() {
  const section = usePathname().slice(1),
    params = useSearchParams();
  const { token, setToken } = useAccess();
  const [filters, setFilters] = useState<Record<string, string>>(() =>
      Object.fromEntries(params),
    ),
    [page, go] = useState(1),
    [tab, switchTo] = useState("pending"),
    [data, set] = useState<Item>(),
    [error, warn] = useState(""),
    [selected, select] = useState(0),
    [detail, view] = useState<Item>(),
    [busy, wait] = useState(false),
    [message, notify] = useState(""),
    [tick, reload] = useState(0);
  const get = (path: string) => api("/" + path, undefined, token);
  const query = new URLSearchParams({
    ...filters,
    page: String(page),
  }).toString();
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const paths: Record<string, Record<string, string>> = {
          agents: { items: "ops/providers", stats: "ops/analytics" },
          leads: { items: "ops/leads?" + query },
          distribution: {
            items:
              tab === "pending"
                ? "ops/leads?allocation=pending&sort=oldest&page=" + page
                : tab === "activity"
                  ? "ops/activity?page=" + page
                  : "ops/interactions?due=" + tab + "&page=" + page,
            providers: "ops/providers",
          },
          reports: { stats: "ops/analytics" },
          alerts: { alerts: "ops/alerts?page=" + page },
          settings: { settings: "test/status" },
        };
        const result: Item = {};
        await Promise.all(
          Object.entries(paths[section]).map(async ([key, path]) => {
            result[key] = await get(path);
          }),
        );
        if (active) {
          set(result);
          warn("");
        }
      } catch (e) {
        if (active) warn((e as Error).message);
      }
      if (active && section !== "settings") timer = setTimeout(load, 15000);
    }
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [section, token, query, tab, tick]);
  useEffect(() => {
    let active = true;
    view(undefined);
    if (selected)
      Promise.all(
        ["leads", "interactions", "activity", "decisions"].map((n) =>
          get("ops/" + n + "?lead=" + selected),
        ),
      )
        .then(([leads, notes, events, choices]) => {
          if (active) view({ lead: leads[0], notes, events, choices });
        })
        .catch((e) => {
          if (active) warn(e.message);
        });
    return () => {
      active = false;
    };
  }, [selected, tick]);
  async function save(path: string, payload: Item) {
    wait(true);
    notify("");
    try {
      const r = await api("/" + path, payload, token);
      notify(r.reason || "Changes saved");
      reload((n) => n + 1);
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    } finally {
      wait(false);
    }
  }
  async function download(e: FormEvent<HTMLFormElement>) {
    const f = fields(e);
    try {
      const blob = await get(
        "ops/export?report=" +
          f.report +
          (f.report === "provider" ? "&provider=" + f.provider : ""),
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = f.report + ".csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  const items: Item[] = data?.items || data?.alerts?.items || [],
    stats = data?.stats,
    l = detail?.lead;
  return (
    <section className="ops">
      <small>Workspace / {pages[section]}</small>
      <h1>{pages[section]}</h1>
      {error && (
        <output>
          {error} <button onClick={() => reload(tick + 1)}>Retry</button>
        </output>
      )}
      {message && (
        <button className="notice" onClick={() => notify("")}>
          {message}
          <X />
        </button>
      )}
      {!data && !error && <p>Loading…</p>}
      {section === "leads" && (
        <form
          key={JSON.stringify(filters)}
          className="controls"
          onSubmit={(e) => {
            setFilters(
              Object.fromEntries(
                Object.entries(fields(e)).filter(([, v]) => v),
              ),
            );
            go(1);
            set(undefined);
          }}
        >
          <input
            name="search"
            placeholder="Name, phone or lead ID"
            defaultValue={filters.search}
          />
          <input type="hidden" name="lead" value={filters.lead || ""} />
          <select
            aria-label="Provider"
            name="provider"
            defaultValue={filters.provider}
          >
            <option value="">All providers</option>
            {Array.from({ length: 8 }, (_, i) => (
              <option key={i} value={i + 1}>
                Provider {i + 1}
              </option>
            ))}
          </select>
          <select
            name="service"
            aria-label="Service"
            defaultValue={filters.service}
          >
            <option value="">All services</option>
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                Service {n}
              </option>
            ))}
          </select>
          <select
            name="status"
            aria-label="Status"
            defaultValue={filters.status}
          >
            <option value="">All statuses</option>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            name="allocation"
            aria-label="Allocation"
            defaultValue={filters.allocation}
          >
            <option value="">All allocations</option>
            <option>assigned</option>
            <option>pending</option>
          </select>
          <input name="city" placeholder="City" defaultValue={filters.city} />
          <label>
            From <input name="from" type="date" defaultValue={filters.from} />
          </label>
          <label>
            To <input name="to" type="date" defaultValue={filters.to} />
          </label>
          <select name="sort" aria-label="Sort" defaultValue={filters.sort}>
            <option>newest</option>
            <option>oldest</option>
          </select>
          <button>Apply filters</button>
          <button
            className="dark"
            type="button"
            onClick={(e) => {
              e.currentTarget.form?.reset();
              setFilters({});
              go(1);
            }}
          >
            Clear
          </button>
        </form>
      )}
      {section === "distribution" && (
        <>
          <section className="card">
            <h2>Automatic distribution</h2>
            <p>
              Each enquiry goes to three eligible providers. Mandatory providers
              receive every matching lead. The remaining slots rotate between
              active providers with capacity.
            </p>
            <div className="controls">
              {data?.providers.map((v: Item) => (
                <Link key={v.id} className="badge" href="/agents">
                  {v.name} · {v.active ? 10 - v.used + " left" : "Inactive"}
                </Link>
              ))}
            </div>
          </section>
          <div className="controls">
            {[
              "pending",
              "activity",
              "today",
              "overdue",
              "upcoming",
              "completed",
            ].map((t) => (
              <button
                key={t}
                className={t === tab ? "" : "dark"}
                onClick={() => {
                  switchTo(t);
                  go(1);
                  set(undefined);
                }}
              >
                {t === "pending"
                  ? "Pending leads"
                  : t === "activity"
                    ? "Activity"
                    : "Follow-ups · " + t}
              </button>
            ))}
          </div>
        </>
      )}
      {section === "alerts" && <p>{data?.alerts?.unread ?? 0} unread alerts</p>}
      {data && ["distribution", "leads", "alerts"].includes(section) && (
        <>
          {!items.length && (
            <section className="card">
              <h2>
                {section === "leads" ? "No matching leads" : "Nothing here yet"}
              </h2>
              <Link className="action" href="/request-service">
                Add lead <ArrowUpRight />
              </Link>
            </section>
          )}
          {items.map((v) => (
            <article key={v.id} className="lineitem">
              <div>
                <strong>
                  {v.name || v.kind?.replaceAll(".", " ") || v.note}
                </strong>
                <small>
                  {v.name
                    ? "#" +
                      v.id +
                      " · " +
                      v.city +
                      " · " +
                      v.mobile +
                      " · Service " +
                      v.service
                    : [
                        v.lead && "Lead #" + v.lead,
                        v.provider && "Provider " + v.provider,
                      ]
                        .filter(Boolean)
                        .join(" · ")}{" "}
                  · {stamp(v.due || v.created)}
                </small>
              </div>
              <span>
                {v.reason ||
                  v.assignments
                    ?.map((a: Item) => "P" + a.provider + " · " + a.status)
                    .join(" / ")}
              </span>
              {section === "alerts" && !v.read_at && (
                <button
                  disabled={busy}
                  onClick={() => save("ops/read", { id: v.id })}
                >
                  Mark read
                </button>
              )}
              {v.due && !v.completed && (
                <button
                  disabled={busy}
                  onClick={() => save("ops/complete", { id: v.id })}
                >
                  Complete
                </button>
              )}
              {(v.name || v.lead) && (
                <button className="dark" onClick={() => select(v.lead || v.id)}>
                  Details <ChevronRight />
                </button>
              )}
            </article>
          ))}
          <div className="controls">
            <button disabled={page === 1} onClick={() => go(page - 1)}>
              Previous
            </button>
            Page {page}
            <button disabled={items.length < 25} onClick={() => go(page + 1)}>
              Next
            </button>
          </div>
        </>
      )}
      {section === "agents" && (
        <div className="grid">
          {items.map((p: Item) => (
            <form
              className="card"
              key={p.id + JSON.stringify(p)}
              onSubmit={(e) => {
                const f = fields(e);
                if (
                  p.active &&
                  !f.active &&
                  !confirm("Deactivate " + p.name + "?")
                )
                  return;
                save("ops/provider", {
                  provider: p.id,
                  name: f.name,
                  email: f.email || null,
                  phone: f.phone || null,
                  active: !!f.active,
                });
              }}
            >
              <div className="row">
                <h2>{p.name}</h2>
                <span className="badge">
                  {p.active ? "Active" : "Inactive"}
                </span>
              </div>
              <p>
                {p.used}/10 used · {stats.providers[p.id - 1].assignments}{" "}
                assigned · {stats.providers[p.id - 1].converted} converted
              </p>
              <label>
                Name
                <input name="name" required defaultValue={p.name} />
              </label>
              <label>
                Email
                <input type="email" name="email" defaultValue={p.email || ""} />
              </label>
              <label>
                Phone
                <input name="phone" defaultValue={p.phone || ""} />
              </label>
              <div className="controls">
                <label>
                  <input
                    type="checkbox"
                    name="active"
                    defaultChecked={p.active}
                  />{" "}
                  Active
                </label>
                <button disabled={busy}>Save changes</button>
                <Link href={"/leads?provider=" + p.id}>
                  View leads <ArrowUpRight />
                </Link>
              </div>
            </form>
          ))}
        </div>
      )}
      {section === "reports" && stats && (
        <>
          <div className="numbers">
            {["total", "assigned", "pending", "today", "week", "month"].map(
              (k) => (
                <div className="card" key={k}>
                  <small>{k}</small>
                  <h2>{stats.overview[k]}</h2>
                </div>
              ),
            )}
          </div>
          <div className="grid">
            <Chart
              title="Assignments by provider"
              rows={stats.providers}
              field="assignments"
            />
            <Chart
              title="Converted assignments"
              rows={stats.providers}
              field="converted"
            />
            <Chart title="Service demand" rows={stats.services} field="total" />
            <Chart
              title="Top cities"
              rows={stats.cities
                .filter((r: Item) => !r.service && !r.month)
                .slice(0, 8)}
              field="demand"
            />
            <Chart
              title="Daily enquiries"
              rows={stats.daily.slice(-7)}
              field="enquiries"
            />
            <Chart
              title="Monthly enquiries"
              rows={stats.monthly.slice(-6)}
              field="enquiries"
            />
          </div>
          <form className="card controls" onSubmit={download}>
            <strong>CSV export</strong>
            <select name="report" aria-label="Report">
              {[
                "leads",
                "pending",
                "provider",
                "performance",
                "monthly",
                "payments",
              ].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <select aria-label="Provider for individual report" name="provider">
              {stats.providers.map((p: Item) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button>
              <Download /> Download CSV
            </button>
          </form>
        </>
      )}
      {section === "settings" && data && (
        <section className="card">
          <h2>Workspace access</h2>
          <p>
            Email mode · {data.settings.email.mode}
            <br />
            Scheduled jobs ·{" "}
            {data.settings.schedulerConfigured
              ? "Keys configured"
              : "Not configured"}
            <br />
            Dashboard refresh · 5 seconds
          </p>
          <div className="controls">
            <Link href="/test-tools" className="action">
              Test tools
            </Link>
            {token === "demo" ? (
              <details>
                <summary>Private workspace</summary>
                <PrivateAccess />
              </details>
            ) : (
              <button className="dark" onClick={() => setToken("")}>
                Lock management tools
              </button>
            )}
          </div>
        </section>
      )}
      {selected > 0 && (
        <div className="shade" onClick={() => select(0)}>
          <section
            className="drawer"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="circle"
              aria-label="Close details"
              onClick={() => select(0)}
            >
              <X />
            </button>
            {!l ? (
              <p>{error || "Loading lead…"}</p>
            ) : (
              <>
                <small>
                  Lead #{l.id} · Service {l.service}
                </small>
                <h2>{l.name}</h2>
                <p>
                  {l.mobile} · {l.city}
                  <br />
                  {stamp(l.created)}
                </p>
                <p>{l.description}</p>
                {l.reason && (
                  <>
                    <p>{l.reason}</p>
                    <button
                      disabled={busy}
                      onClick={() => save("test/retry", { id: l.id })}
                    >
                      Retry allocation
                    </button>
                  </>
                )}
                {l.assignments.map((a: Item) => (
                  <div key={a.provider} className="lineitem">
                    Provider {a.provider}
                    <select
                      aria-label={"Provider " + a.provider + " status"}
                      value={a.status}
                      disabled={busy}
                      onChange={(e) =>
                        save("ops/status", {
                          lead: l.id,
                          provider: a.provider,
                          status: e.target.value,
                        })
                      }
                    >
                      {statuses.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                ))}
                {l.assignments.length > 0 && (
                  <form
                    className="card"
                    onSubmit={async (e) => {
                      const form = e.currentTarget,
                        f = fields(e);
                      if (
                        await save("ops/note", {
                          lead: l.id,
                          provider: Number(f.provider),
                          note: f.note,
                          due: f.due
                            ? new Date(f.due).toISOString()
                            : undefined,
                        })
                      )
                        form.reset();
                    }}
                  >
                    <label>
                      Add note
                      <select name="provider">
                        {l.assignments.map((a: Item) => (
                          <option key={a.provider} value={a.provider}>
                            Provider {a.provider}
                          </option>
                        ))}
                      </select>
                    </label>
                    <textarea
                      required
                      name="note"
                      placeholder="Customer interaction"
                    />
                    <label>
                      Optional follow-up
                      <input name="due" type="datetime-local" />
                    </label>
                    <button disabled={busy}>Save note</button>
                  </form>
                )}
                {detail.notes.map((n: Item) => (
                  <p key={n.id}>
                    P{n.provider} · {n.note} {n.due && stamp(n.due)}{" "}
                    {n.completed && " · Complete"}
                  </p>
                ))}
                <h3>Allocation history</h3>
                {detail.choices.map((a: Item) => (
                  <details key={a.id}>
                    <summary>
                      {a.kind} · {stamp(a.created)}
                    </summary>
                    {a.detail.candidates.map((c: Item) => (
                      <p key={c.provider}>
                        P{c.provider} · {c.explanation} · {c.remaining} left
                      </p>
                    ))}
                  </details>
                ))}
                <h3>Activity</h3>
                {detail.events.map((a: Item) => (
                  <p key={a.id}>
                    {stamp(a.created)} · {a.kind.replaceAll(".", " ")}{" "}
                    {a.provider && "· P" + a.provider} {a.detail.to}
                  </p>
                ))}
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
function Chart({
  title,
  rows,
  field,
}: {
  title: string;
  rows: Item[];
  field: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r[field]));
  return (
    <section className="card">
      <h2>{title}</h2>
      {!rows.length && <p>No enquiries yet.</p>}
      {rows.map((r, i) => (
        <div className="bar" key={i}>
          <span>{r.name || r.city || r.period?.slice(0, 10)}</span>
          <progress value={r[field]} max={max} />
          <b>{r[field]}</b>
        </div>
      ))}
    </section>
  );
}
