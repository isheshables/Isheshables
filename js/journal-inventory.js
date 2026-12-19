/* =========================================================
   SHEESHABLES WMS — JOURNAL INVENTORY
   File: js/journal-inventory.js
   Specialized Inventory Station for Journal Manifests
   Default Status: "Ok For Scanning" (instead of "Processable")
   Flag Issue Dropdown Options:
     1. Counterfeit - authenticity or provenance cannot be verified
     2. Duplicate - same title, volume and issue already sourced
     3. Damaged, incomplete or unscannable (e.g. missing pages, water or mold damage)
     4. Incorrect - not an approved title
   All 14 Manifest Columns Supported:
     Lot No., Order, BOX NO., ISBN, Print ISSN, Journal name,
     Publisher, Publication Year, Volume, Issues, Parts, Project,
     Inventory Status  PH (Dropdown), Inventory Remarks PH
   ========================================================= */

/* =========================================================
   GLOBAL STATE & DEDICATED DATABASE TABLE
   ========================================================= */
const JOURNAL_TABLE = "journal_packing_list"; // DEDICATED TABLE — NEVER MIXED WITH BOOK INVENTORY (packing_list)

let project = "";
let lot = "";
let box = "";

let books = [];
let currentIssueBook = null;
let currentInspectorBook = null;
let currentViewMode = "manifest"; // Default view: "manifest" to show all 14 manifest columns
let currentStatusFilterTab = "all"; // 'all' | 'pending' | 'ok' | 'issues'
let tableFilterQuery = "";
let busy = false;

// Box placement confirmation & QA-style O–S inspection state
let pendingBoxConfirmBook = null;
let pendingBoxConfirmTargetBox = null;
let pendingBoxConfirmQtyPart = 1;
let invQaModalState = {}; // { [dbKey]: { state: 'OK'|'HOLD'|'', reasons: { issn: {selected,val}, ... } } }

const INV_QA_CHECK_FIELDS = [
    { col: "O", dbKey: "front_cover_image", label: "Front Cover Image (Client)", shortLabel: "Front Cover" },
    { col: "P", dbKey: "back_cover_image", label: "Back Cover Image (Internal)", shortLabel: "Back Cover" },
    { col: "Q", dbKey: "title_page_image", label: "Title Page Image (Client)", shortLabel: "Title Page" },
    { col: "R", dbKey: "spine_image", label: "Spine Image (Client)", shortLabel: "Spine" },
    { col: "S", dbKey: "edition_notice_image", label: "Edition Notice Image (Client)", shortLabel: "Edition Notice" }
];

const INV_QA_HOLD_CHOICES = [
    { key: "issn", label: "Incorrect ISSN", inputLabel: "Physical Print ISSN", placeholder: "Enter physical Print ISSN (e.g. 0001-9054)...", metaKey: "issn", requiresInput: true },
    { key: "volume", label: "Incorrect Volume", inputLabel: "Physical Volume", placeholder: "Enter physical Volume (e.g. 91)...", metaKey: "volume", requiresInput: true },
    { key: "issue", label: "Incorrect Issue", inputLabel: "Physical Issue", placeholder: "Enter physical Issue (e.g. 3)...", metaKey: "issue", requiresInput: true },
    { key: "year", label: "Incorrect Publication Year", inputLabel: "Physical Publication Year", placeholder: "Enter physical Publication Year (e.g. 2017)...", metaKey: "year", requiresInput: true },
    { key: "publisher", label: "Incorrect Publisher", inputLabel: "Physical Publisher", placeholder: "Enter physical Publisher name...", metaKey: "publisher", requiresInput: true },
    { key: "title", label: "Mismatch Title", inputLabel: "Physical Title", placeholder: "Enter physical Journal Title...", metaKey: "title", requiresInput: true },
    { key: "no_copyrights", label: "No Copyrights", inputLabel: "", placeholder: "", metaKey: "", requiresInput: false, onlyForDbKey: "edition_notice_image" }
];

function getInvQaHoldChoicesForField(dbKey) {
    return INV_QA_HOLD_CHOICES.filter(c => !c.onlyForDbKey || c.onlyForDbKey === dbKey);
}

function createEmptyInvQaRowState() {
    const reasons = {};
    INV_QA_HOLD_CHOICES.forEach(c => {
        reasons[c.key] = { selected: false, val: "" };
    });
    return { state: "", reasons };
}

function parseInvQaCheckValue(val) {
    const raw = String(val ?? "").trim();
    if (!raw) return { state: "", note: "", dbValue: "" };
    const up = raw.toUpperCase();
    if (up === "OK" || up === "Y" || up === "YES") {
        return { state: "OK", note: "", dbValue: "OK" };
    }
    if (up === "N" || up === "NO" || up === "FAIL" || up === "HOLD") {
        return { state: "HOLD", note: "", dbValue: "Hold" };
    }
    const strippedNote = raw.replace(/^(?:hold|fail)\s*[:\-–]\s*/i, "").trim();
    return {
        state: "HOLD",
        note: strippedNote,
        dbValue: strippedNote ? `Hold: ${strippedNote}` : "Hold"
    };
}

function parseInvQaDbValueToState(rawVal) {
    const rowState = createEmptyInvQaRowState();
    const parsed = parseInvQaCheckValue(rawVal);
    rowState.state = parsed.state;
    if (parsed.state === "HOLD" && parsed.note) {
        INV_QA_HOLD_CHOICES.forEach(c => {
            const escapedLabel = c.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            if (c.requiresInput === false) {
                const reNoInput = new RegExp(`(?:^|,\\s*)${escapedLabel}(?:$|,)`, "i");
                if (reNoInput.test(parsed.note)) {
                    rowState.reasons[c.key].selected = true;
                }
            } else {
                const re = new RegExp(escapedLabel + "\\s*\\(\\s*(?:Physical|Correct)\\s*:\\s*([^)]*)\\)", "i");
                const m = parsed.note.match(re);
                if (m) {
                    rowState.reasons[c.key].selected = true;
                    rowState.reasons[c.key].val = String(m[1] || "").trim();
                }
            }
        });
    }
    return rowState;
}

function serializeInvQaRowState(rowState) {
    if (!rowState || !rowState.state) return "";
    if (rowState.state === "OK") return "OK";
    const parts = [];
    INV_QA_HOLD_CHOICES.forEach(c => {
        const r = rowState.reasons?.[c.key];
        if (r && r.selected) {
            if (c.requiresInput === false) {
                parts.push(c.label);
            } else {
                const v = n(r.val);
                parts.push(v ? `${c.label} (Physical: ${v})` : c.label);
            }
        }
    });
    return parts.length > 0 ? `Hold: ${parts.join(", ")}` : "Hold";
}

function formatInvQaCell(val) {
    const p = parseInvQaCheckValue(val);
    if (p.state === "OK") {
        return `<span style="display:inline-flex;align-items:center;justify-content:center;padding:2px 7px;border-radius:6px;background:#dcfce7;color:#166534;font-weight:900;font-size:10.5px;border:1px solid #bbf7d0;" title="OK">OK</span>`;
    }
    if (p.state === "HOLD") {
        const tip = p.note ? `Hold: ${p.note}` : "Hold";
        return `<span style="display:inline-flex;align-items:center;justify-content:center;padding:2px 7px;border-radius:6px;background:#ffe4e6;color:#be123c;font-weight:900;font-size:10.5px;border:1px solid #fecdd3;" title="${esc(tip)}">Hold</span>`;
    }
    return `<span style="color:#94a3b8;font-weight:700;font-size:11px;">—</span>`;
}

/* =========================================================
   JOURNAL STATUS DEFINITIONS (OFFICIAL INSPECTION DISPOSITIONS)
   ========================================================= */
const DEFAULT_JOURNAL_OK_STATUS = "OK for Scanning";

const JOURNAL_FINAL_DISPOSITIONS = [
    "OK for Scanning",
    "Hold - Wrong Print ISSN",
    "Hold - Wrong Year",
    "Hold - Wrong Volume",
    "Hold - Wrong Issue",
    "Hold - Wrong Publisher",
    "Hold - No part indicator in packing list but physical book has part",
    "Hold - Part not complete",
    "Hold - No Copyright",
    "Hold - Mismatch Title",
    "Counterfeit / Authenticity or Provenance Unverified",
    "Duplicate",
    "Damaged / Incomplete / Unscannable",
    "Incorrect / Not an Approved Title",
    "On Hold — For Review",
    "Incomplete Part Set – No part number listed in the packing list but with part number in the physical copy",
    "Excess – Physical copy received but not listed in the packing list and ILMS.",
    "Others – Physical copy received but not found in ILMS."
];

const JOURNAL_ISSUE_OPTIONS = [
    "Hold - Wrong Print ISSN",
    "Hold - Wrong Year",
    "Hold - Wrong Volume",
    "Hold - Wrong Issue",
    "Hold - Wrong Publisher",
    "Hold - No part indicator in packing list but physical book has part",
    "Hold - Part not complete",
    "Hold - No Copyright",
    "Hold - Mismatch Title",
    "Counterfeit / Authenticity or Provenance Unverified",
    "Duplicate",
    "Damaged / Incomplete / Unscannable",
    "Incorrect / Not an Approved Title",
    "On Hold — For Review",
    "Incomplete Part Set – No part number listed in the packing list but with part number in the physical copy",
    "Excess – Physical copy received but not listed in the packing list and ILMS.",
    "Others – Physical copy received but not found in ILMS.",
    // Backward-compatible aliases
    "Counterfeit - authenticity or provenance cannot be verified",
    "Duplicate - same title, volume and issue already sourced",
    "Damaged, incomplete or unscannable (e.g. missing pages, water or mold damage)",
    "Incorrect - not an approved title"
];

const JOURNAL_ACCOUNTED_STATUSES = new Set([
    DEFAULT_JOURNAL_OK_STATUS,
    "Ok For Scanning",
    "Processable",
    ...JOURNAL_ISSUE_OPTIONS,
    "Reject Unscannable",
    "Hold Volume Incomplete",
    "Missing Book",
    "Mismatch Processable"
]);

const CLOSED_STATUSES = new Set([
    "Completed",
    "Completed - Missing Book",
    "Endorsed"
]);

/* =========================================================
   HELPERS & METADATA EXTRACTION
   ========================================================= */
const $ = id => document.getElementById(id);
const n = val => String(val ?? "").trim();

