"use strict";

const preview = !window.__TAURI__;
const previewTime = Math.floor(Date.now() / 1000);
const previewStatus = {
  initialized: true, unlocked: true, approvers_enrolled: 1, tier: "Pro", expired: false,
  license_expires_at: null, org_id: "example-org", policy_seq: 4,
  policy_expires_at: null, siem_enabled: true, siem_drop_count: 0,
  siem_config_error: null, siem_last_error: null,
  bwrap_version: "0.12.0", bwrap_supported: true
};
const previewProfiles = {
  profiles: [
    { name: "github", methods: ["GET", "POST"], org_blocked_methods: ["DELETE"], restricted_paths: ["/user/keys"], hosts: [{ host: "api.github.com", inject: true, org_blocked: false }] },
    { name: "llm", methods: ["GET", "POST"], org_blocked_methods: [], restricted_paths: [], hosts: [{ host: "api.openai.com", inject: true, org_blocked: false }] },
    { name: "pkg", methods: ["GET", "POST"], org_blocked_methods: [], restricted_paths: [], hosts: [{ host: "registry.npmjs.org", inject: false, org_blocked: false }] },
    { name: "ssh", methods: [], org_blocked_methods: [], restricted_paths: [], hosts: [] }
  ],
  org_constraints: { allowed_hosts: ["api.github.com"], denied_hosts: [], denied_path_prefixes: ["/user/keys"], allowed_ssh_hosts: ["git.example.org"], denied_ssh_hosts: [] }
};
const previewRows = [
  { seq: 128, ts: previewTime - 5400, kind: "tripwire", profile: "github", host: "[redacted]", method: "POST", path: "[redacted]", reason: "Request blocked" },
  { seq: 129, ts: previewTime - 2200, kind: "deny", profile: "llm", host: "[redacted]", method: "GET", path: "[redacted]", reason: "Policy restriction" },
  { seq: 130, ts: previewTime - 720, kind: "inject", profile: "github", host: "[redacted]", method: "GET", path: "[redacted]", reason: "Request allowed" },
  { seq: 131, ts: previewTime - 120, kind: "scrub", profile: "github", host: "[redacted]", method: "POST", path: "[redacted]", reason: "Blocked reflection" }
];
const previewMetadata = [
  { name: "github-work", name_redacted: false, kind: "github", scopes: ["api.github.com"], fingerprint: null },
  { name: "openai-project", name_redacted: false, kind: "openai", scopes: ["api.openai.com"], fingerprint: null },
  { name: "package-registry", name_redacted: false, kind: "generic", scopes: ["registry.npmjs.org"], fingerprint: null },
  { name: "example-ssh-key", name_redacted: false, kind: "ssh", scopes: ["git.example.org"], fingerprint: "SHA256:abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG" }
];

async function previewInvoke(command) {
  switch (command) {
    case "status": return previewStatus;
    case "profiles": return previewProfiles;
    case "ledger": return previewRows;
    case "list_metadata": return previewMetadata;
    case "approvals": return [{
      id: "example",
      challenge_id: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
      challenge_nonce: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
      vault_id: "0123456789abcdef0123456789abcdef",
      action: "run_session",
      profile: "github",
      argv0: "gh",
      github_app: "allowed-repo-app",
      secret: null,
      ssh_key: null,
      host: "api.github.com",
      repo: "my-org/allowed-repo",
      branch: "",
      method: "",
      path_or_ref: "profile=github cmd=gh github_app=allowed-repo-app",
      payload_sha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      requester_uid: 1000,
      requester_pid: 1234,
      issued_at: previewTime,
      expires_at: previewTime + 45,
      remaining_ms: 45000
    }];
    default: throw new Error("This action is unavailable in Preview Mode.");
  }
}

const invoke = preview ? previewInvoke : (...args) => window.__TAURI__.core.invoke(...args);
const element = (id) => document.getElementById(id);
const error = element("error");
const viewInfo = {
  vault: "Vault",
  profiles: "Profiles",
  ledger: "Live ledger",
  alerts: "Tripwire & approvals"
};
let latestRows = [];
let currentState = null;
let connected = false;
let refreshing = false;
let lastSequence = null;
let alertUntil = 0;
let trayState = null;
let refreshFailed = false;
let secretSignature = null;
let profileSignature = null;
let rowSignature = null;
let drillRunning = false;
let latestMetadata = [];
let selectedSecret = null;
let secretFilter = "all";
let pendingBackupChallengeText = "";
let pendingDeleteChallengeText = "";
let lastDrawerTrigger = null;
const approvalElements = new Map();

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text != null) result.textContent = text;
  if (className) result.className = className;
  return result;
}

function plural(count, singular, pluralWord) {
  return `${count} ${count === 1 ? singular : (pluralWord || `${singular}s`)}`;
}

function date(value) {
  if (value == null) return "Not set";
  const timestamp = new Date(value * 1000);
  return Number.isNaN(timestamp.getTime()) ? "Invalid timestamp" : timestamp.toLocaleString();
}

function formatDestination(row) {
  const host = row.host || "";
  const path = row.path || "";
  const target = host === "[redacted]" && path === "[redacted]"
    ? "[redacted]"
    : [host, path].filter(Boolean).join(" ");
  return [row.method, target].filter(Boolean).join(" · ") || "—";
}

function setError(failure) {
  error.textContent = String(failure);
  error.hidden = false;
}

function clearError() {
  error.textContent = "";
  error.hidden = true;
}

function setTone(target, text, tone) {
  target.textContent = text;
  target.className = `tone-${tone}`;
}

