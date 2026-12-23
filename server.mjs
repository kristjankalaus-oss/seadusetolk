import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load optional .env file without external dependencies
function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || '127.0.0.1';
const ADMIN_TOKEN = (process.env.ADMIN_TOKEN || '').trim();
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_FILE = path.join(__dirname, 'data', 'laws.json');
const TAXES_FILE = path.join(__dirname, 'data', 'taxes.json');
const REPORTS_FILE = path.join(__dirname, 'data', 'reports.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
};

const INCOME_BRACKETS = [
  'Madal sissetulek (kuni 1200 €)',
  'Keskmine sissetulek (1200–2500 €)',
  'Kõrge sissetulek (üle 2500 €)',
  'Ettevõtlus- ja kapitalitulu',
];

async function readJsonFile(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJsonFile(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 2_000_000) {
      throw new Error('Päring on liiga suur (max 2 MB).');
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf-8');
  return text ? JSON.parse(text) : {};
}

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchUrlText(urlStr) {
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error('Vigane veebiaadress (URL).');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Lubatud on ainult http:// ja https:// lingid.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(parsed.href, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'SeaduseTolk/1.0 (+https://seadusetolk.ee)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
      },
    });
    if (!response.ok) {
      throw new Error(`Lehe laadimine ebaõnnestus (HTTP ${response.status}).`);
    }
    const raw = await response.text();
    const cleaned = stripHtml(raw);
    if (cleaned.length < 80) {
      throw new Error('Lehelt ei leitud piisavalt loetavat teksti. Proovi tekst käsitsi kleepida.');
    }
    return cleaned.slice(0, 28000);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRiigikoguDrafts() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('https://api.riigikogu.ee/api/drafts?page=0&size=10', {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'SeaduseTolk/1.0',
      },
    });
    if (!res.ok) {
      throw new Error(`Riigikogu API vastas veakoodiga ${res.status}`);
    }
    const data = await res.json();
    const items = Array.isArray(data) ? data : data?.content || data?.drafts || [];
    return items.slice(0, 10).map((d) => ({
      uuid: d.uuid || d.id || '',
      number: d.number ? `${d.number} ${d.mark || 'SE'}`.trim() : d.mark || 'Eelnõu',
      title: d.title || d.name || 'Pealkirjata eelnõu',
      status: d.draftStatus?.value || d.status || 'Menetluses',
      submittedAt: (d.submissionDate || d.created || '').slice(0, 10),
      url: d.uuid
        ? `https://www.riigikogu.ee/tegevus/eelnoud/eelnou/${d.uuid}`
        : 'https://www.riigikogu.ee/tegevus/eelnoud/',
    }));
  } finally {
    clearTimeout(timer);
  }
}

