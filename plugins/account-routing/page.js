"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/shared/components/Button";
import Badge from "@/shared/components/Badge";
const API = "/api/providers/account-models";
const MAX_RULES = 128;
const MAX_RULE_LENGTH = 200;
const UNSAFE_RULE_CHARS = /[\s\p{C}]/u;
const EMPTY = [];
const BLANK = { mode: "allowlist", rules: [] };
const INPUT = "h-11 w-full rounded-brand border border-border bg-surface-2 px-3 text-base text-text-main placeholder:text-text-muted transition-colors focus:border-primary/60 focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:text-[13px]";
const MICRO = "text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted";
const TONES = { success: "border-success/25 bg-success/10", info: "border-primary/25 bg-primary/10", error: "border-danger/25 bg-danger/10" };
const MODES = [["unrestricted", "Unrestricted: every model allowed"], ["allowlist", "Allowlist: listed models only"], ["blocked", "Blocked: no models allowed"]];
const NAMES = { codex: "Codex", openai: "OpenAI", openrouter: "OpenRouter", github: "GitHub Copilot", xai: "xAI", "openai-compatible": "OpenAI Compatible", "anthropic-compatible": "Anthropic Compatible" };
const label = (id) => NAMES[id] || String(id).replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const ruleOf = (value) => Array.isArray(value) ? value.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()) : null;
const keyOf = (value) => {
  const rule = ruleOf(value);
  if (rule === null) return "unrestricted";
  const keys = Array.from(new Set(rule.map((v) => v.toLowerCase()))).sort();
  return keys.length ? `allow:${keys.join("\n")}` : "blocked";
};
const toBuilder = (value) => { const rule = ruleOf(value); return rule === null ? { mode: "unrestricted", rules: [] } : rule.length ? { mode: "allowlist", rules: [...rule] } : { mode: "blocked", rules: [] }; };
const fromBuilder = ({ mode, rules }) => {
  if (mode === "unrestricted") return null;
  if (mode === "blocked") return [];
  return Array.from(new Map(rules.map((raw) => String(raw).trim()).filter(Boolean).map((value) => [value.toLowerCase(), value])).values());
};
function validateRule(raw, rules) {
  const value = String(raw ?? "").trim();
  if (!value) return "Enter a model ID or pattern.";
  if (value.length > MAX_RULE_LENGTH) return `Rules can be at most ${MAX_RULE_LENGTH} characters.`;
  if (UNSAFE_RULE_CHARS.test(value)) return "Rules cannot contain spaces, control characters, or hidden formatting characters.";
  if (rules.some((rule) => rule.toLowerCase() === value.toLowerCase())) return "That rule is already in the allowlist.";
  return rules.length >= MAX_RULES ? `An allowlist can hold at most ${MAX_RULES} rules. Remove one before adding another.` : "";
}
function catalogOf(providerModels, accounts) {
  const seen = new Map();
  const add = (raw) => {
    if (typeof raw !== "string") return;
    const value = raw.trim();
    if (!value || value.length > MAX_RULE_LENGTH || value.includes("*") || UNSAFE_RULE_CHARS.test(value)) return;
    const key = value.toLowerCase();
    if (!seen.has(key)) seen.set(key, value);
  };
  if (Array.isArray(providerModels)) providerModels.forEach(add);
  for (const account of accounts) if (Array.isArray(account.enabledModels)) account.enabledModels.forEach(add);
  return Array.from(seen.values());
}
function RuleSummary({ value, testId }) {
  const rule = ruleOf(value);
  if (rule === null) return <div data-testid={testId} className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted"><Badge icon="lock_open">Unrestricted</Badge>Every model is allowed</div>;
  if (!rule.length) return <div data-testid={testId} className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted"><Badge variant="error" icon="block">Blocked</Badge>No models are allowed</div>;
  return <div data-testid={testId} className="flex min-w-0 flex-wrap gap-1.5">{rule.map((item, index) => <code key={`${item}-${index}`} className={`max-w-full break-all rounded-brand-sm border bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] leading-4 text-text-main ${item.includes("*") ? "border-dashed" : "border-solid"} border-border`}>{item}</code>)}</div>;
}

