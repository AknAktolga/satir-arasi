/* İçerik ayrıştırma ve sözlük araması. Hem uygulama hem denetim sayfası kullanır.
   İçerik biçimi:
     anahtar: değer          (başlık bilgileri)
     ---
     ## Bölüm | Türkçesi
     English sentence. | Türkçesi. | kelime=anlam; give up=vazgeçmek; pick ... up=almak
     (boş satır = yeni paragraf, === = yeni metin)  */
(function (g) {
  'use strict';
  const WORD = /[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’-][A-Za-zÀ-ÖØ-öø-ÿ]+)*/g;
  const norm = w => w.toLowerCase().replace(/’/g, "'");

  function parseOne(text) {
    const doc = { chapters: [] };
    const cut = text.indexOf('\n---');
    text.slice(0, cut).split('\n').forEach(l => {
      const i = l.indexOf(':');
      if (i > 0) doc[l.slice(0, i).trim()] = l.slice(i + 1).trim();
    });
    doc.names = (doc.names || '').split(',').map(s => norm(s.trim())).filter(Boolean);
    let ch = null, para = null;
    const newChapter = (en, tr) => { ch = { en, tr, paras: [] }; doc.chapters.push(ch); para = null; };
    text.slice(cut + 4).split('\n').forEach(raw => {
      const l = raw.trim();
      if (!l) { para = null; return; }
      if (l.startsWith('## ')) {
        const p = l.slice(3).split('|').map(s => s.trim());
        newChapter(p[0], p[1] || '');
        return;
      }
      if (!ch) newChapter('', '');
      if (para && l[0] === '"') para = null; // yeni konuşma yeni paragrafta başlar
      if (!para) { para = []; ch.paras.push(para); }
      const p = l.split('|').map(s => s.trim());
      const gl = (p[2] || '').split(';').map(s => {
        const i = s.indexOf('=');
        return i < 0 ? null : [norm(s.slice(0, i).trim()), s.slice(i + 1).trim()];
      }).filter(Boolean);
      para.push({ en: p[0], tr: p[1] || '', gl });
    });
    return doc;
  }

  const parse = text => text.replace(/^\uFEFF/, '').replace(/\r/g, '')
    .split(/^===\s*$/m).map(s => s.trim()).filter(Boolean).map(parseOne);

  function parseDict(text) {
    const words = new Map(), forms = new Map();
    text.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n').forEach(l => {
      l = l.trim();
      if (!l || l[0] === '#') return;
      let i = l.indexOf('=');
      if (i > 0) { words.set(norm(l.slice(0, i).trim()), l.slice(i + 1).trim()); return; }
      i = l.indexOf('>');
      if (i > 0) l.slice(0, i).split(',').forEach(f => forms.set(norm(f.trim()), norm(l.slice(i + 1).trim())));
    });
    return { words, forms };
  }

  function tokens(en) {
    const out = []; let m; WORD.lastIndex = 0;
    while ((m = WORD.exec(en))) out.push({ t: m[0], n: norm(m[0]), s: m.index, e: m.index + m[0].length });
    return out;
  }

  const undouble = s => /([b-df-hj-np-tv-z])\1$/.test(s) ? s.slice(0, -1) : null;
  const isVerb = m => /m[ea]k\b/.test(m.split(',')[0]);

  function base(w, d) {
    if (d.words.has(w)) return { lemma: w, tr: d.words.get(w) };
    if (d.forms.has(w)) {
      const l = d.forms.get(w);
      if (d.words.has(l)) return { lemma: l, tr: d.words.get(l) };
    }
    const hit = c => c && d.words.has(c) ? { lemma: c, tr: d.words.get(c) } : null;
    const tryAll = l => { for (const c of l) { const h = hit(c); if (h) return h; } return null; };
    let r;
    if (/ies$/.test(w) && (r = tryAll([w.slice(0, -3) + 'y', w.slice(0, -1)]))) return r;
    if (/es$/.test(w) && (r = tryAll([w.slice(0, -1), w.slice(0, -2)]))) return r;
    if (/s$/.test(w) && !/ss$/.test(w) && (r = hit(w.slice(0, -1)))) return r;
    if (/ied$/.test(w) && (r = hit(w.slice(0, -3) + 'y'))) return r;
    if (/ed$/.test(w) && (r = tryAll([w.slice(0, -1), w.slice(0, -2), undouble(w.slice(0, -2))]))) return r;
    if (/ing$/.test(w)) {
      const b = w.slice(0, -3);
      if ((r = tryAll([b, b + 'e', undouble(b), /y$/.test(b) ? b.slice(0, -1) + 'ie' : null]))) return r;
    }
    for (const [suf, pre] of [['est', 'en '], ['er', 'daha ']]) {
      if (!w.endsWith(suf)) continue;
      const b = w.slice(0, -suf.length);
      r = tryAll([b, b + 'e', undouble(b), /i$/.test(b) ? b.slice(0, -1) + 'y' : null]);
      if (r && !isVerb(r.tr)) return { lemma: r.lemma, tr: pre + r.tr.split(',')[0], derived: true };
    }
    return null;
  }

  const CONTR = { "'ll": 'will', "'ve": 'have', "'re": 'are', "'m": 'am', "'d": 'would / had', "'s": "is / has / -nin" };

  function word(w, d, names) {
    const r = base(w, d);
    if (r) return r;
    if (names && names.includes(w)) return { lemma: w, tr: 'özel ad', name: true };
    const m = w.match(/^(.+)('ll|'ve|'re|'m|'d|'s)$/);
    if (m) {
      const b = word(m[1], d, names);
      if (b) return { lemma: b.lemma, tr: b.tr, extra: m[2] + ' = ' + CONTR[m[2]], name: b.name };
    }
    if (w.includes('-')) {
      const ps = w.split('-').map(p => word(p, d, names));
      if (ps.every(Boolean)) return { lemma: w, tr: ps.map(p => p.tr.split(',')[0]).join(' + '), derived: true };
    }
    return null;
  }

  /* Bir sözlük notunun cümledeki yerleri; "pick ... up" aralıklı kalıptır. */
  function place(form, toks) {
    const parts = form.split('...').map(p => p.trim().split(/\s+/));
    const at = (ws, from) => {
      for (let i = from; i + ws.length <= toks.length; i++)
        if (ws.every((x, k) => toks[i + k].n === x)) return i;
      return -1;
    };
    const all = [];
    let from = 0;
    for (;;) {
      const idx = []; let pos = from, first = -1;
      for (const ws of parts) {
        const i = at(ws, pos);
        if (i < 0) return all;
        if (first < 0) first = i;
        ws.forEach((_, k) => idx.push(i + k));
        pos = i + ws.length;
      }
      all.push(idx);
      from = first + 1;
    }
  }

  function look(sent, i, d, names) {
    const toks = tokens(sent.en);
    let best = null;
    for (const [form, tr] of sent.gl)
      for (const idx of place(form, toks))
        if (idx.includes(i) && (!best || idx.length > best.idx.length)) best = { form, tr, idx };
    const single = word(toks[i].n, d, names);
    if (best) {
      const phrase = best.idx.length > 1;
      return {
        key: phrase ? best.form : (single && !single.name ? single.lemma : best.form),
        shown: phrase ? best.form : toks[i].t, tr: best.tr, idx: best.idx, phrase,
        single: phrase ? single : null, general: phrase ? null : single
      };
    }
    if (!single) return { key: toks[i].n, shown: toks[i].t, tr: '', idx: [i], missing: true };
    return { key: single.lemma, shown: toks[i].t, tr: single.tr, idx: [i], extra: single.extra, name: single.name, derived: single.derived };
  }

  g.Core = { parse, parseDict, tokens, look, place, word, norm };
})(typeof self !== 'undefined' ? self : this);
