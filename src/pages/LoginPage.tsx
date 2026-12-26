import {
  sendEmailVerification,
  signInWithPopup,
  signInWithRedirect,
  type MultiFactorResolver,
} from "firebase/auth";
import { Lock } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { UNREGISTERED_ACCESS_MESSAGE } from "@shared/user-management";
import { useAuth } from "@/context/AuthContext";
import { auth, usingEmulators } from "@/lib/firebase";
import {
  consumeGoogleRedirectResult,
  GOOGLE_SIGNIN_ERROR_KEY,
  GOOGLE_SIGNIN_INCOMPLETE_MESSAGE,
  GOOGLE_SIGNIN_PENDING_KEY,
  googleProvider,
  googleSignInError,
  prefersGoogleRedirect,
} from "@/lib/google-auth";
import { finishTotpSignIn, isMultiFactorError, mfaErrorMessage, resolverFor } from "@/lib/mfa";

export default function LoginPage() {
  const { user, profile, loading, emailVerified, signOutUser, refreshUser, accessDenied } = useAuth();
  const [error, setError] = useState(() => sessionStorage.getItem(GOOGLE_SIGNIN_ERROR_KEY) ?? "");
  const [pending, setPending] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [resolver, setResolver] = useState<MultiFactorResolver | null>(null);
  const [otp, setOtp] = useState("");

  useEffect(() => {
    if (!auth) return;
    const firebaseAuth = auth;
    const pendingRedirect = sessionStorage.getItem(GOOGLE_SIGNIN_PENDING_KEY) === "1";
    void consumeGoogleRedirectResult(firebaseAuth)
      .then((result) => {
        sessionStorage.removeItem(GOOGLE_SIGNIN_PENDING_KEY);
        if (!result && pendingRedirect && !firebaseAuth.currentUser) {
          sessionStorage.setItem(GOOGLE_SIGNIN_ERROR_KEY, GOOGLE_SIGNIN_INCOMPLETE_MESSAGE);
          setError(GOOGLE_SIGNIN_INCOMPLETE_MESSAGE);
        }
      })
      .catch((caught: unknown) => {
        sessionStorage.removeItem(GOOGLE_SIGNIN_PENDING_KEY);
        if (isMultiFactorError(caught)) {
          setResolver(resolverFor(caught));
          return;
        }
        const message = googleSignInError(caught, usingEmulators);
        sessionStorage.setItem(GOOGLE_SIGNIN_ERROR_KEY, message);
        setError(message);
      });
  }, []);

  if (!loading && user && emailVerified && profile) return <Navigate to="/" replace />;

  if (loading) {
    return (
      <LoginShell>
        <p className="login-status">Signing in…</p>
      </LoginShell>
    );
  }

  if (user && !emailVerified) {
    return (
      <LoginShell>
        <h1 className="login-heading">Verify your TargetBay email</h1>
        <p className="login-subtitle">BayIQ stays locked until this mailbox is verified. Check your inbox, then refresh this page.</p>
        {error ? <p className="login-error">{error}</p> : null}
        {verificationSent ? <p className="login-note">A verification email is on the way.</p> : null}
        <div className="login-actions">
          <button className="login-google" type="button" disabled={pending} onClick={() => void sendVerification()}>
            {pending ? "Sending…" : "Send verification email"}
          </button>
          <button className="login-secondary" type="button" disabled={pending} onClick={() => void refreshAfterVerify()}>
            I have verified
          </button>
          <button className="login-secondary" type="button" onClick={() => void signOutUser()}>
            Sign out
          </button>
        </div>
      </LoginShell>
    );
  }

  if (user && emailVerified && !profile) {
    return (
      <LoginShell>
        <h1 className="login-heading">BayIQ access is not available</h1>
        <p className="login-subtitle">{accessDenied ?? UNREGISTERED_ACCESS_MESSAGE}</p>
        <button className="login-secondary" type="button" onClick={() => void signOutUser()}>
          Sign out
        </button>
      </LoginShell>
    );
  }

  async function sendVerification() {
    if (!auth?.currentUser) return;
    setPending(true);
    setError("");
    try {
      await sendEmailVerification(auth.currentUser);
      setVerificationSent(true);
    } catch (caught) {
      setError(googleSignInError(caught, usingEmulators));
    } finally {
      setPending(false);
    }
  }

  async function refreshAfterVerify() {
    setPending(true);
    setError("");
    try {
      await refreshUser();
      if (!auth?.currentUser?.emailVerified) setError("This email is still unverified.");
    } catch (caught) {
      setError(googleSignInError(caught, usingEmulators));
    } finally {
      setPending(false);
    }
  }

  async function submitMfa(event: FormEvent) {
    event.preventDefault();
    if (!resolver) return;
    setPending(true);
    setError("");
    try {
      await finishTotpSignIn(resolver, otp);
      setResolver(null);
      setOtp("");
    } catch (caught) {
      setError(mfaErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function google() {
    if (!auth) return;
    setPending(true);
    setError("");
    sessionStorage.removeItem(GOOGLE_SIGNIN_ERROR_KEY);
    sessionStorage.setItem(GOOGLE_SIGNIN_PENDING_KEY, "1");
    try {
      if (prefersGoogleRedirect()) {
        await signInWithRedirect(auth, googleProvider());
        return;
      }
      await signInWithPopup(auth, googleProvider());
      sessionStorage.removeItem(GOOGLE_SIGNIN_PENDING_KEY);
    } catch (caught) {
      if (isMultiFactorError(caught)) {
        sessionStorage.removeItem(GOOGLE_SIGNIN_PENDING_KEY);
        setResolver(resolverFor(caught));
        setError("");
      } else if (typeof caught === "object" && caught && "code" in caught && (caught as { code?: string }).code === "auth/popup-blocked") {
        try {
          await signInWithRedirect(auth, googleProvider());
          return;
        } catch (redirectError) {
          sessionStorage.removeItem(GOOGLE_SIGNIN_PENDING_KEY);
          const message = googleSignInError(redirectError, usingEmulators);
          sessionStorage.setItem(GOOGLE_SIGNIN_ERROR_KEY, message);
          setError(message);
        }
      } else {
        sessionStorage.removeItem(GOOGLE_SIGNIN_PENDING_KEY);
        const message = googleSignInError(caught, usingEmulators);
        sessionStorage.setItem(GOOGLE_SIGNIN_ERROR_KEY, message);
        setError(message);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <LoginShell plain={!!resolver}>
      {resolver ? (
        <form onSubmit={(event) => void submitMfa(event)} className="login-mfa">
          <h1 className="login-heading">Authenticator code</h1>
          <p className="login-subtitle">Enter the 6-digit code from your authenticator app.</p>
          <label className="login-label">
            Code
            <input className="login-input" inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value)} required />
          </label>
          {error ? <p className="login-error">{error}</p> : null}
          <button className="login-google" type="submit" disabled={pending}>
            {pending ? "Verifying…" : "Verify"}
          </button>
          <button className="login-text" type="button" onClick={() => { setResolver(null); setOtp(""); setError(""); }}>
            Back to sign in
          </button>
        </form>
      ) : (
        <>
          <BayIqMark />
          <h1 className="login-heading">Clarity Starts Here</h1>
          <p className="login-subtitle">Sign in to explore the numbers behind our growth.</p>
          {error ? <p className="login-error">{error}</p> : null}
          <button className="login-google" type="button" disabled={pending} onClick={() => void google()}>
            <GoogleMark />
            {pending ? "Continuing with Google…" : "Continue with Google"}
          </button>
          <p className="login-restrict">
            <Lock className="login-lock" aria-hidden="true" />
            Access is restricted to TargetBay Google accounts registered by Admin.
          </p>
          <Sparkline />
        </>
      )}
    </LoginShell>
  );
}

function LoginShell({ children, plain = true }: { children: ReactNode; plain?: boolean }) {
  return (
    <div className="login-page">
      <div className="login-wave login-wave-left" aria-hidden="true" />
      <div className="login-wave login-wave-right" aria-hidden="true" />
      <div className="login-wave login-wave-bottom" aria-hidden="true" />
      <section className={plain ? "login-card login-card-plain" : "login-card"}>{children}</section>
    </div>
  );
}

function BayIqMark() {
  return (
    <div className="login-brand">
      <svg className="login-bars" viewBox="0 0 36 28" aria-hidden="true">
        <rect x="1" y="14" width="7" height="13" rx="2" fill="#22D3EE" />
        <rect x="11" y="8" width="7" height="19" rx="2" fill="#3B82F6" />
        <rect x="21" y="2" width="7" height="25" rx="2" fill="#2563EB" />
      </svg>
      <span className="login-wordmark">
        Bay<span>IQ</span>
      </span>
      <span className="login-spark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

function GoogleMark() {
  return (
    <span className="login-google-mark" aria-hidden="true">
      <svg viewBox="0 0 18 18">
        <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
        <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.71H.96v2.33A9 9 0 0 0 9 18Z" />
        <path fill="#FBBC05" d="M3.97 10.71A5.41 5.41 0 0 1 3.69 9c0-.6.1-1.17.28-1.71V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.04l3.01-2.33Z" />
        <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
      </svg>
    </span>
  );
}

function Sparkline() {
  return (
    <svg className="login-chart" viewBox="0 0 360 72" aria-hidden="true">
      <defs>
        <linearGradient id="login-chart-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#34D399" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#34D399" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M0 50 C40 48, 58 56, 86 46 C118 34, 140 52, 172 40 C206 26, 228 44, 258 30 C286 18, 312 28, 360 16 L360 72 L0 72 Z" fill="url(#login-chart-fill)" />
      <path d="M0 50 C40 48, 58 56, 86 46 C118 34, 140 52, 172 40 C206 26, 228 44, 258 30 C286 18, 312 28, 360 16" fill="none" stroke="#34D399" strokeWidth="2.4" />
      <circle cx="360" cy="16" r="4.5" fill="#6EE7B7" />
    </svg>
  );
}