function RuleEditor({ id, value, onChange, catalog, providerName, onReset, resetLabel, onDone, doneLabel, doneVariant = "outline" }) {
  const [query, setQuery] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const { mode, rules } = value;
  const exactSet = new Set(catalog.map((model) => model.toLowerCase()));
  const visible = catalog.filter((model) => !query.trim() || model.toLowerCase().includes(query.trim().toLowerCase()));
  const custom = rules.filter((rule) => !exactSet.has(rule.toLowerCase()));
  const exactCount = rules.length - custom.length;
  const set = (patch) => { setError(""); onChange({ ...value, ...patch }); };
  const setRules = (next) => set({ rules: next });
  const toggle = (model, checked) => {
    const key = model.toLowerCase();
    if (checked) {
      if (rules.some((rule) => rule.toLowerCase() === key)) return;
      if (rules.length >= MAX_RULES) { setError(`An allowlist can hold at most ${MAX_RULES} rules. Remove one before adding another.`); return; }
      setRules([...rules, model]);
    } else setRules(rules.filter((rule) => rule.toLowerCase() !== key));
  };
  const add = () => {
    const message = validateRule(input, rules);
    if (message) { setError(message); return; }
    setRules([...rules, input.trim()]);
    setInput("");
  };
  const remove = (rule) => setRules(rules.filter((item) => item.toLowerCase() !== rule.toLowerCase()));
  const clearExact = () => setRules(rules.filter((rule) => !exactSet.has(rule.toLowerCase())));
  const isBulk = id === "bulk";
  return (
    <div className="space-y-3">
      <label className="block text-xs font-medium text-text-muted">Rule type
        <select value={mode} onChange={(event) => set({ mode: event.target.value })} className={`${INPUT} mt-1.5 cursor-pointer`} data-testid={`rule-mode-${id}`}>
          {MODES.map(([valueOption, text]) => <option key={valueOption} value={valueOption}>{text}</option>)}
        </select>
      </label>
      {mode === "allowlist" && <>
        <div className="rounded-brand border border-border bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-text-main">Exact models <span className="font-normal text-text-muted">({exactCount} selected)</span></p>
            {exactCount > 0 && <button type="button" onClick={clearExact} className="min-h-8 rounded-brand px-1 text-[11px] font-medium text-primary hover:underline dark:text-brand-300" data-testid={`clear-exact-${id}`}>Clear exact</button>}
          </div>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} disabled={!catalog.length} placeholder={catalog.length ? `Search ${catalog.length} exact models` : "No exact catalog for this provider"} aria-label={`Search exact models for ${providerName}`} className={`${INPUT} mt-2`} data-testid={`model-search-${id}`} />
          {catalog.length > 0 && (visible.length ? <div role="group" aria-label={`Exact models for ${providerName}`} className="custom-scrollbar mt-2 max-h-56 overflow-y-auto rounded-brand border border-border-subtle bg-bg" data-testid={`model-list-${id}`}>{visible.map((model) => <label key={model} className="flex min-h-10 cursor-pointer items-center gap-2.5 border-b border-border-subtle px-2.5 py-1.5 last:border-b-0 hover:bg-surface-2"><input type="checkbox" checked={rules.some((rule) => rule.toLowerCase() === model.toLowerCase())} onChange={(event) => toggle(model, event.target.checked)} className="size-4 shrink-0" data-testid={`model-${id}`} data-model={model} /><span className="min-w-0 break-all font-mono text-xs text-text-main">{model}</span></label>)}</div> : <p className="mt-2 text-[11px] text-text-muted">No models match &ldquo;{query.trim()}&rdquo;. Try another search or add a pattern below.</p>)}
        </div>
        <div className="rounded-brand border border-border bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-medium text-text-main">Patterns and custom IDs</p><span className="text-[11px] tabular-nums text-text-muted">{rules.length} / {MAX_RULES} rules</span></div>
          <p className="mt-1 text-[11px] leading-relaxed text-text-muted">Use <code className="font-mono text-text-main">*</code> anywhere as a wildcard, e.g. <code className="font-mono text-text-main">*astra*</code> or <code className="font-mono text-text-main">*luna*</code>. Matching ignores case; <code className="font-mono text-text-main">*</code> alone allows every model. Custom exact IDs are allowed too.</p>
          {custom.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Custom patterns and model IDs">{custom.map((rule, index) => <li key={rule} className="inline-flex max-w-full items-center gap-0.5 rounded-brand-sm border border-dashed border-border bg-surface-2 pl-2 font-mono text-[11px] text-text-main" data-testid={`rule-chip-${id}-${index}`}><span className="min-w-0 break-all">{rule}</span><button type="button" onClick={() => remove(rule)} aria-label={`Remove ${rule}`} title={`Remove ${rule}`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-brand-sm text-text-muted hover:bg-surface-3 hover:text-text-main" data-testid={`rule-chip-remove-${id}-${index}`}><span aria-hidden="true" className="material-symbols-outlined text-[15px]">close</span></button></li>)}</ul>}
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input type="text" value={input} onChange={(event) => { setInput(event.target.value); if (error) setError(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} placeholder="e.g. *luna* or exact-model-id" aria-label="Add a pattern or custom model ID" autoComplete="off" spellCheck={false} className={`${INPUT} min-w-0 flex-1 font-mono`} data-testid={`rule-input-${id}`} />
            <Button type="button" variant="outline" size="sm" onClick={add} disabled={!input.trim()} className="sm:h-9" data-testid={`rule-add-${id}`}>Add</Button>
          </div>
          {error && <p role="alert" className="mt-2 text-[11px] leading-snug text-danger" data-testid={`rule-error-${id}`}>{error}</p>}
        </div>
        {rules.length === 0 && <p role="status" className="rounded-brand border border-warning/25 bg-warning/10 px-2.5 py-2 text-[11px] leading-snug text-text-main" data-testid={`empty-allowlist-${id}`}>Nothing is listed, so this has the same effect as Blocked: no models are allowed for {isBulk ? "the selected accounts" : "this account"}.</p>}
      </>}
      {(onReset || onDone) && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3">
        {onReset ? <Button type="button" variant="ghost" size="sm" onClick={onReset} data-testid={`rule-reset-${id}`}>{resetLabel || "Reset"}</Button> : <span />}
        {onDone && <Button type="button" variant={doneVariant} size="sm" onClick={onDone} data-testid={`rule-done-${id}`}>{doneLabel || "Done"}</Button>}
      </div>}
    </div>
  );
}