function setStatePill(text, tone) {
  const pill = element("state-pill");
  pill.className = `state-pill ${tone}`;
  pill.replaceChildren(node("span", null, `status-dot ${tone}`), document.createTextNode(` ${text}`));
}

function showView(view) {
  if (!Object.hasOwn(viewInfo, view)) return;
  closeDrawer(false);
  clearBackupForm();
  document.querySelectorAll(".view").forEach((section) => { section.hidden = section.id !== view; });
  document.querySelectorAll(".nav-item").forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  element("view-title").textContent = viewInfo[view];
}

function setAvailability() {
  const unavailable = preview || !connected;
  document.querySelectorAll("#quick-lock, #verify, #export-audit, #show-backup, #export-backup input, #export-backup button").forEach((control) => {
    if (control.id === "cancel-backup") return;
    control.disabled = unavailable;
  });
  element("drill").disabled = unavailable || drillRunning;
  document.querySelectorAll("#quick-unlock, #unlock input, #unlock button").forEach((control) => {
    control.disabled = unavailable || !currentState?.initialized;
  });
  element("open-import").disabled = unavailable || !currentState?.unlocked;
  document.querySelectorAll("#import input, #import select, #import button").forEach((control) => {
    control.disabled = unavailable || !currentState?.unlocked;
  });
  element("delete-secret").disabled = unavailable || !selectedSecret || selectedSecret.name_redacted;
  document.querySelectorAll("#delete-secret-form input, #delete-secret-form button").forEach((control) => {
    if (control.id === "cancel-delete") return;
    control.disabled = unavailable || !selectedSecret || selectedSecret.name_redacted;
  });
  element("copy-command").disabled = !selectedSecret || selectedSecret.name_redacted;
  document.querySelectorAll("[data-daemon-action]").forEach((control) => {
    control.disabled = unavailable || control.dataset.blocked === "true" || control.dataset.busy === "true";
  });
  document.querySelectorAll("[data-approval-input]").forEach((input) => {
    input.disabled = unavailable;
  });
}

function setUnavailable() {
  connected = false;
  setStatePill("Unavailable", "critical");
  element("connection-dot").className = "status-dot critical";
  element("connection-label").textContent = "Daemon not connected";
  setAvailability();
}

async function run(action) {
  clearError();
  try {
    await action();
    await refresh();
    return true;
  } catch (failure) {
    setError(failure);
    return false;
  }
}

function renderStatus(state, metadata) {
  connected = true;
  currentState = state;
  if (preview) {
    setStatePill("Preview", "warning");
  } else {
    const stateText = !state.initialized ? "Not initialized" : state.unlocked ? "Unlocked" : "Locked";
    const tone = state.unlocked ? "success" : "warning";
    setStatePill(stateText, tone);
  }
  element("connection-dot").className = `status-dot ${preview ? "warning" : "success"}`;
  element("connection-label").textContent = preview ? "Preview mode · no daemon" : "Connected to local daemon";
  const sshCount = metadata.filter((item) => item.kind === "ssh").length;
  const apiCount = metadata.length - sshCount;
  element("secret-count").textContent = !state.initialized
    ? "Vault not initialized"
    : state.unlocked
      ? `${plural(metadata.length, "secret")} (${apiCount} API, ${sshCount} SSH)`
      : "Vault locked";
  element("quick-lock").hidden = !state.unlocked;
  element("quick-unlock").hidden = state.unlocked || (!element("drawer").hidden && !element("unlock-panel").hidden);
  if (!state.unlocked && !element("inspector-panel").hidden) closeDrawer(false);
  setTone(element("license-tier"), `${state.tier}${state.expired ? " · expired" : ""}`, state.expired ? "warning" : "neutral");
  element("license-detail").textContent = state.expired
    ? `Expired ${date(state.license_expires_at)} · backup still free`
    : state.license_expires_at == null ? "No expiry" : `Expires ${date(state.license_expires_at)}`;
  element("org-status").textContent = state.org_id
    ? `${state.org_id}${state.policy_seq == null ? "" : ` · seq ${state.policy_seq}`}` : "None";
  element("org-status").title = element("org-status").textContent;
  element("org-detail").hidden = !state.org_id;
  element("org-detail").textContent = state.policy_expires_at == null ? "No expiry" : `Expires ${date(state.policy_expires_at)}`;
  const bwrapText = state.bwrap_version ? `v${state.bwrap_version}` : "Unavailable";
  setTone(element("bwrap-status"), bwrapText, state.bwrap_supported ? "success" : "critical");
  element("bwrap-status").title = state.bwrap_supported ? "Meets required 0.12.0 floor" : "Bubblewrap 0.12.0 or newer required";
  const siemDetail = element("siem-detail");
  if (state.siem_config_error) {
    element("siem-status").textContent = "Config error";
    element("siem-dot").className = "status-dot critical";
    siemDetail.textContent = state.siem_config_error;
    siemDetail.className = "health-detail is-error";
    siemDetail.hidden = false;
  } else if (state.siem_drop_count > 0 || state.siem_last_error) {
    element("siem-status").textContent = `Degraded · ${plural(state.siem_drop_count, "drop")}`;
    element("siem-dot").className = "status-dot warning";
    siemDetail.textContent = state.siem_last_error || `${plural(state.siem_drop_count, "event")} dropped`;
    siemDetail.className = "health-detail is-warning";
    siemDetail.hidden = false;
  } else {
    element("siem-status").textContent = `${state.siem_enabled ? "Enabled" : "Disabled"} · 0 drops`;
    element("siem-dot").className = `status-dot ${state.siem_enabled ? "success" : "neutral"}`;
    siemDetail.textContent = "";
    siemDetail.className = "health-detail";
    siemDetail.hidden = true;
  }
  element("backup-approval-block").hidden = !(state.approvers_enrolled > 0);
  element("delete-approval-block").hidden = !(state.approvers_enrolled > 0);
  setAvailability();
}

