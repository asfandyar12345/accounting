import auth from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { listOutbox, recordConflict, removeOutbox } from '../db/sqliteStore';
import type { UserRole } from '../types/accounting';
import { FIREBASE_CONFIG } from './firebaseConfig';

export function configureGoogleSignIn() {
  GoogleSignin.configure({ webClientId: FIREBASE_CONFIG.webClientId });
}

export async function signInWithGoogle() {
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const result = await GoogleSignin.signIn();
  const idToken = result.data?.idToken;
  if (!idToken) throw new Error('Google Sign-In did not return an ID token.');
  const credential = auth.GoogleAuthProvider.credential(idToken);
  return auth().signInWithCredential(credential);
}

export async function fetchUserRole(uid: string): Promise<UserRole> {
  const snap = await firestore().collection('members').doc(uid).get();
  if (!snap.exists) return 'Viewer';
  const role = snap.data()?.role as UserRole | undefined;
  return role || 'Viewer';
}

export async function allocateAtomicDocNumber(docType: string, prefix: string, uid: string): Promise<string> {
  const ref = firestore().collection('counters').doc(docType);
  const seq = await firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists ? Number(snap.data()?.nextSeq || 1) : 1;
    tx.set(ref, {
      id: docType,
      prefix,
      nextSeq: current + 1,
      updatedAt: firestore.FieldValue.serverTimestamp(),
      updatedBy: uid,
    });
    return current;
  });
  return `${prefix}-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
}

export async function replayOutboxToFirestore(uid: string) {
  const pending = listOutbox().filter((m) => m.status === 'pending' || m.status === 'failed');
  let synced = 0;

  for (const mut of pending) {
    const ref = firestore().collection(mut.collectionName).doc(mut.docId);
    const payload = JSON.parse(mut.payloadJson) as Record<string, unknown>;

    if (mut.operation === 'update' && typeof mut.baseVersion === 'number') {
      const remoteSnap = await ref.get();
      if (remoteSnap.exists) {
        const remoteVer = Number(remoteSnap.data()?.version || 1);
        if (remoteVer > mut.baseVersion) {
          recordConflict({
            id: `cnf-${mut.id}`,
            mutationId: mut.id,
            collectionName: mut.collectionName,
            docId: mut.docId,
            label: String(payload.docNumber || payload.sku || payload.name || mut.docId),
            localJson: mut.payloadJson,
            remoteJson: JSON.stringify(remoteSnap.data()),
            detectedAt: new Date().toISOString(),
          });
          continue;
        }
      }
    }

    if (mut.collectionName === 'documents' && mut.operation === 'create' && payload.isProvisional) {
      const docType = String(payload.docType || 'invoice');
      const prefix = docType === 'quotation' ? 'QT' : docType === 'bill' ? 'BILL' : 'INV';
      const official = await allocateAtomicDocNumber(docType, prefix, uid);
      payload.provisionalNumber = payload.docNumber;
      payload.docNumber = official;
      payload.isProvisional = false;
    }

    await ref.set(
      {
        ...payload,
        updatedAt: firestore.FieldValue.serverTimestamp(),
        updatedBy: uid,
      },
      { merge: mut.operation === 'update' }
    );
    removeOutbox(mut.id);
    synced += 1;
  }

  return synced;
}
