import "@fontsource-variable/manrope";
import "./styles.css";
import Shell from "../components/Shell";
export const metadata = {
  title: "Prowider · Lead distribution",
  description: "Track enquiries and manage your moving service providers.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
