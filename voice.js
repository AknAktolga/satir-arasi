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
