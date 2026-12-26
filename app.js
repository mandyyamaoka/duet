import * as S from './store.js';
import { t, wd, lang, setLang, applyLang } from './i18n.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ME = 'futari-week.me';
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
const trial = local && new URLSearchParams(location.search).has('fakecloud'); // 試用版：模擬雲端，不用帳號
let cloud, authMsg = '', me = localStorage.getItem(ME), screen = 'loading', tab = 'today';
let week = S.weekStart(S.today()), month = S.today().slice(0, 7), sel = S.today(), query = '', sheet = null;

// ---------- 共用 ----------
const name = (w) => S.settings().names[w];
const md = (d) => { const x = S.parse(d); return `${x.getMonth() + 1}/${x.getDate()}`; };
const person = (w) => `<b class="p p-${w}">${esc(name(w))}</b>`;
// 紅色保留給「不能接小孩」，所以不放進可選的顏色
const COLORS = { blue: '#4A97E3', teal: '#2FAFC0', green: '#45AE83', yellow: '#D8AC25', orange: '#EE8F42', pink: '#E57BB1', purple: '#8F8BF0', brown: '#A5816A' };
const colorOf = (w) => { const c = S.settings()?.colors?.[w]; return COLORS[c] ? c : { a: 'blue', b: 'green' }[w]; };
const I = {
  today: '<path d="M4 11h16a8 8 0 0 1-16 0ZM9 21h6M9 3c-1 1.5 1 2.500 0 4M13 3c-1 1.500 1 2.500 0 4"/>',
  menu: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  shop: '<path d="M5 8h14l-1 12H6ZM9 10V7a3 3 0 0 1 6 0v3"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  recipes: '<path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2ZM5 17a2 2 0 0 1 2-1h12M9 8h6"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V6a2 2 0 0 1 2-2h9v1"/>',
  left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
};
// 和 img/icon.svg 同一個圖形；用文字顏色畫，深色模式會自動反白
const LOGO = '<svg class="logo" viewBox="78 162 356 240" aria-hidden="true"><path class="solid" d="M238 176v168a146 156 0 0 1-146-168Z"/><path d="M274 176v168a146 156 0 0 0 146-168ZM204 388h104"/></svg>';
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
const seg = (act, val, opts, data = '') => `<div class="seg" role="group">${opts.map(([v, l, c = '']) =>
  `<button data-act="${act}" data-v="${v}" ${data} class="${c}" aria-pressed="${v === (val || '')}">${esc(l)}</button>`).join('')}</div>`;

// 重畫時保留正在輸入的內容；中文／日文輸入法選字時先不重畫
let composing = null, dirty = false;
// 選字中的欄位被移除或失去焦點時，瀏覽器不一定會送出 compositionend，所以每次都看實際狀態
const isComposing = () => !!composing && composing.isConnected && document.activeElement === composing;
// 按下任何按鈕前先結束輸入：確定選字中的文字，並存好正在改的欄位
function endInput() {
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/checkbox|radio/.test(a.type)) a.blur();
  composing = null;
  saveFields();
}
function paint(node, html) {
  const a = document.activeElement;
  const keep = a?.id && node.contains(a) && /INPUT|TEXTAREA/.test(a.tagName) && { id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd };
  const top = node.querySelector('.panel')?.scrollTop;
  node.innerHTML = html;
  if (top) node.querySelector('.panel').scrollTop = top;
  const n = keep && document.getElementById(keep.id);
  if (n) { n.value = keep.v; n.focus({ preventScroll: true }); try { n.setSelectionRange(keep.s, keep.e); } catch (e) {} }
}
function render() {
  if (isComposing()) { dirty = true; return; }
  dirty = false;
  ['a', 'b'].forEach((w) => document.documentElement.style.setProperty('--' + w, COLORS[colorOf(w)]));
  paint($('#app'), SCREENS[screen]());
  if (sheet) drawSheet(); else hideSheet();
}
document.addEventListener('compositionstart', (e) => { composing = e.target; });
document.addEventListener('compositionend', () => { composing = null; if (dirty) setTimeout(render); });

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.className = 'on';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = ''; }, 3200);
}

