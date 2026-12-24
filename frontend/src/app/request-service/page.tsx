"use client";
import { useState } from "react";
import { api } from "../../lib/api";
import { useAccess } from "../../components/Shell";
export default function Enquiry() {
  const { token } = useAccess();
  const [message, set] = useState(""),
    [busy, wait] = useState(false);
  return (
    <section className="enquiry">
      <div className="pitch">
        <small>Customer enquiries</small>
        <h1>Request a service</h1>
        <p>
          Use sample details only. Enquiries appear on the public dashboard.
        </p>
        <div className="truck" role="img" aria-label="Moving truck" />
      </div>
      <form
        className="card grid"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            data = Object.fromEntries(new FormData(form));
          wait(true);
          set("");
          try {
            const result = await api(
              "/leads",
              {
                ...data,
                service: Number(data.service),
              },
              token,
            );
            set(
              "Enquiry #" +
                result.id +
                (result.reason
                  ? " saved and waiting for available providers."
                  : " shared with three providers."),
            );
            form.reset();
          } catch (err) {
            set((err as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <label>
          Customer name
          <input name="name" placeholder="Full name" required maxLength={100} />
        </label>
        <label>
          Mobile number
          <input
            name="mobile"
            required
            inputMode="numeric"
            pattern="[0-9]{10}"
            placeholder="10 digits"
          />
        </label>
        <label>
          City
          <input name="city" placeholder="Your city" required maxLength={100} />
        </label>
        <label>
          Service type
          <select name="service" required defaultValue="">
            <option value="" disabled>
              Select service
            </option>
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                Service {n}
              </option>
            ))}
          </select>
        </label>
        <label className="wide">
          What do you need?
          <textarea
            placeholder="Describe your move and any special requirements"
            rows={5}
            name="description"
            maxLength={2000}
            required
          />
        </label>
        <button disabled={busy}>
          {busy ? "Submitting…" : "Submit enquiry →"}
        </button>
        <output>{message}</output>
      </form>
    </section>
  );
}
