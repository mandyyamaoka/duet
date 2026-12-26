// 資料與計算（不碰畫面）
// meta/settings   { names:{a,b}, colors:{a,b}, anchorWeek, anchorPlanner, interval, pattern:{a:{0..6:{work,pickup}},b:{…}} }
// meals/{日期}     { dishes:[{id?,name}], cook, note }
// recipes/{id}    { name, url, ingredients, steps }
// plans/{日期_人}  { work, tag, pickup, note } ← tag 是自由輸入的予定； 只有和「平常的一週」不同時才存
// weeks/{該週的週一}     { planner, bought:{食材:內容}, extras:{名稱:true} }
// events/{id}     { date, time, title, note }   ← 共同行程，time 可以空白
const COLS = ['meta', 'meals', 'recipes', 'plans', 'weeks', 'events'];
export let db = {};
let cloud, uid, unsub, onErr = () => {};

export function connect(c, id, onChange, onError) {
  disconnect();
  cloud = c; uid = id; onErr = onError;
  const got = new Set();
  let timer;
  unsub = c.listen(id, COLS, (col, docs, fromCache) => {
    db[col] = docs;
    // 第一次開啟時，等伺服器回覆才判斷「還沒設定過」，避免離線時誤以為是新家庭
    if (col !== 'meta' || docs.settings || !fromCache) got.add(col);
    clearTimeout(timer);
    if (got.size === COLS.length) timer = setTimeout(onChange, 0);
  }, onError);
}
export function disconnect() { unsub?.(); unsub = null; db = {}; }
// 離線時 Promise 會等到連線才完成，所以不等待，只處理錯誤
// 先更新手上的資料再送出，連續快速操作時後一步才不會用到舊資料
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const merged = (a, b) => {
  const o = { ...(isMap(a) ? a : {}) };
  for (const k in b) o[k] = isMap(b[k]) ? merged(o[k], b[k]) : b[k];
  return o;
};
export const put = (col, id, data) => {
  db[col] = { ...db[col], [id]: merged(db[col]?.[id], data) };
  cloud.put(uid, col, id, data).catch(onErr);
};
export const del = (col, id) => {
  const { [id]: _, ...rest } = db[col] || {};
  db[col] = rest;
  cloud.del(uid, col, id).catch(onErr);
};
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- 日期 ----------
const p2 = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => ymd(new Date());
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
export const dow = (s) => parse(s).getDay();
export const monday = (s) => addDays(s, -((dow(s) + 6) % 7));
// 菜單的一週是週日到週六。雲端資料（weeks 的編號、anchorWeek）沿用同一週的週一，已存的採買紀錄和輪流才接得上
export const weekStart = (s) => addDays(s, -dow(s));
export const weekKey = (sun) => addDays(sun, 1);
export const weekDays = (sun) => [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(sun, i));
const dayNo = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };

// ---------- 查詢 ----------
export const other = (w) => (w === 'a' ? 'b' : 'a');
export const settings = () => db.meta?.settings;
export const meal = (date) => ({ dishes: [], cook: null, note: '', ...db.meals?.[date] });
export const recipes = () => Object.entries(db.recipes || {}).map(([id, r]) => ({ id, ...r }))
  .sort((x, y) => x.name.localeCompare(y.name, 'zh-Hant'));
const same = (x, y) => x.trim().toLowerCase() === y.trim().toLowerCase();
export function recipeOf(dish) {
  if (dish.id && db.recipes?.[dish.id]) return { id: dish.id, ...db.recipes[dish.id] };
  return recipes().find((r) => same(r.name, dish.name)) || null;
}
// 食譜改名前，把只靠名稱對應的菜綁到食譜上，菜單才會跟著改名
export function linkDishes(name, id) {
  for (const date of Object.keys(db.meals || {})) {
    const { dishes } = meal(date);
    if (dishes.some((x) => !x.id && same(x.name, name))) put('meals', date, { dishes: dishes.map((x) => (!x.id && same(x.name, name) ? { id, name } : x)) });
  }
}
// 刪掉食譜後，排過的菜單仍保留最後的菜名
export function removeRecipe(id) {
  const { name } = db.recipes[id];
  for (const date of Object.keys(db.meals || {})) {
    const { dishes } = meal(date);
    if (dishes.some((x) => x.id === id && x.name !== name)) put('meals', date, { dishes: dishes.map((x) => (x.id === id ? { id, name } : x)) });
  }
  del('recipes', id);
}
export const dishName = (dish) => recipeOf(dish)?.name || dish.name;

