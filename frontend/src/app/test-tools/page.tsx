"use client";
import { useState } from "react";
import { api, type Provider } from "../../lib/api";
type Status = {
  pending: { id: number; reason: string }[];
  notifications: { id: number; provider: number; status: string }[];
};
export default function Tools() {
  const [key, set] = useState(""),
    [status, show] = useState<Status>(),
    [providers, update] = useState<Provider[]>([]),
    [result, log] = useState(""),
    [busy, wait] = useState(false),
    [service, choose] = useState(1),
    [provider, pick] = useState(1),
    [fail, toggle] = useState(false);
  async function run(action = "", data?: object) {
    wait(true);
    log("Working…");
    let message = "Updated";
    try {
      if (action) {
        const response = await api("/test/" + action, data, key);
        message =
          action === "generate"
            ? response.filter(
                (r: { providers?: number[] }) => r.providers?.length === 3,
              ).length +
              " assigned · " +
              response.filter((r: { reason?: string }) => r.reason).length +
              " pending · " +
              response.filter((r: { error?: string }) => r.error).length +
              " failed"
            : JSON.stringify(response);
      }
      show(await api("/test/status", undefined, key));
      update(await api("/dashboard"));
      log(message);
    } catch (e) {
      log((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <small>Developer workspace</small>
      <h1>Test tools</h1>
      <form
        className="controls"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input
          type="password"
          placeholder="Test access key"
          aria-label="Test access key"
          required
          value={key}
          onChange={(e) => {
            set(e.target.value);
            show(undefined);
            log("");
          }}
        />
        <button disabled={busy}>{status ? "Refresh" : "Unlock tools"}</button>
      </form>
      <output>{result}</output>
      {status && (
        <fieldset disabled={busy}>
          <p>
            These actions change the connected database. Successful payments
            reset the selected provider’s quota.
          </p>
          <div className="grid">
            <section className="card">
              <h2>Generate enquiries</h2>
              <select
                aria-label="Service"
                onChange={(e) => choose(Number(e.target.value))}
              >
                {[1, 2, 3].map((n) => (
                  <option value={n} key={n}>
                    Service {n}
                  </option>
                ))}
              </select>
              <p>
                <label>
                  <input
                    type="checkbox"
                    checked={fail}
                    onChange={(e) => toggle(e.target.checked)}
                  />{" "}
                  Simulate failed notifications
                </label>
              </p>
              <div className="controls">
                {[1, 10, 20].map((count) => (
                  <button
                    key={count}
                    onClick={() => run("generate", { service, count, fail })}
                  >
                    Generate {count}
                  </button>
                ))}
              </div>
            </section>
            <section className="card">
              <h2>Payment simulation</h2>
              <select
                aria-label="Provider"
                onChange={(e) => pick(Number(e.target.value))}
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.remaining} left
                  </option>
                ))}
              </select>
              <div className="controls">
                {["success", "failed", "duplicate", "invalid"].map((mode) => (
                  <button
                    key={mode}
                    onClick={() => run("payment", { provider, mode })}
                  >
                    {mode === "invalid" ? "Invalid signature" : mode}
                  </button>
                ))}
              </div>
            </section>
            <section className="card">
              <h2>Pending leads ({status.pending.length})</h2>
              {status.pending.map((p) => (
                <p className="row" key={p.id}>
                  #{p.id} · {p.reason}
                  <button onClick={() => run("retry", { id: p.id })}>
                    Retry
                  </button>
                </p>
              ))}
            </section>
            <section className="card">
              <h2>Notifications to retry ({status.notifications.length})</h2>
              {status.notifications.map((n) => (
                <p className="row" key={n.id}>
                  #{n.id} · Provider {n.provider} · {n.status}
                  <button onClick={() => run("notify", { id: n.id })}>
                    Retry
                  </button>
                </p>
              ))}
            </section>
          </div>
        </fieldset>
      )}
    </>
  );
}
