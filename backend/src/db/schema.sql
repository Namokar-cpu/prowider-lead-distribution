BEGIN;
CREATE TABLE IF NOT EXISTS providers (
 id int PRIMARY KEY, name text NOT NULL, active boolean NOT NULL DEFAULT true,
 used int NOT NULL DEFAULT 0 CHECK (used BETWEEN 0 AND 10),
 period date NOT NULL DEFAULT date_trunc('month',current_date)::date,
 subscribed boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS services (
 id int PRIMARY KEY, name text NOT NULL, cursor_id int NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS eligibility (
 service int REFERENCES services, provider int REFERENCES providers, mandatory boolean NOT NULL,
 PRIMARY KEY(service,provider)
);
INSERT INTO providers(id,name) SELECT i,'Provider '||i FROM generate_series(1,8) i ON CONFLICT DO NOTHING;
INSERT INTO services(id,name) SELECT i,'Service '||i FROM generate_series(1,3) i ON CONFLICT DO NOTHING;
INSERT INTO eligibility
 SELECT s.id,p.id,CASE s.id WHEN 1 THEN p.id=1 WHEN 2 THEN p.id=5 ELSE p.id IN (1,4) END
 FROM services s CROSS JOIN providers p WHERE s.id=3 OR (s.id=1 AND p.id<=4) OR (s.id=2 AND p.id>=5)
 ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS leads (
 id serial PRIMARY KEY, name text NOT NULL, mobile text NOT NULL, city text NOT NULL,
 service int NOT NULL REFERENCES services, description text NOT NULL, created timestamptz DEFAULT now(),
 reason text, UNIQUE(mobile,service)
);
CREATE TABLE IF NOT EXISTS assignments (
 lead int REFERENCES leads, provider int REFERENCES providers, received timestamptz DEFAULT now(),
 PRIMARY KEY(lead,provider)
);
CREATE INDEX IF NOT EXISTS provider_history ON assignments(provider,received DESC);
CREATE TABLE IF NOT EXISTS notifications (
 id serial PRIMARY KEY, lead int NOT NULL, provider int NOT NULL,
 status text DEFAULT 'queued', attempts int DEFAULT 0, error text, updated timestamptz DEFAULT now(),
 UNIQUE(lead,provider), FOREIGN KEY(lead,provider) REFERENCES assignments
);
CREATE TABLE IF NOT EXISTS payments (
 id uuid PRIMARY KEY, provider int NOT NULL REFERENCES providers, status text DEFAULT 'pending', created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payment_events (
 id uuid PRIMARY KEY, payment uuid REFERENCES payments, outcome text NOT NULL, created timestamptz DEFAULT now()
);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS synthetic boolean NOT NULL DEFAULT false;
COMMIT;