async function analyzeWithGemini(text, sourceUrl, apiKey) {
  const prompt = `Sa oled neutraalne, faktipõhine Eesti õigusloome selgitaja. Sinu ülesanne on tõlkida allolev seadus, eelnõu või seletuskiri väga lihtsasse, arusaadavasse eesti keelde, et iga tavakodanik saaks aru, mida see otsus tähendab.

REEGLID:
- Ole täiesti erapooletu ja faktipõhine. Ära kasuta poliitilisi silte ega emotsionaalset keelt.
- Tugine ainult antud tekstile. Kui midagi pole tekstis öeldud, ära mõtle seda välja.
- Hinda MÕJU RAHAKOTILE just sissetulekugruppide kaupa. Kasuta alati täpselt neid 4 sissetulekugruppi: ${INCOME_BRACKETS.join(' | ')}.
- Too iga sissetulekugrupi juures välja, kas nende rahakott võidab ("winner"), kaotab ("loser") või jääb samaks ("neutral"), ja võimalusel hinnanguline rahaline mõju (nt "-20 €/kuus" või "+90 €/kuus" või "Otsene kulu puudub").
- Vasta AINULT kehtiva JSON objektiga (ilma markdowni koodiblokkideta), järgmise struktuuriga:
{
  "title": "Selge, lühike pealkiri lihtsas eesti keeles",
  "code": "Eelnõu number või Riigi Teataja viide (kui tekstis olemas, muidu 'Kasutaja analüüs')",
  "year": 2026,
  "government": "Valitsuse nimi (kui teada, muidu 'Täpsustamisel')",
  "parties": ["Valitsuskoalitsiooni erakondade nimed, kui tekstis/kontekstis teada, muidu []"],
  "origin": "siseriiklik" | "el_direktiiv" | "osaliselt_el",
  "originNote": "Ühe lausega faktiline selgitus, kas tegu on Eesti enda algatuse, EL-i direktiivi ülevõtmise või segapäritoluga",
  "status": "Jõustunud" | "Vastu võetud" | "Menetluses",
  "effectiveDate": "Jõustumise kuupäev või 'Täpsustamisel'",
  "category": "Maksud" | "Pere ja sotsiaal" | "Liiklus" | "Ettevõtlus" | "Eluase" | "Keskkond" | "Haridus" | "Muu",
  "oneLineSummary": "Ühe-kahe lausega kokkuvõte tavainimesele",
  "whyPassed": "Miks see seadus vastu võeti või algatati (2-3 lauset)",
  "keyChanges": [
    { "title": "Muudatuse lühipealkiri", "detail": "Selgitus lihtsate sõnade ja numbritega" }
  ],
  "walletImpacts": [
    { "bracket": "Sissetulekugrupi täpne nimi", "sentiment": "winner" | "loser" | "neutral", "estimatedEffect": "Lühike rahaline mõju, nt -15 €/kuus või 0 €", "explanation": "Kuidas ja miks see selle sissetulekutasemega inimese rahakotti mõjutab" }
  ],
  "everydayExample": "Konkreetne näide tavainimese igapäevaelust (1-2 lauset)",
  "caveat": "Oluline erand, nüanss või tähelepanek"
}

ANALÜÜSITAV TEKST:
${text.slice(0, 24000)}`;

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API viga (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = await res.json();
  const rawContent = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawContent) {
    throw new Error('Gemini API ei tagastanud vastust.');
  }

  const cleanedJson = rawContent.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleanedJson);

  return {
    id: `law-${Date.now()}`,
    year: Number(parsed.year) || new Date().getFullYear(),
    government: parsed.government || 'Täpsustamisel',
    parties: Array.isArray(parsed.parties) ? parsed.parties : [],
    origin: ['siseriiklik', 'el_direktiiv', 'osaliselt_el'].includes(parsed.origin)
      ? parsed.origin
      : 'siseriiklik',
    originNote: parsed.originNote || '',
    title: parsed.title || 'Analüüsitud seadus',
    code: parsed.code || 'Kasutaja analüüs',
    status: parsed.status || 'Menetluses',
    effectiveDate: parsed.effectiveDate || 'Täpsustamisel',
    category: parsed.category || 'Muu',
    sourceUrl: sourceUrl || '',
    sourceLabel: sourceUrl ? new URL(sourceUrl).hostname : 'Sisestatud tekst',
    analyzedAt: new Date().toISOString().slice(0, 10),
    isSample: false,
    analyzedWith: `Gemini AI (${model})`,
    oneLineSummary: parsed.oneLineSummary || '',
    whyPassed: parsed.whyPassed || '',
    keyChanges: Array.isArray(parsed.keyChanges) ? parsed.keyChanges : [],
    walletImpacts: Array.isArray(parsed.walletImpacts) ? parsed.walletImpacts : [],
    everydayExample: parsed.everydayExample || '',
    caveat: parsed.caveat || '',
  };
}