function esc(val) {
    return String(val ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function userName() {
    return localStorage.getItem("userName") || localStorage.getItem("username") || "Staff";
}

function setText(id, text) {
    const el = $(id);
    if (el) el.textContent = text;
}

function setNotice(msg, type = "") {
    const el = $("notice");
    if (!el) return;
    el.textContent = msg;
    el.className = "notice" + (type ? " " + type : "");
}

function setScanNotice(msg, type = "") {
    const el = $("scanNotice");
    if (!el) return;
    el.textContent = msg;
    el.className = "scan-notice" + (type ? " " + type : "");
}

function getCleanRemarks(remarks) {
    if (!remarks) return "";
    let str = String(remarks);
    str = str.replace(/\[\s*JOURNAL_META\s*:[\s\S]*?\]/gi, "").trim();
    str = str.replace(/\[\s*(?:Qty\/Part|Quantity\/Part|Parts?|Qty)\s*:.*?\]/gi, "").trim();
    str = str.replace(/^[|\s,;-]+|[|\s,;-]+$/g, "").trim();
    return str;
}

function clearScanner() {
    const input = $("isbnInput");
    if (input) {
        input.value = "";
        input.focus();
    }
}

function isAccounted(book) {
    if (!book) return false;
    const st = n(book.inventory_status || book.status);
    if (!st || st.toLowerCase() === "pending") return false;
    return JOURNAL_ACCOUNTED_STATUSES.has(st) ||
           /^Processable/i.test(st) ||
           /^Ok For Scanning/i.test(st) ||
           /^Hold/i.test(st) ||
           JOURNAL_ISSUE_OPTIONS.some(opt => opt.toLowerCase() === st.toLowerCase());
}

function isJournalIssue(st) {
    if (!st) return false;
    return JOURNAL_ISSUE_OPTIONS.some(opt => opt.toLowerCase() === st.toLowerCase()) ||
           /reject|hold|missing|counterfeit|duplicate|damaged|unscannable|incorrect/i.test(st);
}

/**
 * Parses all Journal Manifest metadata from JSON remarks, direct columns, or regex fallback
 */
function extractJournalMetadata(book) {
    if (!book) return {
        order: "",
        issn: "",
        publisher: "",
        year: "",
        volume: "",
        issue: "",
        parts: "",
        remarks_ph: ""
    };

    const meta = {
        order: book.order_num || book.order || book.order_number || "",
        issn: book.issn || book.print_issn || book.printissn || "",
        publisher: book.publisher || book.pub || "",
        year: book.publication_year || book.year || book.pub_year || "",
        volume: book.volume || book.vol || "",
        issue: book.issues || book.issue || book.issue_no || "",
        parts: (book.parts !== undefined && book.parts !== null && book.parts !== "") ? String(book.parts) : "",
        image_path: book.image_verification_path || book.image_path || "",
        inspection_checks: null,
        remarks_ph: ""
    };

    const remarks = String(book.remarks || "");

    // 1. Parse JSON metadata payload if present: [JOURNAL_META:{...}]
    const jsonMatch = remarks.match(/\[JOURNAL_META:(\{.*?\})\]/);
    if (jsonMatch) {
        try {
            const parsed = JSON.parse(jsonMatch[1]);
            if (parsed.order !== undefined && parsed.order !== null && !meta.order) meta.order = String(parsed.order);
            if (parsed.issn && !meta.issn) meta.issn = String(parsed.issn);
            if (parsed.publisher && !meta.publisher) meta.publisher = String(parsed.publisher);
            if (parsed.year && !meta.year) meta.year = String(parsed.year);
            if (parsed.volume && !meta.volume) meta.volume = String(parsed.volume);
            if (parsed.issues !== undefined && parsed.issues !== null && !meta.issue) meta.issue = String(parsed.issues);
            if (parsed.parts !== undefined && parsed.parts !== null && meta.parts === "") meta.parts = String(parsed.parts);
            if (parsed.remarks_ph !== undefined && parsed.remarks_ph !== null && !meta.remarks_ph) meta.remarks_ph = String(parsed.remarks_ph);
            if (parsed.image_path && !meta.image_path) meta.image_path = String(parsed.image_path);
            if (parsed.inspection_checks) meta.inspection_checks = parsed.inspection_checks;
        } catch (e) {
            console.warn("Error parsing journal meta JSON:", e);
        }
    }

    // 2. Regex fallback for inline key-value pairs
    if (!meta.order) {
        const m = remarks.match(/(?:Order|Order No\.?)\s*:\s*([^|\n,;]+)/i);
        if (m) meta.order = m[1].trim();
    }
    if (!meta.issn) {
        const m = remarks.match(/(?:Print ISSN|ISSN)\s*:\s*([^|\n,;]+)/i);
        if (m) meta.issn = m[1].trim();
    }
    if (!meta.publisher) {
        const m = remarks.match(/(?:Publisher|Pub)\s*:\s*([^|\n,;]+)/i);
        if (m) meta.publisher = m[1].trim();
    }
    if (!meta.year) {
        const m = remarks.match(/(?:Publication Year|Pub Year|Year)\s*:\s*(\d{4})/i);
        if (m) meta.year = m[1].trim();
    }
    if (!meta.volume) {
        const m = remarks.match(/(?:Volume|Vol)\s*:\s*([^|\n,;]+)/i);
        if (m) meta.volume = m[1].trim();
    }
    if (!meta.issue) {
        const m = remarks.match(/(?:Issues?|Issue No\.?)\s*:\s*([^|\n,;]+)/i);
        if (m) meta.issue = m[1].trim();
    }
    if (meta.parts === "") {
        const m = remarks.match(/(?:Parts?|Part)\s*:\s*([^|\n,;]+)/i);
        if (m) meta.parts = m[1].trim();
    }

    // 3. Fallback for clean user remarks (remarks_ph) — NEVER leak raw [JOURNAL_META:...]
    if (!meta.remarks_ph) {
        meta.remarks_ph = book.issue_reason || book.remarks_ph || book.remarks || "";
    }
    if (meta.remarks_ph) {
        meta.remarks_ph = getCleanRemarks(meta.remarks_ph);
    }

    return meta;
}

/**
 * Calculates physical book quantity for a journal record.
 * A single journal manifest entry may contain multiple physical parts/books (e.g. Parts: 3 = 3 books).
 * If parts is 0, empty, or 1, physical quantity is 1 book.
 */
function getJournalQuantity(book) {
    if (!book) return 1;

    // 1. Direct parts property if numeric
    if (book.parts !== undefined && book.parts !== null && !isNaN(Number(book.parts))) {
        const v = parseInt(book.parts, 10);
        if (v >= 1) return v;
    }

    // 2. Direct quantity_part property if numeric
    if (book.quantity_part !== undefined && book.quantity_part !== null && !isNaN(Number(book.quantity_part))) {
        const v = parseInt(book.quantity_part, 10);
        if (v >= 1) return v;
    }

    // 3. Extracted metadata (from [JOURNAL_META:...] JSON or key-value remarks)
    if (typeof extractJournalMetadata === "function") {
        const meta = extractJournalMetadata(book);
        if (meta && meta.parts !== undefined && meta.parts !== null && meta.parts !== "" && !isNaN(Number(meta.parts))) {
            const v = parseInt(meta.parts, 10);
            if (v >= 1) return v;
        }
    }

    // 4. JSON regex or inline remarks fallback
    const remarks = String(book.remarks || "");
    const jsonMatch = remarks.match(/"parts"\s*:\s*"?(\d+)"?/i);
    if (jsonMatch && jsonMatch[1]) {
        const v = parseInt(jsonMatch[1], 10);
        if (v >= 1) return v;
    }

    const inlineMatch = remarks.match(/(?:Parts?|Part|Qty|Volumes?)\s*:\s*(\d+)/i);
    if (inlineMatch && inlineMatch[1]) {
        const v = parseInt(inlineMatch[1], 10);
        if (v >= 1) return v;
    }

    return 1;
}

/**
 * Returns human-readable remarks with NO raw JSON tags ([JOURNAL_META:{...}] strictly stripped)
 */
function formatJournalRemarks(meta, newRemarksPh = "") {
    const cleanPh = getCleanRemarks(newRemarksPh || meta.remarks_ph || "");
    return cleanPh;
}

/**
 * Updates Zone 2's Last Scanned Inspection Ticket Card with all 14 manifest fields
 */
function updateLastScannedCard(book, statusOverride = null) {
    if (!book) {
        setText("lastTitle", "—");
        setText("lastIsbn", "—");
        setText("lastIssn", "—");
        setText("lastOrder", "—");
        setText("lastBox", "—");
        setText("lastPublisher", "—");
        setText("lastYear", "—");
        setText("lastVolume", "—");
        setText("lastIssues", "—");
        setText("lastParts", "—");
        setText("lastProject", "—");
        setText("lastLot", "—");
        setText("lastStatus", "—");
        setText("lastRemarks", "—");

        const badge = $("lastStatusBadge");
        if (badge) {
            badge.className = "status-pill-pending";
            badge.textContent = "Waiting for Scan";
        }
        return;
    }

    const meta = extractJournalMetadata(book);
    const rawStatus = n(statusOverride || book.inventory_status || book.status || "Pending");
    const isOk = rawStatus === DEFAULT_JOURNAL_OK_STATUS || rawStatus === "Processable";
    const hasIssue = isJournalIssue(rawStatus);

    setText("lastTitle", book.title || "Untitled Journal");
    setText("lastIsbn", book.isbn || "—");
    setText("lastIssn", meta.issn || "—");
    setText("lastOrder", meta.order || "—");
    setText("lastBox", book.boxno || box || "—");
    setText("lastPublisher", meta.publisher || "—");
    setText("lastYear", meta.year || "—");
    setText("lastVolume", meta.volume || "—");
    setText("lastIssues", meta.issue || "—");
    const qty = getJournalQuantity(book);
    setText("lastParts", qty > 1 ? `${qty} Parts (${qty} Books)` : (meta.parts !== "" ? meta.parts : "1"));
    setText("lastProject", book.project || project || "—");
    setText("lastLot", book.lotno || lot || "—");
    setText("lastStatus", rawStatus);
    setText("lastRemarks", meta.remarks_ph || book.issue_reason || "—");

    const badge = $("lastStatusBadge");
    if (badge) {
        if (isOk) {
            badge.className = "status-pill-ok";
            badge.innerHTML = `✅ ${esc(rawStatus)}`;
        } else if (hasIssue) {
            badge.className = "status-pill-issue";
            badge.innerHTML = `⚠️ ${esc(rawStatus)}`;
        } else {
            badge.className = "status-pill-pending";
            badge.innerHTML = `⏳ ${esc(rawStatus)}`;
        }
    }
}

/* =========================================================
   PAGINATED SUPABASE LOADER
   ========================================================= */
async function fetchAllRows(table, columns, filters = [], pageSize = 1000) {
    const rows = [];
    let from = 0;

    while (true) {
        let query = sb.from(table).select(columns).order("id", { ascending: true }).range(from, from + pageSize - 1);
        for (const f of filters) {
            if (f.type === "eq") query = query.eq(f.column, f.value);
            if (f.type === "is") query = query.is(f.column, f.value);
        }

        const { data, error } = await query;
        if (error) throw error;
        const batch = data || [];
        rows.push(...batch);
        if (batch.length < pageSize) break;
        from += pageSize;
    }
    return rows;
}

/* =========================================================
   INITIALIZATION
   ========================================================= */
document.addEventListener("DOMContentLoaded", async () => {
    $("projectSelect")?.addEventListener("change", onProjectChange);
    $("lotSelect")?.addEventListener("change", onLotChange);
    $("boxSelect")?.addEventListener("change", onBoxChange);
    $("loadBoxBtn")?.addEventListener("click", () => promptScannerSelectionThen(() => loadBox()));
    $("closeBoxBtn")?.addEventListener("click", completeBox);
    $("scanBtn")?.addEventListener("click", scanISBN);

    const input = $("isbnInput");
    if (input) {
        input.addEventListener("keydown", e => {
            if (e.key === "Enter") {
                e.preventDefault();
                scanISBN();
            }
        });
    }

    // Set initial view mode button states
    setViewMode(currentViewMode, false);

    await loadProjects();
});

/* =========================================================
   ZONE 1: CASCADE DROPDOWNS & BOX SELECTION
   ========================================================= */
async function loadProjects() {
    try {
        const rows = await fetchAllRows(JOURNAL_TABLE, "project");
        const projects = [...new Set(rows.map(r => n(r.project)).filter(Boolean))].sort();

        const sel = $("projectSelect");
        if (!sel) return;
        sel.innerHTML = '<option value="">Select Journal Project</option>';

        if (projects.length === 0) {
            setNotice("No projects found in dedicated table '" + JOURNAL_TABLE + "'. Please upload a Journal Packing List.", "warn");
        } else {
            projects.forEach(p => {
                const opt = document.createElement("option");
                opt.value = p;
                opt.textContent = `📰 ${p}`;
                sel.appendChild(opt);
            });
        }

        const savedProj = localStorage.getItem("sheeshables_journal_project") || (projects[0] || "");
        if (savedProj && projects.includes(savedProj)) {
            sel.value = savedProj;
            await onProjectChange();
        }
    } catch (e) {
        console.error("Error loading projects from " + JOURNAL_TABLE + ":", e);
        const errStr = String(e.message || e);
        if (errStr.includes("journal_packing_list") || errStr.includes("42P01") || errStr.includes("does not exist")) {
            setNotice("⚠️ Table '" + JOURNAL_TABLE + "' not found. Click 'SQL Setup' in the header to run the schema script.", "bad");
            if (typeof openJournalSqlModal === "function") {
                openJournalSqlModal();
            }
        } else {
            setNotice("Failed to load projects: " + e.message, "bad");
        }
    }
}

async function onProjectChange() {
    project = n($("projectSelect")?.value);
    lot = "";
    box = "";
    books = [];
    // Keep user's chosen scanner hardware intact — do not wipe out their Ricoh/Canon or IBML choice
    if (typeof updateScannerHardwareBadge === "function") updateScannerHardwareBadge();
    resetStats();

    if (project) {
        localStorage.setItem("sheeshables_journal_project", project);
    }

    const lotSel = $("lotSelect");
    const boxSel = $("boxSelect");
    const loadBtn = $("loadBoxBtn");

    if (lotSel) {
        lotSel.innerHTML = '<option value="">Select Lot</option>';
        lotSel.disabled = !project;
    }
    if (boxSel) {
        boxSel.innerHTML = '<option value="">Select Box</option>';
        boxSel.disabled = true;
    }
    if (loadBtn) loadBtn.disabled = true;

    if (!project) return;

    try {
        const rows = await fetchAllRows(JOURNAL_TABLE, "lotno", [
            { type: "eq", column: "project", value: project }
        ]);
        const lots = [...new Set(rows.map(r => n(r.lotno)).filter(Boolean))].sort();

        lots.forEach(l => {
            const opt = document.createElement("option");
            opt.value = l;
            opt.textContent = l;
            lotSel.appendChild(opt);
        });

        const savedLot = localStorage.getItem("sheeshables_journal_lot");
        if (savedLot && lots.includes(savedLot)) {
            lotSel.value = savedLot;
            await onLotChange();
        }
    } catch (e) {
        console.error("Error loading lots:", e);
    }
}

async function onLotChange() {
    lot = n($("lotSelect")?.value);
    box = "";
    books = [];
    // Keep user's chosen scanner hardware intact — do not wipe out their Ricoh/Canon or IBML choice
    if (typeof updateScannerHardwareBadge === "function") updateScannerHardwareBadge();
    resetStats();

    if (lot) {
        localStorage.setItem("sheeshables_journal_lot", lot);
    }

    const boxSel = $("boxSelect");
    const loadBtn = $("loadBoxBtn");

    if (boxSel) {
        boxSel.innerHTML = '<option value="">Select Box</option>';
        boxSel.disabled = !lot;
    }
    if (loadBtn) loadBtn.disabled = true;

    if (!project || !lot) return;

    try {
        const [packingRows, statusRows] = await Promise.all([
            fetchAllRows(JOURNAL_TABLE, "boxno,status,inventory_status", [
                { type: "eq", column: "project", value: project },
                { type: "eq", column: "lotno", value: lot }
            ]),
            fetchAllRows("box_status", "boxno,status,remaining", [
                { type: "eq", column: "project", value: project },
                { type: "eq", column: "lotno", value: lot }
            ])
        ]);

        // 1. Identify completed boxes from box_status ONLY if expected > 0 (ignore corrupted 0/0 Completed rows)
        const completedBoxes = new Set(
            statusRows
                .filter(s => (CLOSED_STATUSES.has(n(s.status)) || n(s.status).toLowerCase() === "completed") && Number(s.expected || 0) > 0 && Number(s.remaining || 0) === 0)
                .map(s => n(s.boxno))
        );

        // 2. Check manifest rows directly: authoritative source of truth!
        //    - If a box has pending items, it is NEVER completed (even if box_status was stale).
        //    - If a box has records and ZERO are pending, it IS completed.
        const boxPendingMap = new Map();
        packingRows.forEach(r => {
            const b = n(r.boxno);
            if (!b) return;
            if (!boxPendingMap.has(b)) boxPendingMap.set(b, { total: 0, pending: 0 });
            const counts = boxPendingMap.get(b);
            counts.total++;
            const st = n(r.inventory_status || r.status).toLowerCase();
            if (!st || st === "pending") {
                counts.pending++;
            }
        });

        boxPendingMap.forEach((counts, b) => {
            if (counts.total > 0 && counts.pending === 0) {
                completedBoxes.add(b);
            } else if (counts.pending > 0) {
                completedBoxes.delete(b);
            }
        });

        const allBoxes = [...new Set(packingRows.map(r => n(r.boxno)).filter(Boolean))].sort((a, b) => {
            const numA = parseInt(a.replace(/\D/g, ""), 10);
            const numB = parseInt(b.replace(/\D/g, ""), 10);
            if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
            return a.localeCompare(b);
        });

        // 3. User requirement: "if box completed please dont show the box done only undone"
        const undoneBoxes = allBoxes.filter(b => !completedBoxes.has(b));
        const displayBoxes = showAllBoxesCompletedToggle ? allBoxes : undoneBoxes;

        boxSel.innerHTML = '<option value="">Select Box</option>';
        if (displayBoxes.length === 0) {
            const opt = document.createElement("option");
            opt.value = "";
            opt.textContent = allBoxes.length > 0 ? "All boxes completed (0 undone)" : "No boxes found";
            opt.disabled = true;
            boxSel.appendChild(opt);
        } else {
            displayBoxes.forEach(b => {
                const isCompleted = completedBoxes.has(b);
                const opt = document.createElement("option");
                opt.value = b;
                opt.textContent = isCompleted ? `Box ${b} (✅ Completed)` : `Box ${b}`;
                boxSel.appendChild(opt);
            });
        }

        // Update undone count badge & toggle button in UI
        const badge = $("boxUndoneBadge");
        if (badge) {
            badge.textContent = `${undoneBoxes.length} undone`;
        }
        const toggleBtn = $("toggleShowCompletedBoxesBtn");
        if (toggleBtn) {
            if (completedBoxes.size > 0) {
                toggleBtn.style.display = "inline-block";
                toggleBtn.textContent = showAllBoxesCompletedToggle ? "show undone only" : `show done (${completedBoxes.size})`;
            } else {
                toggleBtn.style.display = "none";
            }
        }

        const savedBox = localStorage.getItem("sheeshables_journal_box");
        if (savedBox && displayBoxes.includes(savedBox)) {
            boxSel.value = savedBox;
            onBoxChange();
        } else {
            localStorage.removeItem("sheeshables_journal_box");
            box = "";
            onBoxChange();
        }
    } catch (e) {
        console.error("Error loading boxes:", e);
    }
}

function onBoxChange() {
    box = n($("boxSelect")?.value);
    const loadBtn = $("loadBoxBtn");
    if (loadBtn) loadBtn.disabled = !box;

    if (box) {
        localStorage.setItem("sheeshables_journal_box", box);
    }
}

function resetStats() {
    setText("expected", "0");
    setText("scanned", "0");
    setText("issuesCount", "0");
    setText("remaining", "0");
    setText("expectedSub", "0 Titles");
    setText("scannedSub", "0 Titles");
    setText("issuesSub", "0 Titles");
    setText("remainingSub", "0 Titles");
    setText("percent", "0%");
    setText("scannedCounter", "0");
    setText("boxTotalPill", "0");
    const issuesPill = $("boxIssuesPill");
    if (issuesPill) issuesPill.style.display = "none";
    const currentBoxEl = $("currentBox");
    if (currentBoxEl) currentBoxEl.textContent = "NOT ASSIGNED";
    setText("tabCountAll", "(0)");
    setText("tabCountPending", "(0)");
    setText("tabCountOk", "(0)");
    setText("tabCountIssues", "(0)");
    setText("tableShowingCount", "Showing 0 journals");
    const pb = $("progressBar");
    if (pb) pb.style.width = "0%";
    const countEl = $("booksCount");
    if (countEl) countEl.textContent = "0";
    const emptyState = $("booksEmptyState");
    const tableCont = $("tableContainer");
    if (emptyState) emptyState.style.display = "flex";
    if (tableCont) tableCont.style.display = "none";
    const tbody = $("bookList");
    if (tbody) tbody.innerHTML = "";
    const closeBtn = $("closeBoxBtn");
    if (closeBtn) closeBtn.disabled = true;
    const nextBtn = $("nextBoxBtn");
    if (nextBtn) nextBtn.disabled = true;
    const resetBoxBtn = $("resetCurrentJournalBoxBtn");
    if (resetBoxBtn) resetBoxBtn.disabled = true;
    const printBtn = $("printJournalBoxBtn");
    if (printBtn) printBtn.disabled = true;
    const printBooksBtn = $("printAllJournalSlipsBtn");
    if (printBooksBtn) printBooksBtn.disabled = true;
    const printSingleBtn = $("printSingleJournalSlipBtn");
    if (printSingleBtn) printSingleBtn.disabled = true;
    updateLastScannedCard(null);
    setBoxSetupVisibility(true);
}

/* =========================================================
   ZONE 1: BOX SETUP VISIBILITY (COLLAPSE / SHOW)
   ========================================================= */
function setBoxSetupVisibility(visible) {
    const setupFields = $("boxSetupFields");
    const activeBadge = $("activeBoxSummaryCard");
    const activeBoxName = $("activeBoxName");
    const activeSummary = $("activeProjectLotSummary");
    const currentBoxEl = $("currentBox");

    if (setupFields) {
        setupFields.style.display = visible ? "block" : "none";
        setupFields.classList.toggle("hidden", !visible);
    }

    if (activeBadge) {
        activeBadge.style.display = visible ? "none" : "block";
        activeBadge.classList.toggle("hidden", visible);
    }

    if (currentBoxEl) {
        currentBoxEl.textContent = box ? `BOX ${box}` : "NOT ASSIGNED";
    }

    if (!visible) {
        if (activeBoxName) activeBoxName.textContent = `Box ${box || '—'}`;
        if (activeSummary) activeSummary.textContent = `${project || '—'} • Lot: ${lot || '—'}`;
    }
}

function toggleBoxSetupFields() {
    const setupFields = $("boxSetupFields");
    if (!setupFields) return;
    const isHidden = setupFields.style.display === "none" || setupFields.classList.contains("hidden");
    setBoxSetupVisibility(isHidden);
}

/* =========================================================
   LOAD SELECTED BOX
   ========================================================= */
async function loadBox(overrideBox = null) {
    const cleanOverrideBox = (typeof overrideBox === "string" && overrideBox.trim() && !overrideBox.startsWith("[object"))
        ? overrideBox.trim()
        : null;

    project = n($("projectSelect")?.value || project);
    lot = n($("lotSelect")?.value || lot);
    box = cleanOverrideBox || n($("boxSelect")?.value || box);

    if (cleanOverrideBox) {
        const boxSel = $("boxSelect");
        if (boxSel) boxSel.value = cleanOverrideBox;
    }

    if (!project || !lot || !box) {
        alert("Please select Project, Lot and Box.");
        return;
    }

    setNotice(`Loading Box "${box}"...`, "");
    const loadBtn = $("loadBoxBtn");
    if (loadBtn) loadBtn.disabled = true;

    try {
        // Query all columns (*) to support any direct schema columns + standard columns
        books = await fetchAllRows(
            JOURNAL_TABLE,
            "*",
            [
                { type: "eq", column: "project", value: project },
                { type: "eq", column: "lotno", value: lot },
                { type: "eq", column: "boxno", value: box }
            ]
        );

        // Resilient box fallback: if exact match returned 0, match case-insensitively or with/without "Box " prefix
        if (!books.length) {
            try {
                const allLotJournals = await fetchAllRows(
                    JOURNAL_TABLE,
                    "*",
                    [
                        { type: "eq", column: "project", value: project },
                        { type: "eq", column: "lotno", value: lot }
                    ]
                );
                const normTargetBox = box.toLowerCase().replace(/^box[\s-_]*/i, "").trim();
                books = allLotJournals.filter(b => {
                    const bBox = n(b.boxno);
                    const normBBox = bBox.toLowerCase().replace(/^box[\s-_]*/i, "").trim();
                    return bBox.toLowerCase() === box.toLowerCase() || (normBBox && normBBox === normTargetBox);
                });
            } catch (fallbackErr) {
                console.warn("Resilient journal box lookup warning:", fallbackErr);
            }
        }

        if (!books.length) {
            alert(`No journals found in Box "${box}".`);
            setNotice(`Box "${box}" has 0 records.`, "warn");
            return;
        }

        renderBooks();
        updateProgress();
        const totalBooks = books.reduce((sum, b) => sum + getJournalQuantity(b), 0);
        setNotice(`✅ Loaded Box "${box}" with ${totalBooks} books (${books.length} titles). Ready to scan!`, "ok");
        setScanNotice("READY TO SCAN JOURNAL", "ok");
        clearScanner();

        const savedBoxHw = localStorage.getItem(`sheeshables_box_category_${project}_${lot}_${box}`) || localStorage.getItem(`sheeshables_scanner_hw_${project}_${lot}_${box}`);
        if (savedBoxHw) {
            currentScannerHardware = savedBoxHw;
        } else if (!currentScannerHardware) {
            currentScannerHardware = localStorage.getItem("sheeshables_active_category") || 
                                     localStorage.getItem("sheeshables_active_scanner_hw") || 
                                     localStorage.getItem("sheeshables_journal_scanner_hw") || "";
        }
        if (currentScannerHardware && project && lot && box) {
            localStorage.setItem(`sheeshables_box_category_${project}_${lot}_${box}`, currentScannerHardware);
            localStorage.setItem(`sheeshables_scanner_hw_${project}_${lot}_${box}`, currentScannerHardware);
        }
        if (typeof updateScannerHardwareBadge === "function") {
            updateScannerHardwareBadge();
        }

        // Once loaded ("done here"), hide setup dropdowns & show active box badge
        setBoxSetupVisibility(false);
    } catch (e) {
        console.error("Error loading box:", e);
        setNotice("Failed to load box: " + e.message, "bad");
    } finally {
        if (loadBtn) loadBtn.disabled = false;
    }
}

/* =========================================================
   VIEW MODE TOGGLE, SEARCH FILTER & STATUS TABS
   ========================================================= */
function setViewMode(mode, shouldRerender = true) {
    currentViewMode = mode === "compact" ? "compact" : "manifest";

    const btnManifest = $("btnViewManifest");
    const btnCompact = $("btnViewCompact");

    if (btnManifest && btnCompact) {
        if (currentViewMode === "manifest") {
            btnManifest.classList.add("active");
            btnCompact.classList.remove("active");
        } else {
            btnCompact.classList.add("active");
            btnManifest.classList.remove("active");
        }
    }

    if (shouldRerender) {
        renderBooks();
    }
}

function filterJournalTable() {
    const input = $("tableSearchInput");
    tableFilterQuery = n(input?.value).toLowerCase();

    const btnClear = $("btnClearSearch");
    if (btnClear) {
        btnClear.classList.toggle("hidden", !tableFilterQuery);
    }

    renderBooks();
}

function clearTableSearch() {
    const input = $("tableSearchInput");
    if (input) {
        input.value = "";
    }
    filterJournalTable();
}

function setStatusFilterTab(tab) {
    currentStatusFilterTab = tab;
    const tabs = [
        { id: "filterTabAll", key: "all" },
        { id: "filterTabPending", key: "pending" },
        { id: "filterTabOk", key: "ok" },
        { id: "filterTabIssues", key: "issues" }
    ];
    tabs.forEach(t => {
        const el = $(t.id);
        if (el) {
            if (t.key === tab) {
                el.classList.add("active");
            } else {
                el.classList.remove("active");
            }
        }
    });
    renderBooks();
}

function appendRemarkChip(text) {
    const input = $("inventoryRemarksInput");
    if (!input) return;
    const current = (input.value || "").trim();
    if (!current) {
        input.value = text;
    } else if (!current.includes(text)) {
        input.value = current + " | " + text;
    }
    input.focus();
}

/* =========================================================
   ZONE 3: RENDER JOURNALS AUDIT TABLE (ALL 14 MANIFEST FIELDS)
   ========================================================= */
function renderBooks() {
    const thead = $("journalsTableHead");
    const tbody = $("bookList");
    const countEl = $("booksCount");
    if (!tbody) return;

    if (countEl) countEl.textContent = String(books.length);

    // 1. Render Table Headers based on Active View Mode
    if (thead) {
        if (currentViewMode === "manifest") {
            thead.innerHTML = `
                <tr>
                    <th style="min-width:130px;">Status</th>
                    <th style="min-width:55px;">Order</th>
                    <th style="min-width:65px;">Box No.</th>
                    <th style="min-width:110px;">ISBN</th>
                    <th style="min-width:95px;">Print ISSN</th>
                    <th style="min-width:220px;">Journal Name</th>
                    <th style="min-width:150px;">Publisher</th>
                    <th style="min-width:55px;">Year</th>
                    <th style="min-width:60px;">Volume</th>
                    <th style="min-width:55px;">Issues</th>
                    <th style="min-width:50px;">Parts</th>
                    <th style="min-width:46px;text-align:center;" title="Col O: Front Cover Image (Client)">O</th>
                    <th style="min-width:46px;text-align:center;" title="Col P: Back Cover Image (Internal)">P</th>
                    <th style="min-width:46px;text-align:center;" title="Col Q: Title Page Image (Client)">Q</th>
                    <th style="min-width:46px;text-align:center;" title="Col R: Spine Image (Client)">R</th>
                    <th style="min-width:46px;text-align:center;" title="Col S: Edition Notice Image (Client)">S</th>
                    <th style="min-width:115px;text-align:center;">Actions</th>
                </tr>
            `;
        } else {
            // Compact View
            thead.innerHTML = `
                <tr>
                    <th style="min-width:130px;">Status</th>
                    <th style="min-width:110px;">ISBN / Barcode</th>
                    <th style="min-width:240px;">Journal Name &amp; Details</th>
                    <th style="min-width:70px;">Box No.</th>
                    <th style="min-width:130px;text-align:center;">Actions</th>
                </tr>
            `;
        }
    }

    const emptyState = $("booksEmptyState");
    const tableCont = $("tableContainer");

    if (!books.length) {
        setText("tableShowingCount", "Showing 0 journals");
        if (emptyState) emptyState.style.display = "flex";
        if (tableCont) tableCont.style.display = "none";
        tbody.innerHTML = "";
        return;
    } else {
        if (emptyState) emptyState.style.display = "none";
        if (tableCont) tableCont.style.display = "block";
    }

    // 2. Filter books by Tab (all, pending, ok, issues)
    let filtered = books;
    if (currentStatusFilterTab === "pending") {
        filtered = filtered.filter(b => !isAccounted(b));
    } else if (currentStatusFilterTab === "ok") {
        filtered = filtered.filter(b => n(b.inventory_status) === DEFAULT_JOURNAL_OK_STATUS || n(b.inventory_status) === "Processable");
    } else if (currentStatusFilterTab === "issues") {
        filtered = filtered.filter(b => isJournalIssue(n(b.inventory_status)));
    }

    // 3. Filter books based on real-time search query
    const q = tableFilterQuery.trim();
    const displayBooks = q ? filtered.filter(b => {
        const meta = extractJournalMetadata(b);
        const isbnMatch = b.isbn && b.isbn.toLowerCase().includes(q);
        const titleMatch = b.title && b.title.toLowerCase().includes(q);
        const issnMatch = meta.issn && meta.issn.toLowerCase().includes(q);
        const pubMatch = meta.publisher && meta.publisher.toLowerCase().includes(q);
        const volMatch = meta.volume && meta.volume.toLowerCase().includes(q);
        const issueMatch = meta.issue && meta.issue.toLowerCase().includes(q);
        const orderMatch = meta.order && meta.order.toLowerCase().includes(q);
        const boxMatch = b.boxno && b.boxno.toLowerCase().includes(q);
        const statusMatch = b.inventory_status && b.inventory_status.toLowerCase().includes(q);
        const remarksMatch = (meta.remarks_ph || b.issue_reason) &&
            String(meta.remarks_ph || b.issue_reason).toLowerCase().includes(q);
        return isbnMatch || titleMatch || issnMatch || pubMatch || volMatch || issueMatch || orderMatch || boxMatch || statusMatch || remarksMatch;
    }) : filtered;

    setText("tableShowingCount", `Showing ${displayBooks.length} of ${books.length} journals`);

    if (!displayBooks.length) {
        tbody.innerHTML = `
            <tr>
                <td colspan="${currentViewMode === 'manifest' ? 17 : 5}" style="text-align:center;padding:35px 20px;color:#94a3b8;font-weight:600;">
                    <div style="font-size:28px;margin-bottom:6px;">🔍</div>
                    <div style="font-size:13px;font-weight:800;color:#475569;">No Matching Journals Found</div>
                    <div style="font-size:11.5px;color:#94a3b8;margin-top:3px;">
                        ${q ? `No items matched search "<strong>${esc(q)}</strong>" in filter tab [${esc(currentStatusFilterTab)}].` : `No journals in status category [${esc(currentStatusFilterTab)}].`}
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    // 4. Render Table Rows
    tbody.innerHTML = displayBooks.map(book => {
        const rawStatus = n(book.inventory_status || book.status || "Pending");
        const isOk = rawStatus === DEFAULT_JOURNAL_OK_STATUS || rawStatus === "Processable";
        const hasIssue = isJournalIssue(rawStatus);

        let statusBadge = "";
        let rowClass = "pending";

        if (isOk) {
            statusBadge = `<span class="status-pill-ok">✅ ${esc(rawStatus)}</span>`;
            rowClass = "ok";
        } else if (hasIssue) {
            statusBadge = `<span class="status-pill-issue" title="${esc(rawStatus)}">⚠️ ${esc(rawStatus)}</span>`;
            rowClass = "bad";
        } else {
            statusBadge = `<span class="status-pill-pending">⏳ Pending</span>`;
            rowClass = "pending";
        }

        const meta = extractJournalMetadata(book);

        // Actions Component HTML with styled action buttons
        const actionsHtml = `
            <div style="display:inline-flex;align-items:center;gap:4px;" onclick="event.stopPropagation()">
                <select class="quick-flag-select" onchange="quickStatusChange('${esc(book.id)}', this.value)" title="Change Journal Status">
                    <option value="" disabled ${!isOk && !hasIssue ? 'selected' : ''}>Change Status...</option>
                    <option value="OK for Scanning" ${isOk ? 'selected' : ''}>✅ OK for Scanning</option>
                    <option value="Hold - Wrong Print ISSN" ${rawStatus === "Hold - Wrong Print ISSN" ? 'selected' : ''}>🏷️ Hold - Wrong Print ISSN</option>
                    <option value="Hold - Wrong Year" ${rawStatus === "Hold - Wrong Year" ? 'selected' : ''}>📅 Hold - Wrong Year</option>
                    <option value="Hold - Wrong Volume" ${rawStatus === "Hold - Wrong Volume" ? 'selected' : ''}>📚 Hold - Wrong Volume</option>
                    <option value="Hold - Wrong Issue" ${rawStatus === "Hold - Wrong Issue" ? 'selected' : ''}>📑 Hold - Wrong Issue</option>
                    <option value="Hold - Wrong Publisher" ${rawStatus === "Hold - Wrong Publisher" ? 'selected' : ''}>🏢 Hold - Wrong Publisher</option>
                    <option value="Hold - No part indicator in packing list but physical book has part" ${rawStatus === "Hold - No part indicator in packing list but physical book has part" ? 'selected' : ''}>⚠️ Hold - No Part Indicator</option>
                    <option value="Hold - Part not complete" ${rawStatus === "Hold - Part not complete" ? 'selected' : ''}>🧩 Hold - Part Not Complete</option>
                    <option value="Counterfeit / Authenticity or Provenance Unverified" ${rawStatus === "Counterfeit / Authenticity or Provenance Unverified" || rawStatus.startsWith("Counterfeit") ? 'selected' : ''}>🚨 Counterfeit</option>
                    <option value="Duplicate" ${rawStatus === "Duplicate" || rawStatus.startsWith("Duplicate") ? 'selected' : ''}>📋 Duplicate</option>
                    <option value="Damaged / Incomplete / Unscannable" ${rawStatus === "Damaged / Incomplete / Unscannable" || rawStatus.startsWith("Damaged") ? 'selected' : ''}>⚠️ Damaged/Unscannable</option>
                    <option value="Incorrect / Not an Approved Title" ${rawStatus === "Incorrect / Not an Approved Title" || rawStatus.startsWith("Incorrect") ? 'selected' : ''}>❌ Incorrect Title</option>
                    <option value="On Hold — For Review" ${rawStatus === "On Hold — For Review" || rawStatus.startsWith("On Hold") ? 'selected' : ''}>⏸️ On Hold — Review</option>
                    <option value="Incomplete Part Set – No part number listed in the packing list but with part number in the physical copy" ${rawStatus.startsWith("Incomplete Part") ? 'selected' : ''}>🧩 Incomplete Part Set</option>
                    <option value="Excess – Physical copy received but not listed in the packing list and ILMS." ${rawStatus.startsWith("Excess") ? 'selected' : ''}>📦 Excess</option>
                    <option value="Others – Physical copy received but not found in ILMS." ${rawStatus.startsWith("Others") ? 'selected' : ''}>🔍 Others (Not in ILMS)</option>
                </select>
                <button type="button" class="table-action-btn issue" onclick="window.openJournalIssueModal('${esc(book.id)}')" title="Edit physical title, remarks, and inspection">
                    ✏️
                </button>
            </div>
        `;

        const qty = getJournalQuantity(book);

        if (currentViewMode === "manifest") {
            const partsDisplay = qty > 1
                ? `<span style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;padding:2px 6px;border-radius:4px;font-weight:800;font-size:11px;display:inline-block;">📚 ${qty} Parts</span>`
                : `<span style="font-family:'JetBrains Mono',monospace;color:#64748b;">${esc(meta.parts !== '' ? meta.parts : '1')}</span>`;

            return `
                <tr class="${rowClass}" data-book-id="${esc(book.id)}" onclick="openInvQaPromptById('${esc(book.id)}')" style="cursor:pointer;" title="Click row to open QA-style O–S Inspection">
                    <td style="white-space:nowrap;">${statusBadge}</td>
                    <td style="font-family:'JetBrains Mono',monospace;color:#64748b;font-weight:700;">${esc(meta.order || '—')}</td>
                    <td style="font-family:'JetBrains Mono',monospace;font-weight:800;color:#2563eb;">${esc(book.boxno || box || '—')}</td>
                    <td style="font-family:'JetBrains Mono',monospace;font-weight:800;color:#0f172a;">${esc(book.isbn || '—')}</td>
                    <td style="font-family:'JetBrains Mono',monospace;font-weight:800;color:#059669;">${esc(meta.issn || '—')}</td>
                    <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800;color:#0f172a;" title="${esc(book.title)}">${esc(book.title || 'Untitled Journal')}</td>
                    <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#475569;font-weight:600;" title="${esc(meta.publisher)}">${esc(meta.publisher || '—')}</td>
                    <td style="font-family:'JetBrains Mono',monospace;color:#475569;">${esc(meta.year || '—')}</td>
                    <td style="font-family:'JetBrains Mono',monospace;font-weight:700;color:#0f172a;">${esc(meta.volume || '—')}</td>
                    <td style="font-family:'JetBrains Mono',monospace;font-weight:700;color:#0f172a;">${esc(meta.issue || '—')}</td>
                    <td>${partsDisplay}</td>
                    <td style="text-align:center;">${formatInvQaCell(book.front_cover_image)}</td>
                    <td style="text-align:center;">${formatInvQaCell(book.back_cover_image)}</td>
                    <td style="text-align:center;">${formatInvQaCell(book.title_page_image)}</td>
                    <td style="text-align:center;">${formatInvQaCell(book.spine_image)}</td>
                    <td style="text-align:center;">${formatInvQaCell(book.edition_notice_image)}</td>
                    <td style="text-align:center;">${actionsHtml}</td>
                </tr>
            `;
        } else {
            // Compact View
            const metaPills = [];
            if (meta.issn) metaPills.push(`<span class="journal-meta-tag font-mono">ISSN: ${esc(meta.issn)}</span>`);
            if (meta.volume) metaPills.push(`<span class="journal-meta-tag font-bold">Vol: ${esc(meta.volume)}</span>`);
            if (meta.issue) metaPills.push(`<span class="journal-meta-tag font-bold">Issue: ${esc(meta.issue)}</span>`);
            if (qty > 1) metaPills.push(`<span class="journal-meta-tag font-bold" style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;">📚 ${qty} Parts</span>`);
            if (meta.year) metaPills.push(`<span class="journal-meta-tag">Year: ${esc(meta.year)}</span>`);
            if (meta.publisher) metaPills.push(`<span class="journal-meta-tag" style="max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Pub: ${esc(meta.publisher)}</span>`);

            return `
                <tr class="${rowClass}" data-book-id="${esc(book.id)}" onclick="openInvQaPromptById('${esc(book.id)}')" style="cursor:pointer;" title="Click row to open QA-style O–S Inspection">
                    <td style="white-space:nowrap;">${statusBadge}</td>
                    <td style="font-family:'JetBrains Mono',monospace;font-weight:800;color:#0f172a;">${esc(book.isbn)}</td>
                    <td>
                        <div style="font-weight:800;color:#0f172a;font-size:13px;line-height:1.35;">${esc(book.title || 'Untitled Journal')}</div>
                        ${metaPills.length > 0 ? `<div style="margin-top:3px;">${metaPills.join("")}</div>` : ""}
                    </td>
                    <td style="font-family:'JetBrains Mono',monospace;font-weight:800;color:#2563eb;">${esc(book.boxno || box)}</td>
                    <td style="text-align:center;">${actionsHtml}</td>
                </tr>
            `;
        }
    }).join("");
}

