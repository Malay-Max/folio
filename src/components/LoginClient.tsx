"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const DEMO_ACCOUNTS = [
  {
    label: "Owner (Super Admin)",
    desc: "Sees all folders including 04-Personal-Archive & ACL Studio",
    email: "admin@folio.local",
    pass: "AdminStudy123!",
  },
  {
    label: "Alex (Math & CS Peer)",
    desc: "Allowed Math & CS; 03-SVD & 04-Personal-Archive hidden",
    email: "alex@study.local",
    pass: "StudyPass123!",
  },
  {
    label: "Maya (Chem Peer)",
    desc: "Allowed 03-Organic-Chemistry + 01-my-mistake-log.md only",
    email: "maya@study.local",
    pass: "StudyPass123!",
  },
];

export function LoginClient({
  showDemoAccounts,
}: {
  showDemoAccounts: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submitLogin = async (targetEmail: string, targetPass: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password: targetPass }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center text-on-primary shadow-sm">
              <span
                className="material-symbols-outlined text-[24px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                auto_stories
              </span>
            </div>
            <span className="font-headline-md text-headline-md text-on-surface">
              Folio
            </span>
          </Link>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Sign in to access your study vault and permitted notes.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitLogin(email, password);
          }}
          className="bg-surface-container-lowest rounded-xl p-6 shadow-md border border-outline-variant/40 space-y-4"
        >
          {error && (
            <div className="p-3 rounded-lg bg-error-container text-on-error-container text-sm font-medium">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="email"
              className="block font-ui-label-sm text-ui-label-sm uppercase text-on-surface-variant"
            >
              Email Address
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@folio.local"
              className="w-full px-3 py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="password"
              className="block font-ui-label-sm text-ui-label-sm uppercase text-on-surface-variant"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-3 py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-ui-label-md text-ui-label-md shadow-sm transition-colors disabled:opacity-60"
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        {showDemoAccounts && (
          <div className="bg-surface-container-lowest rounded-xl p-4 border border-outline-variant/40 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-ui-label-sm text-ui-label-sm uppercase text-on-surface-variant">
                Seeded RBAC Accounts (Click to Sign In)
              </span>
              <span className="material-symbols-outlined text-[16px] text-tertiary">
                shield_person
              </span>
            </div>
            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    void submitLogin(acc.email, acc.pass);
                  }}
                  className="w-full text-left p-2.5 rounded-lg bg-surface-container-low hover:bg-surface-container transition-colors flex flex-col gap-0.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-ui-label-md text-on-surface font-semibold">
                      {acc.label}
                    </span>
                    <span className="font-code-block text-xs text-primary">
                      {acc.email}
                    </span>
                  </div>
                  <span className="font-ui-label-sm text-on-surface-variant">
                    {acc.desc}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
