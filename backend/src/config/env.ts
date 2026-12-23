import { z } from "zod";
import { emailStatus } from "../modules/notifications/index.ts";

export function config() {
  const production = process.env.NODE_ENV === "production";
  const env = z
    .object({
      PORT: z.coerce.number().int().min(1).max(65535).default(4000),
      FRONTEND_URL: z.url().refine((value) => {
        const url = new URL(value);
        return (
          url.origin === value &&
          (url.protocol === "https:" ||
            (!production && url.protocol === "http:"))
        );
      }),
      DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
      WEBHOOK_SECRET: z.string().min(production ? 32 : 1),
      TEST_ACCESS_KEY: z.string().min(production ? 32 : 1),
      EMAIL_MODE: z.enum(["simulate", "resend"]).default("simulate"),
    })
    .safeParse({
      ...process.env,
      FRONTEND_URL:
        process.env.FRONTEND_URL ??
        (production ? undefined : "http://localhost:3000"),
    });
  if (!env.success)
    throw Error(
      "Check environment variables: " +
        env.error.issues.map((i) => i.path.join(".")).join(", "),
    );
  if (env.data.WEBHOOK_SECRET === env.data.TEST_ACCESS_KEY)
    throw Error("Use independent test and webhook secrets");
  if (env.data.EMAIL_MODE === "resend" && !emailStatus().configured)
    throw Error("Incomplete Resend configuration");
  return { port: env.data.PORT, host: production ? "0.0.0.0" : "127.0.0.1" };
}
