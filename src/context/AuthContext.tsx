import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { normalizeRole, type UserProfile } from "@shared/types";
import { auth, database } from "@/lib/firebase";

interface AuthState {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  signOutUser: () => Promise<void>;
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
            const created: Omit<UserProfile, "id"> = {
              email: next.email ?? "",
              displayName: next.displayName || next.email || "User",
              role: "viewer",
              productIds: [],
              companyAccess: false,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            void setDoc(reference, created).catch(() => setLoading(false));
            return;
          }
          const data = snapshot.data() as Omit<UserProfile, "id">;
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
      signOutUser: async () => {
        if (auth) await signOut(auth);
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
