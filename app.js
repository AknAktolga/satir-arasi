'use strict';
/* ---------- Yardımcılar ---------- */
const $ = s => document.querySelector(s);
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
const view = $('#view'), sheet = $('#sheet'), toastBox = $('#toast');
const DAY = 864e5;
let cleanup = null, toastTimer;
function toast(msg, label, fn) {
  clearTimeout(toastTimer);
  toastBox.replaceChildren(msg, label ? h('button', { onclick: () => { toastBox.hidden = true; fn(); } }, label) : '');
  toastBox.hidden = false;
  toastTimer = setTimeout(() => { toastBox.hidden = true; }, label ? 6000 : 2600);
}

/* ---------- Kayıtlar ---------- */
const KEY = 'satirarasi';
const blank = () => ({ v: 1, cards: {}, read: {}, pos: {}, drills: {}, set: { theme: 'auto', size: 0, wpm: 100, voice: '', rate: 0.9, showTr: false, quiz: 'mix' } });
function load() {
  const b = blank();
  try {
    const o = JSON.parse(localStorage.getItem(KEY));
    if (o && o.v === 1) return { ...b, ...o, set: { ...b.set, ...o.set } };
  } catch (e) { /* bozuk kayıt: boş başla */ }
  return b;
}
let S = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('Kayıt yapılamadı: cihazda yer olmayabilir.'); }
}
const cards = () => Object.values(S.cards).filter(c => !c.del);
const due = () => cards().filter(c => c.due <= Date.now()).sort((a, b) => a.due - b.due);
const cardId = (kind, k) => kind + ':' + k;
function addCard(kind, k, data) {
  S.cards[cardId(kind, k)] = { kind, k, ...data, iv: 0, ease: 2.3, due: Date.now(), reps: 0, u: Date.now() };
  save(); nav();
}
function delCard(id) {
  S.cards[id] = { ...S.cards[id], del: true, u: Date.now() };
  save(); nav();
}

/* Aralıklı tekrar. 0 bilemedim, 1 zor, 2 iyi, 3 kolay */
function interval(c, g) {
  if (g === 0) return 0;
  if (g === 1) return c.iv ? Math.max(c.iv, Math.round(c.iv * 1.2)) : 1;
  if (g === 2) return c.iv ? Math.max(c.iv + 1, Math.round(c.iv * c.ease)) : 2;
  return c.iv ? Math.max(c.iv + 2, Math.round(c.iv * c.ease * 1.3)) : 4;
}
function grade(c, g) {
  const iv = Math.min(365, interval(c, g));
  c.ease = Math.min(3, Math.max(1.3, c.ease + [-0.2, -0.1, 0, 0.1][g]));
  c.iv = iv;
  c.reps = g ? c.reps + 1 : 0;
  if (g) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + iv); c.due = d.getTime(); }
  else c.due = Date.now() + 6e5;
  c.u = Date.now();
  save(); nav();
}
const days = n => n === 0 ? 'az sonra' : n < 30 ? n + ' gün' : Math.round(n / 30) + ' ay';

/* ---------- Ses ---------- */
const synth = window.speechSynthesis;
const voices = () => synth ? synth.getVoices().filter(v => /^en/i.test(v.lang)) : [];
let sayRun = 0;
function hush() { sayRun++; if (synth) synth.cancel(); }
function say(list, onAt, onEnd) {
  if (!synth) { toast('Bu cihazda sesli okuma yok.'); return false; }
  hush();
  const run = sayRun, vs = voices();
  if (synth.getVoices().length && !vs.length) { toast('Cihazda İngilizce ses yok. Ayarlar sayfasında nasıl ekleneceği yazıyor.'); return false; }
  const v = vs.find(x => x.voiceURI === S.set.voice) || vs.find(x => x.localService && x.default) || vs.find(x => x.localService) || vs[0];
  const step = i => {
    if (run !== sayRun) return;
    if (i >= list.length) { if (onEnd) onEnd(); return; }
    if (onAt) onAt(i);
    const u = new SpeechSynthesisUtterance(list[i]);
    u.lang = v ? v.lang : 'en-US'; if (v) u.voice = v; u.rate = S.set.rate;
    u.onend = () => step(i + 1);
    u.onerror = () => { if (run === sayRun) { if (onEnd) onEnd(); toast('Ses çalınamadı.'); } };
    say.keep = u;
    synth.speak(u);
  };
  step(0);
  return true;
}

