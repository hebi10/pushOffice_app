import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApps, initializeApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import type { Auth, Persistence } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { Platform } from 'react-native';
import { ENV } from './env';
import { configuredResource, hasFirebaseConfig } from './localMode';
const config = { apiKey: ENV.FIREBASE_API_KEY, authDomain: ENV.FIREBASE_AUTH_DOMAIN,
    projectId: ENV.FIREBASE_PROJECT_ID, storageBucket: ENV.FIREBASE_STORAGE_BUCKET,
    messagingSenderId: ENV.FIREBASE_MESSAGING_SENDER_ID, appId: ENV.FIREBASE_APP_ID };
export const isFirebaseConfigured = hasFirebaseConfig(config);
/** No Firebase object, Auth restoration, or token refresh occurs on the default local path. */
export const getFirebaseApp = configuredResource(config, () => getApps().find(app => app.name === '[DEFAULT]') ?? initializeApp(config));
function persistentAuth(instance: ReturnType<typeof initializeApp>): Auth {
    // Firebase's RN export is selected by Metro; the web declaration omits this helper.
    const rn = FirebaseAuth as typeof FirebaseAuth & {
        getReactNativePersistence?: (storage: typeof AsyncStorage) => Persistence;
    };
    try {
        return FirebaseAuth.initializeAuth(instance, { persistence: Platform.OS !== 'web' && rn.getReactNativePersistence
                ? rn.getReactNativePersistence(AsyncStorage) : undefined });
    }
    catch (error) {
        if ((error as {code?: string}).code !== 'auth/already-initialized') throw error;
        return FirebaseAuth.getAuth(instance);
    }
}
// Keep the default app's persisted UID available only to existing legacy consumers.
export const getFirebaseAuth = configuredResource(config, () => persistentAuth(getFirebaseApp()));
// A named SDK instance in the same Firebase project isolates Auth persistence.
// Signing in here must never replace the UID used for old Firestore imports.
export const getSignInAuth = configuredResource(config, () => {
    const name = 'push-office-sign-in';
    const app = getApps().find(existing => existing.name === name) ?? initializeApp(config, name);
    return persistentAuth(app);
});
export function getFirebaseDb() { return getFirestore(getFirebaseApp()); }
