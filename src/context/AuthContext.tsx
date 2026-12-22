import { onAuthStateChanged, reload, signOut, type User } from "firebase/auth";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { normalizeRole, type UserProfile } from "@shared/types";
import { auth, database, functions } from "@/lib/firebase";

interface AuthState {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  emailVerified: boolean;
  signOutUser: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }
    let unsubscribeProfile = () => {};
    const unsubscribeAuth = onAuthStateChanged(auth, (next) => {
      unsubscribeProfile();
      setUser(next);
      if (!next) {
        setProfile(null);
        setLoading(false);
        return;
      }
      const reference = doc(database(), "users", next.uid);
      unsubscribeProfile = onSnapshot(
        reference,
        (snapshot) => {
          if (!snapshot.exists()) {
            setProfile(null);
            setLoading(false);
            if (next.emailVerified && functions) {
              void httpsCallable(functions, "completeViewerProvision")().catch(() => undefined);
            }
            return;
          }
          const data = snapshot.data() as Omit<UserProfile, "id">;
          if (data.disabled === true) {
            setProfile(null);
            setLoading(false);
            if (auth) void signOut(auth);
            return;
          }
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
    [user, profile, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider is missing.");
  return value;
}