/* ---------- İçerik ---------- */
let DICT, DOCS = [];
const stories = () => DOCS.filter(d => d.type !== 'drill');
const drills = () => DOCS.filter(d => d.type === 'drill');
const doc = id => DOCS.find(d => d.id === id);
async function get(u) { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.text(); }
async function loadContent() {
  const files = (await get('content/index.txt')).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const [d, ...t] = await Promise.all([get('content/dict.txt'), ...files.map(f => get('content/' + f))]);
  DICT = Core.parseDict(d);
  DOCS = t.flatMap(Core.parse);
}
const allSents = ch => ch.paras.flat();
// Konuşma birkaç cümleye bölündüyse tek kalan tırnağı atar.
const tidy = x => (x.match(/"/g) || []).length % 2 ? x.replace(/^"|"$/, '') : x;

/* ---------- Metin ve kelime penceresi ---------- */
function renderText(ch, d, live) {
  const box = h('div', { class: 'text', lang: 'en' });
  let n = 0;
  for (const p of ch.paras) {
    const pe = h('p');
    for (const s of p) {
      const se = h('span', { class: 's', 'data-s': n++ });
      let at = 0;
      Core.tokens(s.en).forEach((t, i) => {
        if (t.s > at) se.append(s.en.slice(at, t.s));
        const r = Core.look(s, i, DICT, d.names);
        const c = S.cards[cardId('w', r.key)];
        se.append(h('span', { class: 'w' + (c && !c.del ? ' saved' : ''), 'data-i': i, 'data-k': r.key }, t.t));
        at = t.e;
      });
      se.append(s.en.slice(at));
      pe.append(se, ' ');
    }
    box.append(pe);
  }
  const list = allSents(ch);
  box.addEventListener('click', e => {
    if (live && live()) return;
    const w = e.target.closest('.w');
    if (!w) return;
    const se = w.closest('.s');
    openSheet(list[+se.dataset.s], +w.dataset.i, se, d, box);
  });
  return box;
}
function closeSheet() {
  if (sheet.hidden) return;
  sheet.hidden = true;
  view.classList.remove('sheet-open');
  document.querySelectorAll('.pick').forEach(x => x.classList.remove('pick'));
}
function openSheet(s, i, se, d, box) {
  closeSheet();
  const r = Core.look(s, i, DICT, d.names), id = cardId('w', r.key);
  const ws = se.querySelectorAll('.w');
  r.idx.forEach(k => ws[k].classList.add('pick'));
  const has = () => S.cards[id] && !S.cards[id].del;
  const add = h('button', { class: 'btn main' });
  const label = () => { add.textContent = has() ? 'Listemden çıkar' : 'Listeme ekle'; add.classList.toggle('main', !has()); };
  add.onclick = () => {
    if (has()) delCard(id);
    else addCard('w', r.key, { tr: r.tr, form: r.shown, ix: r.idx, sent: tidy(s.en), sentTr: tidy(s.tr), src: d.title });
    label();
    box.querySelectorAll('.w').forEach(w => { if (w.dataset.k === r.key) w.classList.toggle('saved', has()); });
  };
  label();
  const tr = h('p', { class: 'tr', hidden: !S.set.showTr }, tidy(s.tr));
  const trBtn = h('button', { class: 'btn', 'aria-expanded': String(S.set.showTr) }, S.set.showTr ? 'Çeviriyi gizle' : 'Cümleyi çevir');
  trBtn.onclick = () => {
    S.set.showTr = !S.set.showTr; save();
    tr.hidden = !S.set.showTr; trBtn.setAttribute('aria-expanded', String(S.set.showTr));
    trBtn.textContent = S.set.showTr ? 'Çeviriyi gizle' : 'Cümleyi çevir';
  };
  const info = [];
  if (r.phrase) info.push('Bu bir kalıp, birlikte öğren.');
  else if (r.key !== Core.norm(r.shown)) info.push('Kökü: ' + r.key);
  if (r.extra) info.push(r.extra);
  if (r.general && r.general.tr !== r.tr) info.push('Genel anlamı: ' + r.general.tr);
  if (r.single) info.push(`Tek başına "${r.single.lemma}": ${r.single.tr}`);
  sheet.replaceChildren(
    h('div', { class: 'top' },
      h('div', { class: 'word', lang: 'en' }, r.shown),
      h('button', { class: 'x', 'aria-label': 'Kapat', onclick: closeSheet }, '×')),
    h('p', { class: 'mean' }, r.tr || 'Sözlükte yok'),
    info.length ? h('p', { class: 'soft small' }, info.join(' · ')) : '',
    h('div', { class: 'row' }, r.name ? '' : add, trBtn,
      h('button', { class: 'btn', onclick: () => say([r.shown.replace('...', ' ')]) }, 'Kelimeyi dinle'),
      h('button', { class: 'btn', onclick: () => say([s.en]) }, 'Cümleyi dinle')),
    tr);
  sheet.hidden = false;
  sheet.scrollTop = 0;
  view.classList.add('sheet-open');
  const over = ws[i].getBoundingClientRect().bottom - (innerHeight - sheet.offsetHeight - 24);
  if (over > 0 && !se.closest('.flow')) scrollBy({ top: over, behavior: 'smooth' });
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

/* ---------- Sayfalar ---------- */
const back = (href, label) => h('a', { class: 'back', href }, '‹ ' + label);
function seg(opts, cur, fn, label) {
  const box = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  opts.forEach(([v, t]) => box.append(h('button', {
    'aria-pressed': String(v === cur),
    onclick: e => { box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', 'false')); e.currentTarget.setAttribute('aria-pressed', 'true'); fn(v); }
  }, t)));
  return box;
}
const filter = { story: '', drill: '' };
function filtered(docs, kind, draw) {
  const ul = h('ul', { class: 'list' });
  const fill = () => ul.replaceChildren(...docs.filter(d => !filter[kind] || d.level === filter[kind]).map(draw));
  const lv = [...new Set(docs.map(d => d.level))].sort();
  if (!lv.includes(filter[kind])) filter[kind] = '';
  fill();
  return [seg([['', 'Hepsi'], ...lv.map(l => [l, l])], filter[kind], v => { filter[kind] = v; fill(); }, 'Seviye'), ul];
}
const isRead = (d, i) => !!S.read[d.id + '/' + i];

function pageStories() {
  return [h('h1', null, 'Hikayeler'),
    h('p', { class: 'soft' }, 'Bir kelimeye dokun, o cümledeki anlamını gör.'),
    ...filtered(stories(), 'story', d => {
      const n = d.chapters.filter((_, i) => isRead(d, i)).length;
      return h('li', null, h('a', { class: 'item', href: '#/story/' + d.id },
        h('span', { class: 'lv' }, d.level), h('span', { class: 't', lang: 'en' }, d.title),
        h('span', { class: 'st' }, n === d.chapters.length ? 'Bitti' : `${n}/${d.chapters.length} bölüm`),
        h('span', { class: 'd' }, `${d.author}. ${d.about}`)));
    })];
}
function pageStory(id) {
  const d = doc(id); if (!d) return pageStories();
  const next = d.chapters.findIndex((_, i) => !isRead(d, i));
  const go = S.pos[id] ? S.pos[id].ch : Math.max(0, next);
  const words = d.chapters.reduce((a, c) => a + allSents(c).reduce((x, s) => x + Core.tokens(s.en).length, 0), 0);
  return [back('#/', 'Hikayeler'), h('h1', { lang: 'en' }, d.title),
    h('p', { class: 'soft' }, `${d.tr} · ${d.author} · ${d.kind} · ${d.level} · ${words.toLocaleString('tr')} kelime`),
    h('p', null, d.about),
    h('a', { class: 'btn main', href: `#/read/${id}/${go}` }, S.pos[id] ? 'Kaldığın yerden devam et' : 'Okumaya başla'),
    h('h2', null, 'Bölümler'),
    h('ul', { class: 'list' }, d.chapters.map((c, i) => h('li', null, h('a', { class: 'item', href: `#/read/${id}/${i}` },
      h('span', { class: 'lv' }, i + 1), h('span', { class: 't', lang: 'en' }, c.en),
      h('span', { class: 'st' }, isRead(d, i) ? 'Okundu' : ''), h('span', { class: 'd' }, c.tr)))))];
}
function pageRead(id, n) {
  const d = doc(id), i = +n; if (!d || !d.chapters[i]) return pageStories();
  const ch = d.chapters[i], text = renderText(ch, d), list = allSents(ch);
  const old = S.pos[id] && S.pos[id].ch === i ? S.pos[id].s : 0;
  S.pos[id] = { ch: i, s: old, u: Date.now() }; save();
  const mark = k => text.querySelectorAll('.s').forEach((x, j) => x.classList.toggle('say', j === k));
  const first = () => { const a = [...text.querySelectorAll('.s')]; const k = a.findIndex(x => x.getBoundingClientRect().bottom > 60); return k < 0 ? 0 : k; };
  let playing = false;
  const play = h('button', { class: 'btn' }, 'Sesli dinle');
  const stop = () => { playing = false; play.textContent = 'Sesli dinle'; play.classList.remove('on'); mark(-1); };
  play.onclick = () => {
    if (playing) { hush(); stop(); return; }
    const from = first();
    playing = say(list.slice(from).map(s => s.en), k => {
      mark(from + k);
      const r = text.querySelectorAll('.s')[from + k].getBoundingClientRect();
      if (r.bottom > innerHeight - 120 || r.top < 60) scrollBy({ top: r.top - innerHeight * 0.3, behavior: 'smooth' });
    }, stop);
    if (playing) { play.textContent = 'Durdur'; play.classList.add('on'); }
  };
  let t;
  const onScroll = () => { clearTimeout(t); t = setTimeout(() => { S.pos[id] = { ch: i, s: first(), u: Date.now() }; save(); }, 300); };
  addEventListener('scroll', onScroll, { passive: true });
  cleanup = () => { clearTimeout(t); removeEventListener('scroll', onScroll); };
  if (old > 0) setTimeout(() => { const x = text.querySelectorAll('.s')[old]; if (x) scrollTo(0, x.getBoundingClientRect().top + scrollY - 80); }, 0);
  const last = i === d.chapters.length - 1;
  const done = () => {
    S.read[id + '/' + i] = Date.now();
    if (last) delete S.pos[id]; else S.pos[id] = { ch: i + 1, s: 0, u: Date.now() };
    save(); if (cleanup) cleanup(); cleanup = null;
    location.hash = last ? '#/story/' + id : `#/read/${id}/${i + 1}`;
  };
  return [back('#/story/' + id, d.title), h('h1', { lang: 'en' }, ch.en),
    h('div', { class: 'row' }, h('span', { class: 'soft' }, `Bölüm ${i + 1}/${d.chapters.length}`), play),
    h('div', { style: 'height:18px' }), text,
    h('div', { class: 'row end' }, h('button', { class: 'btn main', onclick: done }, last ? 'Hikayeyi bitir' : 'Bitirdim, sonraki bölüm'),
      h('a', { class: 'btn', href: `#/reverse/${id}/${i}` }, 'Bu bölümü tersine çevir'))];
}

function pageDrills() {
  return [h('h1', null, 'Akan metinler'),
    h('p', { class: 'soft' }, 'Metin senin hızında akar, sen sesli okursun. Her metin tek bir konuyu öğretir.'),
    ...filtered(drills(), 'drill', d => {
      const p = S.drills[d.id];
      return h('li', null, h('a', { class: 'item', href: '#/drill/' + d.id },
        h('span', { class: 'lv' }, d.level), h('span', { class: 't', lang: 'en' }, d.title),
        h('span', { class: 'st' }, p ? `${p.n} kez, ${p.wpm} k/dk` : ''), h('span', { class: 'd' }, d.focus)));
    })];
}
function pageDrill(id) {
  const d = doc(id); if (!d) return pageDrills();
  const ch = d.chapters[0], list = allSents(ch);
  let state = 'idle', raf = 0, cd = null, elapsed = 0, lastT = 0, lock = null;
  const flow = h('div', { class: 'flow' });
  const text = renderText(ch, d, () => state !== 'idle');
  flow.append(text);
  const count = text.querySelectorAll('.w').length;
  const total = () => count / S.set.wpm * 60000;
  // Metin sabit hızla kayar: ilk satır okuma hizasında başlar, son satır o hizaya gelince biter.
  const place = () => {
    const top = Math.min(flow.clientHeight * 0.4, 260);
    text.style.transform = `translate3d(0, ${top - elapsed / total() * text.offsetHeight}px, 0)`;
  };
  const awake = async on => {
    try { if (on && navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); else if (lock) { await lock.release(); lock = null; } } catch (e) { lock = null; }
  };
  const step = now => {
    if (state !== 'run') return;
    elapsed += Math.min(100, Math.max(0, now - lastT)); lastT = now;
    if (elapsed >= total()) { finish(); return; }
    place();
    raf = requestAnimationFrame(step);
  };
  const run = () => { state = 'run'; label(); awake(true); lastT = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(step); };
  const pause = () => { cancelAnimationFrame(raf); state = 'pause'; label(); awake(false); };
  const reset = () => { cancelAnimationFrame(raf); clearInterval(cd); flow.querySelectorAll('.count').forEach(x => x.remove()); state = 'idle'; elapsed = 0; flow.classList.remove('live'); text.style.transform = ''; awake(false); label(); };
  const finish = () => {
    reset();
    const p = S.drills[id] || { n: 0 };
    S.drills[id] = { n: p.n + 1, wpm: Math.max(p.wpm || 0, S.set.wpm), u: Date.now() }; save();
    result.textContent = `Bitti. Bu metni ${S.drills[id].n} kez okudun. Rahat geldiyse bir üst hızı dene.`;
    result.hidden = false;
  };
  const begin = () => {
    closeSheet(); hush(); stopListen(); result.hidden = true;
    flow.classList.add('live'); flow.scrollTop = 0; state = 'count'; label(); place();
    let n = 3; const c = h('div', { class: 'count' }, n); flow.append(c);
    cd = setInterval(() => { if (--n) { c.textContent = n; return; } clearInterval(cd); c.remove(); run(); }, 800);
  };
  const go = h('button', { class: 'btn main', onclick: () => state === 'idle' ? begin() : state === 'run' ? pause() : state === 'pause' ? run() : null });
  const stopBtn = h('button', { class: 'btn', onclick: reset }, 'Baştan al');
  let hearing = false;
  const listen = h('button', { class: 'btn' }, 'Önce dinle');
  const stopListen = () => { hearing = false; listen.textContent = 'Önce dinle'; listen.classList.remove('on'); text.querySelectorAll('.say').forEach(x => x.classList.remove('say')); };
  listen.onclick = () => {
    if (hearing) { hush(); stopListen(); return; }
    const ss = text.querySelectorAll('.s');
    hearing = say(list.map(s => s.en), k => { ss.forEach((x, j) => x.classList.toggle('say', j === k)); flow.scrollTo({ top: ss[k].getBoundingClientRect().top - flow.getBoundingClientRect().top + flow.scrollTop - flow.clientHeight * 0.3, behavior: 'smooth' }); }, stopListen);
    if (hearing) { listen.textContent = 'Durdur'; listen.classList.add('on'); }
  };
  const label = () => {
    view.classList.toggle('flowing', state !== 'idle');
    go.textContent = { idle: 'Akışı başlat', count: 'Hazırlan', run: 'Duraklat', pause: 'Devam et' }[state];
    stopBtn.hidden = state === 'idle'; listen.hidden = state !== 'idle';
  };
  const result = h('p', { class: 'note', role: 'status', hidden: true });
  label();
  cleanup = () => { reset(); };
  const speeds = [60, 80, 100, 120, 140, 160, 180].map(v => [v, v]);
  return [back('#/drills', 'Akan metinler'), h('h1', { lang: 'en' }, d.title),
    h('div', { class: 'note lesson' }, h('strong', null, d.focus), h('br'), d.note),
    h('div', { class: 'small soft speeds' }, 'Hız: dakikada kelime'),
    seg(speeds, S.set.wpm, v => {
      const part = state === 'run' || state === 'pause' ? elapsed / total() : 0;
      S.set.wpm = v; save(); elapsed = part * total();
    }, 'Hız'),
    h('div', { class: 'row' }, go, stopBtn, listen), flow, result,
    h('div', { class: 'row end' }, h('a', { class: 'btn', href: `#/reverse/${id}/0` }, 'Türkçeden İngilizceye çalış'))];
}

/* Tersine çeviri */
function pageReverse(id, n) {
  const d = doc(id), i = +n; if (!d || !d.chapters[i]) return pageStories();
  const list = allSents(d.chapters[i]), box = h('div');
  const home = d.type === 'drill' ? '#/drill/' + id : `#/read/${id}/${i}`;
  let k = 0, hard = 0;
  const draw = () => {
    hush();
    if (k >= list.length) {
      box.replaceChildren(h('div', { class: 'card' }, h('p', { class: 'big' }, 'Bitti'),
        h('p', null, hard ? `${hard} cümlede zorlandın. Onları kelime çalışmana ekledim, aralıklarla yeniden sorulacak.` : 'Hiçbir cümlede zorlanmadın.')),
        h('div', { class: 'row' }, h('a', { class: 'btn main', href: home }, 'Metne dön'), h('button', { class: 'btn', onclick: () => { k = 0; hard = 0; draw(); } }, 'Yeniden yap')));
      return;
    }
    const s = { en: tidy(list[k].en), tr: tidy(list[k].tr) }, en = h('p', { class: 'sent', lang: 'en', hidden: true }, s.en);
    const acts = h('div', { class: 'row' });
    const next = bad => {
      if (bad) { hard++; const c = S.cards[cardId('s', s.en)]; if (!c || c.del) addCard('s', s.en, { tr: s.tr, sent: tidy(s.en), sentTr: tidy(s.tr), src: d.title }); }
      k++; draw();
    };
    acts.append(h('button', { class: 'btn main', onclick: () => {
      en.hidden = false;
      acts.replaceChildren(h('button', { class: 'btn main', onclick: () => next(false) }, 'Söyleyebildim'),
        h('button', { class: 'btn', onclick: () => next(true) }, 'Zorlandım'), h('button', { class: 'btn', onclick: () => say([s.en]) }, 'Dinle'));
    } }, 'İngilizcesini göster'));
    box.replaceChildren(h('p', { class: 'soft' }, `${k + 1}/${list.length}`),
      h('div', { class: 'card' }, h('p', { class: 'big' }, s.tr), en), acts);
  };
  draw();
  return [back(home, d.title), h('h1', null, 'Tersine çeviri'),
    h('p', { class: 'soft' }, 'Cümleyi önce sesli olarak İngilizce söyle, sonra karşılaştır. Birebir aynı olması gerekmez.'), box];
}

/* Kelimeler */
function pageWords() {
  const all = cards().sort((a, b) => b.u - a.u), n = due().length;
  const ul = h('ul', { class: 'list words' });
  const fill = q => {
    const l = q.toLocaleLowerCase('tr');
    ul.replaceChildren(...cards().sort((a, b) => b.u - a.u).filter(c => !l || c.k.toLowerCase().includes(q.toLowerCase()) || c.tr.toLocaleLowerCase('tr').includes(l)).map(c => {
      const id = cardId(c.kind, c.k);
      return h('li', null, h('span', { class: 'en', lang: 'en' }, c.k), h('span', null, c.tr),
        h('button', { class: 'del', 'aria-label': c.k + ' sil', onclick: () => {
          delCard(id); fill(q);
          toast('Silindi.', 'Geri al', () => { S.cards[id] = { ...S.cards[id], del: false, u: Date.now() }; save(); nav(); if (ul.isConnected) fill(q); });
        } }, 'Sil'));
    }));
  };
  fill('');
  if (!all.length) return [h('h1', null, 'Kelimelerim'), h('p', null, 'Listen boş. Bir hikaye aç, bilmediğin kelimeye dokun ve "Listeme ekle"ye bas.'), h('a', { class: 'btn main', href: '#/' }, 'Hikayelere git')];
  return [h('h1', null, 'Kelimelerim'),
    h('p', null, n ? `Bugün tekrar edilecek ${n} kart var.` : 'Bugünkü tekrarlar bitti. Kartlar zamanı gelince yeniden çıkacak.'),
    n ? h('a', { class: 'btn main', href: '#/study' }, 'Çalışmaya başla') : h('a', { class: 'btn', href: '#/practice' }, 'Yine de alıştırma yap'),
    h('label', { class: 'field' }, `Listemde ara (${all.length})`, h('input', { type: 'search', autocomplete: 'off', oninput: e => fill(e.target.value.trim()) })), ul];
}
function marked(c) {
  const p = h('p', { class: 'sent', lang: 'en' }); let at = 0;
  const ix = Array.isArray(c.ix) ? c.ix : [];
  Core.tokens(c.sent).forEach((t, i) => { if (!ix.includes(i)) return; p.append(c.sent.slice(at, t.s), h('mark', null, t.t)); at = t.e; });
  p.append(c.sent.slice(at)); return p;
}
/* Ayarlar */
async function exportData() {
  const name = 'satir-arasi-yedek.json', blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
  const f = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
/* İki cihazı birleştirir: her kayıtta son değişen kazanır. */
function mergeData(o) {
  if (!o || o.v !== 1 || typeof o.cards !== 'object') throw new Error('biçim');
  const num = (x, d) => Number.isFinite(x) ? x : d, str = x => typeof x === 'string' ? x : '';
  let n = 0;
  for (const c of Object.values(o.cards || {})) {
    if (!c || !['w', 's'].includes(c.kind) || !str(c.k)) continue;
    const id = cardId(c.kind, c.k), me = S.cards[id];
    if (me && me.u >= num(c.u, 0)) continue;
    S.cards[id] = { kind: c.kind, k: c.k, tr: str(c.tr), form: str(c.form), ix: Array.isArray(c.ix) ? c.ix.filter(Number.isInteger) : [], sent: str(c.sent), sentTr: str(c.sentTr), src: str(c.src),
      iv: num(c.iv, 0), ease: num(c.ease, 2.3), due: num(c.due, 0), reps: num(c.reps, 0), u: num(c.u, 0), del: !!c.del };
    n++;
  }
  for (const [k, v] of Object.entries(o.read || {})) if (Number.isFinite(v)) S.read[k] = Math.max(S.read[k] || 0, v);
  for (const [k, v] of Object.entries(o.drills || {})) { const m = S.drills[k] || { n: 0, wpm: 0 }; if (v) S.drills[k] = { n: Math.max(m.n, num(v.n, 0)), wpm: Math.max(m.wpm, num(v.wpm, 0)), u: Date.now() }; }
  for (const [k, v] of Object.entries(o.pos || {})) if (v && Number.isInteger(v.ch) && (!S.pos[k] || S.pos[k].u < num(v.u, 0))) S.pos[k] = { ch: v.ch, s: num(v.s, 0), u: num(v.u, 0) };
  save(); nav(); return n;
}
function pageSettings() {
  const vs = voices();
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { toast(`Birleştirildi. ${mergeData(JSON.parse(await f.text()))} kart güncellendi.`); }
    catch (err) { toast('Bu dosya okunamadı. Uygulamanın verdiği yedek dosyasını seç.'); }
    e.target.value = '';
  } });
  return [h('h1', null, 'Ayarlar'),
    h('div', { class: 'field' }, 'Görünüm', seg([['auto', 'Cihaza uy'], ['light', 'Açık'], ['dark', 'Koyu']], S.set.theme, v => { S.set.theme = v; save(); look(); }, 'Görünüm')),
    h('div', { class: 'field' }, 'Yazı boyutu', seg([[-2, 'Küçük'], [0, 'Normal'], [3, 'Büyük'], [6, 'Çok büyük']], S.set.size, v => { S.set.size = v; save(); look(); }, 'Yazı boyutu'),
      h('p', { class: 'text', lang: 'en' }, 'The sea was quiet and very clear.')),
    h('h2', null, 'Ses'),
    h('p', { class: 'soft' }, vs.length ? 'Dinleme cihazının kendi sesini kullanır. İnternetsiz çalışması için cihaza inmiş bir ses seç.'
      : 'Bu cihazda İngilizce ses bulunamadı. iPhone: Ayarlar > Erişilebilirlik > Seslendirilen İçerik > Sesler. Android: Ayarlar içinde "Metin okuma" araması yap ve İngilizce ses verisini indir.'),
    vs.length ? h('label', { class: 'field' }, 'Okuyan ses', h('select', { onchange: e => { S.set.voice = e.target.value; save(); say(['The sea was quiet and very clear.']); } },
      h('option', { value: '' }, 'Otomatik'), vs.map(v => h('option', { value: v.voiceURI, selected: v.voiceURI === S.set.voice }, `${v.name} (${v.lang})${v.localService ? '' : ', internet ister'}`)))) : '',
    h('div', { class: 'field' }, 'Okuma hızı', seg([[0.7, 'Yavaş'], [0.9, 'Normal'], [1.05, 'Hızlı']], S.set.rate, v => { S.set.rate = v; save(); }, 'Okuma hızı')),
    h('h2', null, 'Telefon ve tablet arasında aktarma'),
    h('p', { class: 'soft' }, 'Kayıtların bu cihazda durur. Bir cihazda yedek al, dosyayı öbürüne gönder ve orada yükle. Yükleme silmez, iki listeyi birleştirir.'),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: exportData }, 'Yedek al'), h('button', { class: 'btn', onclick: () => file.click() }, 'Yedek yükle'), file),
    h('p', { class: 'soft small', id: 'offline', style: 'margin-top:28px' }, navigator.serviceWorker && navigator.serviceWorker.controller ? 'İnternetsiz kullanıma hazır.' : 'İnternetsiz kullanım henüz hazır değil. Uygulamayı kapatıp internet varken bir kez daha aç.')];
}

