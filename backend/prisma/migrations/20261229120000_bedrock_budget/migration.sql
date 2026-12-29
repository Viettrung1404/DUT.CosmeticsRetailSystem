-- No default pool, credentials, or permission to invoke Bedrock.
CREATE TABLE bedrock_budget (
  pool text PRIMARY KEY,
  approval jsonb NOT NULL CHECK (jsonb_typeof(approval) = 'object'),
  book jsonb NOT NULL CHECK (jsonb_typeof(book) = 'object')
);