/* =========================================================
   PROGRESS TRACKER
   ========================================================= */
function updateProgress() {
    // 1. Title / ISBN row counts
    const totalRows = books.length;
    const okRows = books.filter(b => n(b.inventory_status) === DEFAULT_JOURNAL_OK_STATUS || n(b.inventory_status) === "Processable").length;
    const issueRows = books.filter(b => isJournalIssue(n(b.inventory_status))).length;
    const pendingRows = Math.max(0, totalRows - (okRows + issueRows));

    // 2. Physical book counts (Parts = Quantity of books)
    const totalBooks = books.reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const okBooks = books.filter(b => n(b.inventory_status) === DEFAULT_JOURNAL_OK_STATUS || n(b.inventory_status) === "Processable")
                         .reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const issueBooks = books.filter(b => isJournalIssue(n(b.inventory_status)))
                            .reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const accountedBooks = okBooks + issueBooks;
    const remainingBooks = Math.max(0, totalBooks - accountedBooks);
    const percent = totalBooks > 0 ? Math.min(100, Math.round((accountedBooks / totalBooks) * 100)) : 0;

    // Display Physical Quantity of Books in Main KPI values
    setText("expected", String(totalBooks));
    setText("scanned", String(okBooks));
    setText("issuesCount", String(issueBooks));
    setText("remaining", String(remainingBooks));
    setText("percent", `${percent}%`);

    // Display Title / ISBN count in Subtitles
    setText("expectedSub", `${totalRows} ${totalRows === 1 ? 'Title' : 'Titles'}`);
    setText("scannedSub", `${okRows} ${okRows === 1 ? 'Title' : 'Titles'}`);
    setText("issuesSub", `${issueRows} ${issueRows === 1 ? 'Title' : 'Titles'}`);
    setText("remainingSub", `${pendingRows} ${pendingRows === 1 ? 'Title' : 'Titles'}`);

    // Update Quick Filter Tab count badges (reflecting row counts in the table)
    setText("tabCountAll", `(${totalRows})`);
    setText("tabCountPending", `(${pendingRows})`);
    setText("tabCountOk", `(${okRows})`);
    setText("tabCountIssues", `(${issueRows})`);

    // Update live Scanned Counter Hero Card & Feed Header Pills
    setText("scannedCounter", String(okBooks));
    setText("boxTotalPill", String(totalBooks));
    const issuesPill = $("boxIssuesPill");
    if (issuesPill) {
        issuesPill.style.display = issueBooks > 0 ? "inline-flex" : "none";
        issuesPill.innerHTML = `🚩 Issues: <strong class="ml-0.5">${issueBooks}</strong>`;
    }

    const currentBoxEl = $("currentBox");
    if (currentBoxEl) {
        currentBoxEl.textContent = box ? `BOX ${box}` : "NOT ASSIGNED";
    }

    const pb = $("progressBar");
    if (pb) pb.style.width = `${percent}%`;

    const closeBtn = $("closeBoxBtn");
    if (closeBtn) closeBtn.disabled = totalRows === 0 || remainingBooks > 0;

    const nextBtn = $("nextBoxBtn");
    if (nextBtn) {
        const boxSel = $("boxSelect");
        const hasNext = boxSel && boxSel.selectedIndex >= 0 && boxSel.selectedIndex < boxSel.options.length - 1;
        nextBtn.disabled = totalRows === 0 || !hasNext;
    }

    const resetBoxBtn = $("resetCurrentJournalBoxBtn");
    if (resetBoxBtn) resetBoxBtn.disabled = totalRows === 0;

    const printBtn = $("printJournalBoxBtn");
    if (printBtn) printBtn.disabled = totalRows === 0;
    const printBooksBtn = $("printAllJournalSlipsBtn");
    if (printBooksBtn) printBooksBtn.disabled = totalRows === 0;
    const printSingleBtn = $("printSingleJournalSlipBtn");
    if (printSingleBtn) printSingleBtn.disabled = totalRows === 0;
}

