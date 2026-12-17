import type { User } from 'firebase/auth';

type Identity = Pick<User,'uid'|'isAnonymous'|'emailVerified'|'providerData'>;

// Calendar's OpenID subject is the Google provider UID, not the Firebase UID.
export function profileFor(user:Identity|null) {
  if (!user?.uid || user.isAnonymous || !user.emailVerified) return null;
  const google=user.providerData.find(info=>info.providerId==='google.com');
  if (!google?.uid || !google.email) return null;
  return {
    uid:user.uid, subject:google.uid, email:google.email,
    name:google.displayName || google.email,
  };
}
