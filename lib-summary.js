// Riassunti più ricchi: legge l'inizio degli articoli italiani di ogni notizia e compone una sintesi
// estrattiva (le frasi più informative e meno ripetute dalle diverse testate).
'use strict';
const fs = require('fs');

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', egrave: 'è', eacute: 'é', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', ndash: '–', mdash: '—', laquo: '«', raquo: '»', euro: '€', Egrave: 'È', ccedil: 'ç', ntilde: 'ñ', oacute: 'ó', aacute: 'á', iacute: 'í', uacute: 'ú' };
const decodeEnt = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isNaN(n) ? m : String.fromCodePoint(n); }
  return ENT[e] ?? m;
});
const clean = s => decodeEnt(s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// frasi di servizio da scartare
const JUNK = /cookie|abbonat|abbonament|iscriviti|newsletter|leggi anche|leggi tutto|continua a leggere|riproduzione riservata|tutti i diritti|©|copyright|clicca|scarica l.app|seguici|whatsapp|telegram|pubblicit|ultimo aggiornamento|ultima modifica|foto:|video:|\bfoto\b.*\bansa\b|accedi|registrati|sei già abbonato|per continuare|questo articolo|guarda il video|^di [A-ZÀ-Ú][a-zà-ù]+ [A-ZÀ-Ú]|redazione|iscrizione|consenso|privacy|partita iva|p\.iva/i;

// testo dell'inizio articolo: primi paragrafi del corpo (la descrizione breve della pagina è spesso troncata)
async function fetchLead(url, ms = 7000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const html = (await r.text()).slice(0, 600000);
  const art = (html.match(/<article\b[\s\S]*?<\/article>/i) || [])[0] || html;
  const paras = [];
  const re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi; let m;
  while ((m = re.exec(art)) && paras.length < 6) {
    const t = clean(m[1]);
    if (t.length >= 70 && t.length <= 1200 && !JUNK.test(t)) paras.push(t);
  }
  return paras.join(' ').slice(0, 3000);
}

const STOP = new Set('il lo la i gli le un uno una di del dello della dei degli delle a al allo alla ai agli alle da dal dalla dai dagli dalle in nel nello nella nei negli nelle con su sul sulla sui sugli sulle per tra fra e ed o ma se che chi cui non più come dove quando anche ancora già dopo prima sono è era sarà stato stata essere ha hanno ho fa fare oggi ieri questo questa questi queste quello quella suo sua suoi sue loro cosa così ora sempre molto'.split(' '));
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ');
function toks(s) { const o = []; for (let w of norm(s).split(/[^a-z0-9]+/)) { if (w.length < 3 || STOP.has(w)) continue; o.push(w.length > 6 ? w.slice(0, 6) : w); } return o; }
// toglie sigle di agenzia e "datelines" all'inizio delle frasi: "(Adnkronos) –", "AGI -", "ROMA, 18 DIC -"
const AGENCY = /^(?:\(?\s*(?:adnkronos|ansa|agi|lapresse|askanews|dire|italpress|reuters|afp|ap)\s*\)?\s*[-–—:]+\s*)+/i;
const DATELINE = /^[A-ZÀ-Ú][A-ZÀ-Ú' .]{2,30},?\s+\d{1,2}\s+[A-Za-z]{3,10}\.?\s*(?:\d{4})?\s*[-–—]\s*/;
const tidy = s => s.replace(/^\d+\s+minut[oi]\s+(?:di|per la)\s+lettura\s*/i, '').replace(AGENCY, '').replace(DATELINE, '').replace(/\(\s*(?:adnkronos|ansa|agi|lapresse|askanews|italpress)\s*\)\s*[-–—]?\s*/gi, '').trim();
function sentences(text) {
  // un "…" o "..." indica testo troncato: si scarta la frase che lo contiene
  return (text.replace(/\s+/g, ' ').match(/[^.!?…]+(?:[.!?…]+["”»’)]*|$)/g) || [])
    .map(s => tidy(s.trim()))
    .filter(s => s.length >= 45 && s.length <= 340
      && /[.!?]["”»’)]*$/.test(s)          // frase completa, chiusa dalla punteggiatura
      && !/…|\.\.\./.test(s)             // niente testo troncato
      && !JUNK.test(s) && /[a-zà-ù]/.test(s) && !/^[a-zà-ù]/.test(s));
}

// sintesi: frasi centrali rispetto all'insieme dei testi, senza ripetizioni, con varietà di fonti
// frase "incollata": due frasi unite senza punto (es. "più soldi Un barcone", "tragedie” Sarà a Lampedusa")
const GLUE = /(?:[a-zà-ù0-9%]|[”"»])\s+(?:Il|Lo|La|Le|Gli|I|Un|Uno|Una|Nel|Nella|Negli|Dopo|Secondo|Sarà|È|Ma|Dal|Dalla|Alle|Al|Ecco|Ieri|Oggi|Questa|Questo|Mentre|Intanto|Anche)\s/;
function synthesize(texts, titles, maxChars = 900, srcNames = []) {
  const names = srcNames.map(n => n.toLowerCase()).filter(n => n.length > 3);
  const cands = [];
  texts.forEach((t, si) => sentences(t.text).forEach((s, pi) => {
    if (GLUE.test(s)) return;
    if (/(?:^|[^a-zà-ù])così(?![a-zà-ù])(?!\s+come)|\bqueste parole\b|\bha dichiarato:?$/i.test(s)) return;   // rimanda a una citazione che non c'è
    const low = s.toLowerCase(); if (names.some(n => low.includes(n))) return;
    cands.push({ s, src: t.src, kind: t.kind || 'desc', si, pi, tk: new Set(toks(s)) });
  }));
  if (!cands.length) return '';
  // pertinenza: la frase deve condividere parole importanti con i titoli della notizia
  const titleTk = new Map();
  for (const t of titles) for (const w of new Set(toks(t))) titleTk.set(w, (titleTk.get(w) || 0) + 1);
  // parole chiave "comuni": presenti in almeno due titoli (se ci sono abbastanza titoli)
  const core = new Set([...titleTk].filter(([, n]) => titles.length < 3 || n >= 2).map(([w]) => w));
  const relevant = c => { let k = 0; for (const w of c.tk) if (core.has(w)) k++; return k >= 2; };
  for (let i = cands.length - 1; i >= 0; i--) if (!relevant(cands[i])) cands.splice(i, 1);
  if (!cands.length) return '';
  const tf = new Map();
  for (const c of cands) for (const w of c.tk) tf.set(w, (tf.get(w) || 0) + 1);
  for (const t of titles) for (const w of new Set(toks(t))) tf.set(w, (tf.get(w) || 0) + 2);
  for (const c of cands) {
    let sc = 0; for (const w of c.tk) sc += Math.log(1 + (tf.get(w) || 0));
    c.score = sc / Math.sqrt(c.tk.size + 3) + (c.pi === 0 ? 1.2 : c.pi === 1 ? 0.5 : 0) + (/\d/.test(c.s) ? 0.3 : 0)
      + (c.kind === 'lead' ? 0.8 : -0.3);   // meglio il testo dell'articolo del sommario RSS
  }
  cands.sort((a, b) => b.score - a.score);
  const picked = [], usedSrc = new Map();
  let len = 0;
  for (const c of cands) {
    if (len + c.s.length > maxChars && picked.length >= 2) continue;
    const dup = picked.some(p => { let k = 0; for (const w of c.tk) if (p.tk.has(w)) k++; return k / Math.min(c.tk.size || 1, p.tk.size || 1) > 0.5; });
    if (dup) continue;
    if ((usedSrc.get(c.src) || 0) >= 3) continue;
    picked.push(c); usedSrc.set(c.src, (usedSrc.get(c.src) || 0) + 1); len += c.s.length + 1;
    if (picked.length >= 6 || len >= maxChars) break;
  }
  // ordine di lettura: prima la frase d'apertura migliore, poi le altre nell'ordine in cui compaiono nei testi
  // apertura: la frase più "fattuale" (riprende i titoli, ha numeri, non inizia con citazioni o rimandi)
  const ANAPHORA = /^["“«‘]|^(?:così|questa|questo|queste|questi|lo |la sua|il suo|anche|inoltre|intanto|ma |e |poi )|(?:^|[^a-zà-ù])così(?![a-zà-ù])/i;
  const leadScore = c => { let k = 0; for (const w of c.tk) if (core.has(w)) k++; return k + (c.kind === 'lead' ? 0.5 : 0) + (/\d/.test(c.s) ? 0.5 : 0) - (ANAPHORA.test(c.s) ? 3 : 0); };
  let li = 0; picked.forEach((c, i) => { if (leadScore(c) > leadScore(picked[li])) li = i; });
  const lead = picked.splice(li, 1)[0];
  picked.sort((a, b) => a.pi - b.pi || a.si - b.si);
  return [lead, ...picked].filter(Boolean).map(c => c.s.replace(/\s+([,.;:!?])/g, '$1')).join(' ');
}

function loadCache(file) { try { return new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))); } catch { return new Map(); } }

// stories: array dalla build. Arricchisce s.summary per le notizie più rilevanti.
async function enrichSummaries(stories, { cacheFile, pool, maxStories = 420, maxNewFetches = 700, log = console.log }) {
  const cache = loadCache(cacheFile);
  const now = Date.now();
  const rank = s => Math.min(s.n, 10) * 2 + (s.cats.includes('locali') ? 3 : 0) - (now - s.time) / 36e5 * 0.4;
  const chosen = stories.filter(s => now - s.time < 48 * 36e5).sort((a, b) => rank(b) - rank(a)).slice(0, maxStories);
  // articoli da leggere: fino a 3 testate italiane per notizia
  const want = [];
  for (const s of chosen) for (const a of s.articles.filter(a => !a.tr).slice(0, 3)) if (!cache.has(a.link)) want.push(a.link);
  const todo = [...new Set(want)].slice(0, maxNewFetches);
  let ok = 0;
  await pool(todo, 16, async link => { try { const t = await fetchLead(link); cache.set(link, t); if (t) ok++; } catch { cache.set(link, ''); } });
  let improved = 0;
  for (const s of stories) {
    const its = s.articles;
    const texts = [];
    for (const a of its.slice(0, 8)) {
      const lead = !a.tr ? cache.get(a.link) : '';
      if (a.desc) texts.push({ src: a.src, text: a.desc, kind: 'desc' });
      if (lead) texts.push({ src: a.src, text: lead, kind: 'lead' });
    }
    const names = [...new Set(s.sources.map(x => x.src))];
    const syn = synthesize(texts, its.slice(0, 6).map(a => a.title), chosen.includes(s) ? 950 : 650, names);
    if (syn && syn.length > (s.summary || '').length + 40) { s.summary = syn; improved++; }
  }
  // cache: tieni solo gli articoli ancora presenti
  const live = new Set(stories.flatMap(s => s.articles.map(a => a.link)));
  for (const k of cache.keys()) if (!live.has(k)) cache.delete(k);
  try { fs.writeFileSync(cacheFile, JSON.stringify(Object.fromEntries(cache))); } catch { }
  log(`  riassunti: ${todo.length} articoli letti (${ok} con testo) · ${improved} riassunti arricchiti`);
}

module.exports = { enrichSummaries, synthesize, fetchLead };