function loadNextBox() {
    const sel = $("boxSelect");
    if (!sel || sel.options.length <= 1) {
        alert("No other boxes available in this lot.");
        return;
    }
    const curIdx = sel.selectedIndex;
    if (curIdx >= 0 && curIdx < sel.options.length - 1) {
        sel.selectedIndex = curIdx + 1;
        onBoxChange();
        loadBox();
    } else {
        alert("You have reached the last box in this lot!");
    }
}
window.loadNextBox = loadNextBox;

window.handleISBNKeydown = function(event) {
    if (event.key === "Enter") {
        event.preventDefault();
        scanISBN();
    }
};

/* =========================================================
   ZONE 2: SCANNER TERMINAL
   ========================================================= */
async function scanISBN() {
    if (busy) return;

    const input = $("isbnInput");
    const rawIsbn = n(input?.value);
    if (!rawIsbn) return;
    const cleanIsbn = rawIsbn.replace(/[-\s]/g, "");

    if (!project || !lot) {
        setNotice("Please select Project and Lot first.", "warn");
        setScanNotice("SELECT PROJECT & LOT", "warn");
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
        clearScanner();
        return;
    }

    busy = true;
    setScanNotice("IDENTIFYING JOURNAL...", "");

    try {
        let query = sb.from(JOURNAL_TABLE).select("*");
        if (cleanIsbn && cleanIsbn !== rawIsbn) {
            query = query.in("isbn", [rawIsbn, cleanIsbn]);
        } else {
            query = query.eq("isbn", rawIsbn);
        }

        let { data, error } = await query;
        if (error) throw error;

        // Fallback: dash-tolerant partial match
        if ((!data || data.length === 0) && cleanIsbn.length >= 7) {
            const { data: altData } = await sb
                .from(JOURNAL_TABLE)
                .select("*")
                .ilike("isbn", `%${cleanIsbn}%`)
                .limit(20);
            if (altData && altData.length > 0) data = altData;
        }

        clearScanner();

        // Case: Not found in database at all
        if (!data || data.length === 0) {
            updateLastScannedCard({
                isbn: rawIsbn,
                title: "Not Found in Manifest",
                boxno: "—",
                inventory_status: "NOT FOUND"
            }, "NOT FOUND");

            setNotice(`❌ UNKNOWN ITEM: Barcode "${rawIsbn}" not found in packing list.`, "bad");
            setScanNotice("🔴 NOT FOUND", "bad");
            if (typeof playInventoryBeep === "function") playInventoryBeep(false);
            return;
        }

        const normalizedProject = project.trim().toLowerCase();
        const normalizedLot = lot.trim().toLowerCase();

        const currentLotMatches = data.filter(
            r => n(r.project).toLowerCase() === normalizedProject &&
                 n(r.lotno).toLowerCase() === normalizedLot
        );

        const sameProjectOtherLots = data.filter(
            r => n(r.project).toLowerCase() === normalizedProject &&
                 n(r.lotno).toLowerCase() !== normalizedLot
        );

        const otherProjectRows = data.filter(
            r => n(r.project).toLowerCase() !== normalizedProject
        );

        // Case 1: Match found in current lot
        if (currentLotMatches.length > 0) {
            const pending = currentLotMatches.find(r => !isAccounted(r));
            const accounted = currentLotMatches.find(r => isAccounted(r));

            if (!pending && accounted) {
                updateLastScannedCard(accounted);

                setNotice(`⚠️ Already Scanned in Box "${accounted.boxno}" (Status: ${accounted.inventory_status}).`, "warn");
                setScanNotice("ALREADY ACCOUNTED", "warn");
                if (typeof playInventoryBeep === "function") playInventoryBeep(false);
                return;
            }

            const targetBook = pending || accounted;
            const targetBox = n(targetBook.boxno) || box;
            const qtyPart = getJournalQuantity(targetBook);

            // ALWAYS prompt Physical Verification modal for EVERY scanned journal:
            // Shows Print ISSN, Publication Year, Volume, Issue, Parts count, Journal Name, Publisher, Target Box.
            // Pressing Enter automatically confirms "OK for Scanning"; Hold buttons flag specific discrepancies.
            promptBoxConfirmation(targetBook, targetBox, qtyPart);
            return;
        }

        // Case 2: Wrong Lot
        if (sameProjectOtherLots.length > 0) {
            const row = sameProjectOtherLots[0];
            updateLastScannedCard(row, `Wrong Lot: ${row.lotno}`);

            setNotice(`🚨 WRONG LOT: Belongs to Lot "${row.lotno}" (Box ${row.boxno || '-'}). You selected Lot "${lot}".`, "bad");
            setScanNotice("🚨 WRONG LOT", "bad");
            if (typeof playInventoryBeep === "function") playInventoryBeep(false);
            return;
        }

        // Case 3: Other project
        if (otherProjectRows.length > 0) {
            const row = otherProjectRows[0];
            updateLastScannedCard(row, `Project: ${row.project}`);

            setNotice(`📢 Belongs to Project "${row.project}" (Lot: ${row.lotno}, Box: ${row.boxno || '-'}).`, "warn");
            setScanNotice(`📢 PROCESS IN ${row.project.toUpperCase()}`, "warn");
            if (typeof playInventoryBeep === "function") playInventoryBeep(false);
            return;
        }

        // Fallback not found
        updateLastScannedCard({
            isbn: rawIsbn,
            title: "Not in Current Lot",
            boxno: "—",
            inventory_status: "Not Found"
        }, "Not Found");

        setNotice(`❌ Barcode "${rawIsbn}" not found in current lot.`, "bad");
        setScanNotice("🔴 NOT FOUND", "bad");
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);

    } catch (e) {
        console.error("Scan error:", e);
        setNotice("Scan error: " + e.message, "bad");
        setScanNotice("SCAN ERROR", "bad");
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
    } finally {
        busy = false;
    }
}

