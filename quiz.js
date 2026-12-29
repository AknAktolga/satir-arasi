'use strict';
/* Kelime çalışması. Soru türleri:
   mean  kelimeyi cümlede gör, Türkçesini seç
   gap   Türkçe cümleyi gör, boşluğa gelen İngilizceyi seç
   type  Türkçe cümleyi gör, boşluğa geleni yaz
   build Türkçe cümleyi gör, İngilizcesini parçalardan kur (cümle kartları) */
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const plain = s => s.replace(/İ/g, 'i').toLowerCase().replace(/ı/g, 'i').replace(/[’‘`´]/g, "'").replace(/[^a-zà-ÿ' -]/g, ' ').replace(/\s+/g, ' ').trim();

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/* 'ok' doğru, 'near' küçük yazım hatası ya da kök hâli, 'no' yanlış */
function judge(input, want, lemma) {
  const a = plain(input), b = plain(want);
  if (!a) return 'no';
  if (a === b) return 'ok';
  if (lemma && a === plain(lemma)) return 'near';
  return b.length >= 5 && (distance(a, b) === 1 || swapped(a, b)) ? 'near' : 'no';
}

/* Yanlış şıklar aynı türden seçilir ki doğru cevap biçiminden belli olmasın. */
const shape = tr => {
  const s = tr.split(/[;,(]/)[0].trim();
  if (/^-/.test(s)) return 'ek';
  if (/m[ea]k$/.test(s)) return 'mastar';
  if (/[dt][ıiuü](m|n|k|lar|ler)?$/.test(s)) return 'gecmis';
  return 'ad';
};
const ending = (w, lemma) => /\s/.test(w) ? 'kalip' : /ing$/.test(w) && w !== lemma ? 'ing' : /ly$/.test(w) ? 'ly'
  : w === lemma ? 'kok' : /ed$/.test(w) || DICT.forms.has(w) ? 'gecmis' : /s$/.test(w) ? 's' : 'kok';
const swapped = (a, b) => a.length === b.length && [...a].some((_, i) => a.slice(0, i) + (a[i + 1] || '') + a[i] + a.slice(i + 2) === b);
const senses = tr => tr.toLocaleLowerCase('tr').split(/[;,()]/).map(s => s.trim()).filter(Boolean);
const overlap = (a, b) => { const x = senses(a); return senses(b).some(s => x.some(t => t === s || (t.length > 3 && s.includes(t)) || (s.length > 3 && t.includes(s)))); };
let POOL = null;
function pool() {
  if (POOL) return POOL;
  const m = new Map();
  for (const d of DOCS) for (const c of d.chapters) for (const s of allSents(c)) Core.tokens(s.en).forEach((t, i) => {
    const r = Core.look(s, i, DICT, d.names);
    if (!r.tr || r.name || r.extra || r.derived) return;
    const en = r.phrase ? r.shown : Core.norm(r.shown);
    if (!m.has(en)) m.set(en, { en, tr: r.tr, key: r.key, phrase: r.phrase, shape: shape(r.tr), end: ending(en, r.key) });
  });
  return (POOL = [...m.values()]);
}
function wrongs(c, field, want) {
  const sh = shape(c.tr), ph = /\s/.test(c.k), en = ending(plain(want), c.k);
  const score = p => (p.shape === sh ? 4 : 0) + (p.phrase === ph ? 3 : 0) + (field === 'en' && p.end === en ? 6 : 0) + Math.random() * 2;
  const seen = new Set([field === 'en' ? plain(want) : want]), out = [];
  for (const p of pool().filter(p => p.key !== c.k && !overlap(p.tr, c.tr)).map(p => [score(p), p]).sort((a, b) => b[0] - a[0]).map(x => x[1])) {
    const v = field === 'en' ? plain(p.en.replace('...', '')) && p.en : p.tr;
    if (seen.has(v) || out.some(o => overlap(o.tr, p.tr))) continue;
    seen.add(v); out.push(p);
    if (out.length === 3) break;
  }
  return out.map(p => p[field]);
}

const gapIx = c => (Array.isArray(c.ix) ? c.ix : []).filter(i => i < Core.tokens(c.sent).length);
const surface = c => { const t = Core.tokens(c.sent); return gapIx(c).map(i => Core.norm(t[i].t)).join(' '); };
function gapped(c) {
  const p = h('p', { class: 'sent', lang: 'en' }), ix = gapIx(c); let at = 0;
  Core.tokens(c.sent).forEach((t, i) => {
    if (!ix.includes(i)) return;
    p.append(c.sent.slice(at, t.s), h('span', { class: 'gap', role: 'img', 'aria-label': 'boşluk' })); at = t.e;
  });
  p.append(c.sent.slice(at)); return p;
}
/* Cümleyi en çok 8 parçaya böler. */
function pieces(sent) {
  const names = DOCS.flatMap(d => d.names);
  const w = sent.replace(/["“”]/g, '').split(/\s+/).map(x => x.replace(/^[^\wÀ-ÿ]+|[^\wÀ-ÿ]+$/g, '')).filter(Boolean);
  if (w[0] && !/^I($|')/.test(w[0]) && !names.includes(Core.norm(w[0]))) w[0] = w[0][0].toLowerCase() + w[0].slice(1);
  const size = Math.ceil(w.length / 8), out = [];
  for (let i = 0; i < w.length; i += size) out.push(w.slice(i, i + size).join(' '));
  return out;
}

function pageStudy(practice) {
  const box = h('div');
  const pickType = c => {
    if (c.kind === 's') return 'build';
    if (!gapIx(c).length) return 'mean';
    if (S.set.quiz === 'type') return 'type';
    if (S.set.quiz === 'pick') return c.reps % 2 ? 'gap' : 'mean';
    return c.reps === 0 ? 'mean' : c.reps < 3 ? 'gap' : 'type';
  };
  const make = l => l.map(c => ({ c, type: pickType(c), failed: false }));
  const fetchCards = () => practice ? shuffle(cards()).slice(0, 20) : due().slice(0, 20);
  let q, right, wrong, missed;
  const start = () => { q = make(fetchCards()); right = 0; wrong = 0; missed = new Map(); draw(); };

  const answered = (it, verdict, given) => {
    const c = it.c; q.shift();
    let when = '';
    if (verdict === 'no') {
      wrong++; missed.set(c.k, c.tr);
      if (!practice) grade(c, 0);
      q.splice(Math.min(3, q.length), 0, { c, type: it.type, failed: true });
      when = 'Birazdan yeniden soracağım.';
    } else {
      right++;
      if (it.type === 'mean' && gapIx(c).length && c.reps === 0) {
        q.push({ c, type: 'gap', failed: it.failed, second: true });
        when = 'Biraz sonra bu kelimeyi bir de cümlede soracağım.';
      } else if (!practice) {
        const g = it.failed || verdict === 'near' ? 1 : 2;
        grade(c, g); when = `Yeniden: ${days(c.iv)} sonra.`;
      }
    }
    const want = c.kind === 's' ? '' : it.type === 'mean' ? c.tr : surface(c);
    const head = { ok: 'Doğru', near: 'Neredeyse doğru', no: 'Yanlış' }[verdict];
    const why = verdict === 'near' ? `Cümledeki yazılışı: ${want}` : verdict === 'no' && c.kind !== 's' ? `Doğrusu: ${want}` : '';
    const next = h('button', { class: 'btn main', onclick: draw }, 'Devam et');
    const v = h('div', { class: 'verdict ' + verdict, role: 'status' }, h('strong', null, head),
      given && verdict !== 'ok' && it.type === 'type' ? h('div', null, 'Senin yazdığın: ' + given) : '', why ? h('div', null, why) : '');
    if (it.type === 'gap' || it.type === 'type') box.querySelector('.ask > .sent').remove();
    box.querySelector('.ask').append(v,
      c.kind === 's' ? h('p', { class: 'sent', lang: 'en' }, c.sent)
        : h('div', null, h('p', null, h('strong', { lang: 'en' }, c.k), ': ' + c.tr), it.type === 'mean' ? h('p', { class: 'soft' }, c.sentTr) : marked(c)),
      when ? h('p', { class: 'soft small' }, when) : '',
      h('div', { class: 'row' }, next, h('button', { class: 'btn', onclick: () => say([c.sent]) }, 'Cümleyi dinle')));
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const choices = (it, opts, want, lang) => {
    const wrap = h('div', { class: 'opts' });
    const settle = b => {
      wrap.querySelectorAll('button').forEach(x => { x.disabled = true; if (x.dataset.ok) x.classList.add('right'); });
      const ok = b && b.dataset.ok;
      if (b && !ok) b.classList.add('wrong');
      dunno.remove(); answered(it, ok ? 'ok' : 'no');
    };
    shuffle([want, ...opts]).forEach(o => wrap.append(h('button', { class: 'btn', lang, 'data-ok': o === want ? '1' : null, onclick: e => settle(e.currentTarget) }, o)));
    const dunno = h('button', { class: 'btn quiet', onclick: () => settle(null) }, 'Bilmiyorum');
    return [wrap, dunno];
  };
  const typing = it => {
    const want = surface(it.c), inp = h('input', { type: 'text', lang: 'en', 'aria-label': 'Boşluğa gelen İngilizce', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done' });
    const hint = want.split(' ').map(w => w[0] + ' _'.repeat(w.length - 1)).join('   ');
    const send = skip => {
      if (inp.disabled) return;
      if (!skip && !inp.value.trim()) { inp.focus(); return; }
      inp.disabled = true; form.querySelectorAll('button').forEach(b => b.remove());
      const c = it.c; answered(it, skip ? 'no' : judge(inp.value, want, /\s/.test(c.k) ? '' : c.k), skip ? '' : inp.value.trim());
    };
    const form = h('form', { class: 'typing', onsubmit: e => { e.preventDefault(); send(false); } },
      h('p', { class: 'hint', 'aria-label': `İpucu: ${want[0]} ile başlıyor` }, hint), inp,
      h('div', { class: 'row' }, h('button', { class: 'btn main', type: 'submit' }, 'Kontrol et'), h('button', { class: 'btn quiet', type: 'button', onclick: () => send(true) }, 'Bilmiyorum')));
    setTimeout(() => { if (inp.isConnected) inp.focus({ preventScroll: true }); }, 0);
    return [form];
  };
  const building = it => {
    const ps = pieces(it.c.sent), made = [], line = h('div', { class: 'built', 'aria-live': 'polite' }), bank = h('div', { class: 'bank' });
    const all = shuffle(ps.map((t, i) => ({ t, i })));
    const check = h('button', { class: 'btn main', onclick: () => end(made.map(x => x.t).join(' ') === ps.join(' ')) }, 'Kontrol et');
    const acts = h('div', { class: 'row' }, check, h('button', { class: 'btn quiet', onclick: () => end(false) }, 'Bilmiyorum'));
    const end = ok => { acts.remove(); bank.remove(); line.querySelectorAll('button').forEach(b => { b.disabled = true; }); answered(it, ok ? 'ok' : 'no'); };
    const paint = () => {
      const chip = (x, fn) => h('button', { class: 'btn', lang: 'en', onclick: () => { fn(x); paint(); } }, x.t);
      line.replaceChildren(...made.map(x => chip(x, y => made.splice(made.indexOf(y), 1))));
      bank.replaceChildren(...all.filter(x => !made.includes(x)).map(x => chip(x, y => made.push(y))));
      check.disabled = made.length !== ps.length;
    };
    paint();
    return [line, bank, acts];
  };

  const draw = () => {
    hush();
    if (!q.length) { finish(); return; }
    const it = q[0], c = it.c, ask = h('div', { class: 'ask' });
    if (it.type === 'mean') ask.append(h('p', { class: 'soft' }, 'İşaretli kelime burada ne demek?'), h('p', { class: 'big', lang: 'en' }, c.k), marked(c), ...choices(it, wrongs(c, 'tr', c.tr), c.tr));
    else if (it.type === 'gap') { const w = surface(c); ask.append(h('p', { class: 'soft' }, 'Boşluğa hangisi gelir?'), h('p', null, c.sentTr), gapped(c), ...choices(it, wrongs(c, 'en', w), /\.\.\./.test(c.k) ? c.k : w, 'en')); }
    else if (it.type === 'type') ask.append(h('p', { class: 'soft' }, 'Boşluğa gelen İngilizceyi yaz.'), h('p', null, c.sentTr), gapped(c), ...typing(it));
    else ask.append(h('p', { class: 'soft' }, 'Parçalara sırayla dokunup cümleyi kur.'), h('p', { class: 'big' }, c.sentTr), ...building(it));
    box.replaceChildren(h('p', { class: 'score' }, h('span', null, `${q.length} soru kaldı`), h('span', null, `${right} doğru, ${wrong} yanlış`)), ask);
    scrollTo(0, 0);
  };
  const finish = () => {
    const left = practice ? 0 : due().length;
    box.replaceChildren(h('p', { class: 'big' }, right + wrong ? `${right} doğru, ${wrong} yanlış` : 'Şu an sorulacak kelime yok'),
      missed.size ? h('div', null, h('p', null, 'Zorlandıkların:'), h('ul', { class: 'list words' }, [...missed].map(([k, t]) => h('li', null, h('span', { class: 'en', lang: 'en' }, k), h('span', null, t))))) : right ? h('p', null, 'Hiç yanlışın yok.') : '',
      h('div', { class: 'row end' }, left ? h('button', { class: 'btn main', onclick: start }, `Devam et (${left} kart)`) : '', h('a', { class: 'btn', href: '#/words' }, 'Kelimelerime dön')));
  };
  start();
  return [back('#/words', 'Kelimelerim'),
    seg([['mix', 'Karışık'], ['pick', 'Seçmeli'], ['type', 'Yazmalı']], S.set.quiz, v => {
      S.set.quiz = v; save();
      // Verilmiş cevaplar durur; kalan sorular yeni türe geçer.
      q = q.map(it => ({ ...it, type: it.second && v !== 'type' ? 'gap' : pickType(it.c) }));
      draw();
    }, 'Soru türü'), box];
}
