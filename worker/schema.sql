CREATE TABLE IF NOT EXISTS auftraege (
  id TEXT PRIMARY KEY,
  erstellt TEXT NOT NULL,
  loeschen_nach TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'wartet',
  betrieb TEXT NOT NULL,
  email TEXT,
  erwartet INTEGER NOT NULL,
  fertig INTEGER NOT NULL DEFAULT 0,
  seitencheck TEXT,
  bericht TEXT,
  fehler TEXT
);
CREATE TABLE IF NOT EXISTS laeufe (
  auftrag_id TEXT NOT NULL,
  nr INTEGER NOT NULL,
  dienst TEXT NOT NULL,
  frage TEXT NOT NULL,
  antwort TEXT,
  ausw TEXT,
  fehler TEXT,
  PRIMARY KEY (auftrag_id, nr)
);
CREATE INDEX IF NOT EXISTS idx_auftraege_loeschen ON auftraege (loeschen_nach);
