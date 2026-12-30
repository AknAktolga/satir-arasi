'use strict';
/* Kelime ve kalıp telaffuzu. Uygulamadaki hazır sesler çalınır (tek ses: Kokoro "Heart");
   sesi olmayan metinde cihazın kendi İngilizce sesi denenir.
   audio/index.json: { packs: [dosya], clips: { metin: [paket, başlangıç, uzunluk] },
                       alt: { kelime: [[okunacak kayıt, [cümle parçası]]] } } */
const Voice = { index: null, packs: [], failed: false };
const synth = window.speechSynthesis;
const player = new Audio();
let sayRun = 0, clipUrl = '';

async function loadVoice() {
  Voice.failed = false;
  try {
    // İlk açılışta sesleri çevrimdışı kopya indirir; ikinci kez indirmemek için o beklenir.
    const sw = navigator.serviceWorker;
    if (sw && !sw.controller) await Promise.race([sw.ready, new Promise(r => setTimeout(r, 45000))]);
    const r = await fetch('audio/index.json'); if (!r.ok) throw new Error('index');
    const index = await r.json();
    const packs = await Promise.all(index.packs.map(async p => { const x = await fetch('audio/' + p); if (!x.ok) throw new Error(p); return x.blob(); }));
    Voice.packs = packs; Voice.index = index;
  } catch (e) { Voice.failed = true; }
}
function hush() {
  sayRun++; clearTimeout(hush.timer); player.onended = player.onerror = null;
  if (!player.paused) player.pause();
  if (synth && (synth.speaking || synth.pending)) synth.cancel();
  const done = hush.done; hush.done = null; if (done) done();
}
/* Aynı yazılıp farklı okunan kelimede doğru kaydı cümleden bulur. */
function clipOf(w, sent) {
  const x = Voice.index; if (!x) return null;
  for (const [as, bits] of (Object.hasOwn(x.alt, w) ? x.alt[w] : [])) if (sent && bits.some(b => sent.includes(b))) return as ? x.clips[as] || null : null;
  return Object.hasOwn(x.clips, w) ? x.clips[w] : null;
}
/* Kalıbın kendi kaydı varsa tek parça çalınır; yoksa kelimeler sırayla. */
function clipsFor(text, sent) {
  const ws = Core.tokens(text).map(t => t.n);
  const whole = ws.length ? clipOf(ws.join(' '), sent) : null;
  if (whole) return [whole];
  const cs = ws.flatMap(w => w.split('-')).map(w => clipOf(w, sent));
  return cs.length && cs.every(Boolean) ? cs : null;
}
function say(text, sent) {
  hush();
  const run = sayRun, cs = clipsFor(text, sent);
  if (!cs) {
    if (!Voice.index) {
      if (Voice.failed) loadVoice(); // ilk yükleme aksadıysa her basışta yeniden denenir
      toast('Sesler hazırlanıyor, birkaç saniye sonra yeniden dene.'); return;
    }
    sayDevice(text, run); return;
  }
  const play = i => {
    if (run !== sayRun || i >= cs.length) return;
    const [p, at, len] = cs[i];
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = URL.createObjectURL(Voice.packs[p].slice(at, at + len, 'audio/mpeg'));
    player.onended = () => play(i + 1);
    player.src = clipUrl;
    // Oynatma dokunuş anında başlar; tarayıcı engellerse nedeni ekranda görünür.
    player.play().catch(e => { if (run === sayRun && e.name !== 'AbortError') toast(`Ses çalınamadı (${e.name}).`); });
  };
  play(0);
}
function sayDevice(text, run) {
  const none = 'Bu kelimenin sesi yok, cihazının sesi de çalışmadı.';
  if (!synth) { toast(none); return; }
  const u = new SpeechSynthesisUtterance(text.replace(/\s*\.\.\.\s*/g, ', '));
  u.lang = 'en-US'; u.rate = 0.85;
  let started = false;
  const fail = () => { if (run === sayRun) { clearTimeout(hush.timer); toast(none); } };
  u.onstart = () => { started = true; clearTimeout(hush.timer); };
  u.onend = () => { if (!started) fail(); }; // hiç başlamadan biten ses, çalmamış demektir
  u.onerror = fail;
  sayDevice.keep = u; // bazı tarayıcılar, tutulmayan sesi yarıda bırakır
  synth.resume(); synth.speak(u); hush.timer = setTimeout(fail, 4000);
}
const sayBtn = (text, sent) => h('button', { class: 'btn', onclick: () => say(text, sent) }, 'Telaffuzu dinle');