function analyzeDemoMode(text, sourceUrl) {
  const lower = text.toLowerCase();

  let category = 'Muu';
  if (/maks|tulumaks|käibemaks|aktsiis|riigilõiv/.test(lower)) category = 'Maksud';
  else if (/liiklus|auto|sõiduk|kiirus|tõukeratas/.test(lower)) category = 'Liiklus';
  else if (/pere|laps|vanem|toetus|pension|hüvitis/.test(lower)) category = 'Pere ja sotsiaal';
  else if (/ettevõt|äri|käive|tööandja|oü/.test(lower)) category = 'Ettevõtlus';
  else if (/korter|maja|üüri|energia|küte|elamu/.test(lower)) category = 'Eluase';
  else if (/haridus|kool|ülikool|tudeng/.test(lower)) category = 'Haridus';
  else if (/keskkond|plast|pakend|kliima|mets/.test(lower)) category = 'Keskkond';

  const firstSentence =
    text
      .split(/[.!?\n]/)
      .map((s) => s.trim())
      .find((s) => s.length > 20) || 'Sisestatud eelnõu või seaduse tekst';

  const title = firstSentence.length > 78 ? `${firstSentence.slice(0, 75)}…` : firstSentence;

  const isTaxOrFee = /maks|tõus|suureneb|tasu|aktsiis|lõiv|trahv/.test(lower);
  const isBenefit = /toetus|hüvitis|soodustus|vabastus|tõstab.*hüviti|vähendab.*omaosalus/.test(lower);

  const walletImpacts = [
    {
      bracket: 'Madal sissetulek (kuni 1200 €)',
      sentiment: isBenefit ? 'winner' : isTaxOrFee ? 'loser' : 'neutral',
      estimatedEffect: isBenefit ? 'Suurim protsentuaalne võit' : isTaxOrFee ? 'Suurim protsentuaalne koormus' : 'Täpsustamisel',
      explanation: isBenefit
        ? 'Fikseeritud toetus või hüvitis annab madalama sissetulekuga inimese rahakotile suhteliselt kõige suurema leevenduse.'
        : isTaxOrFee
          ? 'Tarbimis- või püsitasud moodustavad väiksemast sissetulekust protsentuaalselt kõige suurema osa.'
          : 'Demorežiimis ei tuvastatud otsest rahalist mõju. Täpse arvutuse jaoks lisa Seadetes Gemini API-võti.',
    },
    {
      bracket: 'Keskmine sissetulek (1200–2500 €)',
      sentiment: isBenefit ? 'winner' : isTaxOrFee ? 'loser' : 'neutral',
      estimatedEffect: isBenefit ? 'Mõõdukas võit' : isTaxOrFee ? 'Mõõdukas lisakulu' : 'Täpsustamisel',
      explanation: isBenefit
        ? 'Vähendab igapäevaseid või iga-aastaseid püsikulusid.'
        : isTaxOrFee
          ? 'Suurendab igakuiseid või iga-aastaseid kulusid sõltuvalt tarbimisest.'
          : 'Mõju keskmise palga saajale selgub täpsemalt AI-süvaanalüüsiga.',
    },
    {
      bracket: 'Kõrge sissetulek (üle 2500 €)',
      sentiment: isBenefit ? 'winner' : isTaxOrFee ? 'loser' : 'neutral',
      estimatedEffect: isTaxOrFee ? 'Väiksem % mõju rahakotile' : isBenefit ? 'Väiksem % võit' : '0 €',
      explanation: 'Suurema sissetuleku puhul on fikseeritud tasude või toetuste suhteline mõju kogu eelarvele väiksem.',
    },
    {
      bracket: 'Ettevõtlus- ja kapitalitulu',
      sentiment: /ettevõt|äri|käive|dividend|kasum|aktsiis/.test(lower) ? (isTaxOrFee ? 'loser' : 'neutral') : 'neutral',
      estimatedEffect: /ettevõt|äri|dividend|kasum/.test(lower) ? 'Mõjutab kulusid/tulusid' : 'Kaudne mõju',
      explanation: 'Ettevõtete ja kapitalitulu saajate täpne rahaline mõju sõltub ärimudelist ja kulude edasikandmisest.',
    },
  ];

  const numbers = [...new Set(text.match(/\d[\d\s,.]*\s*(?:%|eurot?|€|päeva|kuud|aastat)/gi) || [])].slice(0, 4);
  const yearMatch = text.match(/\b(199\d|20[0-2]\d)\b/);
  const detectedYear = yearMatch ? Number(yearMatch[1]) : new Date().getFullYear();

  const isEuOrigin = /euroopa liidu|direktiiv|euroopa komisjon|el-i määrus/.test(lower);
  const origin = isEuOrigin ? 'el_direktiiv' : 'siseriiklik';
  const originNote = isEuOrigin
    ? 'Tekstis viidatakse Euroopa Liidu direktiivile või määrusele.'
    : 'Tuvastatud siseriikliku algatusena (tekstis puudub viide EL-i direktiivile).';

  return {
    id: `law-${Date.now()}`,
    year: detectedYear,
    government: 'Kasutaja lisatud',
    parties: [],
    origin,
    originNote,
    title,
    code: 'Demo-analüüs',
    status: /jõustub|jõustunud/.test(lower) ? 'Vastu võetud' : 'Menetluses',
    effectiveDate: (text.match(/\d{2}\.\d{2}\.\d{4}/) || ['Täpsustamisel'])[0],
    category,
    sourceUrl: sourceUrl || '',
    sourceLabel: sourceUrl ? new URL(sourceUrl).hostname : 'Sisestatud tekst',
    analyzedAt: new Date().toISOString().slice(0, 10),
    isSample: false,
    analyzedWith: 'Demorežiim (ilma API-võtmeta)',
    oneLineSummary: `${firstSentence}. (See on automaatne demokokkuvõte — täpse süvaanalüüsi jaoks lisa Seadetes Gemini API-võti.)`,
    whyPassed: 'Demorežiim tuvastab teksti põhiteema ja võtmenumbrid kohapeal. Ühendades Gemini API-võtme, loeb tehisintellekt kogu seletuskirja läbi ja arvutab täpse mõju igale sissetulekugrupile.',
    keyChanges: [
      { title: 'Peamine muudatus tekstis', detail: firstSentence },
      ...(numbers.length > 0
        ? [{ title: 'Tekstist leitud olulised numbrid ja määrad', detail: `Eelnõus mainitakse järgmisi näitajaid: ${numbers.join(', ')}.` }]
        : []),
    ],
    walletImpacts,
    everydayExample: 'Lisa Seadetes (hammasratta ikoon paremal ülal) tasuta Gemini API-võti, et saada siia päris igapäevaelu arvutusnäide sinu sisestatud teksti põhjal.',
    caveat: 'See kaart loodi lokaalses demorežiimis ilma välise keelemudelita. Kontrolli alati algset seadusteksti.',
  };
}

