BEGIN;
ALTER TABLE providers ADD COLUMN IF NOT EXISTS email text, ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new'
 CHECK(status IN ('new','contacted','interested','follow-up','converted','lost')),
 ADD COLUMN IF NOT EXISTS updated timestamptz DEFAULT now();
CREATE INDEX IF NOT EXISTS pending_queue ON leads(created,id) WHERE reason IS NOT NULL;
CREATE TABLE IF NOT EXISTS activity(
 id serial PRIMARY KEY, created timestamptz NOT NULL DEFAULT clock_timestamp(),kind text NOT NULL,
 lead int REFERENCES leads, provider int REFERENCES providers, detail jsonb NOT NULL DEFAULT '{}');
CREATE INDEX IF NOT EXISTS lead_activity ON activity(lead,id);
CREATE TABLE IF NOT EXISTS alerts(
 id serial PRIMARY KEY, event int REFERENCES activity NOT NULL, provider int NOT NULL REFERENCES providers,
 read_at timestamptz, UNIQUE(event,provider));
CREATE TABLE IF NOT EXISTS interactions(
 id serial PRIMARY KEY,lead int NOT NULL,provider int NOT NULL,note text NOT NULL,due timestamptz,
 completed timestamptz,created timestamptz DEFAULT now(),FOREIGN KEY(lead,provider) REFERENCES assignments);
CREATE INDEX IF NOT EXISTS scheduled ON interactions(due) WHERE completed IS NULL;
CREATE OR REPLACE FUNCTION record_event(k text,l int,p int,d jsonb,notify boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE e int;
BEGIN
 INSERT INTO activity(kind,lead,provider,detail) VALUES(k,l,p,d) RETURNING id INTO e;
 IF notify THEN INSERT INTO alerts(event,provider) VALUES(e,p); END IF;
END $$;
CREATE OR REPLACE FUNCTION operations_log() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 CASE TG_TABLE_NAME
 WHEN 'leads' THEN
  PERFORM record_event('lead.created',NEW.id,NULL,jsonb_build_object('service',NEW.service));
 WHEN 'assignments' THEN
  IF TG_OP='INSERT' THEN
   PERFORM record_event('lead.assigned',NEW.lead,NEW.provider,jsonb_build_object('status',NEW.status),true);
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
   PERFORM record_event('status.changed',NEW.lead,NEW.provider,jsonb_build_object('from',OLD.status,'to',NEW.status));
  END IF;
 WHEN 'providers' THEN
  IF (OLD.used,OLD.period) IS DISTINCT FROM (NEW.used,NEW.period) THEN
   PERFORM record_event(CASE NEW.used WHEN 8 THEN 'quota.low' WHEN 10 THEN 'quota.exhausted' ELSE 'quota.changed' END,
   NULL,NEW.id,jsonb_build_object('used',NEW.used,'previous',OLD.used,'period',NEW.period),NEW.used IN (8,10));
  END IF;
  IF (OLD.name,OLD.active,OLD.email,OLD.phone) IS DISTINCT FROM (NEW.name,NEW.active,NEW.email,NEW.phone) THEN
   PERFORM record_event('provider.updated',NULL,NEW.id,jsonb_build_object('active',NEW.active,'name',NEW.name));
  END IF;
 WHEN 'payments' THEN
  PERFORM record_event('payment.'||NEW.status,NULL,NEW.provider,jsonb_build_object('payment',NEW.id),NEW.status IN ('failed','success'));
 WHEN 'notifications' THEN
  IF NEW.status IN ('failed','sent','simulated') THEN
   PERFORM record_event('email.'||NEW.status,NEW.lead,NEW.provider,jsonb_build_object('attempt',NEW.attempts,'error',NEW.error),NEW.status='failed');
  END IF;
 WHEN 'interactions' THEN
  PERFORM record_event(CASE WHEN TG_OP='UPDATE' THEN 'followup.completed' WHEN NEW.due IS NULL THEN 'note.created' ELSE 'followup.scheduled' END,
   NEW.lead,NEW.provider,jsonb_build_object('id',NEW.id,'due',NEW.due));
 END CASE;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER log_lead AFTER INSERT ON leads FOR EACH ROW EXECUTE FUNCTION operations_log();
CREATE OR REPLACE TRIGGER log_assignment AFTER INSERT OR UPDATE ON assignments FOR EACH ROW EXECUTE FUNCTION operations_log();
CREATE OR REPLACE TRIGGER log_provider AFTER UPDATE ON providers FOR EACH ROW EXECUTE FUNCTION operations_log();
CREATE OR REPLACE TRIGGER log_payment AFTER INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION operations_log();
CREATE OR REPLACE TRIGGER log_email AFTER UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION operations_log();
CREATE OR REPLACE TRIGGER log_interaction AFTER INSERT OR UPDATE ON interactions FOR EACH ROW EXECUTE FUNCTION operations_log();
CREATE TABLE IF NOT EXISTS management_sessions (
 digest text PRIMARY KEY, expires timestamptz NOT NULL
);
COMMIT;