function isSameBox(boxA, boxB) {
    if (!boxA || !boxB) return false;
    const a = n(boxA).toLowerCase().trim();
    const b = n(boxB).toLowerCase().trim();
    if (a === b) return true;
    const normA = a.replace(/^box[\s-_]*/i, "").trim();
    const normB = b.replace(/^box[\s-_]*/i, "").trim();
    if (normA && normA === normB) return true;
    const baseA = normA.split("/")[0].trim();
    const baseB = normB.split("/")[0].trim();
    return Boolean(baseA && baseA === baseB);
}

/**
 * Marks journal with DEFAULT STATUS: "Ok For Scanning"
 */
async function markJournalOk(book, targetBox) {
    const now = new Date().toISOString();
    const updatePayload = {
        inventory_status: DEFAULT_JOURNAL_OK_STATUS,
        inventory_user: userName(),
        inventory_date: now,
        updated_at: now
    };

    try {
        const { data: updatedData, error: updateErr } = await sb
            .from(JOURNAL_TABLE)
            .update(updatePayload)
            .eq("id", book.id)
            .select()
            .single();

        if (updateErr) throw updateErr;

        // If targetBox is different from active box, switch to it
        if (targetBox && !isSameBox(targetBox, box)) {
            box = targetBox;
            const boxSel = $("boxSelect");
            if (boxSel) boxSel.value = box;
            await loadBox(targetBox);
        } else {
            const local = books.find(b => b.id === book.id);
            if (local) Object.assign(local, updatedData || updatePayload);
            renderBooks();
            updateProgress();

            // Keep box_status in sync with physical book quantity
            const expectedCount = books.reduce((sum, b) => sum + getJournalQuantity(b), 0);
            const okCount = books.filter(b => n(b.inventory_status) === DEFAULT_JOURNAL_OK_STATUS || n(b.inventory_status) === "Processable")
                                 .reduce((sum, b) => sum + getJournalQuantity(b), 0);
            const issueCount = books.filter(b => isJournalIssue(n(b.inventory_status)))
                                    .reduce((sum, b) => sum + getJournalQuantity(b), 0);
            const remainingCount = Math.max(0, expectedCount - (okCount + issueCount));

            await sb.from("box_status").upsert(
                {
                    project: project,
                    lotno: lot,
                    boxno: targetBox,
                    expected: expectedCount,
                    scanned: okCount + issueCount,
                    remaining: remainingCount,
                    status: remainingCount === 0 ? "Completed" : "Ongoing",
                    updated_at: now
                },
                { onConflict: "project,lotno,boxno" }
            );
        }

        // Update all 14 fields on Zone 2's Last Scanned Item card
        const updatedBookObj = Object.assign({}, book, updatedData || updatePayload);
        updateLastScannedCard(updatedBookObj, DEFAULT_JOURNAL_OK_STATUS);

        const qty = getJournalQuantity(updatedBookObj);
        if (qty > 1) {
            setNotice(`✅ Multi-Part Journal (${qty} Parts / Books) verified in Box "${targetBox}".`, "ok");
            setScanNotice(`PUT IN BOX ${targetBox} — ${qty} BOOKS OK`, "ok");
        } else {
            setNotice(`✅ Journal verified in Box "${targetBox}" and marked "${DEFAULT_JOURNAL_OK_STATUS}".`, "ok");
            setScanNotice(`PUT IN BOX ${targetBox} — OK`, "ok");
        }
        if (typeof playInventoryBeep === "function") playInventoryBeep(true);

    } catch (e) {
        console.error("Error marking journal Ok:", e);
        setNotice("Error updating status: " + e.message, "bad");
        setScanNotice("UPDATE FAILED", "bad");
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
    }
}

/* =========================================================
   QA-STYLE JOURNAL INVENTORY INSPECTION PROMPT (COLUMNS O–S)
   Prompted on barcode scan or row click — OK / Fail (with notes)
   ========================================================= */
function openInvQaPromptById(bookId) {
    const book = books.find(b => String(b.id) === String(bookId));
    if (!book) return;
    promptBoxConfirmation(book, book.boxno || box, getJournalQuantity(book));
}

function promptBoxConfirmation(book, targetBox, qtyPart = 1) {
    pendingBoxConfirmBook = book;
    pendingBoxConfirmTargetBox = targetBox;
    pendingBoxConfirmQtyPart = qtyPart;

    const modal = $("boxConfirmModal");
    if (!modal) {
        markJournalOk(book, targetBox);
        return;
    }

    const isMulti = qtyPart >= 2;
    const meta = extractJournalMetadata(book);

    // Initialize O–S check states from existing record
    invQaModalState = {};
    INV_QA_CHECK_FIELDS.forEach(f => {
        invQaModalState[f.dbKey] = parseInvQaDbValueToState(book[f.dbKey]);
    });

    // 1. Header & Target Destination Carton
    setText("invQaModalProject", n(book.project || project) || "—");
    setText("invQaModalLot", n(book.lotno || lot) || "—");
    setText("invQaModalBox", n(targetBox || book.boxno || box) || "—");
    setText("boxConfirmTargetBox", targetBox ? `Box ${targetBox}` : "—");
    const switchNotice = $("boxConfirmSwitchNotice");
    if (switchNotice) {
        switchNotice.style.display = (box && targetBox && !isSameBox(box, targetBox)) ? "block" : "none";
    }

    // 2. Identification & Manifest Summary
    const cleanIsbn = n(book.isbn) || "—";
    setText("boxConfirmIsbn", cleanIsbn);
    setText("invQaModalIsbnCopyText", cleanIsbn);
    setText("boxConfirmTitle", book.title || "Untitled Journal");
    setText("verifyModalPublisher", meta.publisher || book.publisher || "—");
    setText("verifyModalOrder", meta.order || book.order_num || "—");
    setText("invQaModalCurrentStatus", n(book.inventory_status || book.status) || "Pending");

    // 3. Key Manifest Cells
    setText("verifyModalIssn", meta.issn || "N/A");
    setText("verifyModalYear", meta.year || "—");
    setText("verifyModalVolume", meta.volume || "—");
    setText("verifyModalIssue", meta.issue || "—");

    const partsStr = isMulti
        ? `${qtyPart} Parts`
        : (meta.parts ? `${meta.parts} Part(s)` : "1 Part");
    setText("verifyModalParts", partsStr);

    const multiBadge = $("boxConfirmMultiPartBadge");
    if (multiBadge) {
        multiBadge.style.display = isMulti ? "inline-block" : "none";
        if (isMulti) multiBadge.textContent = `${qtyPart} Physical Parts`;
    }

    const remarksEl = $("invQaModalRemarks");
    if (remarksEl) remarksEl.value = getCleanRemarks(book.remarks || "");
    const errEl = $("invQaModalError");
    if (errEl) {
        errEl.classList.add("hidden");
        errEl.textContent = "";
    }

    // 4. Render O–S Checklist Rows & Live Status Banner
    renderInvQaChecklistRows();
    updateInvQaAutoStatusBanner();

    // 5. Open Modal
    const savedWindowScrollY = window.scrollY || window.pageYOffset || 0;
    modal.classList.remove("hidden");
    modal.classList.add("active", "show");
    modal.hidden = false;
    modal.style.display = "flex";

    const innerDialog = modal.querySelector(".modal") || modal;
    innerDialog.scrollTop = 0;
    modal.scrollTop = 0;

    setTimeout(() => {
        const btn = $("boxConfirmYesBtn");
        if (btn) btn.focus({ preventScroll: true });
        innerDialog.scrollTop = 0;
        window.scrollTo({ top: savedWindowScrollY, behavior: "instant" });
    }, 50);
}

function renderInvQaChecklistRows() {
    const wrap = $("invQaChecklistRows");
    if (!wrap) return;

    const meta = pendingBoxConfirmBook ? extractJournalMetadata(pendingBoxConfirmBook) : {};

    wrap.innerHTML = INV_QA_CHECK_FIELDS.map(f => {
        const rowState = invQaModalState[f.dbKey] || createEmptyInvQaRowState();
        const state = rowState.state;
        const serialized = serializeInvQaRowState(rowState);

        let statusText = "⏳ Blank — Select OK or Hold";
        let statusCls = "text-amber-600";
        if (state === "OK") {
            statusText = "✓ Marked OK";
            statusCls = "text-emerald-600";
        } else if (state === "HOLD") {
            statusCls = "text-rose-600";
            statusText = serialized && serialized !== "Hold"
                ? `⚠️ ${esc(serialized)}`
                : "⚠️ Marked Hold — Select reason(s) & enter physical value below";
        }

        const fieldChoices = getInvQaHoldChoicesForField(f.dbKey);
        const holdPanelHtml = state === "HOLD" ? `
            <div class="pl-9 space-y-2">
                <div class="p-3 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2.5">
                    <div class="text-[10.5px] font-black uppercase tracking-wide text-rose-900">
                        Select Hold Reason(s) for Col ${f.col}:
                    </div>
                    <div class="grid grid-cols-2 gap-1.5">
                        ${fieldChoices.map(c => {
                            const r = rowState.reasons[c.key] || { selected: false, val: "" };
                            const activeCls = r.selected
                                ? "bg-rose-600 text-white border-rose-700 shadow-xs"
                                : "bg-white text-slate-700 border-slate-300 hover:bg-rose-50";
                            const spanCls = c.key === "no_copyrights" ? "col-span-2" : "";
                            return `
                                <button
                                    type="button"
                                    onclick="toggleInvQaHoldChoice('${f.dbKey}','${c.key}')"
                                    class="${spanCls} px-2.5 py-1.5 rounded-lg border text-[11px] font-extrabold text-left transition flex items-center gap-1.5 cursor-pointer ${activeCls}"
                                >
                                    <span>${r.selected ? "✓" : "○"}</span>
                                    <span>${esc(c.label)}</span>
                                </button>
                            `;
                        }).join("")}
                    </div>
                    ${fieldChoices.filter(c => rowState.reasons[c.key]?.selected && c.requiresInput !== false).map(c => {
                        const r = rowState.reasons[c.key];
                        const origVal = n(meta[c.metaKey] || pendingBoxConfirmBook?.[c.metaKey]) || "—";
                        return `
                            <div class="bg-white border border-rose-200 rounded-lg p-2 space-y-1">
                                <div class="flex items-center justify-between gap-2">
                                    <label for="invQaCorrect_${f.dbKey}_${c.key}" class="text-[10.5px] font-black text-rose-900 m-0">
                                        ${esc(c.inputLabel)} <span class="text-rose-600">*</span>
                                    </label>
                                    <span class="text-[10px] text-slate-500 font-semibold">Manifest: <strong class="font-mono text-rose-700">${esc(origVal)}</strong></span>
                                </div>
                                <input
                                    type="text"
                                    id="invQaCorrect_${f.dbKey}_${c.key}"
                                    value="${esc(r.val)}"
                                    oninput="onInvQaCorrectValInput('${f.dbKey}','${c.key}', this.value)"
                                    placeholder="${esc(c.placeholder)}"
                                    class="qa-input w-full h-8 px-2.5 rounded-lg border border-rose-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                >
                            </div>
                        `;
                    }).join("")}
                </div>
            </div>
        ` : "";

        return `
            <div class="py-2.5 space-y-2">
                <div class="flex items-center justify-between gap-3">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <span class="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-900 font-mono font-black text-xs flex items-center justify-center shrink-0">${f.col}</span>
                        <div class="min-w-0">
                            <div class="text-xs sm:text-sm font-extrabold text-slate-800 qa-text-main truncate">${esc(f.label)}</div>
                            <div id="invQaRowStatus_${f.dbKey}" class="text-[10px] font-bold ${statusCls} truncate">${statusText}</div>
                        </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button type="button" onclick="setInvQaFieldVal('${f.dbKey}','OK')" class="qa-yn-btn btn-y ${state === "OK" ? "active" : ""}">OK</button>
                        <button type="button" onclick="setInvQaFieldVal('${f.dbKey}','HOLD')" class="qa-yn-btn btn-n ${state === "HOLD" ? "active" : ""}">Hold</button>
                    </div>
                </div>
                ${holdPanelHtml}
            </div>
        `;
    }).join("");
}

