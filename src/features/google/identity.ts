import type { User } from 'firebase/auth';

type Identity = Pick<User,'uid'|'isAnonymous'|'emailVerified'|'providerData'>;

type Owner = {uid:string;subject:string};
type Consent = {connected:boolean;writeAllowed:boolean};

export function consentRecord(account:Owner & Consent) {
  const {uid,subject,connected,writeAllowed}=account;
  return {uid,subject,connected,writeConsentVersion:connected && writeAllowed ? 1 : 0};
}

export function restoreConsent(owner:Owner,record:Owner & {connected?:unknown;writeConsentVersion?:unknown}):Consent {
  const connected=owner.uid===record.uid && owner.subject===record.subject && record.connected===true;
  // A previous combined OAuth grant cannot establish in-app consent for writing.
  return {connected,writeAllowed:connected && record.writeConsentVersion===1};
}

export function writePrompt(access:Consent,confirmed:boolean) {
  if (!access.connected) return 'blocked';
  if (confirmed) return 'interactive';
  return access.writeAllowed ? 'silent' : 'blocked';
}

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
