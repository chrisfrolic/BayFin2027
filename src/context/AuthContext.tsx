import { onAuthStateChanged, reload, signOut, type User } from "firebase/auth";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { normalizeRole, type UserProfile } from "@shared/types";
import { INACTIVE_ACCESS_MESSAGE, UNREGISTERED_ACCESS_MESSAGE } from "@shared/user-management";
import { auth, database, functions } from "@/lib/firebase";

interface AuthState {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  emailVerified: boolean;
  accessDenied: string | null;
  signOutUser: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }
    let unsubscribeProfile = () => {};
    let mapping = false;
    const unsubscribeAuth = onAuthStateChanged(auth, (next) => {
      unsubscribeProfile();
      mapping = false;
      setUser(next);
      if (!next) {
        setProfile(null);
        setAccessDenied(null);
        setLoading(false);
        return;
      }
      const reference = doc(database(), "users", next.uid);
      unsubscribeProfile = onSnapshot(
        reference,
        (snapshot) => {
          if (!snapshot.exists()) {
            setProfile(null);
            if (next.emailVerified && functions) {
              setLoading(true);
              if (mapping) return;
              mapping = true;
              void httpsCallable(functions, "completeUserMapping")()
                .then(() => undefined)
                .catch((error: unknown) => {
                  const message = error instanceof Error ? error.message : UNREGISTERED_ACCESS_MESSAGE;
                  setAccessDenied(/inactive|disabled/i.test(message) ? INACTIVE_ACCESS_MESSAGE : UNREGISTERED_ACCESS_MESSAGE);
                  setLoading(false);
                });
              return;
            }
            setAccessDenied(next.emailVerified ? UNREGISTERED_ACCESS_MESSAGE : null);
            setLoading(false);
            return;
          }
          const data = snapshot.data() as Omit<UserProfile, "id">;
          if (data.disabled === true) {
            setProfile(null);
            setAccessDenied(INACTIVE_ACCESS_MESSAGE);
            setLoading(false);
            return;
          }
          setAccessDenied(null);
          setProfile({ id: snapshot.id, ...data, role: normalizeRole(data.role) });
          setLoading(false);
        },
        () => {
          void getDoc(reference).finally(() => setLoading(false));
        },
      );
    });
    return () => {
      unsubscribeAuth();
      unsubscribeProfile();
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      profile,
      loading,
      emailVerified: user?.emailVerified === true,
      accessDenied,
      signOutUser: async () => {
        if (functions) {
          try {
            await httpsCallable(functions, "recordLogout")();
          } catch {
            // Logout must still complete if the audit function is unavailable.
          }
        }
        if (auth) await signOut(auth);
      },
      refreshUser: async () => {
        if (!auth?.currentUser) return;
        await reload(auth.currentUser);
        await auth.currentUser.getIdToken(true);
        setUser(auth.currentUser);
      },
    }),
    [user, profile, loading, accessDenied],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider is missing.");
  return value;
}