function clearDeleteForm() {
  const form = element("delete-secret-form");
  if (!form) return;
  form.hidden = true;
  element("delete-vault-passphrase").value = "";
  element("delete-signature").value = "";
  element("delete-challenge-id").value = "";
  element("copy-delete-challenge").hidden = true;
  element("delete-approval-status").textContent = "Request a delete challenge, sign with your paired Ed25519 key, then paste the signature.";
  element("delete-approval-status").className = "approval-status";
  pendingDeleteChallengeText = "";
}

function closeDrawer(restoreFocus = true) {
  const wasOpen = !element("drawer").hidden;
  element("drawer").hidden = true;
  element("passphrase").value = "";
  element("import-value").value = "";
  clearDeleteForm();
  selectedSecret = null;
  element("quick-unlock").hidden = !currentState || currentState.unlocked;
  document.querySelectorAll(".secret-row").forEach((row) => {
    row.classList.remove("is-selected");
    row.querySelector("button").setAttribute("aria-pressed", "false");
  });
  if (wasOpen && restoreFocus && lastDrawerTrigger && typeof lastDrawerTrigger.focus === "function") {
    lastDrawerTrigger.focus();
  }
  lastDrawerTrigger = null;
}

function openDrawer(panel, title, trigger, focusTarget) {
  if (trigger) lastDrawerTrigger = trigger;
  if (panel !== "unlock") element("passphrase").value = "";
  if (panel !== "import") element("import-value").value = "";
  if (panel !== "inspector") {
    clearDeleteForm();
    document.querySelectorAll(".secret-row").forEach((row) => {
      row.classList.remove("is-selected");
      row.querySelector("button").setAttribute("aria-pressed", "false");
    });
  }
  for (const name of ["inspector", "import", "unlock"]) element(`${name}-panel`).hidden = name !== panel;
  element("drawer").setAttribute("aria-label", title);
  element("drawer-title").textContent = title;
  element("drawer").hidden = false;
  if (panel === "unlock") element("quick-unlock").hidden = true;
  element("inspector-result").textContent = "";
  setAvailability();
  const target = focusTarget || element("drawer-title");
  if (target && !target.disabled && typeof target.focus === "function") {
    target.focus();
  } else if (typeof element("drawer-title").focus === "function") {
    element("drawer-title").focus();
  }
}

function inspectSecret(item, row, trigger) {
  selectedSecret = item;
  clearDeleteForm();
  document.querySelectorAll(".secret-row").forEach((entry) => {
    entry.classList.toggle("is-selected", entry === row);
    entry.querySelector("button").setAttribute("aria-pressed", String(entry === row));
  });
  element("inspector-name").textContent = item.name;
  element("inspector-kind").textContent = item.kind;
  element("inspector-scope").textContent = item.scopes.length ? item.scopes.join(", ") : "Profile defaults";
  const hasFp = Boolean(item.fingerprint);
  element("inspector-fp-label").hidden = !hasFp;
  element("inspector-fp").hidden = !hasFp;
  element("inspector-fp").textContent = item.fingerprint || "";
  element("inspector-hint").textContent = preview
    ? "Preview mode — secret deletion is disabled until connected to a local daemon."
    : item.name_redacted
      ? "Metadata contains a known secret and was redacted. Manage this entry via the CLI."
      : "Secret values stay inside buttersauce-vaultd and are never sent to this window.";
  openDrawer("inspector", "Secret details", trigger || row?.querySelector("button"));
}

function renderSecrets(state, metadata) {
  latestMetadata = metadata;
  const search = element("secret-search").value.trim().toLocaleLowerCase();
  const signature = JSON.stringify([state.initialized, state.unlocked, metadata, search, secretFilter]);
  if (signature === secretSignature) return;
  secretSignature = signature;
  const list = element("secrets");
  list.replaceChildren();
  const matches = metadata.filter((item) => {
    const typeMatches = secretFilter === "all" || (secretFilter === "ssh" ? item.kind === "ssh" : item.kind !== "ssh");
    const text = [item.name, item.kind, ...item.scopes, item.fingerprint || ""].join(" ").toLocaleLowerCase();
    return typeMatches && text.includes(search);
  });
  element("secrets-empty").hidden = state.unlocked && matches.length > 0;
  element("secrets-empty").textContent = !state.initialized
    ? "Vault is not initialized yet. Run `bsv init` in a terminal to create your encrypted vault, then unlock here."
    : !state.unlocked
      ? "Vault is locked. Click Unlock vault above to inspect secret metadata, run a drill, or export a backup."
      : metadata.length
        ? "No secrets match the current search or filter."
        : "No secrets stored yet. Click + Import for API tokens, or run `bsv import-github-app` / `bsv import ssh` in a terminal.";
  if (!state.unlocked) return;
  if (selectedSecret && !metadata.some((item) => item.name === selectedSecret.name)) closeDrawer(false);
  for (const item of matches) {
    const row = node("tr", null, "secret-row");
    row.classList.toggle("is-selected", selectedSecret?.name === item.name);
    const nameCell = node("td");
    const name = node("button", item.name, "secret-select");
    name.type = "button";
    name.setAttribute("aria-pressed", String(selectedSecret?.name === item.name));
    nameCell.append(name);
    const kind = node("td", item.kind);
    const scopeTd = node("td");
    const scopeWrap = node("div", null, "secret-scope-cell");
    const scopeText = [item.scopes.join(", ") || "Profile defaults", item.fingerprint].filter(Boolean).join(" · ");
    const chevron = node("span", "›", "row-chevron");
    chevron.setAttribute("aria-hidden", "true");
    scopeWrap.append(node("span", scopeText, "secret-scope mono"), chevron);
    scopeTd.append(scopeWrap);
    row.addEventListener("click", () => inspectSecret(item, row, name));
    row.append(nameCell, kind, scopeTd);
    list.append(row);
  }
}