function setInvQaFieldVal(dbKey, val) {
    if (!invQaModalState[dbKey]) invQaModalState[dbKey] = createEmptyInvQaRowState();
    if (val === "OK") {
        invQaModalState[dbKey] = createEmptyInvQaRowState();
        invQaModalState[dbKey].state = "OK";
    } else if (val === "HOLD") {
        invQaModalState[dbKey].state = "HOLD";
    } else {
        invQaModalState[dbKey] = createEmptyInvQaRowState();
    }
    renderInvQaChecklistRows();
    updateInvQaAutoStatusBanner();
    const errEl = $("invQaModalError");
    if (errEl) errEl.classList.add("hidden");
}

function toggleInvQaHoldChoice(dbKey, choiceKey) {
    if (!invQaModalState[dbKey]) invQaModalState[dbKey] = createEmptyInvQaRowState();
    invQaModalState[dbKey].state = "HOLD";
    const entry = invQaModalState[dbKey].reasons[choiceKey];
    if (!entry) return;
    entry.selected = !entry.selected;
    if (!entry.selected) entry.val = "";

    renderInvQaChecklistRows();
    updateInvQaAutoStatusBanner();
    const errEl = $("invQaModalError");
    if (errEl) errEl.classList.add("hidden");

    if (entry.selected) {
        const inp = $(`invQaCorrect_${dbKey}_${choiceKey}`);
        if (inp) inp.focus();
    }
}

function onInvQaCorrectValInput(dbKey, choiceKey, val) {
    if (!invQaModalState[dbKey]?.reasons?.[choiceKey]) return;
    invQaModalState[dbKey].reasons[choiceKey].val = String(val ?? "");
    const statusEl = $(`invQaRowStatus_${dbKey}`);
    if (statusEl) {
        const serialized = serializeInvQaRowState(invQaModalState[dbKey]);
        statusEl.textContent = serialized && serialized !== "Hold"
            ? `⚠️ ${serialized}`
            : "⚠️ Marked Hold — Select reason(s) & enter physical value below";
    }
    const errEl = $("invQaModalError");
    if (errEl) errEl.classList.add("hidden");
}

function setAllInvQaChecks(val) {
    INV_QA_CHECK_FIELDS.forEach(f => {
        const rowState = createEmptyInvQaRowState();
        if (val === "OK" || val === "Y") rowState.state = "OK";
        invQaModalState[f.dbKey] = rowState;
    });
    renderInvQaChecklistRows();
    updateInvQaAutoStatusBanner();
    const errEl = $("invQaModalError");
    if (errEl) errEl.classList.add("hidden");
}

function clearAllInvQaChecks() {
    setAllInvQaChecks("");
}

function updateInvQaAutoStatusBanner() {
    const banner = $("invQaAutoStatusBanner");
    if (!banner) return;

    const states = INV_QA_CHECK_FIELDS.map(f => (invQaModalState[f.dbKey]?.state || ""));
    const blankCount = states.filter(s => s === "").length;
    const holdCount = states.filter(s => s === "HOLD").length;

    if (blankCount > 0) {
        banner.className = "p-3.5 rounded-2xl border-2 text-center font-black text-sm transition bg-amber-50 border-amber-300 text-amber-900";
        banner.textContent = `⏳ PENDING — ${blankCount} of 5 checks (Columns O–S) still blank`;
    } else if (holdCount > 0) {
        banner.className = "p-3.5 rounded-2xl border-2 text-center font-black text-sm transition bg-rose-50 border-rose-300 text-rose-800";
        banner.textContent = `⚠️ HOLD — ${holdCount} of 5 checks on Hold (Hold Status + Physical value will save to Hold Reasons)`;
    } else {
        banner.className = "p-3.5 rounded-2xl border-2 text-center font-black text-sm transition bg-emerald-50 border-emerald-400 text-emerald-800";
        banner.textContent = `✅ OK FOR SCANNING — All 5 checks (Columns O–S) marked OK`;
    }
}

function copyInvQaIsbn() {
    const isbnText = n($("invQaModalIsbnCopyText")?.textContent || pendingBoxConfirmBook?.isbn);
    if (!isbnText || isbnText === "—") return;
    navigator.clipboard?.writeText(isbnText);
    const btn = $("btnCopyInvQaIsbn");
    if (btn) {
        const orig = btn.innerHTML;
        btn.innerHTML = "✅ Copied!";
        setTimeout(() => { btn.innerHTML = orig; }, 1400);
    }
}

async function saveInvQaInspectionResult() {
    if (!pendingBoxConfirmBook) {
        closeBoxConfirmModal(false);
        return;
    }

    const errEl = $("invQaModalError");
    const showErr = (msg) => {
        if (errEl) {
            errEl.textContent = msg;
            errEl.classList.remove("hidden");
        } else {
            alert(msg);
        }
    };

    const missingCols = [];
    const missingChoices = [];
    const missingCorrectVals = [];
    const holdReasonWithPhysicalParts = [];
    const uniqueHoldReasons = new Set();

    INV_QA_CHECK_FIELDS.forEach(f => {
        const rowState = invQaModalState[f.dbKey] || createEmptyInvQaRowState();
        if (!rowState.state) {
            missingCols.push(`${f.col} (${f.label})`);
        } else if (rowState.state === "HOLD") {
            const fieldChoices = getInvQaHoldChoicesForField(f.dbKey);
            const chosen = fieldChoices.filter(c => rowState.reasons[c.key]?.selected);
            if (chosen.length === 0) {
                missingChoices.push(`Col ${f.col} (${f.label})`);
            } else {
                chosen.forEach(c => {
                    const loc = f.shortLabel || f.label;
                    if (c.requiresInput === false) {
                        uniqueHoldReasons.add(c.label);
                        const entry = `${loc}: Hold - ${c.label}`;
                        if (!holdReasonWithPhysicalParts.includes(entry)) {
                            holdReasonWithPhysicalParts.push(entry);
                        }
                    } else {
                        const physicalVal = n(rowState.reasons[c.key]?.val);
                        if (!physicalVal) {
                            missingCorrectVals.push(`Col ${f.col}: ${c.inputLabel}`);
                        } else {
                            uniqueHoldReasons.add(c.label);
                            const entry = `${loc}: Hold - ${c.label} (Physical: ${physicalVal})`;
                            if (!holdReasonWithPhysicalParts.includes(entry)) {
                                holdReasonWithPhysicalParts.push(entry);
                            }
                        }
                    }
                });
            }
        }
    });

    if (missingCols.length > 0) {
        showErr(`Please select OK or Hold for all 5 checks (Columns O–S). Missing: ${missingCols.join(", ")}`);
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
        return;
    }
    if (missingChoices.length > 0) {
        showErr(`Please select at least one Hold reason (Incorrect ISSN, Volume, Issue, Publication Year, Publisher, or Mismatch Title) for: ${missingChoices.join(", ")}`);
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
        return;
    }
    if (missingCorrectVals.length > 0) {
        showErr(`Please enter the required physical value for: ${missingCorrectVals.join(" | ")}`);
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
        return;
    }

    const book = pendingBoxConfirmBook;
    const targetBox = pendingBoxConfirmTargetBox || book.boxno || box;
    const hasHold = holdReasonWithPhysicalParts.length > 0;
    const holdStatusStr = hasHold ? `Hold - ${Array.from(uniqueHoldReasons).join(", ")}` : DEFAULT_JOURNAL_OK_STATUS;
    const holdReasonsWithPhysicalStr = holdReasonWithPhysicalParts.join(" | ");
    // Additional Remarks is strictly manual user comments (NOT automated)
    const manualUserRemarks = n($("invQaModalRemarks")?.value) || null;
    const now = new Date().toISOString();

    const saveBtn = $("btnSaveInvQa");
    if (saveBtn) saveBtn.disabled = true;

    const corePayload = {
        inventory_status: holdStatusStr,
        status: holdStatusStr,
        issue_type: hasHold ? holdStatusStr : null,
        issue_reason: hasHold ? holdReasonsWithPhysicalStr : null,
        remarks: manualUserRemarks,
        inventory_user: userName(),
        inventory_date: now,
        updated_at: now
    };

    const oToSPayload = {};
    INV_QA_CHECK_FIELDS.forEach(f => {
        oToSPayload[f.dbKey] = serializeInvQaRowState(invQaModalState[f.dbKey]);
    });

    try {
        let updatedRow = null;
        let schemaWarn = false;

        const { data, error } = await sb
            .from(JOURNAL_TABLE)
            .update({ ...corePayload, ...oToSPayload })
            .eq("id", book.id)
            .select()
            .single();

        if (error) {
            const msg = String(error.message || "").toLowerCase();
            if (error.code === "PGRST204" || error.code === "42703" || msg.includes("column") || msg.includes("schema cache")) {
                schemaWarn = true;
                const { data: fallbackData, error: fallbackErr } = await sb
                    .from(JOURNAL_TABLE)
                    .update(corePayload)
                    .eq("id", book.id)
                    .select()
                    .single();
                if (fallbackErr) throw fallbackErr;
                updatedRow = { ...(fallbackData || {}), ...oToSPayload };
            } else {
                throw error;
            }
        } else {
            updatedRow = data;
        }

        // Switch box if cross-box scan
        if (targetBox && !isSameBox(targetBox, box)) {
            box = targetBox;
            const boxSel = $("boxSelect");
            if (boxSel) boxSel.value = box;
            await loadBox(targetBox);
        } else {
            const local = books.find(b => String(b.id) === String(book.id));
            if (local) Object.assign(local, updatedRow || { ...corePayload, ...oToSPayload });
            renderBooks();
            updateProgress();
        }

        await syncJournalBoxStatus(targetBox);

        const updatedBookObj = Object.assign({}, book, updatedRow || { ...corePayload, ...oToSPayload });
        updateLastScannedCard(updatedBookObj, holdStatusStr);

        closeBoxConfirmModal(true);

        if (hasHold) {
            const suffix = schemaWarn ? " (Run sql/add_journal_inventory_o_to_s_columns.sql to persist O–S columns)" : "";
            setNotice(`⚠️ ${holdReasonsWithPhysicalStr}${suffix}`, "warn");
            setScanNotice(`HOLD SAVED`, "warn");
            if (typeof playInventoryBeep === "function") playInventoryBeep(false);
        } else {
            const suffix = schemaWarn ? " (Run sql/add_journal_inventory_o_to_s_columns.sql to persist O–S columns)" : "";
            setNotice(`✅ All O–S checks OK — Marked "${DEFAULT_JOURNAL_OK_STATUS}" in Box "${targetBox}".${suffix}`, "ok");
            setScanNotice(`PUT IN BOX ${targetBox} — OK FOR SCANNING`, "ok");
            if (typeof playInventoryBeep === "function") playInventoryBeep(true);
        }
    } catch (e) {
        console.error("Error saving O–S inspection:", e);
        showErr("Failed to save inspection: " + (e.message || e));
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
    } finally {
        if (saveBtn) saveBtn.disabled = false;
        clearScanner();
    }
}

async function confirmJournalVerificationOk() {
    setAllInvQaChecks("OK");
    await saveInvQaInspectionResult();
}
/**
 * Synchronizes the box_status summary table
 */
async function syncJournalBoxStatus(targetBox) {
    const boxToSync = n(targetBox || box);
    if (!boxToSync || !project || !lot) return;

    const now = new Date().toISOString();
    let targetRows = (boxToSync === n(box) && Array.isArray(books) && books.length > 0) ? books : null;

    // If syncing a different box (e.g. cross-box scan) or books array isn't loaded yet, fetch authoritative rows from DB
    if (!targetRows) {
        try {
            targetRows = await fetchAllRows(JOURNAL_TABLE, "id,inventory_status,status,parts,quantity_part,remarks", [
                { type: "eq", column: "project", value: project },
                { type: "eq", column: "lotno", value: lot },
                { type: "eq", column: "boxno", value: boxToSync }
            ]);
        } catch (fetchErr) {
            console.warn("Could not fetch target box rows for box_status sync:", fetchErr);
            return;
        }
    }

    if (!targetRows || targetRows.length === 0) return;

    const expectedCount = targetRows.reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const okCount = targetRows.filter(b => {
        const st = n(b.inventory_status || b.status).toLowerCase();
        return st === DEFAULT_JOURNAL_OK_STATUS.toLowerCase() || st === "ok for scanning" || st === "processable";
    }).reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const issueCount = targetRows.filter(b => isJournalIssue(n(b.inventory_status || b.status)))
                                 .reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const scannedTotal = okCount + issueCount;
    const remainingCount = Math.max(0, expectedCount - scannedTotal);
    const isTrulyDone = expectedCount > 0 && remainingCount === 0;

    try {
        await sb.from("box_status").upsert(
            {
                project: project,
                lotno: lot,
                boxno: boxToSync,
                expected: expectedCount,
                scanned: scannedTotal,
                remaining: remainingCount,
                status: isTrulyDone ? "Completed" : "Ongoing",
                completed_at: isTrulyDone ? now : null,
                updated_at: now
            },
            { onConflict: "project,lotno,boxno" }
        );
    } catch (err) {
        console.warn("Error syncing box_status:", err);
    }
}