export default function AccountRoutingPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [provider, setProvider] = useState("codex");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [drafts, setDrafts] = useState(() => new Map());
  const [editing, setEditing] = useState(null);
  const [bulk, setBulk] = useState(BLANK);
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const seq = useRef(0);
  const selectAllRef = useRef(null);
  const reviewRef = useRef(null);

  const load = useCallback(async (refresh = false) => {
    const id = ++seq.current;
    if (refresh) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const response = await fetch(API, { cache: "no-store", headers: { Accept: "application/json" } });
      let payload = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (!response.ok) throw new Error(payload?.error || `Request failed with status ${response.status}.`);
      if (!Array.isArray(payload?.accounts)) throw new Error("The router returned an unexpected response.");
      if (id !== seq.current) return;
      setData({
        accounts: payload.accounts.filter((a) => a && typeof a === "object" && typeof a.id === "string" && typeof a.provider === "string"),
        models: payload.models && typeof payload.models === "object" && !Array.isArray(payload.models) ? payload.models : {},
      });
      if (refresh) setNotice({ tone: "success", text: "Account routing refreshed from the router. Pending drafts were kept." });
    } catch (caught) {
      if (id !== seq.current) return;
      setError(caught instanceof Error && caught.message ? caught.message : "Could not load account routing.");
      if (refresh) setNotice(null);
    } finally {
      if (id === seq.current) { setRefreshing(false); setLoading(false); }
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => load(false), 0);
    return () => { clearTimeout(timer); seq.current += 1; };
  }, [load]);

  const accounts = data?.accounts ?? EMPTY;
  const models = data?.models ?? {};
  const currentName = label(provider);
  const providerOptions = Array.from(new Set(["codex", provider, ...accounts.map((a) => a.provider), ...Object.keys(models)])).sort((a, b) => (a === "codex" ? -1 : b === "codex" ? 1 : a.localeCompare(b)));
  const rows = accounts.filter((account) => account.provider === provider);
  const staticModels = Array.isArray(models[provider]) ? models[provider] : EMPTY;
  const savedOf = (account) => ruleOf(account.models);
  const wireOf = (account) => drafts.has(account.id) ? fromBuilder(drafts.get(account.id)) : savedOf(account);
  const dirty = (account) => drafts.has(account.id) && keyOf(fromBuilder(drafts.get(account.id))) !== keyOf(savedOf(account));
  const pending = rows.filter(dirty);
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = rows.filter((account) => {
    if (!terms.length) return true;
    const haystack = [typeof account.name === "string" ? account.name : "", account.id, ...(savedOf(account) ?? []), ...(Array.isArray(wireOf(account)) ? wireOf(account) : [])].join("\n").toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
  const chosen = rows.filter((account) => selected.has(account.id));
  const visibleChosen = filtered.filter((account) => selected.has(account.id)).length;
  const hiddenChosen = chosen.length - visibleChosen;
  const allShown = filtered.length > 0 && visibleChosen === filtered.length;
  const activeCount = rows.filter((account) => account.isActive === true).length;

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = visibleChosen > 0 && !allShown;
  }, [visibleChosen, allShown]);

  useEffect(() => {
    if (!pending.length) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending.length]);

  useEffect(() => {
    if (review) reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [review]);

  const resetTransient = () => { setSelected(new Set()); setDrafts(new Map()); setEditing(null); setBulk(BLANK); setReview(false); setSaveError(""); };
  const setDraft = (id, next) => {
    setDrafts((previous) => { const map = new Map(previous); map.set(id, next); return map; });
    setNotice(null); setReview(false); setSaveError("");
  };
  const resetDraft = (id) => {
    setDrafts((previous) => { const map = new Map(previous); map.delete(id); return map; });
    setReview(false); setSaveError(""); setNotice(null);
  };
  const changeProvider = (event) => {
    const next = event.target.value;
    if (next === provider) return;
    if (pending.length) { setNotice({ tone: "error", text: "Save or discard pending changes before switching providers. No drafts were lost." }); return; }
    setProvider(next); setSearch(""); resetTransient(); setNotice(null);
  };
  const toggleAccount = (id) => {
    setSelected((previous) => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
    setBulk(BLANK); setReview(false);
  };
  const toggleAllShown = () => {
    setSelected((previous) => { const next = new Set(previous); for (const account of filtered) { if (allShown) next.delete(account.id); else next.add(account.id); } return next; });
    setBulk(BLANK); setReview(false);
  };
  const clearSelection = () => { setSelected(new Set()); setBulk(BLANK); };
  const applyBulk = () => {
    const targets = chosen;
    const onlyDirty = targets.filter((account) => keyOf(fromBuilder(bulk)) !== keyOf(savedOf(account)));
    setDrafts((previous) => { const map = new Map(previous); for (const account of targets) map.set(account.id, bulk); return map; });
    setSelected(new Set()); setBulk(BLANK); setReview(false); setSaveError("");
    setNotice(onlyDirty.length ? { tone: "info", text: `Staged new rules for ${onlyDirty.length} account${onlyDirty.length === 1 ? "" : "s"}. Review and save to apply them; nothing has changed on the router yet.` } : { tone: "info", text: "No rule changes to stage. The selected accounts already use that rule." });
  };
  const discardDrafts = () => {
    setDrafts(new Map()); setEditing(null); setSelected(new Set()); setBulk(BLANK); setReview(false); setSaveError("");
    setNotice({ tone: "info", text: "Pending drafts discarded. Nothing was sent to the router." });
  };
  const save = async () => {
    if (saving || !pending.length) return;
    setSaving(true); setSaveError("");
    const providerAtSave = provider;
    const changes = pending.map((account) => ({ id: account.id, models: wireOf(account) }));
    try {
      const response = await fetch(API, { method: "PUT", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ provider: providerAtSave, changes }) });
      let payload = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (!response.ok) throw new Error(payload?.error || `The router rejected the update (status ${response.status}).`);
      if (payload?.ok !== true) throw new Error("The router returned an unexpected response.");
      const saved = new Map(changes.map((change) => [change.id, change.models]));
      setData((previous) => previous ? { ...previous, accounts: previous.accounts.map((account) => saved.has(account.id) ? { ...account, models: saved.get(account.id) } : account) } : previous);
      setDrafts((previous) => { const map = new Map(previous); for (const change of changes) map.delete(change.id); return map; });
      setSelected(new Set()); setEditing(null); setBulk(BLANK); setReview(false);
      setNotice({ tone: "success", text: `Saved rules for ${changes.length} account${changes.length === 1 ? "" : "s"} on ${label(providerAtSave)}. All other accounts and providers were left unchanged.` });
    } catch (caught) {
      setSaveError(caught instanceof TypeError ? "Could not reach the router. Your changes were not saved." : caught instanceof Error && caught.message ? caught.message : "Could not save changes. Check the connection and try again.");
    } finally { setSaving(false); }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-36 sm:pb-28">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3"><span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-brand border border-primary/20 bg-primary/10 text-primary sm:size-10 dark:text-brand-300"><span className="material-symbols-outlined text-[21px]">tune</span></span><div className="min-w-0"><h1 className="text-xl font-semibold tracking-tight text-text-main sm:text-2xl">Account routing</h1><p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-text-muted">Choose which models each account may serve. Rules are stored on this router and only take effect after you review and save.</p></div></div>
        <Button type="button" variant="outline" size="sm" icon="refresh" loading={refreshing} disabled={loading || saving} onClick={() => load(Boolean(data))} title="Reload accounts, catalogs, and saved rules from the router" data-testid="refresh-button">Refresh</Button>
      </header>

      {notice && <div role={notice.tone === "error" ? "alert" : "status"} data-testid="page-notice" className={`flex items-start gap-2 rounded-brand-lg border px-3.5 py-3 text-xs leading-relaxed text-text-main ${TONES[notice.tone]}`}><span aria-hidden="true" className={`material-symbols-outlined mt-px shrink-0 text-[17px] ${notice.tone === "error" ? "text-danger" : notice.tone === "success" ? "text-success" : "text-primary dark:text-brand-300"}`}>{notice.tone === "error" ? "error" : notice.tone === "success" ? "check_circle" : "info"}</span><p className="min-w-0 flex-1 break-words">{notice.text}</p></div>}

      {!data && loading && <div role="status" aria-live="polite" aria-busy="true" data-testid="loading-state" className="rounded-brand-lg border border-border-subtle bg-surface p-5 text-[13px] font-medium text-text-main shadow-[var(--shadow-soft)]"><span className="flex items-center gap-2"><span aria-hidden="true" className="material-symbols-outlined animate-spin text-[20px] text-primary">progress_activity</span>Loading account routing rules...</span></div>}

      {!data && !loading && error && <div role="alert" data-testid="load-error" className="rounded-brand-lg border border-danger/25 bg-danger/10 p-5"><h2 className="text-sm font-semibold text-text-main">Account routing could not be loaded</h2><p className="mt-1 break-words text-xs leading-relaxed text-text-main">{error}</p><p className="mt-1 text-xs text-text-muted">No rules were changed. Check the router connection, then try again.</p><Button type="button" variant="primary" size="sm" icon="refresh" className="mt-4" onClick={() => load(false)} data-testid="retry-load">Try again</Button></div>}

      {data && <>
        {error && <div role="alert" data-testid="refresh-error" className="flex flex-wrap items-center justify-between gap-2 rounded-brand-lg border border-danger/25 bg-danger/10 px-3.5 py-3 text-xs text-text-main"><span><strong className="font-semibold">Refresh failed.</strong> {error} Existing data and pending drafts are still shown.</span><Button type="button" variant="secondary" size="sm" onClick={() => load(true)} data-testid="retry-refresh">Try again</Button></div>}

        <p className="rounded-brand border border-border-subtle bg-surface-2/60 px-3.5 py-2.5 text-xs leading-relaxed text-text-muted">Each account has its own allowlist: <strong className="font-medium text-text-main">Unrestricted</strong> allows everything, <strong className="font-medium text-text-main">Allowlist</strong> allows only listed bare IDs or <code className="font-mono text-text-main">*</code> wildcard patterns (case-insensitive), and <strong className="font-medium text-text-main">Blocked</strong> allows nothing. Saving sends only the changed accounts for this provider; every other account and provider stays unchanged.</p>

        <section aria-label="Provider and account filters" className="rounded-brand-lg border border-border-subtle bg-surface p-4 shadow-[var(--shadow-soft)] sm:p-5">
          <div className="grid gap-3 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
            <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-text-muted">Provider<select value={provider} onChange={changeProvider} disabled={saving} className={`${INPUT} cursor-pointer font-medium`} data-testid="provider-select">{providerOptions.map((option) => <option key={option} value={option}>{label(option)}</option>)}</select></label>
            <div className="flex min-w-0 flex-col gap-1.5"><label htmlFor="account-search" className="text-xs font-medium text-text-muted">Search accounts</label><div className="flex items-center gap-2"><input id="account-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by account name or rule, e.g. astra" autoComplete="off" spellCheck={false} className={INPUT} data-testid="account-search" />{search && <Button type="button" variant="ghost" size="sm" onClick={() => setSearch("")} data-testid="account-search-clear">Clear</Button>}</div></div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted"><span><strong className="font-semibold tabular-nums text-text-main">{rows.length}</strong> account{rows.length === 1 ? "" : "s"}</span><span aria-hidden="true">·</span><span><strong className="font-semibold tabular-nums text-text-main">{activeCount}</strong> active</span><span aria-hidden="true">·</span><span className="tabular-nums">{filtered.length} shown</span><span aria-hidden="true">·</span><span className="tabular-nums">{pending.length} pending</span></div>
        </section>

        {chosen.length > 0 && <section aria-label="Bulk replace rules" data-testid="bulk-panel" className="rounded-brand-lg border border-primary/25 bg-surface p-4 shadow-[var(--shadow-soft)] sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-text-main">Replace rules for {chosen.length} selected account{chosen.length === 1 ? "" : "s"}</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-text-muted">Each selected account gets the same new rule, replacing its current rule and any pending draft. Unselected accounts stay unchanged.</p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={clearSelection} data-testid="clear-selection">Clear selection</Button>
          </div>
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Selected accounts">{chosen.map((account) => <li key={account.id} data-testid={`bulk-target-${account.id}`}><Badge>{account.name || account.id}{account.isActive !== true ? " (inactive)" : ""}</Badge></li>)}</ul>
          <div className="mt-4"><RuleEditor key={`bulk-${chosen.map((account) => account.id).join(",")}`} id="bulk" value={bulk} onChange={setBulk} catalog={catalogOf(staticModels, chosen)} providerName={currentName} onReset={() => setBulk(BLANK)} resetLabel="Reset" onDone={applyBulk} doneLabel={`Apply to ${chosen.length} account${chosen.length === 1 ? "" : "s"}`} doneVariant="primary" /></div>
        </section>}

        {review && pending.length > 0 && <section ref={reviewRef} role="region" aria-label="Review and save changes" data-testid="save-review" className="rounded-brand-lg border border-border-subtle bg-surface p-4 shadow-[var(--shadow-soft)] sm:p-5">
          <div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold text-text-main">Review and save changes</h2><p className="mt-0.5 text-xs leading-relaxed text-text-muted">Only these {pending.length} changed account{pending.length === 1 ? "" : "s"} on {currentName} will be sent. Every other account and provider stays unchanged.</p></div><Button type="button" variant="ghost" size="sm" onClick={() => setReview(false)} disabled={saving} data-testid="review-close">Close</Button></div>
          {saveError && <p role="alert" data-testid="save-error" className="mt-3 rounded-brand border border-danger/25 bg-danger/10 px-3 py-2 text-xs leading-relaxed text-text-main"><strong className="font-semibold">Save failed.</strong> {saveError} Your draft is still here and nothing was applied for the failed request.</p>}
          <ul className="mt-3 space-y-2.5" aria-label="Pending account changes">{pending.map((account) => <li key={account.id} data-testid={`review-change-${account.id}`} className="rounded-brand border border-border-subtle bg-bg p-3"><p className="break-words text-xs font-semibold text-text-main">{account.name || account.id}</p><p className="mt-0.5 break-all font-mono text-[10px] text-text-muted">{account.id}</p><p className={`${MICRO} mt-2.5`}>Current</p><div className="mt-1"><RuleSummary value={savedOf(account)} /></div><p className={`${MICRO} mt-2`}>After save</p><div className="mt-1"><RuleSummary value={wireOf(account)} /></div></li>)}</ul>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="secondary" size="sm" onClick={() => { setReview(false); setSaveError(""); }} disabled={saving} data-testid="cancel-save">Back to editing</Button><Button type="button" variant="primary" size="sm" loading={saving} onClick={save} data-testid="confirm-save">{saving ? "Saving..." : `Save ${pending.length} account${pending.length === 1 ? "" : "s"}`}</Button></div>
        </section>}

        <section aria-labelledby="roster-title" className="rounded-brand-lg border border-border-subtle bg-surface shadow-[var(--shadow-soft)]">
          <div className="flex flex-col gap-1 border-b border-border-subtle px-4 py-4 sm:flex-row sm:items-end sm:justify-between sm:gap-4 sm:px-5"><div className="min-w-0"><h2 id="roster-title" className="text-sm font-semibold text-text-main">{currentName} accounts</h2><p className="mt-0.5 text-xs leading-relaxed text-text-muted">Edit one account in place, or select accounts to replace their rules together.</p></div><p className="whitespace-nowrap text-[11px] tabular-nums text-text-muted" data-testid="shown-count">{filtered.length} of {rows.length} shown</p></div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle bg-bg/60 px-4 py-2.5 sm:px-5">
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-xs font-medium text-text-main"><input ref={selectAllRef} type="checkbox" checked={allShown} onChange={toggleAllShown} disabled={!filtered.length} className="size-4 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50" data-testid="select-all-shown" />Select all shown</label><span role="status" aria-live="polite" className="text-[11px] text-text-muted" data-testid="selected-count">{chosen.length === 0 ? "No accounts selected" : `${chosen.length} selected${hiddenChosen > 0 ? ` (${hiddenChosen} hidden by search)` : ""}`}</span>
          </div>
          <ul id="account-roster" aria-label={`Accounts for ${currentName}`} className="divide-y divide-border-subtle" data-testid="account-roster">
            {rows.length === 0 ? <li className="px-4 py-8 text-center" data-testid="empty-accounts"><p className="text-sm font-medium text-text-main">No accounts for {currentName}</p><p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-text-muted">Add a connection for this provider under Providers, then refresh. Rules can be edited once an account exists.</p></li>
            : filtered.length === 0 ? <li className="px-4 py-8 text-center" data-testid="no-search-matches"><p className="text-sm font-medium text-text-main">No accounts match &ldquo;{search.trim()}&rdquo;</p><p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-text-muted">Search looks at account names and current or pending rules.</p><Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setSearch("")} data-testid="clear-search-empty">Clear search</Button></li>
            : filtered.map((account) => {
              const open = editing === account.id;
              const saved = savedOf(account);
              const isDirty = dirty(account);
              const name = account.name || account.id;
              return <li key={account.id} data-testid={`account-row-${account.id}`} data-account-id={account.id} className={`px-4 py-4 transition-colors sm:px-5 ${selected.has(account.id) ? "bg-primary/5" : ""}`}>
                <div className="flex items-start gap-2 sm:gap-3">
                  <label className="-m-2 flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-brand hover:bg-surface-2"><input type="checkbox" checked={selected.has(account.id)} onChange={() => toggleAccount(account.id)} aria-label={`Select ${name}`} className="size-4 cursor-pointer" data-testid={`account-checkbox-${account.id}`} /></label>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5"><h3 className="min-w-0 break-words text-[13px] font-semibold text-text-main">{name}</h3><Badge variant={account.isActive === true ? "success" : "default"} icon={account.isActive === true ? "check_circle" : "pause_circle"}>{account.isActive === true ? "Active" : "Inactive"}</Badge>{isDirty && <Badge variant="warning" icon="edit_note">Unsaved draft</Badge>}</div>
                    <p className="mt-1 break-all font-mono text-[10px] leading-4 text-text-muted">{account.id}</p>
                    <div className="mt-2.5"><p className={MICRO}>Current rule</p><div className="mt-1"><RuleSummary value={saved} testId={`current-rule-${account.id}`} /></div></div>
                    {isDirty && <div className="mt-2.5 rounded-brand border border-warning/25 bg-warning/10 px-2.5 py-2" data-testid={`pending-draft-${account.id}`}><p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-main">Pending draft <span className="font-normal normal-case tracking-normal text-text-muted">(not saved yet)</span></p><div className="mt-1.5"><RuleSummary value={wireOf(account)} testId={`pending-rule-${account.id}`} /></div></div>}
                  </div>
                  <Button type="button" variant={open ? "secondary" : "outline"} size="sm" icon={open ? "expand_less" : "edit"} onClick={() => { setEditing(open ? null : account.id); setNotice(null); }} aria-expanded={open} aria-controls={open ? `editor-${account.id}` : undefined} className="-mt-1.5 shrink-0 sm:mt-0" data-testid={`edit-account-${account.id}`}>{open ? "Close" : "Edit"}</Button>
                </div>
                {open && <div id={`editor-${account.id}`} data-testid={`inline-editor-${account.id}`} className="mt-3 rounded-brand border border-border bg-bg p-3 sm:ml-12 sm:mt-4 sm:p-4">
                  <p className="text-xs font-semibold text-text-main">Edit rule for <span className="break-words">{name}</span></p>
                  <p className="mb-3 mt-0.5 text-[11px] leading-relaxed text-text-muted">Valid changes stage as a draft right away. Nothing is saved until you review and confirm.</p>
                  <RuleEditor id={account.id} value={drafts.get(account.id) ?? toBuilder(saved)} onChange={(next) => setDraft(account.id, next)} catalog={catalogOf(staticModels, [account])} providerName={currentName} onReset={() => resetDraft(account.id)} resetLabel="Reset to saved" onDone={() => setEditing(null)} doneLabel="Done" />
                </div>}
              </li>;
            })}
          </ul>
        </section>
      </>}

      {data && pending.length > 0 && <div data-testid="pending-bar" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface shadow-[var(--shadow-elev)]">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p role="status" data-testid="pending-count" className="text-xs leading-relaxed text-text-main"><strong className="font-semibold">{pending.length} unsaved account change{pending.length === 1 ? "" : "s"} on {currentName}</strong><span className="mt-0.5 block text-[11px] text-text-muted">Nothing is sent until you review and confirm. Other accounts stay unchanged.</span></p>
          <div className="flex shrink-0 items-center gap-2"><Button type="button" variant="ghost" size="sm" onClick={discardDrafts} disabled={saving} data-testid="discard-drafts">Discard</Button><Button type="button" variant="primary" size="sm" icon="save" onClick={() => { setSaveError(""); setReview(true); }} disabled={saving} data-testid="review-save">Review &amp; save</Button></div>
        </div>
      </div>}
    </div>
  );
}
