"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Layers, LayoutDashboard, Plus, FlaskConical } from "lucide-react";
import "./styles.css";
export default function Layout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return (
    <html lang="en">
      <head>
        <title>Prowider | Lead distribution</title>
      </head>
      <body>
        <header>
          <nav>
            <Link className="brand" href="/">
              <Layers />
              Prowider
            </Link>
            {(
              [
                ["/dashboard", "Dashboard", LayoutDashboard],
                ["/request-service", "New enquiry", Plus],
                ["/test-tools", "Test tools", FlaskConical],
              ] as const
            ).map(([url, label, Icon]) => (
              <Link
                key={url}
                aria-current={path === url ? "page" : undefined}
                href={url}
              >
                <Icon size={17} />
                {label}
              </Link>
            ))}
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
