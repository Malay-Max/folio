"use client";

import React, { useState } from "react";
import { useParams, useRouter } from "next/navigation";

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: params.token,
          name,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not accept invite");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center px-4">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md bg-surface-container-lowest rounded-xl p-6 shadow-md border border-outline-variant/40 space-y-4"
      >
        <h1 className="font-headline-md text-headline-md text-on-surface">
          Accept Study Vault Invitation
        </h1>
        <p className="font-body-sm text-on-surface-variant">
          Create your reader account to browse your permitted study notes.
        </p>
        {error && (
          <div className="p-3 rounded-lg bg-error-container text-on-error-container text-sm">
            {error}
          </div>
        )}
        <div className="space-y-1">
          <label className="font-ui-label-sm uppercase text-on-surface-variant">
            Full Name
          </label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface"
          />
        </div>
        <div className="space-y-1">
          <label className="font-ui-label-sm uppercase text-on-surface-variant">
            Password (8+ characters)
          </label>
          <input
            required
            type="password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 rounded-lg bg-primary text-on-primary font-ui-label-md"
        >
          {loading ? "Activating..." : "Activate Account"}
        </button>
      </form>
    </div>
  );
}
