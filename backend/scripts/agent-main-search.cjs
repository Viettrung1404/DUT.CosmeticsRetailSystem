"use strict";
// A human verifies Free and the current account allowance before each UTC day.
module.exports = function searchOverrides(args, env, now = new Date()) {
  if (!args.includes("--rag-free")) return {};
  const day = now.toISOString().slice(0, 10);
  if (env.SEARCH_FREE_VERIFIED_UTC !== day) throw Error("FREE_VERIFICATION");
  return {
    OPENSEARCH_NODE: "http://127.0.0.1:19267",
    CATALOG_INDEX_WORKER_ENABLED: "false",
    SEARCH_AI_FREE_ONLY: "true",
    SEARCH_FREE_VERIFIED_UTC: day,
    SEARCH_AI_DAILY_NEURON_LIMIT: "2000",
    SEARCH_DENSE_ENABLED: "true",
    SEARCH_RERANK_ENABLED: "true",
    SEARCH_EMBEDDING_TIMEOUT_MS: "1200",
    SEARCH_RERANK_TIMEOUT_MS: "1200",
  };
};