/* ---------- Gezinme ---------- */
function look() {
  const dark = S.set.theme === 'dark' || (S.set.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const base = innerWidth >= 760 ? 22 : 20;
  document.documentElement.style.setProperty('--size', base + S.set.size + 'px');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', look);
addEventListener('resize', look);
const TABS = [['#/', 'Hikayeler', ['', 'story', 'read']], ['#/drills', 'Akan metin', ['drills', 'drill', 'reverse']], ['#/words', 'Kelimeler', ['words', 'study', 'practice']], ['#/settings', 'Ayarlar', ['settings']]];
const parts = () => location.hash.replace(/^#\/?/, '').split('/');
function nav() {
  const cur = parts()[0], n = due().length;
  $('#nav').replaceChildren(...TABS.map(([href, t, keys]) => h('a', { href, 'aria-current': keys.includes(cur) ? 'page' : null }, h('span', null, t, href === '#/words' && n ? h('b', null, ' ' + n) : ''))));
}
const ROUTES = { '': pageStories, story: pageStory, read: pageRead, drills: pageDrills, drill: pageDrill, reverse: pageReverse, words: pageWords, study: () => pageStudy(false), practice: () => pageStudy(true), settings: pageSettings };
function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  hush(); closeSheet();
  const [p, ...a] = parts();
  scrollTo(0, 0);
  view.replaceChildren(...(ROUTES[p] || pageStories)(...a).filter(Boolean));
  nav();
}
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => { if (!document.hidden) nav(); });

(async () => {
  look();
  if (synth) synth.getVoices();
  try { await loadContent(); }
  catch (e) { view.replaceChildren(h('p', null, 'İçerik yüklenemedi. İnternete bağlanıp uygulamayı yeniden aç.')); return; }
  route();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (had) toast('Yeni içerik geldi.', 'Yenile', () => location.reload());
      else toast('İnternetsiz kullanıma hazır.');
    });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