async function serveStatic(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const fullPath = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end('Keelatud');
    return;
  }

  try {
    const content = await fs.readFile(fullPath);
    const ext = path.extname(fullPath);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    res.end(content);
  } catch {
    res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Lehte ei leitud');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (url.pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY),
        requiresAdminToken: Boolean(ADMIN_TOKEN),
      });
    }

    if (url.pathname === '/api/laws' && req.method === 'GET') {
      const laws = await readJsonFile(DATA_FILE, []);
      return sendJson(res, 200, { laws });
    }

    if (url.pathname === '/api/taxes' && req.method === 'GET') {
      const taxes = await readJsonFile(TAXES_FILE, { ratesHistory: [], taxCalendar: [] });
      return sendJson(res, 200, taxes);
    }

    if (url.pathname === '/api/riigikogu/latest' && req.method === 'GET') {
      try {
        const drafts = await fetchRiigikoguDrafts();
        return sendJson(res, 200, { drafts });
      } catch (err) {
        return sendJson(res, 502, {
          error: `Riigikogu API-ga ühendumine ebaõnnestus (${err.message}). Kontrolli internetiühendust või kleebi eelnõu tekst käsitsi.`,
        });
      }
    }

    if (url.pathname === '/api/reports' && req.method === 'POST') {
      const body = await readBody(req);
      const lawId = String(body.lawId || '').trim();
      const lawTitle = String(body.lawTitle || '').trim();
      const message = String(body.message || '').trim();
      const sourceUrl = String(body.sourceUrl || '').trim();

      if (message.length < 10) {
        return sendJson(res, 400, { error: 'Palun kirjelda viga või parandusettepanekut vähemalt 10 tähemärgiga.' });
      }

      const reports = await readJsonFile(REPORTS_FILE, []);
      const report = {
        id: `rep-${Date.now()}`,
        createdAt: new Date().toISOString(),
        lawId,
        lawTitle,
        message: message.slice(0, 2000),
        sourceUrl: sourceUrl.slice(0, 500),
      };
      reports.unshift(report);
      await writeJsonFile(REPORTS_FILE, reports);
      return sendJson(res, 201, { ok: true, id: report.id });
    }

    if (url.pathname === '/api/analyze' && req.method === 'POST') {
      const body = await readBody(req);
      let sourceText = (body.text || '').trim();
      const sourceUrl = (body.url || '').trim();
      const apiKey = (body.apiKey || process.env.GEMINI_API_KEY || '').trim();

      if (!sourceText && !sourceUrl) {
        return sendJson(res, 400, { error: 'Palun sisesta seaduse tekst või veebiaadress.' });
      }

      if (!sourceText && sourceUrl) {
        sourceText = await fetchUrlText(sourceUrl);
      }

      if (sourceText.length < 40) {
        return sendJson(res, 400, { error: 'Tekst on analüüsimiseks liiga lühike (vähemalt 40 tähemärki).' });
      }

      const analyzed = apiKey
        ? await analyzeWithGemini(sourceText, sourceUrl, apiKey)
        : analyzeDemoMode(sourceText, sourceUrl);

      const laws = await readJsonFile(DATA_FILE, []);
      laws.unshift(analyzed);
      await writeJsonFile(DATA_FILE, laws);

      return sendJson(res, 201, { law: analyzed, mode: apiKey ? 'gemini' : 'demo' });
    }

    if (url.pathname.startsWith('/api/laws/') && req.method === 'DELETE') {
      if (ADMIN_TOKEN) {
        const provided = (req.headers['x-admin-token'] || '').toString().trim();
        if (provided !== ADMIN_TOKEN) {
          return sendJson(res, 403, { error: 'Kustutamiseks on vaja halduri luba (ADMIN_TOKEN).' });
        }
      }
      const id = decodeURIComponent(url.pathname.replace('/api/laws/', ''));
      const laws = await readJsonFile(DATA_FILE, []);
      const target = laws.find((l) => l.id === id);
      if (!target) {
        return sendJson(res, 404, { error: 'Seadust ei leitud.' });
      }
      const next = laws.filter((l) => l.id !== id);
      await writeJsonFile(DATA_FILE, next);
      return sendJson(res, 200, { deleted: id });
    }

    return await serveStatic(url.pathname, res);
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Serveri viga.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`SeaduseTõlk töötab aadressil http://${HOST}:${PORT}`);
});
