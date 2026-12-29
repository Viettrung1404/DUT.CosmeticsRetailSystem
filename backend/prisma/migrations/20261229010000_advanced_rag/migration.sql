-- Requires the same pgvector halfvec support as product_search_profiles.
CREATE TABLE agent_documents (
 source_id text PRIMARY KEY,
 active_version text,
 changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agent_versions (
 version text PRIMARY KEY,
 source_id text NOT NULL REFERENCES agent_documents,
 snapshot jsonb NOT NULL,
 indexed boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (source_id, version)
);
ALTER TABLE agent_documents ADD CONSTRAINT agent_active_source FOREIGN KEY (source_id, active_version)
 REFERENCES agent_versions(source_id,version);
CREATE TABLE agent_chunks (
 version text NOT NULL REFERENCES agent_versions,
 section_id text NOT NULL,
 parent_id text NOT NULL,
 scope text NOT NULL CHECK (scope IN ('blog','policy')),
 heading_path jsonb NOT NULL,
 content text NOT NULL,
 embedding halfvec(1024),
 model text,
 PRIMARY KEY (version,section_id),
 CHECK ((embedding IS NULL) = (model IS NULL))
);
CREATE TABLE agent_review_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor uuid NOT NULL,
 action text NOT NULL CHECK (action IN ('approve','revoke','sync','shipping')),
 source_id text NOT NULL,
 version text NOT NULL,
 snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_review_source ON agent_review_events(source_id,created_at DESC);
