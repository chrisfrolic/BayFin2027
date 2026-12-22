import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { enrolledFactors, finishTotpEnrollment, mfaErrorMessage, privilegedRole, startTotpEnrollment } from "@/lib/mfa";
import { controlClass } from "@/lib/utils";

export default function SecurityPage() {
  const { user, profile, refreshUser } = useAuth();
  const [pending, setPending] = useState(false);
  const [secretKey, setSecretKey] = useState("");
  const [otpauthUrl, setOtpauthUrl] = useState("");
  const [secret, setSecret] = useState<Awaited<ReturnType<typeof startTotpEnrollment>>["secret"] | null>(null);
  const [code, setCode] = useState("");
  const factors = enrolledFactors(user);
  const privileged = privilegedRole(profile?.role);

  async function begin() {
    if (!user) return;
    setPending(true);
    try {
      const started = await startTotpEnrollment(user);
      setSecret(started.secret);
      setSecretKey(started.secretKey);
      setOtpauthUrl(started.otpauthUrl);
    } catch (error) {
      toast.error(mfaErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function confirm() {
    if (!user || !secret) return;
    setPending(true);
    try {
      await finishTotpEnrollment(user, secret, code);
      await refreshUser();
      setSecret(null);
      setSecretKey("");
      setOtpauthUrl("");
      setCode("");
      toast.success("Authenticator enrolled");
    } catch (error) {
      toast.error(mfaErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
        <h2 className="font-semibold">Account security</h2>
        <p className="mt-1 text-sm text-[#667085]">
          Email: {user?.email ?? "—"} · Verified: {user?.emailVerified ? "yes" : "no"}
        </p>
        {privileged && factors.length === 0 ? (
          <p className="mt-3 text-sm text-amber-800">Admin and HR / Finance accounts should enroll an authenticator before MFA is required in production.</p>
        ) : null}
      </section>
      <section className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
        <h2 className="font-semibold">Authenticator app</h2>
        <p className="mt-1 text-sm text-[#667085]">BayIQ uses Firebase Authentication TOTP. Recovery is handled by an administrator in the Firebase console; BayIQ does not store backup codes.</p>
        {factors.length > 0 ? (
          <ul className="mt-3 space-y-1 text-sm">
            {factors.map((factor) => (
              <li key={factor.uid}>{factor.displayName} · {factor.factorId}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-[#667085]">No second factor is enrolled on this account.</p>
        )}
        {secret ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm">Add this key to your authenticator, then enter the current code.</p>
            <p className="break-all rounded-lg bg-[#F8F9FC] px-3 py-2 font-mono text-xs">{secretKey}</p>
            <p className="break-all text-xs text-[#667085]">{otpauthUrl}</p>
            <input className={controlClass} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="6-digit code" />
            <Button type="button" disabled={pending || code.trim().length < 6} onClick={() => void confirm()}>
              Confirm enrollment
            </Button>
          </div>
        ) : (
          <Button className="mt-4" type="button" disabled={pending} onClick={() => void begin()}>
            Enroll authenticator
          </Button>
        )}
      </section>
    </div>
  );
}
