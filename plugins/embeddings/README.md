# LLM embeddings

Adds an experimental virtual embedding model, `9router/embedding`, backed by the configured LLM path. The feature is default-off and requires explicit runtime configuration; staging the plugin does not enable it.

**Files:** `embeddings.patch`.
**Depends on:** none.
**Install:** included automatically when staging the complete plugin set; rebuild and restart 9Router. Enable only with the documented model setting.