function appendRuleRow(container, label, value, extraClass) {
  const row = node("div", null, "profile-rule-row");
  row.append(
    node("span", label, "profile-rule-label"),
    node("span", value, `profile-rule-value ${extraClass || ""}`.trim())
  );
  container.append(row);
}

function renderProfiles(profiles) {
  const signature = JSON.stringify([profiles, currentState?.org_id, currentState?.policy_seq]);
  if (signature === profileSignature) return;
  profileSignature = signature;
  const list = element("profile-list");
  list.replaceChildren();
  for (const profile of profiles.profiles) {
    const section = node("details", null, "profile-row");
    const summary = node("summary");
    const left = node("span", null, "profile-summary-left");
    const caret = node("span", "▸", "profile-caret");
    caret.setAttribute("aria-hidden", "true");
    left.append(caret, node("span", profile.name));
    const toggleLabel = node("span", "Show rules", "muted");
    summary.append(left, toggleLabel);
    section.addEventListener("toggle", () => {
      caret.textContent = section.open ? "▾" : "▸";
      toggleLabel.textContent = section.open ? "Hide rules" : "Show rules";
    });
    section.append(summary);
    const detail = node("div", null, "profile-detail");
    appendRuleRow(detail, "Allowed methods", profile.methods.length ? profile.methods.join(", ") : "None (non-HTTP profile)", profile.methods.length ? "mono" : "is-empty");
    if (profile.org_blocked_methods.length) {
      appendRuleRow(detail, "Blocked by org", profile.org_blocked_methods.join(", "), "mono blocked");
    }
    const hostList = profile.hosts.length
      ? profile.hosts.map((h) => `${h.host}${h.inject ? " (inject)" : ""}${h.org_blocked ? " [blocked]" : ""}`).join(", ")
      : "No HTTP hosts";
    appendRuleRow(detail, "Destinations", hostList, profile.hosts.length ? "mono" : "is-empty");
    if (profile.restricted_paths.length) {
      appendRuleRow(detail, "Restricted paths", `${profile.restricted_paths.join(", ")} (method-specific guards apply)`, "mono blocked");
    }
    section.append(detail);
    list.append(section);
  }
  const constraints = element("org-constraints");
  constraints.replaceChildren();
  const orgBadge = profiles.org_constraints
    ? currentState?.org_id
      ? `Active · ${currentState.org_id}${currentState.policy_seq == null ? "" : ` (seq ${currentState.policy_seq})`}`
      : "Active"
    : "None";
  setTone(element("org-policy-badge"), orgBadge, profiles.org_constraints ? "success" : "neutral");
  if (!profiles.org_constraints) {
    constraints.append(node("div", "No active organization policy.", "muted"));
    return;
  }
  const labels = [
    ["allowed_hosts", "Allowed hosts"],
    ["denied_hosts", "Denied hosts"],
    ["denied_path_prefixes", "Denied path prefixes"],
    ["allowed_ssh_hosts", "Allowed SSH hosts"],
    ["denied_ssh_hosts", "Denied SSH hosts"]
  ];
  for (const [key, label] of labels) {
    const vals = profiles.org_constraints[key];
    const line = node("div", null, "policy-detail-row");
    line.append(
      node("span", label, "profile-rule-label"),
      node("span", vals.length ? vals.join(", ") : "None specified", vals.length ? "profile-rule-value mono" : "profile-rule-value is-empty")
    );
    constraints.append(line);
  }
}

function eventTone(kind) {
  return kind === "tripwire" ? "critical" : kind === "deny" ? "warning" : "main";
}

function eventLabel(kind) {
  return ({ tripwire: "Tripwire", deny: "Denied", inject: "Injected", scrub: "Blocked reflection" })[kind] || kind;
}

function activityItem(row) {
  const item = node("li", null, "activity-item");
  const tone = eventTone(row.kind);
  const marker = node("span", null, `activity-marker ${tone}`);
  marker.append(element(row.kind === "tripwire" ? "tripwire-icon" : "deny-icon").content.firstElementChild.cloneNode(true));
  const copy = node("div", null, "activity-copy");
  copy.append(node("div", `${eventLabel(row.kind)}${row.profile ? ` · ${row.profile}` : ""}`, "activity-title"));
  copy.append(node("div", [formatDestination(row), row.reason || `Event #${row.seq}`].filter((v) => v && v !== "—").join(" · "), "activity-detail"));
  item.append(marker, copy, node("time", date(row.ts), "activity-time"));
  return item;
}

