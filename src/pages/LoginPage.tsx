import { GoogleAuthProvider, signInWithEmailAndPassword, signInWithPopup } from "firebase/auth";
import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { auth, usingEmulators } from "@/lib/firebase";
import { controlClass, errorMessage } from "@/lib/utils";

const DEMO = [
  ["Admin", "admin@targetbay.dev", "Bayiq-Admin-2027"],
  ["HR / Finance", "finance@targetbay.dev", "Bayiq-Finance-2027"],
  ["Product Manager", "manager@targetbay.dev", "Bayiq-Manager-2027"],
  ["Viewer", "viewer@targetbay.dev", "Bayiq-Viewer-2027"],
];

export default function LoginPage() {
  const { user, profile, loading } = useAuth();
  const [email, setEmail] = useState(usingEmulators ? "admin@targetbay.dev" : "");
  const [password, setPassword] = useState(usingEmulators ? "Bayiq-Admin-2027" : "");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (!loading && user && profile) return <Navigate to="/" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!auth) return;
    setPending(true);
    setError("");
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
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
      setError(usingEmulators ? "Google sign-in needs a real Firebase project. Use an emulator account on this screen." : errorMessage(caught));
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
          <Button className="mt-5 w-full" type="submit" disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </Button>
          <Button className="mt-2 w-full" type="button" variant="secondary" disabled={pending} onClick={() => void google()}>
            Continue with Google
          </Button>
          {usingEmulators ? (
            <div className="mt-6 rounded-xl border border-[#E6E8EF] bg-white p-3 text-xs leading-5 text-[#667085]">
              <p className="font-medium text-[#344054]">Local emulator accounts</p>
              {DEMO.map(([role, account, pass]) => (
                <button key={account} type="button" className="mt-2 block text-left hover:text-[#6D28D9]" onClick={() => { setEmail(account); setPassword(pass); }}>
                  {role}: {account}
                </button>
              ))}
            </div>
          ) : null}
        </form>
      </section>
    </div>
  );
}
