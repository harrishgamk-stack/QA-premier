"use client";

import { useEffect, useRef, useState } from "react";
import { Box, Factory } from "lucide-react";
import { supabase } from "@/lib/repository";
import { Button, Field } from "./ui";
import { ThemeToggle } from "./theme-toggle";

export function AccountSetup({ token }: { token?: string }) {
  const verification = useRef<Promise<string> | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    verification.current ??= (async () => {
      if (token) {
        const { data, error } = await supabase().auth.verifyOtp({
          token_hash: token,
          type: "recovery",
        });
        if (error || !data.session) throw new Error("This setup link has expired or was already used. Request a new link from your administrator.");
        return data.session.user.email || "Company account";
      }
      const { data: { session }, error } = await supabase().auth.getSession();
      if (error || !session) throw new Error("Open the secure setup link provided by your administrator.");
      return session.user.email || "Company account";
    })();
    verification.current.then(
      (value) => { if (active) setEmail(value); },
      (reason: Error) => { if (active) setError(reason.message); },
    );
    return () => { active = false; };
  }, [token]);

  return (
    <div className="login-screen">
      <section className="login-brand">
        <div className="brand-icon"><Box size={36} /></div>
        <div className="eyebrow">PREMIER CENTRE GROUP</div>
        <h1>Your quality workspace.</h1>
        <p>Set your password to access your authorized company workspace.</p>
        <div><Factory size={20} />Plant A &amp; Plant C</div>
      </section>
      <section className="login-form">
        <ThemeToggle />
        <div className="eyebrow">PREMIER QUALITY MANAGEMENT</div>
        <h2>Set your account password</h2>
        <p>{email || (error ? "A valid setup session is required." : "Verifying your secure link…")}</p>
        <form onSubmit={async (event) => {
          event.preventDefault();
          if (!email || busy) return;
          const data = new FormData(event.currentTarget);
          const password = String(data.get("password"));
          if (password.length < 12) { setError("Use at least 12 characters."); return; }
          if (password !== data.get("confirm")) { setError("The passwords do not match."); return; }
          setBusy(true);
          setError("");
          try {
            const { error } = await supabase().auth.updateUser({ password });
            if (error) throw error;
            window.location.replace("/");
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Password could not be saved.");
            setBusy(false);
          }
        }}>
          <Field label="New password">
            <input name="password" type="password" autoComplete="new-password" minLength={12} required disabled={!email || busy} />
          </Field>
          <Field label="Confirm password">
            <input name="confirm" type="password" autoComplete="new-password" minLength={12} required disabled={!email || busy} />
          </Field>
          {error && <div className="callout danger" role="alert">{error}</div>}
          <Button variant="primary" disabled={!email || busy}>{busy ? "Saving password…" : "Save password and open workspace"}</Button>
        </form>
        <p className="subtle">Use at least 12 characters. Keep your setup link private.</p>
        <a href="/">Return to sign in</a>
      </section>
    </div>
  );
}