function showRows() {
  const filter = element("filter").value;
  const rows = element("rows");
  const alerts = element("alert-rows");
  rows.replaceChildren();
  alerts.replaceChildren();
  const descending = latestRows.slice().reverse();
  const matching = descending.filter((row) => !filter || row.kind === filter);
  const securityEvents = descending.filter((row) => row.kind === "tripwire" || row.kind === "deny");
  element("ledger-summary").textContent = `${plural(matching.length, "event")} · Hosts and paths are redacted`;
  for (const row of matching) {
    const tr = node("tr");
    const event = node("td", null, "ledger-event");
    event.append(node("span", eventLabel(row.kind), `tone-${eventTone(row.kind)}`));
    tr.append(
      node("td", date(row.ts), "ledger-time"),
      event,
      node("td", row.profile || "—", "ledger-profile"),
      node("td", formatDestination(row), "ledger-destination mono"),
      node("td", row.reason || `Event #${row.seq}`, "ledger-detail")
    );
    rows.append(tr);
  }
  for (const row of securityEvents) alerts.append(activityItem(row));
  element("ledger-empty").hidden = matching.length > 0;
  element("alerts-empty").hidden = securityEvents.length > 0;
}

function buildCanonicalChallengeJson(approval, keyId) {
  return JSON.stringify({
    action: approval.action || "run_session",
    branch: approval.branch || "",
    challenge_nonce: approval.challenge_nonce || approval.challenge_id || "",
    expires_at: approval.expires_at || 0,
    host: approval.host || "",
    issued_at: approval.issued_at || 0,
    key_id: (keyId || "").trim(),
    method: approval.method || "",
    path_or_ref: approval.path_or_ref || approval.profile || "",
    payload_sha256: approval.payload_sha256 || "",
    repo: approval.repo || "",
    requester_uid: approval.requester_uid || 0,
    vault_id: approval.vault_id || "",
    version: 1
  });
}

function sendSignedApproval(approvalId, approved, keyField, sigField, onStatus) {
  if (!approved) {
    return run(() => invoke("decide_approval", { id: approvalId, approved: false, keyId: null, signature: null }))
      .then((ok) => { if (onStatus) onStatus(ok ? "Rejected" : "Failed", "rejected"); return ok; });
  }
  const keyId = keyField.value.trim();
  let signature = sigField.value.trim();
  sigField.value = "";
  if (!keyId || !signature) {
    setError("Enter both paired-device key ID and Ed25519 signature hex (same-user auto-approval is disabled).");
    if (onStatus) onStatus("Awaiting paired device signature", "");
    return Promise.resolve(false);
  }
  let request;
  try {
    request = invoke("decide_approval", { id: approvalId, approved: true, keyId, signature });
  } catch (failure) {
    setError(failure);
    if (onStatus) onStatus("Rejected", "rejected");
    return Promise.resolve(false);
  } finally {
    signature = "";
  }
  return run(async () => {
    await request;
    if (onStatus) onStatus("Verified", "verified");
  }).then((ok) => {
    if (!ok && onStatus) onStatus("Rejected", "rejected");
    return ok;
  });
}