// ---------- 登入前後的畫面 ----------
const SCREENS = {
  loading: () => `<main class="gate"><p>${t('loading')}</p></main>`,
  failed: () => `<main class="gate"><p>${t('loadFail')}</p></main>`,
  login: () => `<main class="gate">
    ${LOGO}<h1>${t('app')}</h1>${trial ? `<p>${t('trialLead')}</p><button class="main-btn" data-act="trial">${t('trialStart')}</button>` : `<p>${t('loginLead')}</p>
    <form data-form="login" novalidate>
      <label>${t('email')}<input id="email" type="email" autocomplete="username" required></label>
      <label>${t('pw')}<input id="pw" type="password" autocomplete="current-password" required></label>
      <p class="warn" id="autherr" role="alert">${esc(authMsg)}</p>
      <button class="main-btn">${t('login')}</button>
    </form>
    <p class="hint">${t('loginHint')}</p>
    <div class="links"><button data-act="signup">${t('signup')}</button><button data-act="forgot">${t('forgot')}</button></div>`}
    ${seg('lang', lang(), [['zh', '中文'], ['ja', '日本語']])}</main>`,
  setup: () => `<main class="gate"><h1>${t('setupTitle')}</h1>
    <form data-form="setup">
      <label>${t('person1')}<input id="na" maxlength="8" required></label>
      <label>${t('person2')}<input id="nb" maxlength="8" required></label>
      <fieldset><legend>${t('firstTurn')}</legend>
        <label class="radio"><input type="radio" name="turn" value="a" checked>${t('person1')}</label>
        <label class="radio"><input type="radio" name="turn" value="b">${t('person2')}</label></fieldset>
      <fieldset><legend>${t('turnWeek')}</legend>
        <label class="radio"><input type="radio" name="pos" value="1" checked>${t('nth', 1)}</label>
        <label class="radio"><input type="radio" name="pos" value="2">${t('nth', 2)}</label></fieldset>
      <button class="main-btn">${t('start')}</button>
    </form></main>`,
  who: () => `<main class="gate"><h1>${t('whoTitle')}</h1>
    ${['a', 'b'].map((w) => `<button class="who who-${w}" data-act="me" data-v="${w}">${esc(name(w))}</button>`).join('')}</main>`,
  app: () => `<header>${HEAD[tab]()}<button class="ic" data-act="settings" aria-label="${t('settings')}">${icon('settings')}</button></header>
    <main>${VIEWS[tab]()}</main>
    <nav>${['today', 'menu', 'shop', 'cal', 'recipes'].map((k) =>
      `<button data-act="tab" data-v="${k}" ${k === tab ? 'aria-current="page"' : ''}>${icon(k)}<span>${t(k)}</span></button>`).join('')}</nav>`,
};

// ---------- 五個分頁 ----------
const pager = (act, step, prev, next) => `<button class="ic" data-act="${act}" data-v="-${step}" aria-label="${t(prev)}">${icon('left')}</button><button class="ic" data-act="${act}" data-v="${step}" aria-label="${t(next)}">${icon('right')}</button>`;
// 標題就是日期；點月份或週的標題會回到今天
// 菜單和採買清單看的是同一週
const weekHead = () => `<h1><button data-act="week" data-v="0">${md(week)} – ${md(S.addDays(week, 6))}${week === S.weekStart(S.today()) ? `<small>${t('thisWeek')}</small>` : ''}</button></h1>${pager('week', 7, 'prev', 'next')}`;
const HEAD = {
  today: () => `<h1>${md(S.today())}<small>${wd(S.dow(S.today()))}</small></h1>`,
  menu: () => weekHead(), shop: () => weekHead(),
  cal: () => `<h1><button data-act="month" data-v="0">${+month.slice(5)}<small>${month.slice(0, 4)}</small></button></h1>${pager('month', 1, 'prevM', 'nextM')}`,
  recipes: () => `<h1>${t('recipes')}</h1><button class="ic" data-act="newrecipe" aria-label="${t('newRecipe')}">${icon('plus')}</button>`,
};
// 一行資料：左邊標籤、右邊內容
const item = (act, v, label, body, side = '') => `<button class="item" data-act="${act}" data-v="${v}"><span class="k">${label}</span><span class="v">${body}</span>${side ? `<span class="side">${side}</span>` : ''}</button>`;
const names = (m) => (m.dishes.length ? m.dishes.map((x) => esc(S.dishName(x))).join('、') : `<span class="dim">${t('noDish')}</span>`);
const cookLine = (m) => (m.cook ? t('cooks', person(m.cook)) : t('cookNone')); // 內含 HTML，名字已跳脫
const mealItem = (date, label) => {
  const m = S.meal(date);
  return item('meal', date, label, `${names(m)}${m.dishes.length ? `<small>${cookLine(m)}</small>` : ''}${m.note ? `<small>${esc(m.note)}</small>` : ''}`);
};
const workText = (s) => [s.work && t(s.work), s.tag].filter(Boolean).join('・') || t('unset');
const statusText = (s) => `${esc(workText(s))}${s.pickup === 'no' ? ` <em class="bad">${t('cantPick')}</em>` : ''}`;
const statusItem = (date, w) => {
  const s = S.status(date, w);
  return item('day', date, person(w), `${s.work || s.tag || s.pickup ? statusText(s) : `<span class="dim">${t('unset')}</span>`}${s.pickup === 'yes' ? `<small>${t('canPick')}</small>` : ''}${s.note ? `<small>${esc(s.note)}</small>` : ''}`);
};
// 今日頁只列出有填予定的人
const plannedItems = (date) => ['a', 'b'].filter((w) => S.hasPlan(date, w)).map((w) => statusItem(date, w)).join('');
const eventItems = (date) => S.eventsOn(date).map((e) => item('event', esc(e.id), esc(e.time || t('allDay')), `${esc(e.title)}${e.note ? `<small>${esc(e.note)}</small>` : ''}`)).join('');
const both = (date) => {
  const known = ['a', 'b'].filter((w) => { const x = S.status(date, w); return x.work || x.tag || x.pickup === 'no'; });
  const evs = S.eventsOn(date);
  return known.length || evs.length ? `<span class="both">${known.map((w) => `<span>${person(w)} ${statusText(S.status(date, w))}</span>`).join('')}${evs.map((e) => `<span>${esc(`${e.time || ''} ${e.title}`.trim())}</span>`).join('')}</span>` : '';
};
const warn = (date) => (S.nobodyPickup(date) ? `<p class="warn">${t('nobody')}</p>` : '');