// 一個人連續負責 interval 週（預設 2），anchorWeek 是 anchorPlanner 那一輪的第 1 週
export const interval = () => settings().interval || 2;
const weeksFromAnchor = (sun) => Math.round((dayNo(weekKey(sun)) - dayNo(settings().anchorWeek)) / 7);
export function planner(sun) {
  const s = settings(), fixed = db.weeks?.[weekKey(sun)]?.planner;
  if (fixed) return fixed;
  return Math.floor(weeksFromAnchor(sun) / interval()) % 2 === 0 ? s.anchorPlanner : other(s.anchorPlanner);
}
// 這一輪的第幾週（1 起算）；單獨換過人的那週不算在輪流裡，回傳 0
export const turnWeek = (sun) => (db.weeks?.[weekKey(sun)]?.planner ? 0 : ((weeksFromAnchor(sun) % interval()) + interval()) % interval() + 1);
export function status(date, who) {
  const own = db.plans?.[`${date}_${who}`];
  const base = settings().pattern?.[who]?.[dow(date)] || {};
  return { work: base.work || '', pickup: base.pickup || '', tag: '', note: '', ...own, custom: !!own };
}
export const hasPlan = (date, who) => { const s = status(date, who); return !!(s.work || s.tag || s.pickup || s.note); };
export const nobodyPickup = (date) => status(date, 'a').pickup === 'no' && status(date, 'b').pickup === 'no';
export function setStatus(date, who, patch) {
  const { work, tag, pickup, note } = { ...status(date, who), ...patch };
  put('plans', `${date}_${who}`, { work, tag, pickup, note });
}
export const eventsOn = (date) => Object.entries(db.events || {}).map(([id, e]) => ({ id, ...e }))
  .filter((e) => e.date === date).sort((x, y) => (x.time || '').localeCompare(y.time || '') || x.id.localeCompare(y.id));

// ---------- 複製以前的菜單 ----------
export const pastWeeks = (before) => [...new Set(Object.keys(db.meals || {}).filter((d) => d < before && meal(d).dishes.length).map(weekStart))].sort().reverse();
// 只填還空著的日子；做飯的人和備註每週不同，所以不帶過來
export function copyWeek(from, to) {
  const src = weekDays(from);
  let n = 0;
  weekDays(to).forEach((d, i) => {
    const dishes = meal(src[i]).dishes.map((x) => ({ ...x, name: dishName(x) }));
    if (!dishes.length || meal(d).dishes.length) return;
    put('meals', d, { dishes });
    n++;
  });
  return n;
}
export function lastCooked(recipe) {
  const t = today();
  return Object.keys(db.meals || {}).filter((d) => d <= t && meal(d).dishes.some((x) => recipeOf(x)?.id === recipe.id)).sort().pop();
}

// ---------- 採買 ----------
// 食材一行一項：「雞腿肉 300g」→ 名稱＋份量；同名的食材合併
export function shopping(sun) {
  const wk = db.weeks?.[weekKey(sun)] || {};
  const items = new Map(), missing = new Set();
  for (const date of weekDays(sun)) for (const dish of meal(date).dishes) {
    const r = recipeOf(dish);
    const lines = (r?.ingredients || '').split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) missing.add(dishName(dish));
    for (const line of lines) {
      const [, name, qty] = line.match(/^(\S+)\s*(.*)$/u);
      const it = items.get(name) || { name, qty: [], from: new Set() };
      if (qty) it.qty.push(qty);
      it.from.add(r.name);
      items.set(name, it);
    }
  }
  const list = [...items.values()].map((i) => ({ name: i.name, qty: i.qty.join('＋'), from: [...i.from].join('、') }));
  for (const [name, on] of Object.entries(wk.extras || {})) if (on) list.push({ name, qty: '', from: '', extra: true });
  // 份量改變時要重新確認，所以記住打勾當下的內容
  list.forEach((i) => { i.key = (i.extra ? '+' : '=') + i.name; i.stamp = i.qty || '✓'; i.done = wk.bought?.[i.key] === i.stamp; });
  return { list, missing: [...missing] };
}
