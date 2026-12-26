// Firebase（登入與雲端資料庫）。資料放在 families/{帳號ID}/fw_*，
// 和「まいにちスタンプ」共用同一個 Firebase 專案，但集合名稱不同、互不影響。
import { FIREBASE_CONFIG } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
let auth, db, A, F;

export async function init() {
  const [{ initializeApp }, a, f] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  A = a; F = f;
  // 取獨立名稱，讓登入狀態不和同網域的其他 App 混在一起
  const app = initializeApp(FIREBASE_CONFIG, 'futari-week');
  auth = A.getAuth(app);
  try {
    db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  } catch (e) {
    db = F.getFirestore(app);
  }
}
export const onAuth = (cb) => A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null));
export const signIn = (email, pw) => A.signInWithEmailAndPassword(auth, email, pw);
export const signUp = (email, pw) => A.createUserWithEmailAndPassword(auth, email, pw);
export const resetPassword = (email) => A.sendPasswordResetEmail(auth, email);
export const signOut = () => A.signOut(auth);

export function listen(uid, cols, onCol, onError) {
  const fam = F.doc(db, 'families', uid);
  const subs = cols.map((c) =>
    F.onSnapshot(F.collection(fam, 'fw_' + c),
      (s) => onCol(c, Object.fromEntries(s.docs.map((d) => [d.id, d.data()])), s.metadata.fromCache), onError));
  return () => subs.forEach((u) => u());
}
// 只合併有變動的欄位，兩個人同時改不同欄位時不會互相蓋掉
export const put = (uid, col, id, data) => F.setDoc(F.doc(db, 'families', uid, 'fw_' + col, id), data, { merge: true });
export const del = (uid, col, id) => F.deleteDoc(F.doc(db, 'families', uid, 'fw_' + col, id));