const miniEvents = (d) => {
  const ev = S.eventsOn(d);
  return ev.length ? `<span class="mini shared">${esc(ev[0].title)}</span>${ev.length > 1 ? `<span class="mini more">+${ev.length - 1}</span>` : ''}` : '';
};

const VIEWS = {
  today() {
    const d = S.today(), m = S.meal(d), tm = S.addDays(d, 1), nw = S.addDays(S.weekStart(d), 7), np = S.planner(nw);
    const plans = `${warn(d)}${plannedItems(d)}${eventItems(d)}`;
    const left = S.weekDays(nw).filter((x) => !S.meal(x).dishes.length).length;
    return `<section class="tonight"><h2>${t('tonight')}</h2>
      ${m.dishes.length ? `<ul>${m.dishes.map((x, i) => `<li><button data-act="dish" data-date="${d}" data-v="${i}"><strong>${esc(S.dishName(x))}</strong><small>${
        t(S.recipeOf(x) ? 'hasRecipe' : 'addRecipe')}</small></button></li>`).join('')}</ul>` : ''}
      ${m.dishes.length ? item('meal', d, t('cook'), `${m.cook ? person(m.cook) : `<span class="dim">${t('undecided')}</span>`}${m.note ? `<small>${esc(m.note)}</small>` : ''}`, t('edit'))
        : `<button class="add" data-act="meal" data-v="${d}">${icon('plus')}${t('decide')}</button>`}</section>
    ${plans ? `<section><h2>${t('status')}</h2>${plans}</section>` : ''}
    <section><h2>${t('tomorrow')}</h2>${warn(tm)}${mealItem(tm, t('dinner'))}${plannedItems(tm)}${eventItems(tm)}</section>
    <section><h2>${t('nextWeek')}</h2>${item('gotoweek', nw, md(nw), t('nextWeekBy', person(np)), left ? t('leftDays', left) : t('allSet'))}</section>`;
  },
  menu() {
    const pl = S.planner(week), nth = S.turnWeek(week);
    return `<div class="planner"><span>${t('planBy', person(pl))}${nth && S.interval() > 1 ? `<small>${t('nthOf', nth, S.interval())}</small>` : ''}</span><button class="link" data-act="swap">${t('swap')}</button></div>
      <ol class="week">${S.weekDays(week).map((d) => {
        const m = S.meal(d);
        return `<li class="${d === S.today() ? 'now' : ''} ${d < S.today() ? 'past' : ''}"><button data-act="meal" data-v="${d}">
          <span class="date"><b>${S.parse(d).getDate()}</b>${wd(S.dow(d))}</span>
          <span class="body">${m.dishes.length ? `<strong>${m.dishes.map((x) => esc(S.dishName(x))).join('<br>')}</strong><span class="who-cooks">${cookLine(m)}</span>` : `<span class="dim">${t('noDish')}</span>`}
          ${m.note ? `<small>${esc(m.note)}</small>` : ''}${both(d)}</span></button></li>`;
      }).join('')}</ol><button class="add" data-act="copyweek">${icon('copy')}${t('copy')}</button>`;
  },
  shop: () => shopView(),
  cal() {
    const start = S.monday(`${month}-01`);
    const cells = Array.from({ length: 42 }, (_, i) => S.addDays(start, i));
    while (cells[cells.length - 7].slice(0, 7) !== month) cells.splice(-7);
    return `<div class="grid">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<span class="wd">${wd(i)}</span>`).join('')}
      ${cells.map((d) => `<button data-act="sel" data-v="${d}" aria-pressed="${d === sel}" class="${d.slice(0, 7) !== month ? 'out' : ''} ${d === S.today() ? 'now' : ''} ${S.nobodyPickup(d) ? 'alert' : ''}" aria-label="${
        esc(`${md(d)} ${['a', 'b'].map((w) => { const s = S.status(d, w); return `${name(w)} ${workText(s)} ${s.pickup === 'no' ? t('cantPick') : ''} ${s.note}`; }).join(' ')} ${S.eventsOn(d).map((e) => `${e.time || ''} ${e.title}`).join(' ')}`)}"><b>${S.parse(d).getDate()}</b>${['a', 'b'].map((w) => {
          const s = S.status(d, w);
          return s.work || s.tag || s.pickup === 'no' || s.note ? `<span class="mini m-${w} ${s.work}">${esc(s.tag) || (s.work ? t(s.work) : '　')}${s.pickup === 'no' ? '<i></i>' : ''}</span>` : '<span class="mini"></span>';
        }).join('')}${miniEvents(d)}</button>`).join('')}</div>
      <p class="hint key">${person('a')}${person('b')}<span>${t('legend')}</span></p>
      <section><h2>${md(sel)}（${wd(S.dow(sel))}）</h2>${warn(sel)}${statusItem(sel, 'a')}${statusItem(sel, 'b')}${mealItem(sel, t('dinner'))}${eventItems(sel)}
        <button class="add" data-act="newevent" data-v="${sel}">${icon('plus')}${t('addEvent')}</button></section>
      <section>${S.settings().pattern?.[me] ? '' : `<p class="hint">${t('usualPrompt')}</p>`}<button class="add" data-act="usual">${icon('cal')}${t('usual')}</button></section>`;
  },
  recipes() {
    return `<input id="q" type="search" placeholder="${t('search')}" aria-label="${t('search')}" value="${esc(query)}"><div id="rlist">${recipeList()}</div>`;
  },
};
function recipeList() {
  const all = S.recipes(), q = query.trim().toLowerCase();
  const hit = all.filter((r) => `${r.name}\n${r.ingredients}`.toLowerCase().includes(q));
  if (!hit.length) return `<p class="empty">${t(all.length ? 'noHit' : 'recipeEmpty')}</p>${all.length ? '' : `<button class="add" data-act="newrecipe">${icon('plus')}${t('newRecipe')}</button>`}`;
  return `<ul class="rlist">${hit.map((r) => { const l = S.lastCooked(r); return `<li><button data-act="recipe" data-v="${esc(r.id)}"><strong>${esc(r.name)}</strong><small>${l ? t('last', md(l)) : t('never')}</small></button></li>`; }).join('')}</ul>`;
}
function shopView() {
  const { list, missing } = S.shopping(week);
  return `${list.length ? `<p class="hint">${t('bought', list.filter((i) => i.done).length, list.length)}</p><ul class="shop">${list.map((i) =>
    `<li><label><input type="checkbox" data-change="buy" data-k="${esc(i.key)}" data-stamp="${esc(i.stamp)}" ${i.done ? 'checked' : ''}><span><strong>${esc(i.name)}</strong> ${esc(i.qty)}${
      i.from ? `<small>${esc(i.from)}</small>` : ''}</span></label>${i.extra ? `<button class="ic" data-act="unextra" data-v="${esc(i.name)}" aria-label="${esc(t('remove', i.name))}">${icon('x')}</button>` : ''}</li>`).join('')}</ul>`
    : `<p class="empty">${t('shopEmpty')}</p>`}
    <form class="inline" data-form="extra"><input id="extra" placeholder="${t('extraPh')}" aria-label="${t('extraPh')}" maxlength="40" required><button class="sub-btn">${t('add')}</button></form>
    ${missing.length ? `<p class="hint">${t('missing')}：${missing.map(esc).join('、')}</p>` : ''}`;
}

// ---------- 下方彈出的面板 ----------
let opener = null;
// 重畫過的輸入欄不一定會觸發 change，所以離開欄位、關閉或切換面板時都確認一次
function saveField(el) {
  if (el.dataset?.change && el.tagName === 'INPUT' && el.type !== 'checkbox' && el.value !== el.defaultValue) CHANGE[el.dataset.change](el);
}
const saveFields = () => document.querySelectorAll('#sheet input[data-change]').forEach(saveField);
function openSheet(kind, arg = {}) {
  if (sheet) saveFields();
  if (!sheet) opener = document.activeElement?.dataset?.act ? { ...document.activeElement.dataset } : null;
  sheet = { kind, ...arg };
  drawSheet(true);
}
function hideSheet() { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; document.body.classList.remove('lock'); $('#app').inert = false; }
function closeSheet() {
  saveFields();
  sheet = null;
  hideSheet();
  render();
  if (opener) [...document.querySelectorAll('#app [data-act]')].find((b) => b.dataset.act === opener.act && b.dataset.v === opener.v)?.focus({ preventScroll: true });
}
function drawSheet(fresh) {
  // 編輯食譜和行程的表單不因為對方的更新而重畫，避免打到一半被清掉
  if (['editRecipe', 'editEvent'].includes(sheet.kind) && !fresh) return;
  const el = $('#sheet');
  el.hidden = false;
  document.body.classList.add('lock');
  $('#app').inert = true;
  paint(el, `<div class="shade" data-act="close"></div><div class="panel ${fresh ? 'in' : ''}" role="dialog" aria-modal="true" tabindex="-1">${SHEETS[sheet.kind](sheet)}</div>`);
  if (fresh) { const p = el.querySelector('.panel'); p.scrollTop = 0; p.focus({ preventScroll: true }); }
}
const head = (title, extra = '') => `<div class="phead"><h2>${title}</h2>${extra}<button class="done" data-act="close">${t('done')}</button></div>`;
const dayTitle = (d) => `${md(d)}（${wd(S.dow(d))}）`;

const SHEETS = {
  meal({ date }) {
    const m = S.meal(date), used = new Set(m.dishes.map((x) => S.recipeOf(x)?.id));
    const pick = S.recipes().filter((r) => !used.has(r.id));
    return `${head(dayTitle(date))}
      ${m.dishes.length ? `<ul class="picked">${m.dishes.map((x, i) => `<li><input id="dn-${i}" data-change="dishname" data-v="${i}" maxlength="40" aria-label="${t('name')}" value="${esc(S.dishName(x))}">
        <button class="link" data-act="dish" data-date="${date}" data-v="${i}">${t(S.recipeOf(x) ? 'hasRecipe' : 'addRecipe')}</button>
        <button class="ic" data-act="undish" data-v="${i}" aria-label="${esc(t('remove', S.dishName(x)))}">${icon('x')}</button></li>`).join('')}</ul>` : ''}
      <form class="inline" data-form="dish"><input id="dish" placeholder="${t('dishPh')}" aria-label="${t('addDish')}" maxlength="40" required><button class="sub-btn">${t('add')}</button></form>
      ${pick.length ? `<h3>${t('fromRecipes')}</h3><div class="picks">${pick.map((r) => `<button data-act="pick" data-v="${esc(r.id)}">${esc(r.name)}</button>`).join('')}</div>` : ''}
      <h3>${t('cook')}</h3>${seg('cook', m.cook, [['a', name('a'), 'sa'], ['b', name('b'), 'sb'], ['', t('undecided')]])}
      ${both(date)}
      <label>${t('note')}<input id="mnote" data-change="mnote" maxlength="80" placeholder="${t('mealNotePh')}" value="${esc(m.note)}"></label>`;
  },
  day({ date }) {
    return `${head(dayTitle(date))}${warn(date)}${[me, S.other(me)].map((w) => {
      const s = S.status(date, w);
      return `<section class="pblock">${person(w)}${s.custom ? `<button class="link" data-act="resetday" data-w="${w}">${t('reset')}</button>` : ''}
        <h3>${t('work')}</h3>${seg('work', s.work, [['office', t('office')], ['home', t('home')], ['off', t('off')], ['', t('unset')]], `data-w="${w}"`)}
        <input id="dt-${w}" data-change="dtag" data-w="${w}" maxlength="20" aria-label="${esc(`${name(w)} ${t('tag')}`)}" placeholder="${t('tagPh')}" value="${esc(s.tag)}">
        <h3>${t('pickup')}</h3>${seg('pickup', s.pickup, [['yes', t('yes')], ['no', t('no')], ['', t('unset')]], `data-w="${w}"`)}
        <label>${t('note')}<input id="dn-${w}" data-change="dnote" data-w="${w}" maxlength="80" placeholder="${t('dayNotePh')}" value="${esc(s.note)}"></label></section>`;
    }).join('')}`;
  },
  usual({ who }) {
    const p = S.settings().pattern?.[who] || {};
    const sel = (d, f, opts) => `<select id="u-${f}-${d}" data-change="usual" data-d="${d}" data-f="${f}" aria-label="${wd(d)} ${t(f)}">${opts.map((o) => `<option value="${o}" ${(p[d]?.[f] || '') === o ? 'selected' : ''}>${t(o || 'unset')}</option>`).join('')}</select>`;
    return `${head(t('usual'))}<p class="hint">${t('usualLead')}</p>${seg('uwho', who, [['a', name('a'), 'sa'], ['b', name('b'), 'sb']])}
      <div class="ugrid"><span></span><span>${t('work')}</span><span>${t('pickup')}</span>${[1, 2, 3, 4, 5, 6, 0].map((d) =>
        `<b>${wd(d)}</b>${sel(d, 'work', ['', 'office', 'home', 'off'])}${sel(d, 'pickup', ['', 'yes', 'no'])}`).join('')}</div>`;
  },
  recipe({ id }) {
    const r = S.db.recipes?.[id];
    if (!r) return head('');
    const ing = (r.ingredients || '').split('\n').filter((l) => l.trim());
    return `${head(esc(r.name))}
      ${/^https?:\/\//i.test(r.url || '') ? `<a class="sub-btn" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${t('openUrl')}</a>` : ''}
      ${ing.length ? `<h3>${t('ingredients')}</h3><ul class="ing">${ing.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      ${r.steps ? `<h3>${t('steps')}</h3><p class="steps">${esc(r.steps)}</p>` : ''}
      ${!ing.length && !r.steps ? `<p class="hint">${t('noDetail')}</p>` : ''}
      <button class="sub-btn" data-act="editrecipe">${t('edit')}</button>
      <button class="danger" data-act="delrecipe">${t('del')}</button>`;
  },
  editRecipe({ id, preset }) {
    const r = { name: preset || '', ...(id && S.db.recipes?.[id]) };
    return `<form data-form="recipe"><div class="phead"><h2>${t(id ? 'edit' : 'newRecipe')}</h2><button type="button" class="link" data-act="close">${t('cancel')}</button><button class="done">${t('save')}</button></div>
      <label>${t('name')}<input id="r-name" required maxlength="40" value="${esc(r.name)}"></label>
      <label>${t('url')}<input id="r-url" type="url" inputmode="url" placeholder="https://" value="${esc(r.url)}"></label>
      <label>${t('ingredients')}<small>${t('ingHelp')}</small><textarea id="r-ingredients" rows="6" placeholder="${esc(t('ingPh'))}">${'\n' + esc(r.ingredients)}</textarea></label>
      <label>${t('steps')}<textarea id="r-steps" rows="7">${'\n' + esc(r.steps)}</textarea></label></form>
      ${id ? `<button class="danger" data-act="delrecipe">${t('del')}</button>` : ''}`;
  },
  copyWeek() {
    const past = S.pastWeeks(week);
    return `${head(t('copy'))}<p class="hint">${past.length ? t('copyLead', md(week)) : t('copyEmpty')}</p>${past.slice(0, 20).map((w) =>
      item('copyfrom', w, md(w), S.weekDays(w).flatMap((d) => S.meal(d).dishes).map((x) => esc(S.dishName(x))).join('、'))).join('')}`;
  },
  editEvent({ id, date }) {
    const e = { date, ...(id && S.db.events?.[id]) };
    return `<form data-form="event"><div class="phead"><h2>${t('event')}</h2><button type="button" class="link" data-act="close">${t('cancel')}</button><button class="done">${t('save')}</button></div>
      <label>${t('evTitle')}<input id="e-title" required maxlength="40" placeholder="${t('evPh')}" value="${esc(e.title)}"></label>
      <div class="two"><label>${t('date')}<input id="e-date" type="date" required value="${esc(e.date)}"></label><label>${t('time')}<input id="e-time" type="time" value="${esc(e.time)}"></label></div>
      <label>${t('note')}<input id="e-note" maxlength="80" value="${esc(e.note)}"></label></form>
      ${id ? `<button class="danger" data-act="delevent">${t('delEvent')}</button>` : ''}`;
  },
  settings() {
    const s = S.settings(), ppl = [['a', name('a'), 'sa'], ['b', name('b'), 'sb']];
    return `${head(t('settings'))}<h3>${t('me')}</h3>${seg('me', me, ppl)}
      <h3>${t('turn')}</h3>${seg('turn', S.planner(S.weekStart(S.today())), ppl)}
      <h3>${t('interval')}</h3>${seg('interval', String(S.interval()), [['1', t('every', 1)], ['2', t('every', 2)]])}
      ${S.interval() > 1 ? `<h3>${t('turnWeek')}</h3>${seg('pos', String(thisTurn()), [['1', t('nth', 1)], ['2', t('nth', 2)]])}` : ''}
      <h3>${t('names')}</h3><div class="two">${['a', 'b'].map((w, i) => `<input id="nm-${w}" data-change="name" data-w="${w}" maxlength="8" aria-label="${t(i ? 'person2' : 'person1')}" value="${esc(name(w))}">`).join('')}</div>
      <h3>${t('colors')}</h3>${['a', 'b'].map((w) => `<div class="colors">${person(w)}<div role="group" aria-label="${esc(name(w))}">${Object.entries(COLORS).map(([k, c]) =>
        `<button data-act="color" data-w="${w}" data-v="${k}" style="--c:${c}" aria-label="${t('c_' + k)}" aria-pressed="${k === colorOf(w)}" ${k === colorOf(S.other(w)) ? 'disabled' : ''}></button>`).join('')}</div></div>`).join('')}
      <h3>${t('language')}</h3>${seg('lang', lang(), [['zh', '中文'], ['ja', '日本語']])}
      <button class="danger" data-act="logout">${t('logout')}</button>`;
  },
};

