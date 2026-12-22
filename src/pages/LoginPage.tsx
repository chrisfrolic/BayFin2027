import {
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  type MultiFactorResolver,
} from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { UNREGISTERED_ACCESS_MESSAGE } from "@shared/user-management";
import { auth, functions, usingEmulators } from "@/lib/firebase";
import { finishTotpSignIn, isMultiFactorError, mfaErrorMessage, resolverFor } from "@/lib/mfa";
import { controlClass, errorMessage } from "@/lib/utils";

export default function LoginPage() {
  const { user, profile, loading, emailVerified, signOutUser, refreshUser, accessDenied } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [resolver, setResolver] = useState<MultiFactorResolver | null>(null);
  const [otp, setOtp] = useState("");

  if (!loading && user && emailVerified && profile) return <Navigate to="/" replace />;

  if (!loading && user && !emailVerified) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        <div className="max-w-md">
          <h1 className="text-xl font-semibold">Verify your TargetBay email</h1>
          <p className="mt-2 text-sm text-[#667085]">BayIQ stays locked until this mailbox is verified. Check your inbox, then refresh this page.</p>
          {error ? <p className="mt-3 text-sm text-rose-700">{error}</p> : null}
          {verificationSent ? <p className="mt-3 text-sm text-[#667085]">A verification email is on the way.</p> : null}
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button type="button" disabled={pending} onClick={() => void sendVerification()}>
              Send verification email
            </Button>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => void refreshAfterVerify()}>
              I have verified
            </Button>
            <Button type="button" variant="secondary" onClick={() => void signOutUser()}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!loading && user && emailVerified && !profile) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        <div className="max-w-md">
          <h1 className="text-xl font-semibold">BayIQ access is not available</h1>
          <p className="mt-2 text-sm text-[#667085]">{accessDenied ?? UNREGISTERED_ACCESS_MESSAGE}</p>
          <Button className="mt-4" type="button" variant="secondary" onClick={() => void signOutUser()}>
            Sign out
          </Button>
        </div>
      </div>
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
      setError(errorMessage(caught));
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
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!auth) return;
    setPending(true);
    setError("");
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (caught) {
      if (isMultiFactorError(caught)) {
        setResolver(resolverFor(caught));
        setError("");
      } else {
        setError(errorMessage(caught));
        if (functions) {
          void httpsCallable(functions, "recordFailedLogin")({ email: email.trim() }).catch(() => undefined);
        }
      }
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

  async function resetPassword() {
    if (!auth || !email.trim()) {
      setError("Enter your email to reset the password.");
      return;
    }
    setPending(true);
    setError("");
    setResetSent(false);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setResetSent(true);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function google() {
    if (!auth) return;
    setPending(true);
    setError("");
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (caught) {
      if (isMultiFactorError(caught)) {
        setResolver(resolverFor(caught));
      } else {
        setError(usingEmulators ? "Google sign-in needs a real Firebase project. Use an emulator account on this screen." : errorMessage(caught));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_0.9fr]">
      <section className="hidden flex-col justify-between bg-[#0B1020] px-12 py-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-[#6D28D9] font-semibold">B</div>
          <div>
            <div className="text-sm font-semibold tracking-[0.16em]">BAYIQ</div>
            <div className="text-xs text-[#98A2B3]">TargetBay · Financial Intelligence</div>
          </div>
        </div>
        <div>
          <h1 className="max-w-md text-4xl leading-tight font-semibold tracking-tight">One dashboard. All products. Complete financial visibility.</h1>
          <p className="mt-4 max-w-md text-sm leading-6 text-[#D0D5DD]">
            BayIQ gives TargetBay management a single view of revenue, expenses, payroll allocation, infrastructure, and product contribution.
          </p>
        </div>
        <p className="text-xs text-[#98A2B3]">Internal use. Not an accounting ledger.</p>
      </section>
      <section className="flex items-center justify-center px-6 py-12">
        {resolver ? (
          <form onSubmit={(event) => void submitMfa(event)} className="w-full max-w-sm">
            <h2 className="text-2xl font-semibold tracking-tight">Authenticator code</h2>
            <p className="mt-1 text-sm text-[#667085]">Enter the 6-digit code from your authenticator app.</p>
            <label className="mt-6 block text-sm font-medium">
              Code
              <input className={`${controlClass} mt-1.5`} inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value)} required />
            </label>
            {error ? <p className="mt-3 text-sm text-rose-700">{error}</p> : null}
            <Button className="mt-5 w-full" type="submit" disabled={pending}>
              {pending ? "Verifying…" : "Verify"}
            </Button>
            <button className="mt-3 w-full text-sm text-[#6D28D9]" type="button" onClick={() => { setResolver(null); setOtp(""); setError(""); }}>
              Back to sign in
            </button>
          </form>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="w-full max-w-sm">
            <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
            <p className="mt-1 text-sm text-[#667085]">Use your TargetBay account.</p>
            <label className="mt-6 block text-sm font-medium">
              Email
              <input className={`${controlClass} mt-1.5`} type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </label>
            <label className="mt-4 block text-sm font-medium">
              Password
              <input className={`${controlClass} mt-1.5`} type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            </label>
            {error ? <p className="mt-3 text-sm text-rose-700">{error}</p> : null}
            {resetSent ? <p className="mt-3 text-sm text-[#667085]">If that account exists, a reset email is on the way.</p> : null}
            <Button className="mt-5 w-full" type="submit" disabled={pending}>
              {pending ? "Signing in…" : "Sign in"}
            </Button>
            <Button className="mt-2 w-full" type="button" variant="secondary" disabled={pending} onClick={() => void google()}>
              Continue with Google
            </Button>
            <button className="mt-3 w-full text-sm text-[#6D28D9]" type="button" disabled={pending} onClick={() => void resetPassword()}>
              Forgot password
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
