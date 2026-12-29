CREATE TABLE agent_wish_scopes (
  scope text PRIMARY KEY,
  user_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  binding text NOT NULL,
  thread text NOT NULL,
  source_version bigint NOT NULL,
  version bigint NOT NULL,
  generation uuid NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX agent_wish_expiry ON agent_wish_scopes(expires_at);
CREATE TABLE agent_wish_turns (
  scope text REFERENCES agent_wish_scopes(scope) ON DELETE CASCADE NOT NULL,
  thread text NOT NULL,
  request_id text NOT NULL,
  input_hash text NOT NULL,
  generation uuid NOT NULL,
  answer jsonb NOT NULL,
  PRIMARY KEY (scope, thread, request_id)
);
CREATE TABLE agent_wish_drafts (
  id uuid PRIMARY KEY,
  scope text REFERENCES agent_wish_scopes(scope) ON DELETE CASCADE NOT NULL,
  thread text NOT NULL,
  generation uuid NOT NULL,
  product_id uuid NOT NULL,
  ref text NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  desired boolean NOT NULL DEFAULT true CHECK (desired),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','SUPERSEDED','CONFIRMED','CANCELLED','EXPIRED')),
  ended_at timestamptz,
  receipt_id uuid UNIQUE,
  CHECK (expires_at = created_at + interval '5 minutes'),
  CHECK ((state = 'CONFIRMED') = (receipt_id IS NOT NULL)),
  CHECK ((state = 'PENDING') = (ended_at IS NULL))
);
CREATE UNIQUE INDEX agent_wish_pending ON agent_wish_drafts(scope) WHERE state='PENDING';
CREATE INDEX agent_wish_history ON agent_wish_drafts(scope, thread);
