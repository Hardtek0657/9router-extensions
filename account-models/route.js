import { NextResponse } from "next/server";
import { makeKv } from "@/lib/db/helpers/kvStore.js";
import { getProviderConnections } from "@/lib/db/repos/connectionsRepo.js";
import { PROVIDER_ID_TO_ALIAS, getModelsByProviderId } from "open-sse/config/providerModels.js";

const kv = makeKv("account-models");
const MAX_CHANGES = 500;
const MAX_MODELS = 128;
const MAX_MODEL_LENGTH = 200;
const INVALID_MODEL_CHAR = /[\s\p{Cc}\p{Cf}\p{Cs}]/u;

const fail = (error, status) => NextResponse.json({ error }, { status });

// ponytail: registry-only catalog; add live discovery here if the picker needs provider-only IDs.
const CATALOG = Object.fromEntries(
  Object.keys(PROVIDER_ID_TO_ALIAS).map((provider) => [
    provider,
    [...new Set(getModelsByProviderId(provider).map((model) => model?.id).filter((id) => typeof id === "string" && id))],
  ]),
);

function isSameOrigin(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site.trim().toLowerCase() !== "same-origin") return false;

  const origin = request.headers.get("origin");
  if (origin === null) return true;
  const host = request.headers.get("host") || new URL(request.url).host;
  try {
    const source = new URL(origin);
    return source.protocol === new URL(request.url).protocol
      && source.host.toLowerCase() === host.trim().toLowerCase();
  } catch {
    return false;
  }
}

function normalizeModels(value) {
  if (value === null) return { models: null };
  if (!Array.isArray(value)) return { error: "models must be null or an array of strings" };
  if (value.length > MAX_MODELS) return { error: `models cannot contain more than ${MAX_MODELS} entries` };

  const seen = new Set();
  const models = [];
  for (const raw of value) {
    if (typeof raw !== "string") return { error: "Each model rule must be a string" };
    const rule = raw.trim();
    if (!rule) return { error: "Model rules cannot be empty" };
    if (rule.length > MAX_MODEL_LENGTH) {
      return { error: `Model rules cannot exceed ${MAX_MODEL_LENGTH} characters` };
    }
    if (INVALID_MODEL_CHAR.test(rule)) {
      return { error: "Model rules cannot contain whitespace or control characters" };
    }
    const key = rule.toLowerCase();
    if (seen.has(key)) return { error: `Duplicate model rule: ${rule}` };
    seen.add(key);
    models.push(rule);
  }
  return { models };
}

function parseUpdate(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid request body" };
  if (typeof body.provider !== "string" || !body.provider.trim()) return { error: "provider is required" };
  const provider = body.provider.trim();

  const changes = body.changes;
  if (!Array.isArray(changes) || changes.length === 0) return { error: "changes must be a non-empty array" };
  if (changes.length > MAX_CHANGES) return { error: `changes cannot contain more than ${MAX_CHANGES} entries` };

  const seenIds = new Set();
  const normalized = [];
  for (const change of changes) {
    if (!change || typeof change !== "object" || Array.isArray(change)) return { error: "Each change must be an object" };
    if (typeof change.id !== "string" || !change.id.trim()) return { error: "Each change requires an account id" };
    const id = change.id.trim();
    if (seenIds.has(id)) return { error: `Duplicate account id: ${id}` };
    seenIds.add(id);

    const result = normalizeModels(change.models);
    if (result.error) return result;
    normalized.push({ id, models: result.models });
  }
  return { provider, changes: normalized };
}

function accountName(conn) {
  for (const value of [conn.name, conn.displayName, conn.email]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [connections, saved] = await Promise.all([getProviderConnections(), kv.getAll()]);
    const providers = new Set(connections.map((conn) => conn.provider));
    const models = Object.fromEntries(
      [...providers].map((provider) => [provider, Object.hasOwn(CATALOG, provider) ? CATALOG[provider] : []]),
    );
    const accounts = connections.map((conn) => {
      const stored = Object.hasOwn(saved, conn.id) ? saved[conn.id] : null;
      const enabled = conn.providerSpecificData?.enabledModels;
      return {
        id: conn.id,
        provider: conn.provider,
        name: accountName(conn),
        isActive: conn.isActive === true,
        models: stored === null ? null : Array.isArray(stored) ? stored.filter((model) => typeof model === "string") : [],
        ...(Array.isArray(enabled) ? { enabledModels: enabled.filter((model) => typeof model === "string") } : {}),
      };
    });
    return NextResponse.json({ accounts, models });
  } catch {
    return fail("Failed to load account models", 500);
  }
}

export async function PUT(request) {
  if (!isSameOrigin(request)) return fail("Cross-origin request forbidden", 403);

  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid JSON body", 400);
  }

  const update = parseUpdate(body);
  if (update.error) return fail(update.error, 400);

  try {
    const connections = await getProviderConnections();
    const scoped = connections.filter((conn) => conn.provider === update.provider);
    if (scoped.length === 0) return fail(`Unknown provider: ${update.provider}`, 404);

    const ids = new Set(scoped.map((conn) => conn.id));
    for (const change of update.changes) {
      if (!ids.has(change.id)) return fail(`Unknown account for provider ${update.provider}: ${change.id}`, 404);
    }

    await kv.setMany(Object.fromEntries(update.changes.map(({ id, models }) => [id, models])));
    return NextResponse.json({ ok: true });
  } catch {
    return fail("Failed to update account models", 500);
  }
}
