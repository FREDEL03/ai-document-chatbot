-- Run once in the Supabase SQL editor. Safe to re-run.

-- Every chat question, doc-search and chunk lookup filters document_chunks by document_id
CREATE INDEX IF NOT EXISTS document_chunks_document_id_idx
  ON document_chunks (document_id, chunk_index);

-- Library list and ownership checks: documents by user, newest first
CREATE INDEX IF NOT EXISTS documents_user_created_idx
  ON documents (user_id, created_at DESC);

-- match_chunks has no user filter: only the server (service role) may call it, never the browser keys.
-- No vector (HNSW) index on purpose: each query is already limited to a few documents' chunks
-- by document_id, and an ANN index would filter after the search and could return too few rows.
REVOKE EXECUTE ON FUNCTION match_chunks(vector, uuid[], int) FROM PUBLIC, anon, authenticated;