// ---------- 操作 ----------
const thisTurn = () => S.turnWeek(S.weekStart(S.today())) || 1;
// 以這週為準重新起算：這週由 who 負責，而且是這一輪的第 pos 週
function setTurn(who, pos, interval = S.interval()) {
  const w = S.weekStart(S.today());
  S.put('meta', 'settings', { interval, anchorPlanner: who, anchorWeek: S.addDays(S.weekKey(w), -7 * (pos - 1)) });
  if (S.db.weeks?.[S.weekKey(w)]?.planner) S.put('weeks', S.weekKey(w), { planner: null });
}
const setDishes = (dishes) => S.put('meals', sheet.date, { dishes });
const ACT = {
  tab: (v) => { tab = v; render(); scrollTo(0, 0); },
  close: closeSheet,
  settings: () => openSheet('settings'),
  lang: (v) => { setLang(v); render(); },
  me: (v) => { me = v; localStorage.setItem(ME, v); screen = 'app'; render(); },
  meal: (v) => openSheet('meal', { date: v }),
  day: (v) => openSheet('day', { date: v }),
  dish: (v, d) => { const x = S.meal(d.date).dishes[v], r = S.recipeOf(x); r ? openSheet('recipe', { id: r.id }) : openSheet('editRecipe', { preset: x.name, link: { date: d.date, i: +v } }); },
  pick: (v) => setDishes([...S.meal(sheet.date).dishes, { id: v, name: S.db.recipes[v].name }]),
  undish: (v) => setDishes(S.meal(sheet.date).dishes.filter((_, i) => i !== +v)),
  cook: (v) => S.put('meals', sheet.date, { cook: v || null }),
  week: (v) => { week = +v ? S.addDays(week, +v) : S.weekStart(S.today()); render(); },
  gotoweek: (v) => { week = v; ACT.tab('menu'); },
  swap: () => S.put('weeks', S.weekKey(week), { planner: S.other(S.planner(week)) }),
  unextra: (v) => S.put('weeks', S.weekKey(week), { extras: { [v]: false }, bought: { ['+' + v]: '' } }),
  month: (v) => { const [y, m] = month.split('-').map(Number); month = +v ? S.ymd(new Date(y, m - 1 + +v, 1)).slice(0, 7) : S.today().slice(0, 7); sel = month === S.today().slice(0, 7) ? S.today() : `${month}-01`; render(); },
  sel: (v) => { sel = v; month = v.slice(0, 7); render(); },
  usual: () => openSheet('usual', { who: me }),
  uwho: (v) => { sheet.who = v; drawSheet(); },
  work: (v, d) => S.setStatus(sheet.date, d.w, { work: v }),
  pickup: (v, d) => S.setStatus(sheet.date, d.w, { pickup: v }),
  resetday: (v, d) => S.del('plans', `${sheet.date}_${d.w}`),
  recipe: (v) => openSheet('recipe', { id: v }),
  newrecipe: () => openSheet('editRecipe'),
  editrecipe: () => openSheet('editRecipe', { id: sheet.id }),
  delrecipe: (v, d, el) => {
    if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = t('delSure'); return; }
    S.removeRecipe(sheet.id); closeSheet();
  },
  copyweek: () => openSheet('copyWeek'),
  copyfrom: (v) => { const n = S.copyWeek(v, week); closeSheet(); toast(n ? t('copied', n) : t('copyNone')); },
  newevent: (v) => openSheet('editEvent', { date: v }),
  event: (v) => openSheet('editEvent', { id: v }),
  delevent: (v, d, el) => {
    if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = t('delSure'); return; }
    S.del('events', sheet.id); closeSheet();
  },
  color: (v, d) => S.put('meta', 'settings', { colors: { [d.w]: v } }),
  turn: (v) => setTurn(v, thisTurn()),
  pos: (v) => setTurn(S.planner(S.weekStart(S.today())), +v),
  interval: (v) => setTurn(S.planner(S.weekStart(S.today())), 1, +v),
  signup: () => doAuth('signUp'),
  trial: () => cloud.signIn('trial@example.com'),
  forgot: async () => {
    const e = $('#email').value.trim();
    if (!e) return authShow(t('needEmail'));
    try { await cloud.resetPassword(e); authShow(''); toast(t('resetSent')); } catch (x) { authError(x); }
  },
  logout: () => { sheet = null; cloud.signOut(); },
};
const FORM = {
  login: () => doAuth('signIn'),
  setup: (f) => {
    const a = $('#na').value.trim(), b = $('#nb').value.trim();
    if (!a || !b || a === b) return toast(t('needNames'));
    S.put('meta', 'settings', { names: { a, b }, anchorWeek: S.addDays(S.weekKey(S.weekStart(S.today())), -7 * (f.elements.pos.value - 1)), anchorPlanner: f.elements.turn.value, interval: 2 });
  },
  dish: () => {
    const v = $('#dish').value.trim();
    if (!v) return;
    $('#dish').value = '';
    const r = S.recipeOf({ name: v });
    setDishes([...S.meal(sheet.date).dishes, r ? { id: r.id, name: r.name } : { name: v }]);
  },
  extra: () => {
    const v = $('#extra').value.trim();
    if (!v) return;
    $('#extra').value = '';
    S.put('weeks', S.weekKey(week), { extras: { [v]: true } });
  },
  event: () => {
    const g = (k) => $('#e-' + k).value.trim();
    const e = { title: g('title'), date: g('date'), time: g('time'), note: g('note') };
    if (!e.title || !e.date) return;
    S.put('events', sheet.id || S.newId(), e);
    if (tab === 'cal') { sel = e.date; month = sel.slice(0, 7); }
    closeSheet();
  },
  recipe: () => {
    const g = (k) => $('#r-' + k).value.trim();
    const r = { name: g('name'), url: g('url'), ingredients: g('ingredients'), steps: g('steps') };
    if (!r.name) return;
    if (r.url && !/^https?:\/\//i.test(r.url)) return toast(t('badUrl'));
    const id = sheet.id || S.newId(), before = S.db.recipes?.[id]?.name;
    if (before && before !== r.name) S.linkDishes(before, id);
    S.put('recipes', id, r);
    if (sheet.link) {
      const { date, i } = sheet.link;
      S.put('meals', date, { dishes: S.meal(date).dishes.map((x, n) => (n === i ? { id, name: r.name } : x)) });
    }
    closeSheet();
  },
};
const CHANGE = {
  dishname: (el) => {
    const list = S.meal(sheet.date).dishes, i = +el.dataset.v, v = el.value.trim();
    if (!list[i] || v === S.dishName(list[i])) return;
    if (!v) { el.value = S.dishName(list[i]); return; }
    const r = S.recipeOf({ name: v });
    setDishes(list.map((x, n) => (n === i ? (r ? { id: r.id, name: r.name } : { name: v }) : x)));
  },
  mnote: (el) => S.put('meals', sheet.date, { note: el.value.trim() }),
  dtag: (el) => S.setStatus(sheet.date, el.dataset.w, { tag: el.value.trim() }),
  dnote: (el) => S.setStatus(sheet.date, el.dataset.w, { note: el.value.trim() }),
  usual: (el) => S.put('meta', 'settings', { pattern: { [sheet.who]: { [el.dataset.d]: { [el.dataset.f]: el.value } } } }),
  buy: (el) => S.put('weeks', S.weekKey(week), { bought: { [el.dataset.k]: el.checked ? el.dataset.stamp : '' } }),
  name: (el) => { const v = el.value.trim(); if (v && v !== name(S.other(el.dataset.w))) S.put('meta', 'settings', { names: { [el.dataset.w]: v } }); else { toast(t('needNames')); el.value = name(el.dataset.w); } },
};
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (!el) return; endInput(); ACT[el.dataset.act](el.dataset.v, el.dataset, el); });
document.addEventListener('submit', (e) => { e.preventDefault(); endInput(); FORM[e.target.dataset.form](e.target); });
document.addEventListener('change', (e) => { const k = e.target.dataset.change; if (k) CHANGE[k](e.target); });
document.addEventListener('focusout', (e) => { saveField(e.target); if (dirty) setTimeout(render); });
document.addEventListener('input', (e) => { if (e.target.id === 'q') { query = e.target.value; $('#rlist').innerHTML = recipeList(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet && !e.isComposing) closeSheet(); });

// ---------- 啟動 ----------
function authError(e) {
  const k = { 'auth/invalid-credential': 'errCred', 'auth/wrong-password': 'errCred', 'auth/user-not-found': 'errCred', 'auth/invalid-email': 'errEmail', 'auth/too-many-requests': 'errMany',
    'auth/email-already-in-use': 'errUsed', 'auth/weak-password': 'errWeak', 'auth/network-request-failed': 'errNet',
    'auth/admin-restricted-operation': 'errClosed', 'auth/operation-not-allowed': 'errClosed' }[e.code];
  authShow(k ? t(k) : t('errOther', e.code || e.message));
}
// 錯誤留在表單上，不會幾秒後消失
function authShow(msg) { authMsg = msg; const el = $('#autherr'); if (el) el.textContent = msg; }
async function doAuth(fn) {
  const email = $('#email').value.trim(), pw = $('#pw').value, btn = $('form .main-btn');
  if (!email || !pw) return authShow(t('needBoth'));
  authShow(''); btn.disabled = true; btn.textContent = t('signingIn');
  try { await cloud[fn](email, pw); } catch (e) { authError(e); if (btn.isConnected) { btn.disabled = false; btn.textContent = t('login'); } }
}

async function boot() {
  applyLang(); render();
  try {
    cloud = await import(trial ? './dev/cloud-fake.js' : './cloud.js');
    await cloud.init();
  } catch (e) { console.error(e); screen = 'failed'; return render(); }
  cloud.onAuth((u) => {
    S.disconnect();
    if (!u) { screen = 'login'; return render(); }
    screen = 'loading'; render();
    S.connect(cloud, u.uid, () => { screen = !S.settings() ? 'setup' : !me ? 'who' : 'app'; render(); },
      (e) => { console.error(e); if (screen === 'loading') { screen = 'failed'; render(); } else toast(t('saveErr')); });
  });
  // 放著過夜再打開時，換成新的「今天」
  let day = S.today();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || day === S.today()) return;
    day = S.today(); week = S.weekStart(day); month = day.slice(0, 7); sel = day; render();
  });
  if ('serviceWorker' in navigator && !local) navigator.serviceWorker.register('sw.js');
}
boot();
