"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect, createContext, useContext } from "react";
import {
  Box,
  LayoutDashboard,
  UsersRound,
  GitFork,
  ChartNoAxesCombined,
  Settings2,
  Plus,
  FlaskConical,
  Inbox,
  KeyRound,
  ArrowUpRight,
  Menu,
  X,
  ArrowLeft,
} from "lucide-react";
import { api } from "../lib/api";
const links = [
  ["/dashboard", "Overview", LayoutDashboard],
  ["/leads", "Leads", Inbox],
  ["/agents", "Providers", UsersRound],
  ["/distribution", "Distribution", GitFork],
  ["/reports", "Reports", ChartNoAxesCombined],
  ["/test-tools", "Test tools", FlaskConical],
  ["/settings", "Settings", Settings2],
] as const;
const Access = createContext({ token: "", setToken: (_key: string) => {} });
export const useAccess = () => useContext(Access);
export function Gate({ children }: { children: React.ReactNode }) {
  const { token, setToken } = useAccess();
  const [msg, set] = useState("");
  if (token) return children;
  return (
    <section className="card gate">
      <KeyRound />
      <h2>Unlock management tools</h2>
      <p>
        Enter the backend test access key to manage provider records and
        reports. It stays in this tab’s memory.
      </p>
      <form
        className="controls"
        onSubmit={async (e) => {
          e.preventDefault();
          const value = String(new FormData(e.currentTarget).get("key")).trim();
          set("Checking…");
          try {
            await api("/test/status", undefined, value);
            setToken(value);
          } catch (e) {
            set((e as Error).message);
          }
        }}
      >
        <input
          name="key"
          type="password"
          placeholder="Test access key"
          aria-label="Test access key"
          required
        />
        <button>
          Unlock <ArrowUpRight />
        </button>
      </form>
      <output>{msg}</output>
      <Link href="/">Back to overview</Link>
    </section>
  );
}
export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname(),
    home = path === "/" || path === "/dashboard";
  const [menu, toggle] = useState(false),
    [token, setToken] = useState("");
  useEffect(() => {
    toggle(false);
  }, [path]);
  return (
    <Access.Provider value={{ token, setToken }}>
      <div className={home ? "home" : "inner"}>
        <header>
          <Link className="brand" href="/">
            <Box />
            Prowider
          </Link>
          <nav className={menu ? "opened" : ""}>
            {links.map(([url, title, Icon]) => (
              <Link
                key={url}
                href={url}
                onClick={() => toggle(false)}
                className="circle"
                aria-label={title}
                title={title}
                aria-current={
                  path === url || (url === "/dashboard" && home)
                    ? "page"
                    : undefined
                }
              >
                <Icon />
                <span>{title}</span>
              </Link>
            ))}
          </nav>
          {path === "/request-service" ? (
            <Link className="action" href="/">
              <ArrowLeft /> Overview
            </Link>
          ) : (
            <Link className="action" href="/request-service">
              <Plus />
              Add lead
            </Link>
          )}
          <button
            className="circle mobile"
            aria-label="Toggle navigation"
            onClick={() => toggle(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </header>
        <main>{children}</main>
      </div>
    </Access.Provider>
  );
}