/**
 * Opens the Full SOP 12-Check Modal from the Verification Modal
 */
function openFullSopFromVerifyModal() {
    const book = pendingBoxConfirmBook;
    closeBoxConfirmModal(false);
    if (book) {
        openJournalIssueModal(book.id);
    }
}

function closeBoxConfirmModal(confirmed = false) {
    const savedWindowScrollY = window.scrollY || window.pageYOffset || 0;
    const modal = $("boxConfirmModal");
    if (modal) {
        modal.classList.remove("active", "show");
        modal.classList.add("hidden");
        modal.hidden = true;
        modal.style.display = "none";
    }
    invQaModalState = {};
    if (!confirmed) {
        pendingBoxConfirmBook = null;
        pendingBoxConfirmTargetBox = null;
        pendingBoxConfirmQtyPart = 1;
        clearScanner();
    }
    setTimeout(() => {
        const input = $("isbnInput");
        if (input) {
            input.focus({ preventScroll: true });
            input.select();
        }
        window.scrollTo({ top: savedWindowScrollY, behavior: "instant" });
    }, 50);
}

async function confirmPutInBox(confirmed) {
    if (!confirmed || !pendingBoxConfirmBook) {
        closeBoxConfirmModal(false);
        return;
    }
    await confirmJournalVerificationOk();
}

function flagIncompleteFromBoxConfirm() {
    if (pendingBoxConfirmBook) openJournalIssueModal(pendingBoxConfirmBook.id);
}

window.openInvQaPromptById = openInvQaPromptById;
window.promptBoxConfirmation = promptBoxConfirmation;
window.renderInvQaChecklistRows = renderInvQaChecklistRows;
window.setInvQaFieldVal = setInvQaFieldVal;
window.toggleInvQaHoldChoice = toggleInvQaHoldChoice;
window.onInvQaCorrectValInput = onInvQaCorrectValInput;
window.setAllInvQaChecks = setAllInvQaChecks;
window.clearAllInvQaChecks = clearAllInvQaChecks;
window.updateInvQaAutoStatusBanner = updateInvQaAutoStatusBanner;
window.copyInvQaIsbn = copyInvQaIsbn;
window.saveInvQaInspectionResult = saveInvQaInspectionResult;
window.confirmJournalVerificationOk = confirmJournalVerificationOk;
window.syncJournalBoxStatus = syncJournalBoxStatus;
window.openFullSopFromVerifyModal = openFullSopFromVerifyModal;
window.flagIncompleteFromBoxConfirm = flagIncompleteFromBoxConfirm;
window.confirmPutInBox = confirmPutInBox;
window.closeBoxConfirmModal = closeBoxConfirmModal;

/* =========================================================
   QUICK STATUS CHANGE & ISSUE FLAGGING
   ========================================================= */
async function quickStatusChange(bookId, newStatus) {
    if (!newStatus) return;
    const book = books.find(b => String(b.id) === String(bookId));
    if (!book) return;

    const now = new Date().toISOString();
    const updatePayload = {
        inventory_status: newStatus,
        inventory_user: userName(),
        inventory_date: now,
        updated_at: now
    };

    if (newStatus !== DEFAULT_JOURNAL_OK_STATUS && newStatus !== "Processable") {
        updatePayload.issue_type = newStatus;
    } else {
        updatePayload.issue_type = null;
        updatePayload.issue_reason = null;
    }

    try {
        const { error } = await sb
            .from(JOURNAL_TABLE)
            .update(updatePayload)
            .eq("id", book.id);

        if (error) throw error;

        Object.assign(book, updatePayload);
        renderBooks();
        updateProgress();
        updateLastScannedCard(book, newStatus);

        if (newStatus === DEFAULT_JOURNAL_OK_STATUS) {
            setNotice(`✅ Journal "${book.title}" set to "${DEFAULT_JOURNAL_OK_STATUS}".`, "ok");
            if (typeof playInventoryBeep === "function") playInventoryBeep(true);
        } else {
            setNotice(`⚠️ Journal "${book.title}" flagged as "${newStatus}".`, "warn");
            if (typeof playInventoryBeep === "function") playInventoryBeep(false);
        }
    } catch (e) {
        console.error("Error updating journal status:", e);
        alert("Failed to update status: " + e.message);
    }
}

/* =========================================================
   DETAIL INSPECTOR ALIASES (FORWARDED TO INSPECTION CHECKLIST)
   ========================================================= */
function openDetailModal(bookId) {
    if (bookId) openJournalIssueModal(bookId);
}

function closeDetailModal() {
    closeIssueModal();
}

function updateDetailModalStatus(newStatus) {
    if (currentIssueBook) quickStatusChange(currentIssueBook.id, newStatus);
}

function openIssueFromDetailModal() {}

/* =========================================================
   JOURNAL PHYSICAL INSPECTION & QUALITY CHECKLIST CONTROLLER
   Official Hardcopy Inspection SOP (12 Checks • 9 Dispositions)
   ========================================================= */

const INSPECTION_CHECK_IDS = [
    "chk_title_match",
    "chk_vol_issue",
    "chk_year_isbn",
    "chk_publisher",
    "chk_repro_signs",
    "chk_authenticity",
    "chk_duplicate_records",
    "chk_not_scanned",
    "chk_pages_complete",
    "chk_covers_intact",
    "chk_no_folded_stuck",
    "chk_no_water_mold"
];

let currentInspectionChecks = {};

function resetInspectionChecks() {
    currentInspectionChecks = {};
    INSPECTION_CHECK_IDS.forEach(id => {
        const row = document.querySelector(`[data-check-id="${id}"]`);
        if (row) {
            row.querySelectorAll(".chk-toggle-btn").forEach(btn => btn.classList.remove("active"));
        }
    });
}

function passAllInspectionChecks() {
    INSPECTION_CHECK_IDS.forEach(id => {
        setCheckItem(id, "pass");
    });
    const sel = $("journalStatusSelect");
    if (sel) {
        sel.value = "OK for Scanning";
        onFinalDispositionChanged("OK for Scanning");
    }
}

function setCheckItem(checkId, status, failDisposition = null) {
    currentInspectionChecks[checkId] = status;

    const row = document.querySelector(`[data-check-id="${checkId}"]`);
    if (row) {
        const passBtn = row.querySelector(".chk-toggle-btn.pass");
        const failBtn = row.querySelector(".chk-toggle-btn.fail");

        if (status === "pass") {
            passBtn?.classList.add("active");
            failBtn?.classList.remove("active");
        } else if (status === "fail") {
            failBtn?.classList.add("active");
            passBtn?.classList.remove("active");
        }
    }

    // Auto-update Final Disposition if failing a critical check
    if (status === "fail" && failDisposition) {
        const sel = $("journalStatusSelect");
        if (sel) {
            sel.value = failDisposition;
            onFinalDispositionChanged(failDisposition);
        }
    } else if (status === "pass") {
        // If all checks are now pass, set disposition to OK for Scanning
        const allPass = INSPECTION_CHECK_IDS.every(id => currentInspectionChecks[id] === "pass");
        if (allPass) {
            const sel = $("journalStatusSelect");
            if (sel) {
                sel.value = "OK for Scanning";
                onFinalDispositionChanged("OK for Scanning");
            }
        }
    }
}

function onFinalDispositionChanged(val) {
    const badge = $("dispositionBadge");
    if (!badge) return;

    if (val === "OK for Scanning" || val === "Ok For Scanning") {
        badge.textContent = "Verified OK";
        badge.style.background = "#ecfdf5";
        badge.style.color = "#059669";
    } else if (val.includes("Hold")) {
        badge.textContent = "Action: On Hold";
        badge.style.background = "#eff6ff";
        badge.style.color = "#2563eb";
    } else {
        badge.textContent = "Action: Flagged Issue";
        badge.style.background = "#fff1f2";
        badge.style.color = "#e11d48";
    }
}

function openInspectionGuidelinesModal() {
    const modal = $("inspectionGuidelinesModal");
    if (modal) {
        modal.hidden = false;
        modal.style.display = "flex";
    }
}

function closeInspectionGuidelinesModal() {
    const modal = $("inspectionGuidelinesModal");
    if (modal) {
        modal.hidden = true;
        modal.style.display = "none";
    }
}

function openJournalIssueModal(bookId) {
    currentIssueBook = books.find(b => String(b.id) === String(bookId));
    if (!currentIssueBook) {
        console.error(`Cannot edit journal ${bookId}: it is not present in the loaded box.`);
        setNotice("Unable to open journal editor: record is not in the loaded box.", "bad");
        return;
    }

    const meta = extractJournalMetadata(currentIssueBook);

    // 1. Populate Journal Identification Table (10 fields)
    setText("chkIssn", meta.issn || "—");
    setText("chkVolume", meta.volume || "—");
    setText("chkIsbn", currentIssueBook.isbn || "—");
    setText("chkYear", meta.year || "—");
    setText("chkTitle", currentIssueBook.title || "Untitled Journal");
    setText("chkLotBox", `${currentIssueBook.lotno || lot} / ${currentIssueBook.boxno || box}`);
    setText("chkIssue", meta.issue || "—");
    setText("chkPublisher", meta.publisher || "—");
    setText("chkParts", meta.parts !== "" ? meta.parts : "0");

    const physicalTitleInput = $("inventoryPhysicalTitleInput");
    if (physicalTitleInput) {
        physicalTitleInput.value = currentIssueBook.physical_title || "";
    }

    const imgInput = $("chkImagePath");
    if (imgInput) {
        imgInput.value = meta.image_path || "";
    }

    // 2. Populate Checklist Buttons
    resetInspectionChecks();
    if (meta.inspection_checks && typeof meta.inspection_checks === "object") {
        Object.keys(meta.inspection_checks).forEach(cid => {
            setCheckItem(cid, meta.inspection_checks[cid]);
        });
    }

    // 3. Final Disposition Dropdown Selection
    const sel = $("journalStatusSelect");
    if (sel) {
        const currentSt = n(currentIssueBook.inventory_status || currentIssueBook.status);
        if (JOURNAL_FINAL_DISPOSITIONS.includes(currentSt)) {
            sel.value = currentSt;
        } else if (currentSt === DEFAULT_JOURNAL_OK_STATUS || currentSt === "Ok For Scanning" || currentSt === "Processable") {
            sel.value = "OK for Scanning";
        } else if (currentSt.startsWith("Counterfeit")) {
            sel.value = "Counterfeit / Authenticity or Provenance Unverified";
        } else if (currentSt.startsWith("Duplicate")) {
            sel.value = "Duplicate";
        } else if (currentSt.startsWith("Damaged") || currentSt.startsWith("Unscannable")) {
            sel.value = "Damaged / Incomplete / Unscannable";
        } else if (currentSt.startsWith("Incorrect")) {
            sel.value = "Incorrect / Not an Approved Title";
        } else if (currentSt.startsWith("On Hold")) {
            sel.value = "On Hold — For Review";
        } else if (currentSt.startsWith("Incomplete Part")) {
            sel.value = "Incomplete Part Set – No part number listed in the packing list but with part number in the physical copy";
        } else if (currentSt.startsWith("Excess")) {
            sel.value = "Excess – Physical copy received but not listed in the packing list and ILMS.";
        } else if (currentSt.startsWith("Others")) {
            sel.value = "Others – Physical copy received but not found in ILMS.";
        } else {
            sel.value = "OK for Scanning";
        }
        onFinalDispositionChanged(sel.value);
    }

    // 4. Remarks Input
    const remarksInput = $("inventoryRemarksInput");
    if (remarksInput) {
        remarksInput.value = meta.remarks_ph || currentIssueBook.issue_reason || "";
    }

    const modal = $("issueModal");
    if (modal) {
        modal.classList.remove("hidden");
        modal.hidden = false;
        modal.style.display = "flex";
    }
}

function closeIssueModal() {
    const modal = $("issueModal");
    if (modal) {
        modal.hidden = true;
        modal.style.display = "none";
    }
    currentIssueBook = null;
    clearScanner();
}

async function markModalAsQuickOk() {
    passAllInspectionChecks();
    await saveJournalIssue();
}

async function saveJournalIssue() {
    if (!currentIssueBook) return;
    const bookToSave = currentIssueBook;

    const statusVal = n($("journalStatusSelect")?.value) || DEFAULT_JOURNAL_OK_STATUS;
    const remarksVal = n($("inventoryRemarksInput")?.value);
    const physicalTitleVal = n($("inventoryPhysicalTitleInput")?.value);
    const imagePathVal = n($("chkImagePath")?.value);
    const now = new Date().toISOString();

    const isOk = statusVal === "OK for Scanning" || statusVal === "Ok For Scanning" || statusVal === "Processable";

    // Format new remarks preserving metadata + image_path + checklist
    const meta = extractJournalMetadata(currentIssueBook);
    const formattedRemarks = formatJournalRemarks(meta, remarksVal, {
        image_path: imagePathVal,
        inspection_checks: currentInspectionChecks
    });

    const updatePayload = {
        inventory_status: statusVal,
        issue_type: isOk ? null : statusVal,
        issue_reason: remarksVal || null,
        remarks: formattedRemarks,
        physical_title: physicalTitleVal || null,
        inventory_user: userName(),
        inventory_date: now,
        updated_at: now
    };

    try {
        const { error } = await sb
            .from(JOURNAL_TABLE)
            .update(updatePayload)
            .eq("id", bookToSave.id);

        if (error) throw error;

        Object.assign(bookToSave, updatePayload);
        closeIssueModal();
        renderBooks();
        updateProgress();
        updateLastScannedCard(bookToSave, statusVal);

        if (isOk) {
            setNotice(`✅ Inspection passed: "${bookToSave.title}" marked "${statusVal}".`, "ok");
            if (typeof playInventoryBeep === "function") playInventoryBeep(true);
        } else {
            setNotice(`⚠️ Inspection recorded: "${bookToSave.title}" flagged as "${statusVal}".`, "warn");
            if (typeof playInventoryBeep === "function") playInventoryBeep(false);
        }
    } catch (e) {
        console.error("Error saving inspection issue:", e);
        alert("Failed to save inspection record: " + e.message);
    }
}

/* =========================================================
   COMPLETE BOX
   ========================================================= */
