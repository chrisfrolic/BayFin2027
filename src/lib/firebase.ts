import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, type Functions } from "firebase/functions";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Object.values(firebaseConfig).every((value) => typeof value === "string" && value.length > 0);
export const usingEmulators = import.meta.env.VITE_USE_EMULATORS === "true";
export const localDevelopment = import.meta.env.DEV;

if (localDevelopment && firebaseConfigured && !usingEmulators) {
  throw new Error("Local development must use Firebase emulators. Set VITE_USE_EMULATORS=true.");
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let functions: Functions | null = null;

if (firebaseConfigured) {
  app = initializeApp(firebaseConfig);
  const appCheckKey = import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY;
  if (typeof appCheckKey === "string" && appCheckKey.length > 0) {
    if (localDevelopment) {
      (globalThis as typeof globalThis & { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckKey),
      isTokenAutoRefreshEnabled: true,
    });
  } else if (!localDevelopment && !usingEmulators) {
    throw new Error("Production BayIQ requires VITE_FIREBASE_APPCHECK_SITE_KEY.");
  }
  auth = getAuth(app);
  db = getFirestore(app);
  functions = getFunctions(app, "asia-south1");
  const globalState = globalThis as typeof globalThis & { __bayiqEmulators?: boolean };
  if (usingEmulators && !globalState.__bayiqEmulators) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
    globalState.__bayiqEmulators = true;
  }
}

export { app, auth, db, functions };

export function database(): Firestore {
  if (!db) throw new Error("Firebase is not configured. Copy .env.example and set the project keys.");
  return db;
}