function renderApprovals(pending) {
  const ids = new Set(pending.map((item) => item.id));
  for (const [id, entry] of approvalElements) {
    if (!ids.has(id)) {
      entry.row.remove();
      approvalElements.delete(id);
    }
  }
  const list = element("pending");
  for (const approval of pending) {
    let entry = approvalElements.get(approval.id);
    if (!entry) {
      const safeId = String(approval.id).replace(/[^a-zA-Z0-9_-]/g, "_");
      const row = node("li", null, "approval-item");
      const head = node("div", null, "approval-head");
      const title = node("span", null, "approval-title");
      const timer = node("span", null, "approval-timer");
      const detail = node("div", null, "approval-detail");
      const fields = node("div", null, "approval-fields");

      const signForm = document.createElement("form");
      signForm.className = "approval-sign-form";
      const signRow = node("div", null, "approval-sign-row");

      const keyWrap = node("div", null, "approval-sign-field");
      const keyLabel = document.createElement("label");
      keyLabel.htmlFor = `approval-key-${safeId}`;
      keyLabel.textContent = "Paired approver key ID";
      const keyInput = document.createElement("input");
      keyInput.id = `approval-key-${safeId}`;
      keyInput.name = "key_id";
      keyInput.type = "text";
      keyInput.className = "mono";
      keyInput.autocomplete = "off";
      keyInput.spellcheck = false;
      keyInput.placeholder = "16-hex key ID";
      keyInput.dataset.approvalInput = "true";
      keyWrap.append(keyLabel, keyInput);

      const sigWrap = node("div", null, "approval-sign-field");
      const sigLabel = document.createElement("label");
      sigLabel.htmlFor = `approval-sig-${safeId}`;
      sigLabel.textContent = "Ed25519 signature (128 hex)";
      const sigInput = document.createElement("input");
      sigInput.id = `approval-sig-${safeId}`;
      sigInput.name = "signature";
      sigInput.type = "text";
      sigInput.className = "mono";
      sigInput.autocomplete = "off";
      sigInput.spellcheck = false;
      sigInput.autocapitalize = "off";
      sigInput.placeholder = "Paste 128-hex signature";
      sigInput.dataset.approvalInput = "true";
      sigWrap.append(sigLabel, sigInput);

      const statusLabel = node("div", preview ? "Preview mode — daemon approvals are disabled" : "Awaiting paired Ed25519 signature", "approval-status");
      statusLabel.setAttribute("role", "status");
      statusLabel.setAttribute("aria-live", "polite");
      const actions = node("div", null, "approval-actions");

      const copyBtn = node("button", "Copy canonical challenge", "button");
      copyBtn.type = "button";
      copyBtn.addEventListener("click", () => {
        const canonical = buildCanonicalChallengeJson(entry.approval, keyInput.value);
        const bundle = `bsv-approval-v1\n${canonical}`;
        void Promise.resolve().then(() => navigator.clipboard.writeText(bundle))
          .then(() => { statusLabel.textContent = "Canonical challenge copied — sign it with your paired Ed25519 key."; })
          .catch(setError);
      });

      const submitBtn = node("button", "Submit signed approval", "button button-primary");
      submitBtn.type = "submit";
      submitBtn.dataset.daemonAction = "true";
      const updateSubmitState = () => {
        submitBtn.dataset.blocked = String(!keyInput.value.trim() || !sigInput.value.trim());
        setAvailability();
      };
      keyInput.addEventListener("input", updateSubmitState);
      sigInput.addEventListener("input", updateSubmitState);
      signForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        actions.querySelectorAll("button").forEach((control) => { control.dataset.busy = "true"; });
        setAvailability();
        await sendSignedApproval(approval.id, true, keyInput, sigInput, (text, cls) => {
          statusLabel.textContent = text;
          statusLabel.className = `approval-status ${cls}`.trim();
        });
        actions.querySelectorAll("button").forEach((control) => { delete control.dataset.busy; });
        updateSubmitState();
      });

      const denyBtn = node("button", "Deny", "button button-danger");
      denyBtn.type = "button";
      denyBtn.dataset.daemonAction = "true";
      denyBtn.addEventListener("click", async () => {
        actions.querySelectorAll("button").forEach((control) => { control.dataset.busy = "true"; });
        setAvailability();
        await sendSignedApproval(approval.id, false, keyInput, sigInput, (text, cls) => {
          statusLabel.textContent = text;
          statusLabel.className = `approval-status ${cls}`.trim();
        });
        actions.querySelectorAll("button").forEach((control) => { delete control.dataset.busy; });
        setAvailability();
      });

      signRow.append(keyWrap, sigWrap);
      actions.append(copyBtn, submitBtn, denyBtn);
      signForm.append(signRow, statusLabel, actions);
      head.append(title, timer);
      row.append(head, detail, fields, signForm);
      entry = { row, title, timer, detail, fields, statusLabel, approval };
      approvalElements.set(approval.id, entry);
      list.append(row);
      updateSubmitState();
    }
    entry.approval = approval;
    entry.title.textContent = `${approval.action || "run_session"} · ${approval.profile}${approval.argv0 ? ` · ${approval.argv0}` : ""}`;
    entry.detail.textContent = `Requested by UID ${approval.requester_uid ?? "—"} (PID ${approval.requester_pid}) · expires closed`;
    const remainingSec = Math.ceil(approval.remaining_ms / 1000);
    entry.timer.textContent = preview
      ? `${remainingSec}s remaining (preview)`
      : remainingSec > 0 ? `${remainingSec}s remaining` : "Expired";
    if (!preview && remainingSec <= 0) {
      entry.statusLabel.textContent = "Expired";
      entry.statusLabel.className = "approval-status rejected";
    }
    entry.fields.replaceChildren();
    const pairs = [
      ["Action", approval.action || "run_session"],
      ["Command", approval.argv0 || "—"],
      ["Allowed hosts", approval.host || "Profile defaults"],
      ["Repository", approval.repo || "—"],
      ["Scope reference", approval.path_or_ref || approval.profile || "—"],
      ["Requester UID", String(approval.requester_uid ?? "—")],
      ["Vault ID", approval.vault_id || "—"],
      ["Challenge nonce", approval.challenge_nonce || approval.challenge_id || "—"],
      ["Intent SHA-256", approval.payload_sha256 || "—"]
    ];
    for (const [label, value] of pairs) {
      const cell = node("div", null, "approval-field");
      cell.append(
        node("span", label, "approval-field-label"),
        node("span", value, "approval-field-value mono")
      );
      entry.fields.append(cell);
    }
  }
  element("pending-empty").hidden = pending.length > 0;
  element("pending-count").textContent = `${pending.length} pending`;
  const recentTripwires = latestRows.filter((row) => row.kind === "tripwire" && row.ts >= Math.floor(Date.now() / 1000) - 86400).length;
  const count = pending.length + recentTripwires;
  const pill = element("alert-count");
  pill.hidden = count === 0;
  pill.textContent = String(count);
  pill.setAttribute("aria-label", `${plural(pending.length, "pending approval")} and ${plural(recentTripwires, "tripwire")} in the last 24 hours`);
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const [state, profiles, rows, pending] = await Promise.all([
      invoke("status"), invoke("profiles"), invoke("ledger"), invoke("approvals")
    ]);
    const metadata = state.unlocked ? await invoke("list_metadata") : [];
    if (refreshFailed) {
      clearError();
      refreshFailed = false;
    }
    renderStatus(state, metadata);
    renderSecrets(state, metadata);
    renderProfiles(profiles);
    latestRows = rows;
    const newTripwire = lastSequence !== null && rows.some((row) => row.seq > lastSequence && row.kind === "tripwire");
    lastSequence = rows.reduce((max, row) => Math.max(max, row.seq), lastSequence ?? 0);
    if (newTripwire && !preview) {
      alertUntil = Date.now() + 30000;
      await invoke("notify_tripwire").catch(setError);
    }
    const nextTrayState = Date.now() < alertUntil ? "alert" : state.unlocked ? "unlocked" : "locked";
    if (!preview && nextTrayState !== trayState) {
      try {
        await invoke("tray_state", { state: nextTrayState });
        trayState = nextTrayState;
      } catch (failure) {
        setError(failure);
      }
    }
    const nextRows = JSON.stringify([rows, element("filter").value]);
    if (nextRows !== rowSignature) {
      rowSignature = nextRows;
      showRows();
    }
    renderApprovals(pending);
    setAvailability();
  } catch (failure) {
    refreshFailed = true;
    setUnavailable();
    throw failure;
  } finally {
    refreshing = false;
  }
}

