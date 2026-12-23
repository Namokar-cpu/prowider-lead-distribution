"use client";
import { useEffect, useState } from "react";
import { usePreview } from "../../components/usePreview";
import Link from "next/link";
import { api, stamp, Provider, Lead } from "../../lib/api";
import {
  ArrowUpRight,
  Bell,
  Box,
  Truck,
  Search,
  Layers,
  ChevronLeft,
  ChevronRight,
  PackageOpen,
  ArrowLeft,
  MapPin,
  Phone,
  List,
  Network,
  Plus,
} from "lucide-react";
import { useAccess } from "../../components/Shell";
const points = [
  [21, 24],
  [52, 10],
  [80, 20],
  [88, 54],
  [74, 82],
  [46, 90],
  [19, 78],
  [10, 51],
];
export default function Dashboard() {
  const [data, set] = useState<{
      providers: Provider[];
      counts: Record<string, number>;
    }>(),
    [id, pick] = useState(1),
    [service, filter] = useState(0),
    [error, warn] = useState(""),
    [tick, reload] = useState(0),
    [query, search] = useState(""),
    [page, go] = useState(1),
    [lead, open] = useState<Lead>(),
    [list, show] = useState(false),
    [alerts, count] = useState(0);
  const { token } = useAccess();
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      if (!document.hidden || !data)
        try {
          const result = await api(
            "/dashboard?" +
              new URLSearchParams({
                overview: "1",
                search: query,
                service: String(service),
                page: String(page),
              }),
            undefined,
            token,
          );
          if (active) {
            set(result);
            warn("");
          }
          if (token) {
            const a = await api("/ops/alerts", undefined, token);
            if (active) count(a.unread);
          }
        } catch (e) {
          if (active) warn((e as Error).message);
        }
      if (active) timer = setTimeout(load, 5000);
    }
    timer = setTimeout(load, query ? 300 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, page, tick, token, service]);
  const providers = data?.providers || [],
    visible = providers.filter((p) => !service || p.services.includes(service)),
    p = visible.find((v) => v.id === id) || visible[0];
  usePreview(p?.id, service, list || !!error);
  function choose(i: number) {
    pick(i);
    open(undefined);
    go(1);
  }
  function selectService(n: number) {
    filter(n);
    choose(providers.find((v) => !n || v.services.includes(n))?.id || 1);
  }
  return (
    <div className="split">
      <section className="terrain" aria-label="Distribution board">
        <div className="intro">
          <div className="line">
            <h1>Lead overview</h1>
            <span className="live">
              <i
                style={{
                  background: error ? "#f48274" : data ? "" : "#ffbc48",
                }}
              />
              {error ? "Offline" : data ? "Live" : "Syncing"}
            </span>
          </div>
          <div className="stats">
            {["total", "pending", "assigned", "converted"].map((name, i) => (
              <div key={name}>
                <b>{data?.counts?.[name] ?? "–"}</b>
                {["Total leads", "Unassigned", "Assigned", "Converted"][i]}
              </div>
            ))}
          </div>
        </div>
        {error ? (
          <div className="problem">
            {error} <button onClick={() => reload(tick + 1)}>Retry</button>
          </div>
        ) : !p ? (
          <div className="problem">Connecting to providers…</div>
        ) : list ? (
          <div className="providerList">
            {visible.map((v) => (
              <button
                key={v.id}
                className={p.id === v.id ? "selected" : ""}
                onClick={() => {
                  choose(v.id);
                  if (matchMedia("(max-width:820px)").matches)
                    document
                      .querySelector("aside")
                      ?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                <Truck />
                {v.name}
                <span>
                  {v.active ? v.remaining + " slots left" : "Inactive"}
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
        ) : (
          <div className="board">
            <svg
              className="routes"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden
            >
              {visible.map((v) => {
                const [x, y] = points[v.id - 1];
                return (
                  <path
                    key={v.id}
                    d={`M50 51 C${50 + (x - 50) * 0.66} ${51 + (y - 51) * 0.12},${x - (x - 50) * 0.45} ${y},${x} ${y}`}
                    className={v.id === p.id ? "lit" : ""}
                  />
                );
              })}
            </svg>
            <Link
              className="hub"
              href="/distribution"
              title="Distribution rules"
            >
              <Box />
            </Link>
            {visible.map((v) => {
              const [x, y] = points[v.id - 1];
              return (
                <button
                  key={v.id}
                  className={
                    "node " +
                    (p.id === v.id ? "chosen " : "") +
                    (!v.active ? "off" : "")
                  }
                  style={{ left: x + "%", top: y + "%" }}
                  aria-label={v.name + " · " + v.remaining + " slots left"}
                  aria-pressed={p.id === v.id}
                  onClick={() => {
                    choose(v.id);
                    if (matchMedia("(max-width:820px)").matches)
                      document
                        .querySelector("aside")
                        ?.scrollIntoView({ behavior: "smooth" });
                  }}
                >
                  <Truck />
                  <sup>{v.active ? v.remaining : "–"}</sup>
                  <span>{v.name}</span>
                </button>
              );
            })}
            <div className="preview">
              <div className="row">
                <strong>{p.name}</strong>
                <span className="badge">
                  <i
                    style={{
                      background: !p.active
                        ? "#dc6456"
                        : p.remaining
                          ? ""
                          : "#edaf35",
                    }}
                  />
                  {!p.active ? "Inactive" : p.remaining ? "Active" : "Full"}
                </span>
              </div>
              <div className="row">
                <span>
                  <Layers />
                  {p.total} leads
                </span>
                <span>
                  <Box />
                  {p.remaining} left
                </span>
                <Link
                  href={"/leads?provider=" + p.id}
                  aria-label="View provider leads"
                >
                  <ArrowUpRight />
                </Link>
              </div>
            </div>
          </div>
        )}
        <div className="foot">
          <div className="tabs">
            {["All services", "Service 1", "Service 2", "Service 3"].map(
              (s, n) => (
                <button
                  key={s}
                  aria-pressed={service === n}
                  onClick={() => selectService(n)}
                >
                  {s}
                </button>
              ),
            )}
          </div>
          <button
            className="circle"
            title={list ? "Network view" : "List view"}
            aria-label={list ? "Network view" : "List view"}
            onClick={() => show(!list)}
          >
            {list ? <Network /> : <List />}
          </button>
        </div>
      </section>
      <aside>
        <div className="toolbar">
          <label>
            <Search />
            <input
              aria-label="Search leads"
              placeholder={
                token ? "Search provider leads" : "Search by lead ID"
              }
              maxLength={100}
              type="search"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                go(1);
                open(undefined);
              }}
            />
          </label>
          <Link
            href="/alerts"
            className="circle"
            aria-label="Notifications"
            title="Notifications"
          >
            <Bell />
            {alerts > 0 && <sup>{alerts}</sup>}
          </Link>
          <Link
            href="/settings"
            className="avatar"
            title="Workspace settings"
            aria-label="Settings"
          >
            P
          </Link>
        </div>
        {p && (
          <>
            {lead ? (
              <section className="card details">
                <button className="plain" onClick={() => open(undefined)}>
                  <ArrowLeft /> {p.name}
                </button>
                <h2>{lead.name}</h2>
                <span className="badge">{lead.status}</span>
                <p>
                  <Phone /> {lead.mobile || "Unlock to see customer details"}
                </p>
                <p>
                  {lead.city && (
                    <>
                      <MapPin /> {lead.city}
                    </>
                  )}
                </p>
                <p>{lead.description}</p>
                <p>
                  Service {lead.service} · {stamp(lead.received)}
                </p>
                <Link className="action" href={"/leads?lead=" + lead.id}>
                  Manage lead <ArrowUpRight />
                </Link>
              </section>
            ) : (
              <>
                <div className="row providerTitle">
                  <div>
                    <small>Provider details</small>
                    <h2>{p.name}</h2>
                  </div>
                  <div className="line">
                    {[-1, 1].map((step) => (
                      <button
                        className="circle"
                        key={step}
                        aria-label={
                          step === 1 ? "Next provider" : "Previous provider"
                        }
                        onClick={() =>
                          choose(
                            visible[
                              (visible.indexOf(p) + step + visible.length) %
                                visible.length
                            ].id,
                          )
                        }
                      >
                        {step === 1 ? <ChevronRight /> : <ChevronLeft />}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="line tags">
                  {p.services.map((n) => (
                    <span key={n}>Service {n}</span>
                  ))}
                  <span>
                    {p.active
                      ? p.subscribed
                        ? "Subscribed"
                        : "Active"
                      : "Inactive"}
                  </span>
                </div>
                <div
                  className="truck"
                  role="img"
                  aria-label="Amber moving truck"
                />
                <section className="capacity">
                  <div className="row">
                    <strong>Monthly quota</strong>
                    <span>
                      {p.quota - p.remaining} / {p.quota} used
                    </span>
                  </div>
                  <div className="segments">
                    {Array.from({ length: p.quota }, (_, n) => (
                      <i
                        key={n}
                        className={n < p.quota - p.remaining ? "used" : ""}
                      />
                    ))}
                  </div>
                  <div className="row">
                    <span>{p.remaining} slots left</span>
                    <span>{p.total} leads received</span>
                  </div>
                </section>
              </>
            )}
            <div className="row latest">
              <h3>{query ? "Search results" : "Latest assignments"}</h3>
              <Link
                href={
                  "/leads?provider=" +
                  p.id +
                  "&search=" +
                  encodeURIComponent(query)
                }
              >
                View all <ArrowUpRight />
              </Link>
            </div>
            {!p.leads.length ? (
              <section className="empty">
                <PackageOpen />
                <strong>
                  {query ? "No matches for " + p.name : "No assignments yet"}
                </strong>
                {query ? (
                  <button onClick={() => search("")}>Clear search</button>
                ) : (
                  <Link href="/request-service">
                    <Plus />
                    Add lead
                  </Link>
                )}
              </section>
            ) : (
              p.leads.map((l) => (
                <button
                  className="assignment"
                  key={l.id}
                  onClick={() => open(l)}
                >
                  <div className="row">
                    <strong>{l.name}</strong>
                    <span>{stamp(l.received)}</span>
                  </div>
                  <div className="row">
                    <span>
                      Service {l.service} {l.city && " · " + l.city}
                    </span>
                    <span>
                      {l.status} <ArrowUpRight />
                    </span>
                  </div>
                </button>
              ))
            )}
            {(page > 1 || Number(p.leads[0]?.matches) > 10) && (
              <div className="controls">
                <button disabled={page === 1} onClick={() => go(page - 1)}>
                  Previous
                </button>
                {page}
                <button
                  disabled={page * 10 >= Number(p.leads[0]?.matches || 0)}
                  onClick={() => go(page + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
