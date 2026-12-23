# SeaduseTõlk — Eesti seadused lihtsas keeles (1991–2026)

Avaldamisvalmis veebirakendus, mis tõlgib Eesti seadused ja Riigikogu eelnõud lihtsas eesti keeles arusaadavaks: miks otsus tehti, mis muutub, kas seadus tuli Eestist või Euroopa Liidu direktiivist ning milliste sissetulekute saajate rahakotti see kõige rohkem mõjutab.

## Peamised võimalused

- **Esileht aastate ja staatuste kaupa (1991–2026):** eraldi käesoleva aasta vastu võetud seadused, menetluses eelnõud ning varasemad aastad.
- **Mõju rahakotile sissetulekugrupi järgi:** madal (kuni 1200 €), keskmine (1200–2500 €), kõrge (üle 2500 €) ja ettevõtlus-/kapitalitulu.
- **Ajalugu & graafikud (1991–2026):** kogu perioodi koondgraafik, aastate ajatelg, Eesti algatus vs EL-i direktiivid ning erakondade/koalitsioonide 2D-võrdlusgraafik.
- **Uute seaduste analüüs:** kleebi tekst, sisesta Riigi Teataja / Riigikogu link või impordi värske eelnõu otse Riigikogu avaandmete API-st.
- **Otselingid ja parandusteated:** igal seadusel on jagatav otselink (`?seadus=...`) ning töötav parandusettepanekute vorm (salvestatakse faili `data/reports.json`).

## Kohapeal käivitamine

Ei vaja ühtegi välist `npm` paketti — piisab Node.js-ist (v20+).

```bash
cd /home/krissom/.gemini/antigravity/scratch/seadusetolk
cp .env.example .env   # (valikuline) lisa .env faili oma GEMINI_API_KEY
npm start
```

Ava brauseris: **http://127.0.0.1:3456**

## Avaldamine serveris (nt 5 €/kuus Hetzner VPS + tasuta HTTPS)

1. Kopeeri projekt serverisse ja loo `.env` fail:
   ```bash
   cp .env.example .env
   # Määra .env failis HOST=0.0.0.0, GEMINI_API_KEY=... ja ADMIN_TOKEN=...
   ```
2. Käivita kas otse Node.js-iga (`npm start` / systemd) või Dockeriga:
   ```bash
   docker build -t seadusetolk .
   docker run -d --restart unless-stopped -p 127.0.0.1:3456:3456 --env-file .env -v $(pwd)/data:/app/data seadusetolk
   ```
3. Suuna oma domeen (nt `seadusetolk.ee`) serveri IP-le ja kasuta tasuta HTTPS-iks näidis-`Caddyfile.example` seadistust.