function clearBackupForm() {
  element("export-backup").hidden = true;
  element("backup-vault-passphrase").value = "";
  element("backup-passphrase").value = "";
  element("backup-signature").value = "";
  element("backup-challenge-id").value = "";
  element("copy-backup-challenge").hidden = true;
  element("backup-approval-status").textContent = "Request a backup challenge, sign it with your paired Ed25519 key, then paste the signature.";
  element("backup-approval-status").className = "approval-status";
  pendingBackupChallengeText = "";
}

function sendBackupExport(vaultField, backupField, onSuccess, approvalOpts) {
  let vaultPassphrase = vaultField.value;
  let passphrase = backupField.value;
  vaultField.value = "";
  backupField.value = "";
  let sigValue = approvalOpts?.sigField ? approvalOpts.sigField.value.trim() : "";
  if (approvalOpts?.sigField) approvalOpts.sigField.value = "";
  const challengeId = approvalOpts?.challengeField ? approvalOpts.challengeField.value.trim() : "";
  const keyId = approvalOpts?.keyField ? approvalOpts.keyField.value.trim() : "";
  const directGrant = approvalOpts?.approvalGrant ? approvalOpts.approvalGrant.trim() : "";

  return run(async () => {
    try {
      let approvalGrant = directGrant || null;
      if (!approvalGrant && challengeId && keyId && sigValue) {
        let sub;
        try {
          sub = await invoke("submit_approval", { challengeId, keyId, signature: sigValue });
        } finally {
          sigValue = "";
        }
        approvalGrant = sub?.grant_id || null;
      }
      const result = await invoke("export_backup", { vaultPassphrase, passphrase, approvalGrant });
      if (onSuccess) onSuccess(result);
    } finally {
      vaultPassphrase = "";
      passphrase = "";
      sigValue = "";
    }
  });
}

function sendSecretDelete(name, vaultField, onSuccess, approvalOpts) {
  let vaultPassphrase = vaultField.value;
  vaultField.value = "";
  let sigValue = approvalOpts?.sigField ? approvalOpts.sigField.value.trim() : "";
  if (approvalOpts?.sigField) approvalOpts.sigField.value = "";
  const challengeId = approvalOpts?.challengeField ? approvalOpts.challengeField.value.trim() : "";
  const keyId = approvalOpts?.keyField ? approvalOpts.keyField.value.trim() : "";
  const directGrant = approvalOpts?.approvalGrant ? approvalOpts.approvalGrant.trim() : "";

  return run(async () => {
    try {
      let approvalGrant = directGrant || null;
      if (!approvalGrant && challengeId && keyId && sigValue) {
        let sub;
        try {
          sub = await invoke("submit_approval", { challengeId, keyId, signature: sigValue });
        } finally {
          sigValue = "";
        }
        approvalGrant = sub?.grant_id || null;
      }
      await invoke("remove_secret", { name, vaultPassphrase, approvalGrant });
      if (onSuccess) onSuccess();
    } finally {
      vaultPassphrase = "";
      sigValue = "";
    }
  });
}

function sendSensitive(command, field, args, onSuccess) {
  let value = field.value;
  field.value = "";
  let request;
  try {
    request = invoke(command, { ...args, [command === "import_secret" ? "value" : "passphrase"]: value });
  } catch (failure) {
    setError(failure);
    return;
  } finally {
    value = "";
  }
  void run(async () => {
    const result = await request;
    if (onSuccess) onSuccess(result);
  });
}

