import { LoginClient } from "@/components/LoginClient";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const showDemoAccounts =
    process.env.ENABLE_DEMO_ACCOUNTS === "true" ||
    process.env.NODE_ENV !== "production";

  return <LoginClient showDemoAccounts={showDemoAccounts} />;
}
