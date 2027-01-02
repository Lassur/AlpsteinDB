const express = require("express");
const cors = require("cors");
const { MongoClient } = require("mongodb");
require("dotenv").config();

const admin = require("firebase-admin");
const serviceAccount = require("./firebaseServiceKey.json");

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

async function firebaseAuthMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Kein oder ungültiger Authorization-Header" });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decodedToken = await admin.auth().verifyIdToken(token);
    req.user = decodedToken;
    next();
  } catch (err) {
    console.error("Token ungültig:", err);
    res.status(403).json({ error: "Ungültiges oder abgelaufenes Token" });
  }
}


const app = express();

app.use(cors({
  origin: "https://lassur.github.io",
  methods: ["GET", "POST"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));

const uri = process.env.MONGO_URI;
const client = new MongoClient(uri);
const dbName = "GipfelbuchDatabase";
const collectionName = "GipfelbuchCollection";

// Monatsfilter: Der Client übergibt 1–12. Historische Daten können
// Monatsnummern als Zahl, Text mit/ohne führende Null oder Monatsnamen enthalten.
const monatsnamen = ["Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember"];

function monatFilter(value) {
  if (value === undefined || value === "") return null;
  if (typeof value !== "string") return false;

  const text = value.trim().toLowerCase();
  const nummer = /^(0?[1-9]|1[0-2])$/.test(text)
    ? Number(text)
    : text === "maerz" ? 3 : monatsnamen.findIndex(name => name.toLowerCase() === text) + 1;

  if (nummer < 1 || nummer > 12) return false;
  const werte = [nummer, String(nummer), String(nummer).padStart(2, "0"),
    new RegExp("^" + monatsnamen[nummer - 1] + "$", "i")];
  if (nummer === 3) werte.push(/^Maerz$/i);
  return { $in: werte };
}

// Einträge-Endpunkt
app.get("/api/eintraege", firebaseAuthMiddleware, async (req, res) => {
  try {
    await client.connect();
    const collection = client.db(dbName).collection(collectionName);
    const filter = {};

    const suchbegriff = req.query.suchbegriff;
    if (suchbegriff) {
      filter.$or = [
        { Gipfel: { $regex: suchbegriff, $options: "i" } },
        { Route: { $regex: suchbegriff, $options: "i" } },
        { Buch: { $regex: suchbegriff, $options: "i" } },
        { Jahr: { $regex: suchbegriff, $options: "i" } },
        { Monat: { $regex: suchbegriff, $options: "i" } },
	    { Erstbegehung: { $regex: suchbegriff, $options: "i" } },
      ];
    }

    const monat = monatFilter(req.query.monat);
    if (monat === false) return res.status(400).json({ error: "Ungültiger Monat." });
    if (monat) filter.Monat = monat;

    const felder = ["gipfel", "route", "buch", "buchtyp", "jahr", "erstbegehung"];
    felder.forEach((f) => {
  if (req.query[f]) {
    const key = f.charAt(0).toUpperCase() + f.slice(1);
    if (f !== "jahr" || (!req.query.von && !req.query.bis)) {
      filter[key] = f === "jahr" ? parseInt(req.query[f]) : req.query[f];
    }
  }
});
    // Erweiterung: Jahr von-bis Filter
    if (req.query.von || req.query.bis) {
      const von = parseInt(req.query.von) || 0;
      const bis = parseInt(req.query.bis) || 9999;
      filter.Jahr = { $gte: von, $lte: bis };
    }

    // Erweiterung: Wer-Filter (Textsuche)
    if (req.query.notiz) {
      filter.Notiz = { $regex: req.query.notiz, $options: "i" };
    }
    if (typeof req.query.wer === "string" && req.query.wer.trim()) {
      const suchwoerter = req.query.wer.trim().split(/\s+/);
      filter.$and = suchwoerter.map(wort => ({
        Wer: {
          $regex: wort.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          $options: "i"
        }
      }));
    }


    const limit = Object.keys(req.query).length > 0 ? 1000 : 100;
    const start = Date.now();
    const result = await collection.find(filter).limit(limit).toArray();
    const baseMs = Date.now() - start;
    const partnerStart = Date.now();
    const fields = ["Gipfel", "Datum_JMT", "Route_unmerged", "Notiz"];
    // Missing, null and empty string count as the same empty value.
    const values = row => fields.map(f => row[f] ?? "");
    const key = row => JSON.stringify(values(row));
    const groups = new Map();
    for (const row of result) {
      if (!groups.has(key(row))) groups.set(key(row), new Set());
    }
    const combinations = [...groups.keys()].map(k => JSON.parse(k));
    // Batch the exact combinations, not the active person or route filters.
    for (let i = 0; i < combinations.length; i += 200) {
      const clauses = combinations.slice(i, i + 200).map(v =>
        Object.fromEntries(fields.map((f, j) => [f, v[j] === ""
          ? { $in: ["", null] } : { $eq: v[j] }])));
      const cursor = collection.find({ $or: clauses }, {
        projection: { _id: 0, Gipfel: 1, Datum_JMT: 1, Route_unmerged: 1, Notiz: 1, Wer: 1 }
      });
      for await (const row of cursor) {
        const names = groups.get(key(row));
        if (names && typeof row.Wer === "string" && row.Wer.trim()) names.add(row.Wer);
      }
    }
    for (const row of result) {
      row.Tourenpartner = [...groups.get(key(row))]
        .filter(name => name !== row.Wer).sort((a, b) => a.localeCompare(b, "de"));
    }
    console.log(`[Tourenpartner] Einträge=${result.length}, Gruppen=${groups.size}, Basis=${baseMs}ms, Partner=${Date.now() - partnerStart}ms`);
    res.json(result);
  } catch (err) {
    console.error("Fehler bei /api/eintraege", err);
    res.status(500).json({ error: err.message });
  }
});

// Dropdown-Werte-Endpunkt
app.get("/api/werte", async (req, res) => {
  try {
    await client.connect();
    const collection = client.db(dbName).collection(collectionName);

    const { feld, ...filter } = req.query;
    if (!feld) return res.status(400).json({ error: "Feldparameter fehlt." });

    const mapped = {};
    const monat = monatFilter(filter.monat);
    if (monat === false) return res.status(400).json({ error: "Ungültiger Monat." });
    if (monat) mapped.Monat = monat;
    Object.entries(filter).forEach(([key, val]) => {
      if (key === "monat") return;
      // Für verfügbare Monate gelten dieselben Jahres- und Textfilter
      // wie für die eigentliche Eintragssuche, nicht exakte Feldvergleiche.
      if (feld === "Monat" && ["von", "bis", "jahr", "wer", "notiz"].includes(key)) return;
      const name = key.charAt(0).toUpperCase() + key.slice(1);
      mapped[name] = val;
    });

    if (feld === "Monat") {
      if (filter.von || filter.bis) {
        const von = parseInt(filter.von) || 0;
        const bis = parseInt(filter.bis) || 9999;
        mapped.Jahr = { $gte: von, $lte: bis };
      } else if (filter.jahr) {
        mapped.Jahr = parseInt(filter.jahr);
      }
      if (filter.notiz) {
        mapped.Notiz = { $regex: filter.notiz, $options: "i" };
      }
      if (typeof filter.wer === "string" && filter.wer.trim()) {
        mapped.$and = filter.wer.trim().split(/\s+/).map(wort => ({
          Wer: {
            $regex: wort.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            $options: "i"
          }
        }));
      }
    }

    const werte = await collection.distinct(feld, mapped);
    const bereinigt = werte.filter((v) => v !== null && v !== "").sort();
    res.json(bereinigt);
  } catch (err) {
    console.error("Fehler bei /api/werte", err);
    res.status(500).json({ error: err.message });
  }
});

// Chart: Einträge nach Jahren
app.get("/api/chart/jahr", async (req, res) => {
  try {
    await client.connect();
    const collection = client.db(dbName).collection(collectionName);

    const filter = {};
    if (req.query.gipfel) filter.Gipfel = req.query.gipfel;
    if (req.query.route) filter.Route = req.query.route;
    if (req.query.buch) filter.Buch = req.query.buch;
    if (req.query.buchtyp) filter.Buchtyp = req.query.buchtyp;
	if (req.query.erfasste_jahre) filter.Erfasste_Jahre = req.query.erfasste_jahre;
    if (req.query.von || req.query.bis) {
  const von = parseInt(req.query.von) || 0;
  const bis = parseInt(req.query.bis) || 9999;
  filter.Jahr = { $gte: von, $lte: bis };
} else if (req.query.jahr) {
  filter.Jahr = parseInt(req.query.jahr);
}
    if (!filter.Jahr) filter.Jahr = { $ne: null };

    const pipeline = [
      { $match: filter },
      {
        $group: {
          _id: { jahr: "$Jahr", status: "$Erfasste_Jahre" },
          count: { $sum: 1 },
        },
      },
      {
        $group: {
          _id: "$_id.jahr",
          werte: {
            $push: {
              status: "$_id.status",
              count: "$count",
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ];

    const daten = await collection.aggregate(pipeline).toArray();
    res.json(daten);
  } catch (err) {
    console.error("Fehler bei /api/chart/jahr", err);
    res.status(500).json({ error: err.message });
  }
});

// Chart: Einträge nach Monaten
app.get("/api/chart/monate", async (req, res) => {
  try {
    await client.connect();
    const collection = client.db(dbName).collection(collectionName);

    const filter = {};
    if (req.query.gipfel) filter.Gipfel = req.query.gipfel;
    if (req.query.route) filter.Route = req.query.route;
    if (req.query.buch) filter.Buch = req.query.buch;
    if (req.query.buchtyp) filter.Buchtyp = req.query.buchtyp;
	if (req.query.erfasste_jahre) filter.Erfasste_Jahre = req.query.erfasste_jahre;
    if (req.query.von || req.query.bis) {
  const von = parseInt(req.query.von) || 0;
  const bis = parseInt(req.query.bis) || 9999;
  filter.Jahr = { $gte: von, $lte: bis };
} else if (req.query.jahr) {
  filter.Jahr = parseInt(req.query.jahr);
}

    const pipeline = [
      { $match: filter },
      {
        $group: {
          _id: "$Monat",
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ];

    const result = await collection.aggregate(pipeline).toArray();
    const total = result.reduce((sum, m) => sum + m.count, 0);

    const output = result.map((r) => ({
      monat: r._id,
      count: r.count,
      prozent: ((r.count / total) * 100).toFixed(1),
    }));

    res.json(output);
  } catch (err) {
    console.error("Fehler bei /api/chart/monate", err);
    res.status(500).json({ error: err.message });
  }
});

// Chart: Einträge nach Routen
app.get("/api/chart/route", async (req, res) => {
  try {
    await client.connect();
    const collection = client.db(dbName).collection(collectionName);

    const filter = {};
    if (req.query.gipfel) filter.Gipfel = req.query.gipfel;
    if (req.query.route) filter.Route = req.query.route;
    if (req.query.buch) filter.Buch = req.query.buch;
    if (req.query.buchtyp) filter.Buchtyp = req.query.buchtyp;
	if (req.query.erfasste_jahre) filter.Erfasste_Jahre = req.query.erfasste_jahre;
    if (req.query.von || req.query.bis) {
  const von = parseInt(req.query.von) || 0;
  const bis = parseInt(req.query.bis) || 9999;
  filter.Jahr = { $gte: von, $lte: bis };
} else if (req.query.jahr) {
  filter.Jahr = parseInt(req.query.jahr);
}

    const pipeline = [
      { $match: filter },
      {
        $group: {
          _id: "$Route",
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } }
    ];

    const result = await collection.aggregate(pipeline).toArray();
    const total = result.reduce((sum, r) => sum + r.count, 0);

    const output = result.map(r => ({
      route: r._id || "Unbekannt",
      count: r.count,
      prozent: ((r.count / total) * 100).toFixed(1)
    }));

    res.json(output);
  } catch (err) {
    console.error("Fehler bei /api/chart/route", err);
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 10000;

// API: Einträge pro Gipfel mit optionalem Jahrfilter
app.get("/api/eintraege-pro-gipfel", async (req, res) => {
  try {
    await client.connect();
    const collection = client.db(dbName).collection(collectionName);

    const vonJahr = parseInt(req.query.von) || 1890;
    const bisJahr = parseInt(req.query.bis) || 2100;

    const result = await collection.aggregate([
      {
        $match: {
          Jahr: { $gte: vonJahr, $lte: bisJahr }
        }
      },
      {
        $group: {
          _id: "$Gipfel",
          count: { $sum: 1 }
        }
      }
    ]).toArray();

    const formatted = {};
    result.forEach(entry => {
      formatted[entry._id] = entry.count;
    });

    res.json(formatted);
  } catch (err) {
    console.error("Fehler bei /api/eintraege-pro-gipfel", err);
    res.status(500).json({ error: err.message });
  }
});



// Chart: Top 10 Tage – V2 (Datum_JMT basiert)
app.get("/api/chart/top10tage_v2", async (req, res) => {
  try {
    await client.connect();
    const collection = client.db(dbName).collection(collectionName);

    const filter = {};
    if (req.query.gipfel) filter.Gipfel = req.query.gipfel;
    if (req.query.route) filter.Route = req.query.route;
    if (req.query.buch) filter.Buch = req.query.buch;
    if (req.query.buchtyp) filter.Buchtyp = req.query.buchtyp;
    if (req.query.erfasste_jahre) filter.Erfasste_Jahre = req.query.erfasste_jahre;
    if (req.query.von || req.query.bis) {
  const von = parseInt(req.query.von) || 0;
  const bis = parseInt(req.query.bis) || 9999;
  filter.Jahr = { $gte: von, $lte: bis };
} else if (req.query.jahr) {
  filter.Jahr = parseInt(req.query.jahr);
}

    const pipeline = [
      { $match: filter },
      {
        $group: {
          _id: "$Datum_JMT",
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ];

    const daten = await collection.aggregate(pipeline).toArray();

    const output = daten.map(r => {
      const dateObj = new Date(r._id + "T00:00:00");
      if (isNaN(dateObj)) return null;

      return {
        datum: new Intl.DateTimeFormat("de-DE", {
          weekday: "long",
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).format(dateObj),
        count: r.count
      };
    }).filter(Boolean);

    res.json(output);
  } catch (err) {
    console.error("Fehler bei /api/chart/top10tage_v2", err);
    res.status(500).json({ error: err.message });
  }
});


app.listen(PORT, () => {
  console.log("Server läuft auf Port " + PORT);
});

// Momente: Heute vor X Jahren – robustes Tag/Monat-Matching
app.get("/api/momente/heute", async (req, res) => {
  try {
    await client.connect();
    const collection = client.db(dbName).collection(collectionName);

    const heute = new Date();
    const tag = String(heute.getDate()).padStart(2, '0');
    const monat = String(heute.getMonth() + 1).padStart(2, '0');
    const tagMonat = `-${monat}-${tag}`;

    const result = await collection.find({
      Datum_JMT: { $regex: `${tagMonat}$` },
      Notiz: { $exists: true, $ne: "" }
    }).toArray();

    res.json(result);
  } catch (err) {
    console.error("Fehler bei /api/momente/heute", err);
    res.status(500).json({ error: err.message });
  }
});