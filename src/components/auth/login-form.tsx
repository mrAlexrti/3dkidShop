"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getSession, signIn } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { useLangStore } from "@/store/lang-store";

function getSafeCallbackUrl(value: string | null) {
  return value?.startsWith("/") ? value : "/admin";
}

function getRedirectTarget(responseUrl: string | null | undefined, fallbackUrl: string) {
  if (!responseUrl) return fallbackUrl;

  try {
    const parsedUrl = new URL(responseUrl, window.location.origin);
    if (parsedUrl.origin !== window.location.origin) return fallbackUrl;

    return `${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}`;
  } catch {
    return fallbackUrl;
  }
}

export function LoginForm({ isTestMode }: { isTestMode: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<"credentials" | "session" | "failed" | null>(null);
  const [fields, setFields] = useState({ username: false, password: false });
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  const { t } = useLangStore();
  const copy = t.admin.login;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current) return;
    setError(null);
    const invalid = { username: !username.trim(), password: !password };
    setFields(invalid);
    if (invalid.username || invalid.password) {
      event.currentTarget.querySelector<HTMLElement>(invalid.username ? "#admin-username" : "#admin-password")?.focus();
      return;
    }
    inFlight.current = true;
    setLoading(true);

    const callbackUrl = getSafeCallbackUrl(searchParams.get("callbackUrl"));

    try {
      const response = await signIn("credentials", {
        username,
        password,
        redirect: false,
        callbackUrl,
      });

      if (!response) {
        throw new Error("empty_signin_response");
      }

      if (response.error || response.ok === false) {
        setError(response.error === "CredentialsSignin" || response.code === "invalid_credentials" ? "credentials" : "failed");
        return;
      }

      const session = await getSession();
      if (!session?.user) {
        setError("session");
        return;
      }

      router.replace(getRedirectTarget(response.url, callbackUrl));
      router.refresh();
    } catch {
      setError("failed");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="container-shop flex min-h-[70vh] items-center justify-center py-20">
      <form noValidate onSubmit={onSubmit} aria-busy={loading} className="glass w-full max-w-sm rounded-xl2 p-8 shadow-soft">
        <h1 className="font-display text-2xl">{copy.title}</h1>

        {isTestMode && (
          <div className="mt-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
            {copy.testMode}
            <span className="mt-1 block text-xs font-normal text-amber-700">
              {copy.testDetail}
            </span>
          </div>
        )}

        <div className="mt-6 space-y-4">
          <div>
          <label className="sr-only" htmlFor="admin-username">{copy.username}</label>
          <input id="admin-username" name="username" required
            type="text"
            placeholder={copy.username}
            value={username}
            onChange={(event) => { setUsername(event.target.value); setFields((current) => ({ ...current, username: false })); }}
            autoComplete="username"
            aria-invalid={fields.username} aria-describedby={fields.username ? "admin-username-error" : undefined}
            className="w-full rounded-xl border border-ink/10 bg-white px-4 py-2.5 text-sm outline-none focus:border-pink-400"
          />
          {fields.username && <p className="mt-1 text-sm text-red-700" id="admin-username-error" role="alert">{copy.usernameRequired}</p>}
          </div>

          <div>
          <label className="sr-only" htmlFor="admin-password">{copy.password}</label>
          <input id="admin-password" name="password" required
            type="password"
            placeholder={copy.password}
            value={password}
            onChange={(event) => { setPassword(event.target.value); setFields((current) => ({ ...current, password: false })); }}
            autoComplete="current-password"
            aria-invalid={fields.password} aria-describedby={fields.password ? "admin-password-error" : undefined}
            className="w-full rounded-xl border border-ink/10 bg-white px-4 py-2.5 text-sm outline-none focus:border-pink-400"
          />
          {fields.password && <p className="mt-1 text-sm text-red-700" id="admin-password-error" role="alert">{t.account.validation.passwordRequired}</p>}
          </div>

        </div>

        {error && <p role="alert" className="mt-4 rounded-xl bg-pink-50 px-4 py-2 text-sm text-pink-600">{copy[error]}</p>}

        <Button type="submit" size="lg" className="mt-6 w-full" disabled={loading}>
          {loading ? t.common.loading : t.account.signIn}
        </Button>
      </form>
    </div>
  );
}