async function completeBox() {
    if (!project || !lot || !box) return;

    const unAccounted = books.filter(b => !isAccounted(b));
    const unAccountedBooks = unAccounted.reduce((sum, b) => sum + getJournalQuantity(b), 0);
    if (unAccounted.length > 0) {
        if (!confirm(`Warning: There are ${unAccountedBooks} remaining books (${unAccounted.length} titles) not yet verified in this box.\n\nDo you still want to complete this box?`)) {
            return;
        }
    } else {
        if (!confirm(`Are you sure you want to mark Box "${box}" as COMPLETE?`)) {
            return;
        }
    }

    const now = new Date().toISOString();
    const totalBooks = books.reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const okCount = books.filter(b => n(b.inventory_status) === DEFAULT_JOURNAL_OK_STATUS || n(b.inventory_status) === "Processable")
                         .reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const issueCount = books.filter(b => isJournalIssue(n(b.inventory_status)))
                            .reduce((sum, b) => sum + getJournalQuantity(b), 0);

    try {
        const { error } = await sb.from("box_status").upsert(
            {
                project: project,
                lotno: lot,
                boxno: box,
                expected: totalBooks,
                scanned: okCount + issueCount,
                remaining: Math.max(0, totalBooks - (okCount + issueCount)),
                status: "Completed",
                updated_at: now
            },
            { onConflict: "project,lotno,boxno" }
        );

        if (error) throw error;

        alert(`✅ Box "${box}" has been marked as Completed!`);
        setNotice(`Box "${box}" completed successfully!`, "ok");
        box = "";
        // Keep user's chosen scanner hardware intact — do not wipe out their Ricoh/Canon or IBML choice
        if (typeof updateScannerHardwareBadge === "function") {
            updateScannerHardwareBadge();
        }
        resetStats();
        setBoxSetupVisibility(true); // Show box setup controls again for the next box
        await onLotChange(); // Reload boxes list with completed tag
    } catch (e) {
        console.error("Error completing box:", e);
        alert("Failed to complete box: " + e.message);
    }
}

/* =========================================================
   ZONE 1: RESET CURRENT JOURNAL BOX (RETURN ALL TO PENDING)
   ========================================================= */
async function confirmResetCurrentJournalBox() {
    if (!project || !lot || !box) {
        alert("Please select and load a Journal Box first.");
        return;
    }

    const confirmMsg =
        `⚠️ RESET JOURNAL BOX "${box}"?\n\n` +
        `Project: ${project}\n` +
        `Lot: ${lot}\n` +
        `Box: ${box}\n` +
        `Total Journals: ${books.length}\n\n` +
        `What will happen:\n` +
        `1. All journals in this box will return to "Pending" status.\n` +
        `2. Operator tags and scan dates will be cleared.\n` +
        `3. Box completion will be reset back to Ongoing (0 scanned).\n\n` +
        `Are you sure you want to reset Box "${box}"?`;

    if (!confirm(confirmMsg)) return;

    const resetBtn = $("resetCurrentJournalBoxBtn");
    if (resetBtn) {
        resetBtn.disabled = true;
        resetBtn.innerHTML = `<span>⏳ Resetting...</span>`;
    }

    try {
        setNotice(`⏳ Resetting Box "${box}" in database...`, "ok");
        const now = new Date().toISOString();

        // 1. Reset all journals in this box in journal_packing_list
        const { error: plErr } = await sb
            .from("journal_packing_list")
            .update({
                inventory_status: "Pending",
                status: "Pending",
                inventory_user: null,
                inventory_date: null,
                issue_type: null,
                issue_reason: null,
                updated_at: now
            })
            .eq("project", project)
            .eq("lotno", lot)
            .eq("boxno", box);

        if (plErr) throw plErr;

        // 2. Reset box_status entry to Ongoing
        try {
            const totalBooks = books.reduce((sum, b) => sum + getJournalQuantity(b), 0);
            await sb.from("box_status").upsert({
                project: project,
                lotno: lot,
                boxno: box,
                expected: totalBooks,
                scanned: 0,
                status: "Ongoing",
                updated_at: now
            }, { onConflict: "project,lotno,boxno" });
        } catch (bsErr) {
            console.warn("box_status reset notice:", bsErr);
        }

        // 3. Reload journals for the box to update in-memory books and redraw table
        await loadBox(box);

        const totalBooksAfter = books.reduce((sum, b) => sum + getJournalQuantity(b), 0);
        setNotice(`✅ Box "${box}" has been reset. All ${totalBooksAfter} books (${books.length} titles) returned to Pending.`, "ok");
        setScanNotice("BOX RESET — READY TO SCAN", "ok");
        if (typeof playInventoryBeep === "function") playInventoryBeep(true);
        alert(`✅ Box "${box}" reset successfully!\n\nAll ${totalBooksAfter} book(s) across ${books.length} title(s) returned to Pending.`);

    } catch (err) {
        console.error("RESET JOURNAL BOX ERROR:", err);
        setNotice(`❌ Error resetting box: ${err.message || err}`, "bad");
        setScanNotice("RESET FAILED", "bad");
        alert(`❌ Failed to reset box: ${err.message || err}`);
    } finally {
        if (resetBtn) {
            resetBtn.disabled = books.length === 0;
            resetBtn.innerHTML = `<span>🔄</span> <span>RESET BOX (RETURN ALL TO PENDING)</span>`;
        }
    }
}
window.confirmResetCurrentJournalBox = confirmResetCurrentJournalBox;

// Global functions for inline HTML calls
window.quickStatusChange = quickStatusChange;
window.openJournalIssueModal = openJournalIssueModal;
window.closeIssueModal = closeIssueModal;
window.saveJournalIssue = saveJournalIssue;
window.openDetailModal = openDetailModal;
window.closeDetailModal = closeDetailModal;
window.updateDetailModalStatus = updateDetailModalStatus;
window.openIssueFromDetailModal = openIssueFromDetailModal;
window.setViewMode = setViewMode;
window.filterJournalTable = filterJournalTable;
window.clearTableSearch = clearTableSearch;
window.setStatusFilterTab = setStatusFilterTab;
window.appendRemarkChip = appendRemarkChip;
window.closeBoxConfirmModal = closeBoxConfirmModal;
window.confirmPutInBox = confirmPutInBox;
window.toggleBoxSetupFields = toggleBoxSetupFields;
window.setBoxSetupVisibility = setBoxSetupVisibility;

window.setCheckItem = setCheckItem;
window.passAllInspectionChecks = passAllInspectionChecks;
window.resetInspectionChecks = resetInspectionChecks;
window.onFinalDispositionChanged = onFinalDispositionChanged;
window.openInspectionGuidelinesModal = openInspectionGuidelinesModal;
window.closeInspectionGuidelinesModal = closeInspectionGuidelinesModal;
function printCurrentJournalBox(template = "box") {
    if (!box || !project) {
        alert("Please load a journal box first before printing.");
        return;
    }
    const physQty = books.reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const isbnQty = books.length;
    let op = "";
    for (let i = books.length - 1; i >= 0; i--) {
        const u = books[i].inventory_user || books[i].scanned_by;
        if (u && String(u).trim()) {
            op = String(u).trim();
            break;
        }
    }
    const pProj = encodeURIComponent(project);
    const pLot = encodeURIComponent(lot);
    const pBox = encodeURIComponent(box);
    const pQty = encodeURIComponent(physQty);
    const pIsbns = encodeURIComponent(isbnQty);
    const pOp = encodeURIComponent(op);
    const pScanner = encodeURIComponent(currentScannerHardware || localStorage.getItem("sheeshables_active_category") || localStorage.getItem("sheeshables_active_scanner_hw") || "");
    const pTpl = encodeURIComponent(template);

    // Save active journals sorted first-scanned-first to sessionStorage for instant slip rendering
    const orderedJournals = [...books]
        .map((item, idx) => {
            const raw = item?.inventory_date || item?.scanned_at;
            const ms = raw ? new Date(raw).getTime() : Number.POSITIVE_INFINITY;
            return { item, idx, ms: Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY };
        })
        .sort((a, b) => (a.ms !== b.ms ? a.ms - b.ms : a.idx - b.idx))
        .map(entry => entry.item);
    try {
        sessionStorage.setItem("sheeshables_print_books", JSON.stringify(orderedJournals));
        sessionStorage.setItem("sheeshables_print_box_key", `journal_inventory||${project}||${lot}||${box}`);
    } catch (e) {
        console.warn("Notice saving journals for print station:", e);
    }

    window.open(`print-station.html?source=journal_inventory&project=${pProj}&lot=${pLot}&box=${pBox}&qty=${pQty}&isbns=${pIsbns}&operator=${pOp}&scannerType=${pScanner}&category=${pScanner}&template=${pTpl}`, "_blank");
}

window.printCurrentJournalBox = printCurrentJournalBox;
window.markModalAsQuickOk = markModalAsQuickOk;

/* =========================================================
   BOX CATEGORY SELECTION (Ricoh/Canon vs IBML)
   Where to send the box
   ========================================================= */

let currentScannerHardware = localStorage.getItem("sheeshables_active_category") || 
                             localStorage.getItem("sheeshables_active_scanner_hw") || 
                             localStorage.getItem("sheeshables_journal_scanner_hw") || "";
let pendingScannerCallback = null;
let showAllBoxesCompletedToggle = false;

function toggleCompletedBoxesVisibility() {
    showAllBoxesCompletedToggle = !showAllBoxesCompletedToggle;
    onLotChange();
}
window.toggleCompletedBoxesVisibility = toggleCompletedBoxesVisibility;

function updateCategoryButtonsUi() {
    const btnRicoh = document.getElementById("catBtnRicoh");
    const btnIbml = document.getElementById("catBtnIbml");
    if (btnRicoh) {
        btnRicoh.classList.toggle("active-ricoh", currentScannerHardware === "Ricoh/Canon");
    }
    if (btnIbml) {
        btnIbml.classList.toggle("active-ibml", currentScannerHardware === "IBML");
    }
    const catRow = document.getElementById("activeBoxCategoryRow");
    const catText = document.getElementById("activeBoxCategoryText");
    const catIcon = document.getElementById("activeBoxCategoryIcon");
    if (catRow && catText) {
        if (currentScannerHardware) {
            catText.textContent = currentScannerHardware;
            if (catIcon) catIcon.textContent = currentScannerHardware === "IBML" ? "⚡" : "🖨️";
            catRow.style.display = "flex";
        } else {
            catRow.style.display = "none";
        }
    }
}

function selectBoxCategory(cat) {
    selectScannerHardware(cat);
}

function updateScannerHardwareBadge() {
    updateCategoryButtonsUi();
    const badge = document.getElementById("scannerLineHeaderBadge");
    const text = document.getElementById("scannerLineHeaderText");
    const icon = document.getElementById("scannerLineHeaderIcon");
    if (!badge || !text) return;
    if (currentScannerHardware) {
        text.textContent = currentScannerHardware;
        if (icon) icon.textContent = currentScannerHardware === "IBML" ? "⚡" : "🖨️";
        badge.style.display = "inline-flex";
        badge.style.background = currentScannerHardware === "IBML" ? "#f5f3ff" : "#ecfdf5";
        badge.style.color = currentScannerHardware === "IBML" ? "#6d28d9" : "#065f46";
        badge.style.borderColor = currentScannerHardware === "IBML" ? "#ddd6fe" : "#a7f3d0";
    } else {
        badge.style.display = "none";
    }
}

function openScannerSelectModal(callback = null) {
    pendingScannerCallback = typeof callback === "function" ? callback : null;
    const modal = document.getElementById("scannerSelectModalOverlay");
    if (!modal) {
        if (pendingScannerCallback) pendingScannerCallback(currentScannerHardware);
        return;
    }

    const cardRicoh = document.getElementById("scannerCardRicoh");
    const cardIbml = document.getElementById("scannerCardIbml");
    if (cardRicoh) {
        if (currentScannerHardware === "Ricoh/Canon") cardRicoh.classList.add("active-choice");
        else cardRicoh.classList.remove("active-choice");
    }
    if (cardIbml) {
        if (currentScannerHardware === "IBML") cardIbml.classList.add("active-choice");
        else cardIbml.classList.remove("active-choice");
    }

    modal.classList.add("show", "active");
    modal.style.display = "flex";
}

function closeScannerSelectModal(event = null) {
    if (event && event.target && event.target.id !== "scannerSelectModalOverlay") return;
    const modal = document.getElementById("scannerSelectModalOverlay");
    if (modal) {
        modal.classList.remove("show", "active");
        modal.style.display = "none";
    }
    const cb = pendingScannerCallback;
    pendingScannerCallback = null;
    if (typeof cb === "function") {
        cb(currentScannerHardware);
    }
}

function selectScannerHardware(type) {
    if (!type) return;
    currentScannerHardware = type;
    localStorage.setItem("sheeshables_active_scanner_hw", type);
    localStorage.setItem("sheeshables_active_category", type);
    localStorage.setItem("sheeshables_journal_scanner_hw", type);
    if (typeof project !== "undefined" && typeof lot !== "undefined" && typeof box !== "undefined" && project && lot && box) {
        localStorage.setItem(`sheeshables_scanner_hw_${project}_${lot}_${box}`, type);
        localStorage.setItem(`sheeshables_box_category_${project}_${lot}_${box}`, type);
    }
    updateScannerHardwareBadge();

    const modal = document.getElementById("scannerSelectModalOverlay");
    if (modal) {
        modal.classList.remove("show", "active");
        modal.style.display = "none";
    }

    const cb = pendingScannerCallback;
    pendingScannerCallback = null;
    if (typeof cb === "function") {
        cb(type);
    }
}

function promptScannerSelectionThen(callback) {
    if (!currentScannerHardware) {
        currentScannerHardware = localStorage.getItem("sheeshables_active_category") || 
                                 localStorage.getItem("sheeshables_active_scanner_hw") || 
                                 localStorage.getItem("sheeshables_journal_scanner_hw") || "";
    }
    // If they already chose (Ricoh/Canon or IBML), STAY with what they chose and NEVER ask again!
    if (currentScannerHardware) {
        updateScannerHardwareBadge();
        if (typeof callback === "function") callback(currentScannerHardware);
        return;
    }
    // Only if never chosen yet, prompt once:
    openScannerSelectModal((type) => {
        if (typeof callback === "function") callback(type);
    });
}

// Global keyboard shortcut for Ricoh/Canon (1/R) or IBML (2/I) while modal is open
window.addEventListener("keydown", (e) => {
    const modal = document.getElementById("scannerSelectModalOverlay");
    if (!modal || modal.style.display === "none" || !modal.classList.contains("show")) return;
    if (e.key === "1" || e.key.toLowerCase() === "r") {
        e.preventDefault();
        selectScannerHardware("Ricoh/Canon");
    } else if (e.key === "2" || e.key.toLowerCase() === "i") {
        e.preventDefault();
        selectScannerHardware("IBML");
    } else if (e.key === "Escape") {
        closeScannerSelectModal();
    }
});

document.addEventListener("DOMContentLoaded", () => {
    setTimeout(updateScannerHardwareBadge, 150);
});

window.openScannerSelectModal = openScannerSelectModal;
window.closeScannerSelectModal = closeScannerSelectModal;
window.selectScannerHardware = selectScannerHardware;
window.selectBoxCategory = selectBoxCategory;
window.promptScannerSelectionThen = promptScannerSelectionThen;
