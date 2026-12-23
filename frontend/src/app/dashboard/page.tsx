"use client";
import { useState, useEffect } from "react";
import { api, type Provider } from "../../lib/api";
export default function Dashboard() {
  const [providers, update] = useState<Provider[]>([]),
    [error, warn] = useState(""),
    [page, go] = useState(1),
    [service, filter] = useState("0"),
    [query, search] = useState(""),
    [selected, select] = useState(1);
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const data = await api(
          "/dashboard?" +
            new URLSearchParams({ search: query, page: String(page), service }),
        );
        if (active) {
          update(data);
          warn("");
        }
      } catch (e) {
        if (active) warn((e as Error).message);
      }
      if (active) timer = setTimeout(load, 4000);
    }
    timer = setTimeout(load, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, page, service]);
  const p = providers.find((x) => x.id === selected);
  return (
    <>
      <div className="row">
        <div>
          <small>Overview</small>
          <h1>Provider dashboard</h1>
        </div>
        <span role="status">
          {error || (!p ? "Connecting…" : "●  Auto-refresh on")}
        </span>
      </div>
      <div className="cards">
        {providers.map((x) => (
          <button
            className={"card provider " + (x === p ? "chosen" : "")}
            key={x.id}
            onClick={() => {
              select(x.id);
              go(1);
            }}
          >
            <div className="row">
              <strong>{x.name}</strong>
              <small>
                {x.active
                  ? x.subscribed
                    ? "Subscribed"
                    : "Active"
                  : "Inactive"}
              </small>
            </div>
            <p>Services {x.services.join(" · ")}</p>
            <b>{x.remaining}</b> / {x.quota} left this month
            <progress value={x.remaining} max={x.quota} />
            {x.total} leads received
          </button>
        ))}
      </div>
      {p && (
        <article className="card">
          <div className="row">
            <h2>{p.name} · Leads</h2>
            <div className="controls">
              <input
                type="search"
                placeholder="Search leads"
                aria-label="Search leads"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  go(1);
                }}
              />
              <select
                aria-label="Service"
                value={service}
                onChange={(e) => {
                  filter(e.target.value);
                  go(1);
                }}
              >
                <option value="0">All services</option>
                {[1, 2, 3].map((n) => (
                  <option value={n} key={n}>
                    Service {n}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Customer",
                    "City",
                    "Service",
                    "Requirement",
                    "Received",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.leads.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <strong>{l.name}</strong>
                      <br />
                      {l.mobile}
                    </td>
                    <td>{l.city}</td>
                    <td>Service {l.service}</td>
                    <td>{l.description}</td>
                    <td>{new Date(l.received).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!p.leads.length && <p>No matching leads yet.</p>}
          <div className="controls">
            <button disabled={page === 1} onClick={() => go(page - 1)}>
              Previous
            </button>
            Page {page}
            <button
              disabled={!(Number(p.leads[0]?.matches) > page * 10)}
              onClick={() => go(page + 1)}
            >
              Next
            </button>
          </div>
        </article>
      )}
    </>
  );
}