document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => showView(button.dataset.view)));
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!element("drawer").hidden) {
    event.preventDefault();
    closeDrawer(true);
  } else if (!element("export-backup").hidden) {
    event.preventDefault();
    clearBackupForm();
    element("show-backup").focus();
  }
});
element("theme").addEventListener("change", (event) => { document.documentElement.dataset.theme = event.target.value; });
element("filter").addEventListener("change", () => { rowSignature = null; showRows(); });
element("secret-search").addEventListener("input", () => { if (currentState) renderSecrets(currentState, latestMetadata); });
document.querySelectorAll("[data-secret-filter]").forEach((button) => button.addEventListener("click", () => {
  secretFilter = button.dataset.secretFilter;
  document.querySelectorAll("[data-secret-filter]").forEach((entry) => entry.setAttribute("aria-pressed", String(entry === button)));
  if (currentState) renderSecrets(currentState, latestMetadata);
}));
element("close-drawer").addEventListener("click", () => closeDrawer(true));
element("open-import").addEventListener("click", () => {
  selectedSecret = null;
  openDrawer("import", "Import secret", element("open-import"), element("import-name"));
});
element("quick-unlock").addEventListener("click", () => {
  showView("vault");
  openDrawer("unlock", "Unlock vault", element("quick-unlock"), element("passphrase"));
});
element("quick-lock").addEventListener("click", () => { void run(() => invoke("lock")); });
element("delete-secret").addEventListener("click", () => {
  if (!selectedSecret || selectedSecret.name_redacted) return;
  element("delete-secret-form").hidden = false;
  element("delete-approval-block").hidden = !(currentState?.approvers_enrolled > 0);
  element("delete-vault-passphrase").focus();
});
element("cancel-delete").addEventListener("click", clearDeleteForm);
element("request-delete-challenge").addEventListener("click", () => {
  if (!selectedSecret || selectedSecret.name_redacted) return;
  const name = selectedSecret.name;
  void run(async () => {
    const keyId = element("delete-key-id").value.trim() || null;
    const ch = await invoke("remove_challenge", { name, keyId });
    element("delete-challenge-id").value = ch.challenge_id || "";
    pendingDeleteChallengeText = ch.canonical_json ? `bsv-approval-v1\n${ch.canonical_json}` : JSON.stringify(ch);
    element("copy-delete-challenge").hidden = false;
    element("delete-approval-status").textContent = "Challenge ready — copy and sign with your paired Ed25519 key.";
    element("delete-approval-status").className = "approval-status";
  });
});
element("copy-delete-challenge").addEventListener("click", () => {
  if (!pendingDeleteChallengeText) return;
  void Promise.resolve().then(() => navigator.clipboard.writeText(pendingDeleteChallengeText))
    .then(() => { element("delete-approval-status").textContent = "Delete challenge copied."; })
    .catch(setError);
});
element("delete-secret-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!selectedSecret || selectedSecret.name_redacted) return;
  const name = selectedSecret.name;
  void sendSecretDelete(
    name,
    element("delete-vault-passphrase"),
    () => {
      clearDeleteForm();
      closeDrawer(true);
    },
    {
      challengeField: element("delete-challenge-id"),
      keyField: element("delete-key-id"),
      sigField: element("delete-signature")
    }
  );
});
element("copy-command").addEventListener("click", () => {
  if (!selectedSecret || selectedSecret.name_redacted) return;
  const quoted = `'${selectedSecret.name.replace(/'/g, "'\\''")}'`;
  void Promise.resolve().then(() => navigator.clipboard.writeText(`bsv rm -- ${quoted}`))
    .then(() => { element("inspector-result").textContent = "CLI delete command copied."; })
    .catch(setError);
});
element("unlock").addEventListener("submit", (event) => {
  event.preventDefault();
  sendSensitive("unlock", element("passphrase"), {}, () => closeDrawer(false));
});
element("import").addEventListener("submit", (event) => {
  event.preventDefault();
  sendSensitive("import_secret", element("import-value"), { name: element("import-name").value, kind: element("import-kind").value }, () => {
    element("import-name").value = "";
    closeDrawer(true);
  });
});
element("show-backup").addEventListener("click", () => {
  element("export-backup").hidden = false;
  element("backup-approval-block").hidden = !(currentState?.approvers_enrolled > 0);
  element("backup-vault-passphrase").focus();
});
element("cancel-backup").addEventListener("click", () => {
  clearBackupForm();
  element("show-backup").focus();
});
element("request-backup-challenge").addEventListener("click", () => {
  void run(async () => {
    const keyId = element("backup-key-id").value.trim() || null;
    const ch = await invoke("backup_challenge", { keyId });
    element("backup-challenge-id").value = ch.challenge_id || "";
    pendingBackupChallengeText = ch.canonical_json ? `bsv-approval-v1\n${ch.canonical_json}` : JSON.stringify(ch);
    element("copy-backup-challenge").hidden = false;
    element("backup-approval-status").textContent = "Challenge ready — copy and sign with your paired Ed25519 key.";
    element("backup-approval-status").className = "approval-status";
  });
});
element("copy-backup-challenge").addEventListener("click", () => {
  if (!pendingBackupChallengeText) return;
  void Promise.resolve().then(() => navigator.clipboard.writeText(pendingBackupChallengeText))
    .then(() => { element("backup-approval-status").textContent = "Backup challenge copied."; })
    .catch(setError);
});
element("verify").addEventListener("click", () => { void run(async () => {
  element("verify-result").textContent = "";
  await invoke("verify_chain");
  element("verify-result").textContent = "✓ Chain verified";
}); });
element("export-audit").addEventListener("click", () => { void run(async () => {
  element("export-result").textContent = `Saved: ${await invoke("export_audit")}`;
}); });
element("export-backup").addEventListener("submit", (event) => {
  event.preventDefault();
  sendBackupExport(
    element("backup-vault-passphrase"),
    element("backup-passphrase"),
    (path) => {
      element("export-result").textContent = `Saved: ${path}`;
      clearBackupForm();
    },
    {
      challengeField: element("backup-challenge-id"),
      keyField: element("backup-key-id"),
      sigField: element("backup-signature")
    }
  );
});

async function runDrill() {
  if (drillRunning || preview || !connected) return;
  drillRunning = true;
  setAvailability();
  element("drill-result").textContent = "Drill running…";
  clearError();
  let completed = false;
  try {
    const receipt = await invoke("run_drill");
    completed = true;
    element("drill-result").textContent = `${receipt.passed && receipt.tripwire ? "PASS — tripwire killed the session." : "Drill did not pass."} Receipt ${receipt.seq}: ${receipt.hash}`;
    await refresh();
  } catch (failure) {
    if (!completed) element("drill-result").textContent = "Drill failed.";
    setError(failure);
  } finally {
    drillRunning = false;
    setAvailability();
  }
}

element("drill").addEventListener("click", () => { void runDrill(); });
element("preview-banner").hidden = !preview;
if (preview) element("drill-result").textContent = "Example only — PASS · tripwire killed the session. Receipt 131: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
setAvailability();
if (!preview) {
  void Promise.resolve().then(() => window.__TAURI__.event.listen("run-drill", () => { void runDrill(); }))
    .catch(setError);
}
void refresh().catch(setError);
setInterval(() => { void refresh().catch(setError); }, 1000);
