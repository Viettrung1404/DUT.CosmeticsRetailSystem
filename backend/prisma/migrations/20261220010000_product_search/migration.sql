CREATE TABLE product_search_profiles (
 product_id uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
 attributes jsonb NOT NULL,
 provenance jsonb NOT NULL,
 search_text text NOT NULL,
 source_hash text NOT NULL,
 source_updated_at timestamptz NOT NULL,
 profile_version integer NOT NULL,
 embedding halfvec(1024),
 embedding_model text,
 embedding_updated_at timestamptz
);
CREATE INDEX idx_search_profile_hnsw ON product_search_profiles USING hnsw (embedding halfvec_cosine_ops);
CREATE TABLE product_search_budget (
 day date NOT NULL,
 task text NOT NULL,
 reserved integer NOT NULL CHECK (reserved >= 0),
 PRIMARY KEY(day,task)
);
