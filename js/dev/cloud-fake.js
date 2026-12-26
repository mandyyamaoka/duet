// 開發測試用的模擬雲端（只在 localhost 加上 ?fakecloud 時使用）。另開一個分頁就等於另一支手機。
const ch = new BroadcastChannel('fw-fake');
const KEY = 'fw-fake-db';
const read = () => JSON.parse(localStorage.getItem(KEY) || '{}');
const isMap = (v) => v && typeof v === 'object' && !Array.isArray(v);
const merge = (a, b) => {
  const o = { ...(isMap(a) ? a : {}) };
  for (const k in b) o[k] = isMap(b[k]) ? merge(o[k], b[k]) : b[k];
  return o;
};
let authCb, emit = () => {};
const user = () => JSON.parse(localStorage.getItem('fw-fake-user') || 'null');
const login = async (email) => {
  localStorage.setItem('fw-fake-user', JSON.stringify({ uid: 'u1', email }));
  authCb(user());
};
export async function init() {}
export const onAuth = (cb) => { authCb = cb; setTimeout(() => cb(user())); };
export const signIn = login, signUp = login;
export async function resetPassword() {}
export async function signOut() { localStorage.removeItem('fw-fake-user'); authCb(null); }
export function listen(uid, cols, onCol) {
  emit = () => { const d = read(); cols.forEach((c) => onCol(c, d[c] || {}, false)); };
  ch.onmessage = () => emit();
  setTimeout(() => emit());
  return () => { emit = () => {}; };
}
const save = (d) => { localStorage.setItem(KEY, JSON.stringify(d)); setTimeout(() => emit()); ch.postMessage(1); };
export async function put(uid, col, id, data) {
  const d = read(); (d[col] ||= {})[id] = merge(d[col][id], data); save(d);
}
export async function del(uid, col, id) { const d = read(); if (d[col]) delete d[col][id]; save(d); }