/* ---------- Hikaye sesleri (cümle cümle) ----------
   audio/stories.json: { hikaye: { f: dosya, len: [her cümlenin bayt uzunluğu] } }
   Her hikayenin sesi ilk açılışta iner ve ayrı bir depoda kalır; güncellemeler onu silmez. */
const STORE = 'hikaye-sesleri';
const Story = { list: null, id: '', blob: null, at: [], wait: {} };
async function storyList() {
  if (!Story.list) {
    const r = await fetch('audio/stories.json'); if (!r.ok) throw new Error('stories');
    Story.list = await r.json();
    if (window.caches) caches.open(STORE).then(async c => { // eski sürümden kalan dosyalar silinir
      const keep = Object.values(Story.list).map(x => '/' + x.f);
      for (const q of await c.keys()) if (!keep.some(f => q.url.endsWith(f))) await c.delete(q);
    }).catch(() => {});
  }
  return Story.list;
}
const hasStory = async id => { const x = (await storyList())[id]; return !!(x && window.caches && await (await caches.open(STORE)).match('audio/' + x.f)); };
/* İndirir (cihazda yoksa) ve dosyayı döndürür. Aynı anda iki kez indirmez. */
function fetchStory(id) {
  return Story.wait[id] || (Story.wait[id] = (async () => {
    const x = (await storyList())[id]; if (!x) throw new Error(id);
    const url = 'audio/' + x.f, c = window.caches ? await caches.open(STORE) : null;
    let r = c && await c.match(url);
    if (!r) {
      r = await fetch(url); if (!r.ok) throw new Error(url);
      if (c) await c.put(url, r.clone()).catch(() => {});
    }
    return r.blob();
  })().finally(() => { delete Story.wait[id]; }));
}
async function loadStory(id) {
  if (Story.id === id && Story.blob) return true;
  try {
    const blob = await fetchStory(id);
    let at = 0; Story.at = Story.list[id].len.map(n => [at, at += n]);
    Story.blob = blob; Story.id = id; return true;
  } catch (e) { return false; }
}
/* k. cümleden başlar; next(k) sıradaki cümleyi söylerse devam eder. done: ses bitince ya da kesilince. */
function playSentences(id, k, next, done) {
  hush();
  if (Story.id !== id || !Story.blob) {
    loadStory(id).then(ok => toast(ok ? 'Ses hazır, bir daha bas.' : 'Ses indirilemedi. İnternete bağlanıp yeniden dene.'));
    toast('Ses indiriliyor...'); return false;
  }
  const run = sayRun;
  hush.done = done;
  const play = i => {
    if (run !== sayRun) return;
    if (i != null && next) next(i); // next, bölüm bittiyse sesi kendisi keser
    if (run !== sayRun) return;
    if (i == null || !Story.at[i]) { hush(); return; }
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = URL.createObjectURL(Story.blob.slice(...Story.at[i], 'audio/mpeg'));
    player.onended = () => play(next ? i + 1 : null);
    player.src = clipUrl;
    player.play().catch(e => { if (run === sayRun && e.name !== 'AbortError') { toast(`Ses çalınamadı (${e.name}).`); hush(); } });
  };
  play(k);
  return true;
}
