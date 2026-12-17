/* ============================================================================
   SHEESHABLES WMS — OTHERS BOOK & JOURNAL CHECKING STATION
   File: js/others-checking.js
   Table: public.others_checking_list (item_type: 'book' | 'journal')
   ============================================================================ */

const OTHERS_TABLE = "others_checking_list";
const PAGE_SIZE = 100;

const $ = (id) => document.getElementById(id);

/* ---------------- STATE ---------------- */
let activeMode = "journal"; // 'book' | 'journal'
let allRecords = [];
let filteredRecords = [];
let activeStatusFilter = "all"; // 'all' | 'pending' | 'ok' | 'corrected' | 'blank' | 'hold'
let currentPage = 1;
let audioBeepEnabled = true;

let activeCheckRecord = null;
let lastCheckedRecordId = null;

// Multi-Copy Quantity & Per-Copy Details state
let pendingQtyRecord = null;
let activeReceivedQty = 1;
let multiCopyEntries = []; // [{ copy: 1, publication_year, volume, issues, parts, publisher, boxno, remarks }, ...]
let activeCopyIdx = 0;
let hasOthersQtyCols = null; // null = unchecked, true/false after probe

async function detectOthersQtyCols() {
    if (hasOthersQtyCols !== null) return hasOthersQtyCols;
    try {
        const { error } = await sb.from(OTHERS_TABLE).select("quantity, received_qty, copy_details").limit(1);
        hasOthersQtyCols = !error;
    } catch (e) {
        hasOthersQtyCols = false;
    }
    return hasOthersQtyCols;
}

function getRecordQty(rec) {
    if (!rec) return 1;
    if (rec.quantity !== undefined && rec.quantity !== null && Number(rec.quantity) > 0) {
        return Math.max(1, parseInt(rec.quantity, 10) || 1);
    }
    const rem = String(rec.remarks || "");
    const m = rem.match(/\[QTY:(\d+)\]/);
    if (m) return Math.max(1, parseInt(m[1], 10) || 1);
    return 1;
}

function getRecordReceivedQty(rec) {
    if (!rec) return 1;
    if (rec.received_qty !== undefined && rec.received_qty !== null && Number(rec.received_qty) > 0) {
        return Math.max(1, parseInt(rec.received_qty, 10) || 1);
    }
    const details = getRecordCopyDetails(rec);
    if (details.length > 0) return details.length;
    return getRecordQty(rec);
}

function getRecordCopyDetails(rec) {
    if (!rec) return [];
    if (Array.isArray(rec.copy_details) && rec.copy_details.length > 0) {
        return rec.copy_details;
    }
    if (typeof rec.copy_details === "string" && rec.copy_details.trim().startsWith("[")) {
        try {
            const parsed = JSON.parse(rec.copy_details);
            if (Array.isArray(parsed)) return parsed;
        } catch (e) {}
    }
    const rem = String(rec.remarks || "");
    const m = rem.match(/\[COPIES_JSON:(\[.*?\])\]/);
    if (m) {
        try {
            const parsed = JSON.parse(m[1]);
            if (Array.isArray(parsed)) return parsed;
        } catch (e) {}
    }
    return [];
}

function stripQtyMetaFromRemarks(val) {
    return String(val ?? "")
        .replace(/\[QTY:\d+\]/g, "")
        .replace(/\[COPIES_JSON:\[.*?\]\]/g, "")
        .trim();
}

// Modal field state for Order / Print ISSN / Title
const fieldState = {
    order: { wasBlank: false, correcting: false, origVal: "" },
    issn: { wasBlank: false, correcting: false, origVal: "" },
    title: { wasBlank: false, correcting: false, origVal: "" }
};

// Direct Import Modal state
let pendingImportRows = [];
let isImporting = false;

/* ---------------- HELPERS ---------------- */
const INVALID_PLACEHOLDERS = new Set([
    "", "#n/a", "n/a", "na", "nan", "null", "undefined",
    "#ref!", "#value!", "#name?", "#div/0!", "-", "—", "none"
]);

function cleanManifestVal(val) {
    const s = String(val ?? "").trim();
    if (INVALID_PLACEHOLDERS.has(s.toLowerCase())) return "";
    return s;
}

function isBlankVal(val) {
    return cleanManifestVal(val) === "";
}

function normCode(val) {
    return String(val ?? "").replace(/[\s-]/g, "").toUpperCase();
}

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function getOperatorName() {
    return (
        localStorage.getItem("userName") ||
        localStorage.getItem("username") ||
        localStorage.getItem("fullname") ||
        "Operator"
    );
}

function isAdminUser() {
    return (localStorage.getItem("role") || "").trim().toLowerCase() === "admin";
}

function applyAdminVisibility() {
    const admin = isAdminUser();
    ["btnImportManifest", "btnExportExcel", "btnExportCsv", "btnSqlSetup"].forEach((id) => {
        const el = $(id);
        if (!el) return;
        if (admin) el.classList.remove("hidden");
        else el.classList.add("hidden");
    });
}

function playBeep(success = true) {
    if (!audioBeepEnabled) return;
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        if (success) {
            osc.type = "sine";
            osc.frequency.setValueAtTime(920, ctx.currentTime);
            gain.gain.setValueAtTime(0.11, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
            osc.start();
            osc.stop(ctx.currentTime + 0.11);
        } else {
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(210, ctx.currentTime);
            gain.gain.setValueAtTime(0.18, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
            osc.start();
            osc.stop(ctx.currentTime + 0.22);
        }
    } catch (e) {}
}

function toggleAudioBeep() {
    audioBeepEnabled = !audioBeepEnabled;
    const btn = $("beepToggleBtn");
    if (btn) {
        if (audioBeepEnabled) {
            btn.textContent = "🔊 Beep ON";
            btn.className = "px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300 transition active:scale-95";
            playBeep(true);
        } else {
            btn.textContent = "🔇 Beep OFF";
            btn.className = "px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold bg-slate-200 text-slate-600 border border-slate-300 transition active:scale-95";
        }
    }
}

function goBackDashboard() {
    const role = (localStorage.getItem("role") || "").trim().toLowerCase();
    if (role === "admin" && document.referrer && document.referrer.includes("admin-dashboard")) {
        window.location.href = "admin-dashboard.html";
    } else {
        window.location.href = "dashboard.html";
    }
}

function logout() {
    const keys = [
        "userName", "username", "role", "inventoryProject", "inventoryLot",
        "inventoryBox", "endorsementProject", "endorsementLot", "endorsementBox", "endorsementType"
    ];
    keys.forEach((k) => localStorage.removeItem(k));
    window.location.href = "index.html";
}

function isMissingTableError(err) {
    const msg = String(err?.message || err?.details || err || "").toLowerCase();
    const code = String(err?.code || "").toUpperCase();
    return (
        code === "42P01" ||
        code === "PGRST205" ||
        msg.includes("does not exist") ||
        msg.includes("schema cache") ||
        msg.includes("could not find the table")
    );
}

/* ---------------- INIT & MODE SWITCHING ---------------- */
document.addEventListener("DOMContentLoaded", () => {
    const opBadge = $("operatorNameBadge");
    if (opBadge) opBadge.textContent = getOperatorName();
    applyAdminVisibility();

    const params = new URLSearchParams(window.location.search);
    const paramType = (params.get("type") || params.get("mode") || "").toLowerCase();
    if (paramType === "book" || paramType === "books") {
        activeMode = "book";
    } else if (paramType === "journal" || paramType === "journals") {
        activeMode = "journal";
    } else {
        const saved = localStorage.getItem("othersCheckingLastMode");
        activeMode = saved === "book" ? "book" : "journal";
    }

    // Barcode scanner Enter shortcut
    const isbnInput = $("isbnInput");
    if (isbnInput) {
        isbnInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                handleBarcodeScan();
            }
        });
    }

    // Global modal keyboard shortcuts (Esc to close, Ctrl+Enter to save)
    document.addEventListener("keydown", (e) => {
        const checkModal = $("othersCheckModal");
        const isCheckOpen = checkModal && !checkModal.classList.contains("hidden");
        if (e.key === "Escape") {
            if (isCheckOpen) closeCheckModal();
            else if ($("importManifestModal") && !$("importManifestModal").classList.contains("hidden")) closeImportModal();
            else if ($("unlistedCopyModal") && !$("unlistedCopyModal").classList.contains("hidden")) closeUnlistedModal();
            else if ($("othersSqlModal") && !$("othersSqlModal").classList.contains("hidden")) closeSqlModal();
        } else if (isCheckOpen && (e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            saveCheckingRecord("auto");
        }
    });

    applyModeUI();
    initStationData();
});

function switchCheckingMode(mode) {
    const normalized = mode === "book" ? "book" : "journal";
    if (activeMode === normalized && allRecords.length > 0) return;

    activeMode = normalized;
    localStorage.setItem("othersCheckingLastMode", activeMode);

    try {
        const url = new URL(window.location.href);
        url.searchParams.set("type", activeMode);
        window.history.replaceState({}, "", url.toString());
    } catch (e) {}

    activeStatusFilter = "all";
    currentPage = 1;
    lastCheckedRecordId = null;
    if ($("tableSearchInput")) $("tableSearchInput").value = "";
    hideScanFeedback();
    resetLastCheckedCard();

    applyModeUI();
    initStationData();
}

function applyModeUI() {
    const isBook = activeMode === "book";
    document.title = isBook
        ? "Others Book Checking — iSheShables WMS"
        : "Others Journal Checking — iSheShables WMS";

    if ($("headerStationTitle")) {
        $("headerStationTitle").textContent = isBook ? "Others Book Checking" : "Others Journal Checking";
    }
    if ($("headerStationBadge")) {
        $("headerStationBadge").textContent = isBook ? "Physical Book Check" : "Physical Journal Check";
        $("headerStationBadge").className = isBook
            ? "text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30"
            : "text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30";
    }

    const btnBook = $("modeBtnBook");
    const btnJournal = $("modeBtnJournal");
    if (btnBook && btnJournal) {
        if (isBook) {
            btnBook.className = "px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition flex items-center gap-2 bg-blue-600 text-white shadow-md";
            btnJournal.className = "px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-2 text-slate-600 hover:bg-white/70";
        } else {
            btnBook.className = "px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-2 text-slate-600 hover:bg-white/70";
            btnJournal.className = "px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition flex items-center gap-2 bg-emerald-600 text-white shadow-md";
        }
    }

    const scannerCard = $("scannerCard");
    if (scannerCard) {
        scannerCard.className = isBook
            ? "lg:col-span-7 bg-white oc-card border-2 border-blue-400 rounded-2xl p-4 sm:p-5 shadow-sm"
            : "lg:col-span-7 bg-white oc-card border-2 border-emerald-400 rounded-2xl p-4 sm:p-5 shadow-sm";
    }
    if ($("scannerModeIcon")) $("scannerModeIcon").textContent = isBook ? "📚" : "📰";
    if ($("scannerTitle")) {
        $("scannerTitle").textContent = isBook
            ? "Scan Physical Book Barcode / ISBN"
            : "Scan Physical Journal Barcode / ISBN";
    }
    const scanSubmitBtn = $("scanSubmitBtn");
    if (scanSubmitBtn) {
        scanSubmitBtn.className = isBook
            ? "h-12 px-6 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-black text-sm rounded-xl shadow transition flex items-center justify-center gap-2 shrink-0"
            : "h-12 px-6 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black text-sm rounded-xl shadow transition flex items-center justify-center gap-2 shrink-0";
    }

    if ($("importModalTitle")) {
        $("importModalTitle").textContent = isBook
            ? "Import Manifest — Others Book Checking"
            : "Import Manifest — Others Journal Checking";
    }
    if ($("unlistedModalTitle")) {
        $("unlistedModalTitle").textContent = isBook
            ? "Add Unlisted Physical Book"
            : "Add Unlisted Physical Journal";
    }
}

/* ---------------- DATA FETCHING (PAGINATED FOR 8,000+ ROWS) ---------------- */
async function initStationData() {
    setScopeSummary("⏳ Syncing manifest records from Supabase...");
    const syncIcon = $("syncIcon");
    if (syncIcon) syncIcon.classList.add("animate-spin");

    try {
        const fetched = await fetchAllRecordsForMode(activeMode);
        allRecords = fetched;

        const missingBanner = $("tableMissingBanner");
        if (missingBanner) missingBanner.classList.add("hidden");

        populateDropdowns();
        applyTableFilters();

        if ($("isbnInput")) $("isbnInput").focus();
    } catch (err) {
        console.error("OTHERS CHECKING FETCH ERROR:", err);
        if (isMissingTableError(err)) {
            const missingBanner = $("tableMissingBanner");
            if (missingBanner) missingBanner.classList.remove("hidden");
            setScopeSummary("⚠️ Table others_checking_list not found. Click SQL Setup above.");
            renderEmptyTable("Table <code>others_checking_list</code> not created in Supabase yet. Click <strong>⚡ SQL Setup</strong> above to copy and run the schema.");
        } else {
            setScopeSummary(`❌ Failed to load records: ${err.message || err}`);
            renderEmptyTable(`Error loading data: ${escapeHtml(err.message || err)}`);
        }
    } finally {
        if (syncIcon) syncIcon.classList.remove("animate-spin");
    }
}

async function fetchAllRecordsForMode(itemType) {
    const CHUNK = 1000;
    let offset = 0;
    let rows = [];

    while (true) {
        const { data, error } = await sb
            .from(OTHERS_TABLE)
            .select("*")
            .eq("item_type", itemType)
            .order("id", { ascending: true })
            .range(offset, offset + CHUNK - 1);

        if (error) throw error;
        if (!data || data.length === 0) break;

        rows = rows.concat(data);
        if (data.length < CHUNK) break;
        offset += CHUNK;
        setScopeSummary(`⏳ Loading manifest... ${rows.length.toLocaleString()} rows loaded`);
    }

    return rows;
}

function reloadActiveScope() {
    initStationData();
}

function setScopeSummary(text) {
    const el = $("scopeSummaryText");
    if (el) el.textContent = text;
}

/* ---------------- DROPDOWNS (PROJECT / LOT / ORDER) ---------------- */
function populateDropdowns() {
    const projSel = $("projectSelect");
    const lotSel = $("lotSelect");
    const ordSel = $("orderSelect");

    const prevProj = projSel ? projSel.value : "__ALL__";
    const prevLot = lotSel ? lotSel.value : "__ALL__";
    const prevOrd = ordSel ? ordSel.value : "__ALL__";

    const projects = Array.from(new Set(allRecords.map((r) => cleanManifestVal(r.project)).filter(Boolean))).sort();
    if (projSel) {
        projSel.innerHTML = `<option value="__ALL__">All Projects (${projects.length})</option>` +
            projects.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join("");
        if (projects.includes(prevProj)) projSel.value = prevProj;
        else if (projects.length === 1) projSel.value = projects[0];
        else projSel.value = "__ALL__";
    }

    populateLotAndOrderDropdowns(prevLot, prevOrd);
}

function populateLotAndOrderDropdowns(keepLot = "__ALL__", keepOrd = "__ALL__") {
    const projVal = $("projectSelect") ? $("projectSelect").value : "__ALL__";
    const scopedByProj = projVal === "__ALL__"
        ? allRecords
        : allRecords.filter((r) => cleanManifestVal(r.project) === projVal);

    const lotSel = $("lotSelect");
    const lots = Array.from(new Set(scopedByProj.map((r) => cleanManifestVal(r.lotno)).filter(Boolean))).sort();
    if (lotSel) {
        lotSel.innerHTML = `<option value="__ALL__">All Lots (${lots.length})</option>` +
            lots.map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join("");
        if (lots.includes(keepLot)) lotSel.value = keepLot;
        else lotSel.value = "__ALL__";
    }

    const lotVal = lotSel ? lotSel.value : "__ALL__";
    const scopedByLot = lotVal === "__ALL__"
        ? scopedByProj
        : scopedByProj.filter((r) => cleanManifestVal(r.lotno) === lotVal);

    const ordSel = $("orderSelect");
    const orders = Array.from(new Set(scopedByLot.map((r) => cleanManifestVal(r.order_num)).filter(Boolean))).sort();
    if (ordSel) {
        ordSel.innerHTML = `<option value="__ALL__">All Orders (${orders.length})</option>` +
            `<option value="__BLANK__">⚠️ Blank Order Only</option>` +
            orders.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join("");
        if (orders.includes(keepOrd) || keepOrd === "__BLANK__") ordSel.value = keepOrd;
        else ordSel.value = "__ALL__";
    }
}

function onProjectChange() {
    populateLotAndOrderDropdowns("__ALL__", "__ALL__");
    currentPage = 1;
    applyTableFilters();
}

function onLotChange() {
    const lotVal = $("lotSelect") ? $("lotSelect").value : "__ALL__";
    populateLotAndOrderDropdowns(lotVal, "__ALL__");
    currentPage = 1;
    applyTableFilters();
}

/* ---------------- FILTERING, KPIs & TABLE RENDERING ---------------- */
function getScopedRecords() {
    const projVal = $("projectSelect") ? $("projectSelect").value : "__ALL__";
    const lotVal = $("lotSelect") ? $("lotSelect").value : "__ALL__";
    const ordVal = $("orderSelect") ? $("orderSelect").value : "__ALL__";

    return allRecords.filter((r) => {
        if (projVal !== "__ALL__" && cleanManifestVal(r.project) !== projVal) return false;
        if (lotVal !== "__ALL__" && cleanManifestVal(r.lotno) !== lotVal) return false;
        if (ordVal === "__BLANK__") {
            if (!isBlankVal(r.order_num)) return false;
        } else if (ordVal !== "__ALL__" && cleanManifestVal(r.order_num) !== ordVal) {
            return false;
        }
        return true;
    });
}

function hasRequiredBlankFields(row) {
    if (isBlankVal(row.order_num)) return true;
    if (isBlankVal(row.title)) return true;
    if (activeMode === "journal" && isBlankVal(row.issn)) return true;
    return false;
}

function isRowChecked(row) {
    const s = String(row.status || "Pending");
    return s === "Checked - OK" || s === "Checked - Corrected";
}

function isRowCorrectedOrFilled(row) {
    return (
        String(row.status || "") === "Checked - Corrected" ||
        Boolean(row.order_mismatch) ||
        Boolean(row.issn_mismatch) ||
        Boolean(row.title_mismatch) ||
        Boolean(row.was_blank_filled)
    );
}

function setStatusFilter(filter) {
    activeStatusFilter = filter;
    currentPage = 1;
    updateFilterPillStyles();
    applyTableFilters();
}

function updateFilterPillStyles() {
    const map = {
        all: { id: "pillAll", active: "px-3 py-1.5 rounded-xl text-xs font-black bg-slate-900 text-white shadow-xs transition", idle: "px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 transition" },
        pending: { id: "pillPending", active: "px-3 py-1.5 rounded-xl text-xs font-black bg-blue-600 text-white shadow-xs transition", idle: "px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 transition" },
        ok: { id: "pillOk", active: "px-3 py-1.5 rounded-xl text-xs font-black bg-emerald-600 text-white shadow-xs transition", idle: "px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition" },
        corrected: { id: "pillCorrected", active: "px-3 py-1.5 rounded-xl text-xs font-black bg-amber-600 text-white shadow-xs transition", idle: "px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 hover:bg-amber-100 transition" },
        blank: { id: "pillBlank", active: "px-3 py-1.5 rounded-xl text-xs font-black bg-rose-600 text-white shadow-xs transition", idle: "px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 text-rose-800 hover:bg-rose-100 transition" },
        hold: { id: "pillHold", active: "px-3 py-1.5 rounded-xl text-xs font-black bg-purple-600 text-white shadow-xs transition", idle: "px-3 py-1.5 rounded-xl text-xs font-bold bg-purple-50 text-purple-800 hover:bg-purple-100 transition" }
    };
    Object.keys(map).forEach((k) => {
        const el = $(map[k].id);
        if (el) el.className = activeStatusFilter === k ? map[k].active : map[k].idle;
    });
}

let searchDebounceTimer = null;
function onTableSearchInput() {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
        currentPage = 1;
        applyTableFilters();
    }, 160);
}

function clearTableSearch() {
    if ($("tableSearchInput")) $("tableSearchInput").value = "";
    currentPage = 1;
    applyTableFilters();
}

function applyTableFilters() {
    const scoped = getScopedRecords();

    // Calculate scope KPIs
    const total = scoped.length;
    let cntPending = 0;
    let cntOk = 0;
    let cntCorrected = 0;
    let cntBlank = 0;
    let cntHold = 0;
    const isbnFreq = new Map();

    scoped.forEach((r) => {
        const st = String(r.status || "Pending");
        if (st === "Checked - OK") cntOk++;
        else if (st === "Checked - Corrected") cntCorrected++;
        else if (st === "Hold / Issue") cntHold++;
        else cntPending++;

        if (hasRequiredBlankFields(r)) cntBlank++;

        const k = normCode(r.isbn);
        if (k) isbnFreq.set(k, (isbnFreq.get(k) || 0) + 1);
    });

    const dupKeys = Array.from(isbnFreq.values()).filter((v) => v > 1).length;
    const checkedTotal = cntOk + cntCorrected;
    const pct = total > 0 ? ((checkedTotal / total) * 100).toFixed(1) : "0.0";

    if ($("kpiTotal")) $("kpiTotal").textContent = total.toLocaleString();
    if ($("kpiChecked")) $("kpiChecked").textContent = checkedTotal.toLocaleString();
    if ($("kpiCorrected")) $("kpiCorrected").textContent = cntCorrected.toLocaleString();
    if ($("kpiPending")) $("kpiPending").textContent = cntPending.toLocaleString();
    if ($("kpiProgressPct")) $("kpiProgressPct").textContent = `${pct}%`;
    if ($("kpiProgressBar")) $("kpiProgressBar").style.width = `${pct}%`;

    if ($("cntAll")) $("cntAll").textContent = total.toLocaleString();
    if ($("cntPending")) $("cntPending").textContent = cntPending.toLocaleString();
    if ($("cntOk")) $("cntOk").textContent = cntOk.toLocaleString();
    if ($("cntCorrected")) $("cntCorrected").textContent = cntCorrected.toLocaleString();
    if ($("cntBlank")) $("cntBlank").textContent = cntBlank.toLocaleString();
    if ($("cntHold")) $("cntHold").textContent = cntHold.toLocaleString();

    const modeName = activeMode === "book" ? "Book" : "Journal";
    setScopeSummary(
        total === 0
            ? `No Others ${modeName} Checking records yet. Click "Import Manifest" above to upload your Excel/CSV.`
            : `${total.toLocaleString()} ${modeName.toLowerCase()} record(s) in current scope (${cntBlank} with blank required fields)`
    );

    const dupEl = $("duplicateIsbnSummary");
    if (dupEl) {
        if (dupKeys > 0) {
            dupEl.textContent = `📋 ${dupKeys} multi-copy ISBN(s)`;
            dupEl.classList.remove("hidden");
        } else {
            dupEl.classList.add("hidden");
        }
    }

    // Apply status filter + text search
    const q = ($("tableSearchInput") ? $("tableSearchInput").value : "").trim().toLowerCase();
    filteredRecords = scoped.filter((r) => {
        const st = String(r.status || "Pending");
        if (activeStatusFilter === "pending" && st !== "Pending") return false;
        if (activeStatusFilter === "ok" && st !== "Checked - OK") return false;
        if (activeStatusFilter === "corrected" && !isRowCorrectedOrFilled(r)) return false;
        if (activeStatusFilter === "blank" && !hasRequiredBlankFields(r)) return false;
        if (activeStatusFilter === "hold" && st !== "Hold / Issue") return false;

        if (q) {
            const hay = [
                r.lotno, r.isbn, r.order_num, r.issn, r.title,
                r.publisher, r.publication_year, r.volume, r.issues, r.parts,
                r.project, r.remarks, r.checked_by,
                r.orig_order_num, r.orig_issn, r.orig_title
            ].join(" ").toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    updateFilterPillStyles();
    renderTablePage();
}

function renderEmptyTable(msgHtml) {
    const tbody = $("manifestTableBody");
    if (tbody) {
        tbody.innerHTML = `<tr><td colspan="14" class="py-12 px-4 text-center text-slate-400 font-semibold">${msgHtml}</td></tr>`;
    }
    if ($("tablePageInfo")) $("tablePageInfo").textContent = "Showing 0 records";
    if ($("pageIndicator")) $("pageIndicator").textContent = "Page 1 / 1";
    if ($("btnPrevPage")) $("btnPrevPage").disabled = true;
    if ($("btnNextPage")) $("btnNextPage").disabled = true;
}

function renderTablePage() {
    const total = filteredRecords.length;
    if (total === 0) {
        const modeLabel = activeMode === "book" ? "Others Book Checking" : "Others Journal Checking";
        renderEmptyTable(
            allRecords.length === 0
                ? `No records uploaded for <strong>${modeLabel}</strong> yet. Use <strong>📤 Import Manifest (.xlsx/.csv)</strong> above to upload your manifest.`
                : `No records match the current filter or search query.`
        );
        return;
    }

    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIdx = (currentPage - 1) * PAGE_SIZE;
    const endIdx = Math.min(startIdx + PAGE_SIZE, total);
    const slice = filteredRecords.slice(startIdx, endIdx);

    if ($("tablePageInfo")) {
        $("tablePageInfo").textContent = `Showing ${(startIdx + 1).toLocaleString()}–${endIdx.toLocaleString()} of ${total.toLocaleString()} records`;
    }
    if ($("pageIndicator")) {
        $("pageIndicator").textContent = `Page ${currentPage} / ${totalPages}`;
    }
    if ($("btnPrevPage")) $("btnPrevPage").disabled = currentPage <= 1;
    if ($("btnNextPage")) $("btnNextPage").disabled = currentPage >= totalPages;

    const tbody = $("manifestTableBody");
    if (!tbody) return;

    tbody.innerHTML = slice.map((r, i) => {
        const rowNum = startIdx + i + 1;
        const st = String(r.status || "Pending");

        let statusBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-600 border border-slate-200">⏳ Pending</span>`;
        let rowBg = "oc-table-row hover:bg-blue-50/50 cursor-pointer transition";

        if (st === "Checked - OK") {
            statusBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">✅ Checked OK</span>`;
            rowBg = "oc-table-row bg-emerald-50/30 hover:bg-emerald-50/70 cursor-pointer transition";
        } else if (st === "Checked - Corrected") {
            statusBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300">✏️ Corrected</span>`;
            rowBg = "oc-table-row bg-amber-50/40 hover:bg-amber-50/80 cursor-pointer transition";
        } else if (st === "Hold / Issue") {
            statusBadge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-300">🚫 Hold / Issue</span>`;
            rowBg = "oc-table-row bg-rose-50/40 hover:bg-rose-50/80 cursor-pointer transition";
        }

        const orderClean = cleanManifestVal(r.order_num);
        const issnClean = cleanManifestVal(r.issn);
        const titleClean = cleanManifestVal(r.title);

        const orderCell = orderClean
            ? `${escapeHtml(orderClean)}${r.order_mismatch ? ' <span class="text-[9px] font-black px-1 py-0.5 rounded bg-amber-200 text-amber-950" title="Corrected from: ' + escapeHtml(r.orig_order_num || '') + '">FIXED</span>' : ""}`
            : `<span class="blank-required-pill">⚠️ Blank</span>`;

        const issnCell = issnClean
            ? `<span class="font-mono font-bold">${escapeHtml(issnClean)}</span>${r.issn_mismatch ? ' <span class="text-[9px] font-black px-1 py-0.5 rounded bg-amber-200 text-amber-950" title="Corrected from: ' + escapeHtml(r.orig_issn || '') + '">FIXED</span>' : ""}`
            : (activeMode === "journal" ? `<span class="blank-required-pill">⚠️ Blank</span>` : `<span class="text-slate-400">—</span>`);

        const titleCell = titleClean
            ? `<div class="max-w-[260px] truncate font-bold text-slate-900 oc-text-main" title="${escapeHtml(titleClean)}">${escapeHtml(titleClean)}${r.title_mismatch ? ' <span class="text-[9px] font-black px-1 py-0.5 rounded bg-amber-200 text-amber-950">FIXED</span>' : ""}</div>`
            : `<span class="blank-required-pill">⚠️ Blank Title</span>`;

        const actionBtnLabel = st === "Pending" ? "✅ Check" : "✏️ Edit";
        const actionBtnCls = st === "Pending"
            ? "px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black shadow-xs transition"
            : "px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-blue-600 hover:text-white text-slate-700 text-[11px] font-bold transition";

        return `
            <tr class="${rowBg}" onclick="openCheckModalById(${r.id})">
                <td class="py-2.5 px-3 font-mono text-slate-400 text-[11px]">${rowNum}</td>
                <td class="py-2.5 px-3 whitespace-nowrap">${statusBadge}</td>
                <td class="py-2.5 px-3 font-mono font-bold text-slate-700 oc-text-main whitespace-nowrap">${escapeHtml(r.lotno || "—")}</td>
                <td class="py-2.5 px-3 font-mono font-black text-slate-900 oc-text-main whitespace-nowrap">
                    ${escapeHtml(r.isbn || "—")}
                    ${getRecordQty(r) > 1 ? `<span class="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-900 border border-indigo-300 text-[10px] font-black" title="Consolidated Quantity: ${getRecordQty(r)} copies">Qty: ${getRecordQty(r)}</span>` : ""}
                </td>
                <td class="py-2.5 px-3 whitespace-nowrap">${orderCell}</td>
                <td class="py-2.5 px-3 whitespace-nowrap">${issnCell}</td>
                <td class="py-2.5 px-3">${titleCell}</td>
                <td class="py-2.5 px-3 text-slate-600 oc-text-muted max-w-[140px] truncate" title="${escapeHtml(r.publisher || "")}">${escapeHtml(cleanManifestVal(r.publisher) || "—")}</td>
                <td class="py-2.5 px-3 text-center font-mono font-black ${cleanManifestVal(r.publication_year) ? "text-blue-700" : "text-slate-300"}">${escapeHtml(cleanManifestVal(r.publication_year) || "—")}</td>
                <td class="py-2.5 px-3 text-center font-mono font-bold ${cleanManifestVal(r.volume) ? "text-slate-800 oc-text-main" : "text-slate-300"}">${escapeHtml(cleanManifestVal(r.volume) || "—")}</td>
                <td class="py-2.5 px-3 text-center font-mono font-bold ${cleanManifestVal(r.issues) ? "text-slate-800 oc-text-main" : "text-slate-300"}">${escapeHtml(cleanManifestVal(r.issues) || "—")}</td>
                <td class="py-2.5 px-3 text-center font-mono font-bold ${cleanManifestVal(r.parts) ? "text-slate-800 oc-text-main" : "text-slate-300"}">${escapeHtml(cleanManifestVal(r.parts) || "—")}</td>
                <td class="py-2.5 px-3 text-[11px] text-slate-500 oc-text-muted whitespace-nowrap">${escapeHtml(r.checked_by || "—")}</td>
                <td class="py-2.5 px-3 text-right whitespace-nowrap">
                    <button type="button" onclick="event.stopPropagation(); openCheckModalById(${r.id})" class="${actionBtnCls}">
                        ${actionBtnLabel}
                    </button>
                </td>
            </tr>
        `;
    }).join("");
}

function changeTablePage(delta) {
    currentPage += delta;
    renderTablePage();
}

/* ---------------- BARCODE / ISBN SCANNER ---------------- */
function clearScannerInput() {
    const inp = $("isbnInput");
    if (inp) {
        inp.value = "";
        inp.focus();
    }
    hideScanFeedback();
}

function showScanFeedback(html, type = "info") {
    const box = $("scanFeedbackBox");
    if (!box) return;
    box.innerHTML = html;
    box.classList.remove("hidden");
    if (type === "ok") {
        box.className = "mt-3 p-3 rounded-xl text-xs font-bold bg-emerald-50 border border-emerald-300 text-emerald-900";
    } else if (type === "bad") {
        box.className = "mt-3 p-3 rounded-xl text-xs font-bold bg-rose-50 border border-rose-300 text-rose-900";
    } else {
        box.className = "mt-3 p-3 rounded-xl text-xs font-bold bg-amber-50 border border-amber-300 text-amber-950";
    }
}

function hideScanFeedback() {
    const box = $("scanFeedbackBox");
    if (box) box.classList.add("hidden");
}

function handleBarcodeScan() {
    const inp = $("isbnInput");
    const raw = inp ? inp.value.trim() : "";
    if (!raw) return;

    const cleanCode = normCode(raw);
    const scoped = getScopedRecords();

    // 1. Search by ISBN in current scope first
    let matches = scoped.filter((r) => normCode(r.isbn) === cleanCode);

    // 2. Fallback: search by Print ISSN in current scope
    if (matches.length === 0) {
        matches = scoped.filter((r) => cleanManifestVal(r.issn) && normCode(r.issn) === cleanCode);
    }

    // 3. Fallback: search across ALL lots for this item_type
    let foundOutsideScope = false;
    if (matches.length === 0) {
        matches = allRecords.filter(
            (r) => normCode(r.isbn) === cleanCode || (cleanManifestVal(r.issn) && normCode(r.issn) === cleanCode)
        );
        if (matches.length > 0) foundOutsideScope = true;
    }

    if (matches.length === 0) {
        playBeep(false);
        showScanFeedback(
            `❌ Barcode <code class="font-mono bg-white px-1.5 py-0.5 rounded">${escapeHtml(raw)}</code> not found in the manifest. ` +
            `<button type="button" onclick="openUnlistedModal('${escapeHtml(raw)}')" class="ml-2 px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-black">➕ Add as Unlisted Physical Copy</button>`,
            "bad"
        );
        if (inp) inp.select();
        return;
    }

    // Pick first Pending copy if duplicates exist
    const pendingMatches = matches.filter((r) => String(r.status || "Pending") === "Pending");
    const target = pendingMatches.length > 0 ? pendingMatches[0] : matches[matches.length - 1];
    const copyIndex = matches.findIndex((r) => r.id === target.id) + 1;

    playBeep(true);
    if (foundOutsideScope) {
        showScanFeedback(
            `📌 Found <code class="font-mono">${escapeHtml(target.isbn)}</code> in Lot <strong>${escapeHtml(target.lotno)}</strong> (outside your current Lot filter). Opened for checking.`,
            "info"
        );
    } else if (pendingMatches.length === 0) {
        showScanFeedback(
            `ℹ️ All ${matches.length} copy(ies) for <code class="font-mono">${escapeHtml(target.isbn)}</code> are already checked. Opened Copy ${copyIndex} of ${matches.length} for review/editing.`,
            "info"
        );
    } else {
        hideScanFeedback();
    }

    const recQty = getRecordQty(target);
    if (recQty > 1) {
        openQtyPromptModal(target);
    } else {
        openCheckModal(target, {
            copyIndex,
            copyTotal: matches.length,
            pendingRemaining: pendingMatches.length,
            receivedQty: 1
        });
    }
}

function openCameraBarcodeScanner() {
    if (typeof window.openCameraScanner === "function") {
        window.openCameraScanner((code) => {
            if ($("isbnInput")) $("isbnInput").value = code;
            handleBarcodeScan();
        });
    } else if (typeof CameraScannerModal !== "undefined" && typeof CameraScannerModal.open === "function") {
        CameraScannerModal.open((code) => {
            if ($("isbnInput")) $("isbnInput").value = code;
            handleBarcodeScan();
        });
    } else {
        alert("Camera scanner module is not available on this device/browser.");
    }
}

/* ---------------- QUANTITY CONFIRMATION POP-UP (MULTI-COPY) ---------------- */
function openQtyPromptModal(rec) {
    pendingQtyRecord = rec;
    const expectedQty = getRecordQty(rec);
    const prevRecv = getRecordReceivedQty(rec);
    const noun = activeMode === "book" ? "books" : "journals";

    if ($("qtyModalIsbn")) $("qtyModalIsbn").textContent = rec.isbn || "—";
    if ($("qtyModalLot")) $("qtyModalLot").textContent = rec.lotno || "—";
    if ($("qtyModalProject")) $("qtyModalProject").textContent = rec.project || "Others";
    if ($("qtyModalTitle")) $("qtyModalTitle").textContent = cleanManifestVal(rec.title) || "Untitled";
    if ($("qtyModalExpectedDisplay")) $("qtyModalExpectedDisplay").textContent = String(expectedQty);
    if ($("qtyModalQuestionText")) {
        $("qtyModalQuestionText").textContent = `Did you physically receive ${expectedQty} ${noun}? Each copy will have its own details form.`;
    }
    if ($("qtyModalReceivedInput")) {
        $("qtyModalReceivedInput").value = String(prevRecv || expectedQty);
    }
    if ($("btnQtyConfirmAll")) {
        $("btnQtyConfirmAll").textContent = `✅ Yes, Received All ${expectedQty} ${activeMode === "book" ? "Books" : "Journals"} — Enter Details`;
    }

    $("othersQtyModal")?.classList.remove("hidden");
    setTimeout(() => $("qtyModalReceivedInput")?.focus(), 40);
}

function closeQtyPromptModal() {
    $("othersQtyModal")?.classList.add("hidden");
    pendingQtyRecord = null;
}

function adjustQtyPromptInput(delta) {
    const inp = $("qtyModalReceivedInput");
    if (!inp) return;
    const cur = parseInt(inp.value || "1", 10) || 1;
    inp.value = String(Math.max(1, Math.min(50, cur + delta)));
}

function confirmQtyAndProceed(useExpected = false) {
    if (!pendingQtyRecord) return;
    const rec = pendingQtyRecord;
    const expectedQty = getRecordQty(rec);
    const inpVal = parseInt($("qtyModalReceivedInput")?.value || String(expectedQty), 10);
    const receivedQty = useExpected ? expectedQty : Math.max(1, Math.min(50, isNaN(inpVal) ? expectedQty : inpVal));

    $("othersQtyModal")?.classList.add("hidden");
    pendingQtyRecord = null;

    openCheckModal(rec, {
        copyIndex: 1,
        copyTotal: expectedQty,
        pendingRemaining: String(rec.status || "Pending") === "Pending" ? 1 : 0,
        receivedQty
    });
}

function reopenQtyPromptFromModal() {
    if (!activeCheckRecord) return;
    const rec = activeCheckRecord;
    $("othersCheckModal")?.classList.add("hidden");
    openQtyPromptModal(rec);
}

/* ---------------- MULTI-COPY PER-BOOK DETAILS HELPERS ---------------- */
function makeEmptyCopyEntry(copyNum, rec = null) {
    return {
        copy: copyNum,
        publication_year: rec ? cleanManifestVal(rec.publication_year) : "",
        volume: rec ? cleanManifestVal(rec.volume) : "",
        issues: rec ? cleanManifestVal(rec.issues) : "",
        parts: rec ? cleanManifestVal(rec.parts) : "",
        publisher: rec ? cleanManifestVal(rec.publisher) : "",
        boxno: rec ? cleanManifestVal(rec.boxno) : "",
        remarks: rec ? stripQtyMetaFromRemarks(rec.remarks) : ""
    };
}

function syncActiveCopyFromInputs() {
    if (!multiCopyEntries[activeCopyIdx]) return;
    multiCopyEntries[activeCopyIdx] = {
        copy: activeCopyIdx + 1,
        publication_year: cleanManifestVal($("chkPubYear")?.value),
        volume: cleanManifestVal($("chkVolume")?.value),
        issues: cleanManifestVal($("chkIssues")?.value),
        parts: cleanManifestVal($("chkParts")?.value),
        publisher: cleanManifestVal($("chkPublisher")?.value),
        boxno: cleanManifestVal($("chkBoxNo")?.value),
        remarks: cleanManifestVal($("chkRemarks")?.value)
    };
}

function loadCopyIntoInputs(idx) {
    const entry = multiCopyEntries[idx] || makeEmptyCopyEntry(idx + 1);
    if ($("chkPubYear")) $("chkPubYear").value = entry.publication_year || "";
    if ($("chkVolume")) $("chkVolume").value = entry.volume || "";
    if ($("chkIssues")) $("chkIssues").value = entry.issues || "";
    if ($("chkParts")) $("chkParts").value = entry.parts || "";
    if ($("chkPublisher")) $("chkPublisher").value = entry.publisher || "";
    if ($("chkBoxNo")) $("chkBoxNo").value = entry.boxno || "";
    if ($("chkRemarks")) $("chkRemarks").value = entry.remarks || "";

    const heading = $("physDetailsHeading");
    if (heading) {
        heading.textContent = activeReceivedQty > 1
            ? `Physical Copy Details — Copy ${idx + 1} of ${activeReceivedQty}`
            : "Physical Copy Details (From Physical Copy Marked)";
    }
    const copyBtn = $("btnCopyFromCopy1");
    if (copyBtn) {
        if (activeReceivedQty > 1 && idx > 0) copyBtn.classList.remove("hidden");
        else copyBtn.classList.add("hidden");
    }
}

function renderMultiCopyTabs() {
    const bar = $("multiCopyTabsBar");
    const list = $("multiCopyTabsList");
    if (!bar || !list) return;

    if (activeReceivedQty <= 1) {
        bar.classList.add("hidden");
        return;
    }

    bar.classList.remove("hidden");
    const noun = activeMode === "book" ? "Book" : "Journal";
    if ($("multiCopyBannerText")) {
        $("multiCopyBannerText").textContent = `📦 Multi-Copy Mode (${activeReceivedQty} ${noun}s Received): Enter separate details for each copy`;
    }

    list.innerHTML = multiCopyEntries.map((entry, idx) => {
        const isActive = idx === activeCopyIdx;
        const isDone = Boolean(cleanManifestVal(entry.publication_year));
        const activeCls = isActive
            ? "bg-indigo-600 text-white border-indigo-700 shadow-sm"
            : (isDone
                ? "bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100"
                : "bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200");
        return `
            <button type="button" onclick="switchActiveCopyTab(${idx})" class="px-3 py-1.5 rounded-xl border-2 text-xs font-black transition flex items-center gap-1.5 ${activeCls}">
                <span>${isDone ? "✅" : "⏳"}</span>
                <span>${noun} ${idx + 1}</span>
            </button>
        `;
    }).join("");
}

function switchActiveCopyTab(idx) {
    if (idx < 0 || idx >= multiCopyEntries.length) return;
    syncActiveCopyFromInputs();
    activeCopyIdx = idx;
    loadCopyIntoInputs(activeCopyIdx);
    renderMultiCopyTabs();
    setTimeout(() => {
        if ($("chkPubYear")) {
            $("chkPubYear").focus();
            $("chkPubYear").select();
        }
    }, 30);
}

function copyFromFirstCopy() {
    if (activeCopyIdx === 0 || !multiCopyEntries[0]) return;
    const first = multiCopyEntries[0];
    multiCopyEntries[activeCopyIdx] = {
        ...first,
        copy: activeCopyIdx + 1
    };
    loadCopyIntoInputs(activeCopyIdx);
    renderMultiCopyTabs();
}

/* ---------------- PHYSICAL CHECKING MODAL ---------------- */
function openCheckModalById(id) {
    const rec = allRecords.find((r) => r.id === id);
    if (!rec) return;

    const recQty = getRecordQty(rec);
    if (recQty > 1) {
        openQtyPromptModal(rec);
        return;
    }

    const siblings = allRecords.filter((r) => normCode(r.isbn) === normCode(rec.isbn) && r.lotno === rec.lotno);
    const copyIndex = siblings.findIndex((r) => r.id === rec.id) + 1;
    const pendingRemaining = siblings.filter((r) => String(r.status || "Pending") === "Pending").length;

    openCheckModal(rec, {
        copyIndex: Math.max(1, copyIndex),
        copyTotal: Math.max(1, siblings.length),
        pendingRemaining,
        receivedQty: 1
    });
}

function openCheckModal(rec, copyMeta = null) {
    activeCheckRecord = rec;

    const isBook = activeMode === "book";
    const modalHeader = $("checkModalHeader");
    if (modalHeader) {
        modalHeader.className = isBook
            ? "px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-blue-600 to-indigo-600 text-white flex items-center justify-between gap-3 shrink-0"
            : "px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between gap-3 shrink-0";
    }
    if ($("checkModalIcon")) $("checkModalIcon").textContent = isBook ? "📚" : "📰";
    if ($("checkModalHeading")) {
        $("checkModalHeading").textContent = isBook ? "Physical Book Checking" : "Physical Journal Checking";
    }
    if ($("checkModalLot")) $("checkModalLot").textContent = rec.lotno || "—";
    if ($("checkModalProject")) $("checkModalProject").textContent = rec.project || "Others";
    if ($("checkModalIsbn")) $("checkModalIsbn").textContent = rec.isbn || "—";

    const copyBadge = $("checkModalCopyBadge");
    if (copyBadge) {
        if (copyMeta && copyMeta.copyTotal > 1) {
            copyBadge.textContent = `Copy ${copyMeta.copyIndex} of ${copyMeta.copyTotal} (${copyMeta.pendingRemaining} pending)`;
            copyBadge.classList.remove("hidden");
        } else {
            copyBadge.classList.add("hidden");
        }
    }

    if ($("issnFieldTitleLabel")) {
        $("issnFieldTitleLabel").textContent = isBook
            ? "2. Print ISSN / Identifier (Fill if Blank / Correct if Mismatch)"
            : "2. Print ISSN (Required if Blank / Correct if Mismatch)";
    }
    if ($("titleFieldTitleLabel")) {
        $("titleFieldTitleLabel").textContent = isBook ? "3. Book Title" : "3. Journal Title";
    }

    // Configure Order, Print ISSN, Title cards (Yellow Manifest Display + Blank-Required + Mismatch Correction)
    setupCoreField("order", cleanManifestVal(rec.orig_order_num || rec.order_num), cleanManifestVal(rec.order_num), cleanManifestVal(rec.corrected_order_num), Boolean(rec.order_mismatch), true);
    setupCoreField("issn", cleanManifestVal(rec.orig_issn || rec.issn), cleanManifestVal(rec.issn), cleanManifestVal(rec.corrected_issn), Boolean(rec.issn_mismatch), !isBook);
    setupCoreField("title", cleanManifestVal(rec.orig_title || rec.title), cleanManifestVal(rec.title), cleanManifestVal(rec.corrected_title), Boolean(rec.title_mismatch), true);

    // Initialize Multi-Copy entries (1 or N copies)
    const expectedQty = getRecordQty(rec);
    activeReceivedQty = Math.max(1, copyMeta?.receivedQty || getRecordReceivedQty(rec) || expectedQty);
    activeCopyIdx = 0;

    const existingCopies = getRecordCopyDetails(rec);
    multiCopyEntries = [];
    for (let i = 0; i < activeReceivedQty; i++) {
        if (existingCopies[i]) {
            multiCopyEntries.push({
                copy: i + 1,
                publication_year: cleanManifestVal(existingCopies[i].publication_year),
                volume: cleanManifestVal(existingCopies[i].volume),
                issues: cleanManifestVal(existingCopies[i].issues),
                parts: cleanManifestVal(existingCopies[i].parts),
                publisher: cleanManifestVal(existingCopies[i].publisher),
                boxno: cleanManifestVal(existingCopies[i].boxno),
                remarks: cleanManifestVal(existingCopies[i].remarks)
            });
        } else if (i === 0) {
            multiCopyEntries.push(makeEmptyCopyEntry(1, rec));
        } else {
            multiCopyEntries.push({
                copy: i + 1,
                publication_year: "",
                volume: "",
                issues: "",
                parts: "",
                publisher: cleanManifestVal(rec.publisher),
                boxno: cleanManifestVal(rec.boxno),
                remarks: ""
            });
        }
    }

    if (copyBadge) {
        if (expectedQty > 1 || activeReceivedQty > 1) {
            copyBadge.textContent = `Qty: ${activeReceivedQty} of ${expectedQty} received`;
            copyBadge.classList.remove("hidden");
        }
    }

    loadCopyIntoInputs(0);
    renderMultiCopyTabs();

    hideCheckModalError();

    const modal = $("othersCheckModal");
    if (modal) modal.classList.remove("hidden");

    // Smart auto-focus: Focus first blank required core field, else Publication Year!
    setTimeout(() => {
        if (fieldState.order.wasBlank && !$("chkOrderInput").value) {
            $("chkOrderInput").focus();
        } else if (fieldState.issn.wasBlank && activeMode === "journal" && !$("chkIssnInput").value) {
            $("chkIssnInput").focus();
        } else if (fieldState.title.wasBlank && !$("chkTitleInput").value) {
            $("chkTitleInput").focus();
        } else if ($("chkPubYear")) {
            $("chkPubYear").focus();
            $("chkPubYear").select();
        }
    }, 60);
}

function setupCoreField(key, origManifestVal, currentVal, correctedVal, hadMismatch, isRequiredIfBlank) {
    const cap = key.charAt(0).toUpperCase() + key.slice(1);
    const labelName = key === "issn" ? "Print ISSN" : cap;

    const card = $(`${key}FieldCard`);
    const rightSlot = $(`${key}StatusRight`);
    const displayWrap = $(`${key}ManifestDisplayWrap`);
    const displayEl = $(`${key}ManifestDisplay`);
    const editWrap = $(`${key}EditWrap`);
    const editLabel = $(`${key}EditLabel`);
    const inputEl = $(`chk${cap}Input`);

    const manifestIsBlank = origManifestVal === "";
    fieldState[key] = {
        wasBlank: manifestIsBlank,
        correcting: manifestIsBlank || hadMismatch,
        origVal: origManifestVal
    };

    if (manifestIsBlank) {
        // Case A: Blank or #N/A in original manifest -> MUST fill up!
        if (card) card.className = "p-3 rounded-xl bg-rose-50/70 oc-card border-2 border-rose-300 space-y-2 pulse-required";
        if (displayWrap) displayWrap.classList.add("hidden");
        if (rightSlot) {
            rightSlot.innerHTML = isRequiredIfBlank
                ? `<span class="blank-required-pill">⚠️ Blank in Manifest — Required to Fill Up</span>`
                : `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300">Blank in Manifest — Fill if Available</span>`;
        }
        if (editWrap) editWrap.classList.remove("hidden");
        if (editLabel) {
            editLabel.textContent = isRequiredIfBlank
                ? `Fill Up ${labelName} (Required — Blank in Manifest) *`
                : `Fill Up ${labelName} (Blank in Manifest)`;
        }
        if (inputEl) inputEl.value = currentVal || correctedVal || "";
    } else {
        // Case B: Present in manifest -> Show in bright YELLOW + "Not Match? Correct Physical" toggle button
        if (card) card.className = "p-3 rounded-xl bg-white oc-card border border-slate-200 space-y-2";
        if (displayWrap) displayWrap.classList.remove("hidden");
        if (displayEl) displayEl.textContent = origManifestVal;

        if (inputEl) inputEl.value = correctedVal || (hadMismatch ? currentVal : "");
        renderMismatchToggleUI(key);
    }
}

function renderMismatchToggleUI(key) {
    const cap = key.charAt(0).toUpperCase() + key.slice(1);
    const labelName = key === "issn" ? "Print ISSN" : cap;
    const state = fieldState[key];
    if (state.wasBlank) return;

    const card = $(`${key}FieldCard`);
    const rightSlot = $(`${key}StatusRight`);
    const editWrap = $(`${key}EditWrap`);
    const editLabel = $(`${key}EditLabel`);

    if (state.correcting) {
        if (card) card.className = "p-3 rounded-xl bg-amber-50/80 oc-card border-2 border-amber-400 space-y-2";
        if (rightSlot) {
            rightSlot.innerHTML = `
                <span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-200 text-amber-950">✏️ Correcting Physical Mismatch</span>
                <button type="button" onclick="toggleMismatchField('${key}')" class="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[10.5px] font-bold transition">
                    ✕ Undo
                </button>
            `;
        }
        if (editWrap) editWrap.classList.remove("hidden");
        if (editLabel) editLabel.textContent = `Corrected Physical ${labelName} (Not Matching Manifest) *`;
    } else {
        if (card) card.className = "p-3 rounded-xl bg-white oc-card border border-slate-200 space-y-2";
        if (rightSlot) {
            rightSlot.innerHTML = `
                <span class="text-[10px] font-extrabold text-emerald-700">✓ Manifest Value</span>
                <button type="button" onclick="toggleMismatchField('${key}')" class="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[10.5px] font-black transition active:scale-95">
                    ✏️ Not Match? Correct Physical
                </button>
            `;
        }
        if (editWrap) editWrap.classList.add("hidden");
    }
}

function toggleMismatchField(key) {
    const state = fieldState[key];
    if (!state || state.wasBlank) return;
    state.correcting = !state.correcting;
    renderMismatchToggleUI(key);

    if (state.correcting) {
        const cap = key.charAt(0).toUpperCase() + key.slice(1);
        const inp = $(`chk${cap}Input`);
        if (inp) {
            setTimeout(() => inp.focus(), 40);
        }
    }
}

function showCheckModalError(msg) {
    const el = $("checkModalError");
    if (el) {
        el.innerHTML = msg;
        el.classList.remove("hidden");
    }
}

function hideCheckModalError() {
    const el = $("checkModalError");
    if (el) el.classList.add("hidden");
}

function closeCheckModal() {
    const modal = $("othersCheckModal");
    if (modal) modal.classList.add("hidden");
    activeCheckRecord = null;
    if ($("isbnInput")) {
        $("isbnInput").value = "";
        $("isbnInput").focus();
    }
}

async function saveCheckingRecord(requestedStatus = "auto") {
    if (!activeCheckRecord) return;
    hideCheckModalError();

    const isHold = requestedStatus === "Hold / Issue";
    const isJournal = activeMode === "journal";

    // Read core fields
    const orderInputVal = cleanManifestVal($("chkOrderInput") ? $("chkOrderInput").value : "");
    const issnInputVal = cleanManifestVal($("chkIssnInput") ? $("chkIssnInput").value : "");
    const titleInputVal = cleanManifestVal($("chkTitleInput") ? $("chkTitleInput").value : "");

    // Sync active copy tab inputs into multiCopyEntries
    syncActiveCopyFromInputs();

    // Read physical details (summary across copies when multi-copy, or single copy)
    const joinDistinct = (vals) => {
        const cleaned = vals.map(cleanManifestVal).filter(Boolean);
        return [...new Set(cleaned)].join(" | ");
    };
    const isMultiCopy = activeReceivedQty > 1 && multiCopyEntries.length > 1;
    const pubYear = isMultiCopy ? joinDistinct(multiCopyEntries.map(c => c.publication_year)) : cleanManifestVal($("chkPubYear") ? $("chkPubYear").value : "");
    const volume = isMultiCopy ? joinDistinct(multiCopyEntries.map(c => c.volume)) : cleanManifestVal($("chkVolume") ? $("chkVolume").value : "");
    const issues = isMultiCopy ? joinDistinct(multiCopyEntries.map(c => c.issues)) : cleanManifestVal($("chkIssues") ? $("chkIssues").value : "");
    const parts = isMultiCopy ? joinDistinct(multiCopyEntries.map(c => c.parts)) : cleanManifestVal($("chkParts") ? $("chkParts").value : "");
    const publisher = isMultiCopy ? joinDistinct(multiCopyEntries.map(c => c.publisher)) : cleanManifestVal($("chkPublisher") ? $("chkPublisher").value : "");
    const boxno = isMultiCopy ? joinDistinct(multiCopyEntries.map(c => c.boxno)) : cleanManifestVal($("chkBoxNo") ? $("chkBoxNo").value : "");
    const remarks = isMultiCopy ? joinDistinct(multiCopyEntries.map(c => c.remarks)) : cleanManifestVal($("chkRemarks") ? $("chkRemarks").value : "");

    // Validation (when saving as Checked, not Hold)
    if (!isHold) {
        const errors = [];

        if (fieldState.order.wasBlank && !orderInputVal) {
            errors.push("<strong>Order</strong> is blank in the manifest — please fill it up.");
        } else if (!fieldState.order.wasBlank && fieldState.order.correcting && !orderInputVal) {
            errors.push("Please enter the <strong>Corrected Physical Order</strong> (or click Undo).");
        }

        if (fieldState.issn.wasBlank && isJournal && !issnInputVal) {
            errors.push("<strong>Print ISSN</strong> is blank in the manifest — please fill it up.");
        } else if (!fieldState.issn.wasBlank && fieldState.issn.correcting && !issnInputVal) {
            errors.push("Please enter the <strong>Corrected Physical Print ISSN</strong> (or click Undo).");
        }

        if (fieldState.title.wasBlank && !titleInputVal) {
            errors.push("<strong>Title</strong> is blank in the manifest — please fill it up.");
        } else if (!fieldState.title.wasBlank && fieldState.title.correcting && !titleInputVal) {
            errors.push("Please enter the <strong>Corrected Physical Title</strong> (or click Undo).");
        }

        if (isMultiCopy) {
            const missingCopyIdx = multiCopyEntries.findIndex(c => !cleanManifestVal(c.publication_year));
            if (missingCopyIdx !== -1) {
                const noun = activeMode === "book" ? "Book" : "Journal";
                errors.push(`Please enter the <strong>Publication Year</strong> for <strong>${noun} ${missingCopyIdx + 1} of ${activeReceivedQty}</strong>.`);
                switchActiveCopyTab(missingCopyIdx);
            }
        } else if (!pubYear) {
            errors.push("Please enter the <strong>Publication Year</strong> from the physical copy.");
        }

        if (errors.length > 0) {
            playBeep(false);
            showCheckModalError("⚠️ <strong>Required Details Missing:</strong><ul class='list-disc list-inside mt-1 space-y-0.5'>" + errors.map((e) => `<li>${e}</li>`).join("") + "</ul>");
            return;
        }
    }

    // Resolve final values & mismatch / blank-filled audit flags
    const finalOrder = fieldState.order.wasBlank
        ? orderInputVal
        : (fieldState.order.correcting ? orderInputVal : fieldState.order.origVal);

    const finalIssn = fieldState.issn.wasBlank
        ? issnInputVal
        : (fieldState.issn.correcting ? issnInputVal : fieldState.issn.origVal);

    const finalTitle = fieldState.title.wasBlank
        ? titleInputVal
        : (fieldState.title.correcting ? titleInputVal : fieldState.title.origVal);

    const orderMismatch = !fieldState.order.wasBlank && fieldState.order.correcting && finalOrder !== fieldState.order.origVal;
    const issnMismatch = !fieldState.issn.wasBlank && fieldState.issn.correcting && finalIssn !== fieldState.issn.origVal;
    const titleMismatch = !fieldState.title.wasBlank && fieldState.title.correcting && finalTitle !== fieldState.title.origVal;

    const wasBlankFilled = Boolean(
        (fieldState.order.wasBlank && finalOrder) ||
        (fieldState.issn.wasBlank && finalIssn) ||
        (fieldState.title.wasBlank && finalTitle)
    );

    const anyCorrected = orderMismatch || issnMismatch || titleMismatch || wasBlankFilled;
    const finalStatus = isHold
        ? "Hold / Issue"
        : (anyCorrected ? "Checked - Corrected" : "Checked - OK");

    const nowIso = new Date().toISOString();
    const operator = getOperatorName();

    const expectedQty = getRecordQty(activeCheckRecord);
    const useNativeQtyCols = await detectOthersQtyCols();

    let finalRemarksVal = remarks || null;
    if (!useNativeQtyCols && (expectedQty > 1 || isMultiCopy)) {
        const tags = [];
        if (expectedQty > 1) tags.push(`[QTY:${expectedQty}]`);
        if (isMultiCopy) tags.push(`[COPIES_JSON:${JSON.stringify(multiCopyEntries)}]`);
        finalRemarksVal = `${tags.join(" ")}${remarks ? " " + remarks : ""}`.trim();
    }

    const updatePayload = {
        // Keep original manifest values untouched when correcting mismatches; only fill order_num/issn/title when originally blank
        order_num: fieldState.order.wasBlank ? (finalOrder || null) : (fieldState.order.origVal || null),
        issn: fieldState.issn.wasBlank ? (finalIssn || null) : (fieldState.issn.origVal || null),
        title: fieldState.title.wasBlank ? (finalTitle || null) : (fieldState.title.origVal || null),
        publisher: publisher || null,
        publication_year: pubYear || null,
        volume: volume || null,
        issues: issues || null,
        parts: parts || null,
        boxno: boxno || null,
        orig_order_num: fieldState.order.origVal || null,
        orig_issn: fieldState.issn.origVal || null,
        orig_title: fieldState.title.origVal || null,
        corrected_order_num: orderMismatch ? finalOrder : (fieldState.order.wasBlank && finalOrder ? finalOrder : null),
        corrected_issn: issnMismatch ? finalIssn : (fieldState.issn.wasBlank && finalIssn ? finalIssn : null),
        corrected_title: titleMismatch ? finalTitle : (fieldState.title.wasBlank && finalTitle ? finalTitle : null),
        order_mismatch: orderMismatch,
        issn_mismatch: issnMismatch,
        title_mismatch: titleMismatch,
        was_blank_filled: wasBlankFilled,
        status: finalStatus,
        remarks: finalRemarksVal,
        checked_by: operator,
        checked_at: nowIso,
        updated_at: nowIso
    };

    if (useNativeQtyCols) {
        updatePayload.quantity = expectedQty;
        updatePayload.received_qty = activeReceivedQty;
        updatePayload.copy_details = isMultiCopy ? multiCopyEntries : null;
    }

    const saveBtn = $("btnSaveChecking");
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = `<span>⏳ Saving...</span>`;
    }

    try {
        const { error } = await sb
            .from(OTHERS_TABLE)
            .update(updatePayload)
            .eq("id", activeCheckRecord.id);

        if (error) throw error;

        // Update local cache instantly
        Object.assign(activeCheckRecord, updatePayload);
        lastCheckedRecordId = activeCheckRecord.id;

        playBeep(true);
        renderLastCheckedCard(activeCheckRecord);
        applyTableFilters();

        const savedIsbn = activeCheckRecord.isbn;
        closeCheckModal();
        showScanFeedback(
            `✅ Saved <code class="font-mono">${escapeHtml(savedIsbn)}</code> as <strong>${escapeHtml(finalStatus)}</strong> ` +
            `(Year: ${escapeHtml(pubYear || "—")}, Vol: ${escapeHtml(volume || "—")}, Issue: ${escapeHtml(issues || "—")}, Parts: ${escapeHtml(parts || "—")}).`,
            "ok"
        );
    } catch (err) {
        console.error("SAVE CHECKING ERROR:", err);
        playBeep(false);
        showCheckModalError(`❌ Failed to save record: ${escapeHtml(err.message || err)}`);
    } finally {
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.innerHTML = `<span>✅</span> <span>Save Checked Details</span> <span class="text-[10px] font-mono bg-white/20 px-1.5 py-0.5 rounded hidden sm:inline">Ctrl+Enter</span>`;
        }
    }
}

function resetLastCheckedCard() {
    const body = $("lastCheckedBody");
    const btn = $("btnReEditLast");
    if (btn) btn.classList.add("hidden");
    if (body) {
        body.innerHTML = `No item checked in this session yet. Scan an ISBN or click any row in the manifest table below.`;
        body.className = "flex-1 flex items-center justify-center text-center py-3 text-xs text-slate-400 font-semibold border border-dashed border-slate-200 rounded-xl bg-slate-50/70 oc-subtle px-3";
    }
}

function renderLastCheckedCard(rec) {
    const body = $("lastCheckedBody");
    const btn = $("btnReEditLast");
    if (btn) btn.classList.remove("hidden");
    if (!body) return;

    const flags = [];
    if (rec.was_blank_filled) flags.push("Blank Filled");
    if (rec.order_mismatch) flags.push("Order Fixed");
    if (rec.issn_mismatch) flags.push("ISSN Fixed");
    if (rec.title_mismatch) flags.push("Title Fixed");

    body.className = "flex-1 rounded-xl border border-emerald-200 bg-emerald-50/50 oc-subtle p-3 text-left space-y-1.5";
    body.innerHTML = `
        <div class="flex items-center justify-between gap-2">
            <span class="font-mono font-black text-xs text-slate-900 oc-text-main">${escapeHtml(rec.isbn)}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-black ${rec.status === "Checked - Corrected" ? "bg-amber-100 text-amber-900" : (rec.status === "Hold / Issue" ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800")}">${escapeHtml(rec.status)}</span>
        </div>
        <div class="text-xs font-extrabold text-slate-800 oc-text-main truncate" title="${escapeHtml(rec.title || "")}">${escapeHtml(rec.title || "—")}</div>
        <div class="flex flex-wrap gap-1.5 text-[10.5px] font-mono font-bold text-slate-600 oc-text-muted">
            <span class="bg-white oc-card px-1.5 py-0.5 rounded border border-slate-200">Year: ${escapeHtml(rec.publication_year || "—")}</span>
            <span class="bg-white oc-card px-1.5 py-0.5 rounded border border-slate-200">Vol: ${escapeHtml(rec.volume || "—")}</span>
            <span class="bg-white oc-card px-1.5 py-0.5 rounded border border-slate-200">Issue: ${escapeHtml(rec.issues || "—")}</span>
            <span class="bg-white oc-card px-1.5 py-0.5 rounded border border-slate-200">Parts: ${escapeHtml(rec.parts || "—")}</span>
        </div>
        ${flags.length ? `<div class="text-[10px] font-black text-amber-800">✏️ ${flags.join(" • ")}</div>` : ""}
    `;
}

function reEditLastChecked() {
    if (lastCheckedRecordId) openCheckModalById(lastCheckedRecordId);
}

/* ---------------- ADD UNLISTED PHYSICAL COPY ---------------- */
function openUnlistedModal(prefillIsbn = "") {
    const curProj = $("projectSelect") && $("projectSelect").value !== "__ALL__" ? $("projectSelect").value : "Others";
    const curLot = $("lotSelect") && $("lotSelect").value !== "__ALL__" ? $("lotSelect").value : "";

    if ($("newProject")) $("newProject").value = curProj || "Others";
    if ($("newLotNo")) $("newLotNo").value = curLot;
    if ($("newIsbn")) $("newIsbn").value = prefillIsbn || "";
    if ($("newOrder")) $("newOrder").value = "";
    if ($("newIssn")) $("newIssn").value = "";
    if ($("newTitle")) $("newTitle").value = "";
    if ($("newPubYear")) $("newPubYear").value = "";
    if ($("newVolume")) $("newVolume").value = "";
    if ($("newIssues")) $("newIssues").value = "";
    if ($("newParts")) $("newParts").value = "";
    if ($("newPublisher")) $("newPublisher").value = "";
    if ($("newRemarks")) $("newRemarks").value = "";

    const modal = $("unlistedCopyModal");
    if (modal) modal.classList.remove("hidden");
    setTimeout(() => {
        if (prefillIsbn && $("newOrder")) $("newOrder").focus();
        else if ($("newIsbn")) $("newIsbn").focus();
    }, 50);
}

function closeUnlistedModal() {
    const modal = $("unlistedCopyModal");
    if (modal) modal.classList.add("hidden");
}

async function saveUnlistedCopy() {
    const project = cleanManifestVal($("newProject")?.value) || "Others";
    const lotno = cleanManifestVal($("newLotNo")?.value);
    const isbn = cleanManifestVal($("newIsbn")?.value);
    const order_num = cleanManifestVal($("newOrder")?.value);
    const issn = cleanManifestVal($("newIssn")?.value);
    const title = cleanManifestVal($("newTitle")?.value);
    const publication_year = cleanManifestVal($("newPubYear")?.value);
    const volume = cleanManifestVal($("newVolume")?.value);
    const issues = cleanManifestVal($("newIssues")?.value);
    const parts = cleanManifestVal($("newParts")?.value);
    const publisher = cleanManifestVal($("newPublisher")?.value);
    const remarks = cleanManifestVal($("newRemarks")?.value);

    if (!lotno || !isbn || !order_num || !title || !publication_year) {
        alert("Please fill in required fields: Lot No., ISBN, Order, Title, and Publication Year.");
        return;
    }

    const nowIso = new Date().toISOString();
    const row = {
        item_type: activeMode,
        project,
        lotno,
        isbn,
        order_num,
        issn: issn || null,
        title,
        publisher: publisher || null,
        publication_year,
        volume: volume || null,
        issues: issues || null,
        parts: parts || null,
        orig_order_num: null,
        orig_issn: null,
        orig_title: null,
        was_blank_filled: true,
        status: "Checked - OK",
        remarks: remarks ? `[Unlisted Physical] ${remarks}` : "[Unlisted Physical]",
        checked_by: getOperatorName(),
        checked_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso
    };

    try {
        const { data, error } = await sb.from(OTHERS_TABLE).insert([row]).select();
        if (error) throw error;
        if (data && data[0]) {
            allRecords.push(data[0]);
            lastCheckedRecordId = data[0].id;
            renderLastCheckedCard(data[0]);
        }
        playBeep(true);
        populateDropdowns();
        applyTableFilters();
        closeUnlistedModal();
        showScanFeedback(`✅ Added unlisted physical copy <code class="font-mono">${escapeHtml(isbn)}</code> (${escapeHtml(title)}).`, "ok");
    } catch (err) {
        console.error("ADD UNLISTED ERROR:", err);
        alert("Failed to save unlisted copy: " + (err.message || err));
    }
}

/* ---------------- DIRECT MANIFEST IMPORT (.xlsx / .csv) ---------------- */
function openImportModal() {
    if (!isAdminUser()) {
        alert("⛔ Access Restricted\n\nOnly Administrators can import manifests.");
        return;
    }
    pendingImportRows = [];
    if ($("directImportFile")) $("directImportFile").value = "";
    if ($("directImportPreview")) $("directImportPreview").classList.add("hidden");
    if ($("directImportProgressWrap")) $("directImportProgressWrap").classList.add("hidden");
    if ($("btnStartDirectImport")) {
        $("btnStartDirectImport").disabled = true;
        $("btnStartDirectImport").textContent = "⬆️ Import Now";
    }
    const modal = $("importManifestModal");
    if (modal) modal.classList.remove("hidden");
}

function closeImportModal() {
    if (isImporting) return;
    const modal = $("importManifestModal");
    if (modal) modal.classList.add("hidden");
}

function parseCSVText(text) {
    const rows = [];
    let row = [];
    let value = "";
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const next = text[i + 1];
        if (ch === '"') {
            if (inQuotes && next === '"') { value += '"'; i++; }
            else { inQuotes = !inQuotes; }
            continue;
        }
        if (ch === "," && !inQuotes) { row.push(value.trim()); value = ""; continue; }
        if ((ch === "\n" || ch === "\r") && !inQuotes) {
            if (ch === "\r" && next === "\n") i++;
            row.push(value.trim()); value = "";
            if (row.some((c) => c !== "")) rows.push(row);
            row = [];
            continue;
        }
        value += ch;
    }
    if (value !== "" || row.length) {
        row.push(value.trim());
        if (row.some((c) => c !== "")) rows.push(row);
    }
    return rows;
}

function findHeaderCol(headers, aliases) {
    for (const a of aliases) {
        const idx = headers.indexOf(a);
        if (idx !== -1) return idx;
    }
    for (const a of aliases) {
        const normA = a.replace(/[^a-z0-9]/g, "");
        const idx = headers.findIndex((h) => h.replace(/[^a-z0-9]/g, "") === normA);
        if (idx !== -1) return idx;
    }
    return -1;
}

async function previewDirectImportFile(event) {
    const file = event.target?.files?.[0];
    const previewBox = $("directImportPreview");
    const btn = $("btnStartDirectImport");
    if (!file) return;

    try {
        let rawRows = [];
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
            if (typeof XLSX === "undefined") throw new Error("SheetJS library not loaded.");
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: "array" });
            const sheet = wb.Sheets[wb.SheetNames[0]];
            rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" })
                .filter((r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim() !== ""))
                .map((r) => r.map((c) => String(c ?? "").trim()));
        } else {
            rawRows = parseCSVText(await file.text());
        }

        if (rawRows.length < 2) throw new Error("File contains no data rows.");

        const headers = rawRows[0].map((h) => String(h || "").trim().replace(/^\uFEFF/, "").toLowerCase());
        const iLot = findHeaderCol(headers, ["lot no.", "lot no", "lotno", "lot_no", "lot"]);
        const iIsbn = findHeaderCol(headers, ["isbn", "barcode", "item_isbn"]);
        const iOrder = findHeaderCol(headers, ["order", "order no", "order no.", "order_num", "order_number"]);
        const iIssn = findHeaderCol(headers, ["print issn", "issn", "print_issn"]);
        const iTitle = findHeaderCol(headers, ["title", "journal name", "journal_name", "book title", "book_title", "name"]);
        const iPub = findHeaderCol(headers, ["publisher", "pub"]);
        const iYear = findHeaderCol(headers, ["publication year", "pub year", "publication_year", "year"]);
        const iVol = findHeaderCol(headers, ["volume", "vol"]);
        const iIssues = findHeaderCol(headers, ["issues", "issue", "issue no"]);
        const iParts = findHeaderCol(headers, ["parts", "part", "quantity/part"]);
        const iProj = findHeaderCol(headers, ["project", "project name", "project_name"]);
        const iBox = findHeaderCol(headers, ["box no.", "box no", "boxno", "box_no"]);

        if (iIsbn === -1 || iLot === -1) {
            throw new Error("Missing required columns: Lot No. and ISBN.");
        }

        let blankCoreCount = 0;
        const lotsFound = new Set();

        pendingImportRows = rawRows.slice(1).map((r) => {
            const lotno = cleanManifestVal(r[iLot]);
            const isbn = cleanManifestVal(r[iIsbn]);
            if (!isbn || !lotno) return null;

            const order_num = iOrder !== -1 ? cleanManifestVal(r[iOrder]) : "";
            const issn = iIssn !== -1 ? cleanManifestVal(r[iIssn]) : "";
            const title = iTitle !== -1 ? cleanManifestVal(r[iTitle]) : "";
            const publisher = iPub !== -1 ? cleanManifestVal(r[iPub]) : "";
            const publication_year = iYear !== -1 ? cleanManifestVal(r[iYear]) : "";
            const volume = iVol !== -1 ? cleanManifestVal(r[iVol]) : "";
            const issues = iIssues !== -1 ? cleanManifestVal(r[iIssues]) : "";
            const parts = iParts !== -1 ? cleanManifestVal(r[iParts]) : "";
            const project = (iProj !== -1 ? cleanManifestVal(r[iProj]) : "") || "Others";
            const boxno = iBox !== -1 ? cleanManifestVal(r[iBox]) : "";

            lotsFound.add(lotno);
            if (!order_num || !title || (activeMode === "journal" && !issn)) {
                blankCoreCount++;
            }

            return {
                item_type: activeMode,
                lotno,
                isbn,
                order_num: order_num || null,
                issn: issn || null,
                title: title || null,
                publisher: publisher || null,
                publication_year: publication_year || null,
                volume: volume || null,
                issues: issues || null,
                parts: parts || null,
                project,
                boxno: boxno || null,
                orig_order_num: order_num || null,
                orig_issn: issn || null,
                orig_title: title || null,
                status: "Pending"
            };
        }).filter(Boolean);

        // Consolidate duplicate (project, isbn) rows by summing quantity!
        const groupedMap = new Map();
        const consolidated = [];
        let mergedDupCount = 0;
        pendingImportRows.forEach((r) => {
            const k = `${String(r.project || "Others").toLowerCase().trim()}|${normCode(r.isbn)}`;
            if (groupedMap.has(k)) {
                const ex = groupedMap.get(k);
                ex.quantity = (ex.quantity || 1) + 1;
                if (!ex.order_num && r.order_num) { ex.order_num = r.order_num; ex.orig_order_num = r.order_num; }
                if (!ex.issn && r.issn) { ex.issn = r.issn; ex.orig_issn = r.issn; }
                if (!ex.title && r.title) { ex.title = r.title; ex.orig_title = r.title; }
                if (!ex.publisher && r.publisher) ex.publisher = r.publisher;
                if (!ex.publication_year && r.publication_year) ex.publication_year = r.publication_year;
                if (!ex.volume && r.volume) ex.volume = r.volume;
                if (!ex.issues && r.issues) ex.issues = r.issues;
                if (!ex.parts && r.parts) ex.parts = r.parts;
                mergedDupCount++;
            } else {
                r.quantity = 1;
                groupedMap.set(k, r);
                consolidated.push(r);
            }
        });
        pendingImportRows = consolidated;

        if (previewBox) {
            previewBox.classList.remove("hidden");
            previewBox.innerHTML = `
                <div class="font-black text-emerald-700">✅ Parsed ${pendingImportRows.length.toLocaleString()} unique ISBN row(s) ready for <strong>Others ${activeMode === "book" ? "Book" : "Journal"} Checking</strong></div>
                ${mergedDupCount > 0 ? `<div class="text-indigo-700 font-black">📦 Consolidated <strong>${mergedDupCount.toLocaleString()}</strong> duplicate ISBN(s) into Quantity counts!</div>` : ""}
                <div class="text-slate-600 oc-text-muted">Lots detected: <strong>${Array.from(lotsFound).join(", ") || "—"}</strong></div>
                <div class="text-amber-700 font-bold">⚠️ Rows with blank / #N/A Order, Print ISSN, or Title (operators will fill during checking): <strong>${blankCoreCount.toLocaleString()}</strong></div>
            `;
        }
        if (btn) {
            btn.disabled = pendingImportRows.length === 0;
            btn.textContent = `⬆️ Import ${pendingImportRows.length.toLocaleString()} Rows`;
        }
    } catch (err) {
        pendingImportRows = [];
        if (previewBox) {
            previewBox.classList.remove("hidden");
            previewBox.innerHTML = `<div class="font-black text-rose-700">❌ ${escapeHtml(err.message || err)}</div>`;
        }
        if (btn) btn.disabled = true;
    }
}

async function executeDirectImport() {
    if (!isAdminUser()) {
        alert("⛔ Access Restricted\n\nOnly Administrators can import manifests.");
        return;
    }
    if (!pendingImportRows.length || isImporting) return;

    const modeLabel = activeMode === "book" ? "Others Book Checking" : "Others Journal Checking";
    if (!confirm(`Import ${pendingImportRows.length.toLocaleString()} row(s) into "${modeLabel}" (others_checking_list)?\n\nAll rows including multi-copy ISBNs will be imported.`)) {
        return;
    }

    isImporting = true;
    const btn = $("btnStartDirectImport");
    const progWrap = $("directImportProgressWrap");
    const progText = $("directImportProgressText");
    const progPct = $("directImportProgressPct");
    const progBar = $("directImportProgressBar");

    if (btn) btn.disabled = true;
    if (progWrap) progWrap.classList.remove("hidden");

    const BATCH = 500;
    const total = pendingImportRows.length;
    const nowIso = new Date().toISOString();

    try {
        const useNativeQty = await detectOthersQtyCols();
        for (let i = 0; i < total; i += BATCH) {
            const rawChunk = pendingImportRows.slice(i, i + BATCH);
            const done = Math.min(i + BATCH, total);
            const pct = Math.round((done / total) * 100);
            if (progText) progText.textContent = `Uploading ${done.toLocaleString()} / ${total.toLocaleString()} unique ISBNs...`;
            if (progPct) progPct.textContent = `${pct}%`;
            if (progBar) progBar.style.width = `${pct}%`;

            // Check existing DB rows so duplicate uploads increment quantity instead of duplicating
            const existingMap = new Map();
            const isbns = Array.from(new Set(rawChunk.map(r => r.isbn).filter(Boolean)));
            if (isbns.length > 0) {
                const selCols = useNativeQty ? "id, project, isbn, quantity, remarks" : "id, project, isbn, remarks";
                const { data: exRows } = await sb
                    .from(OTHERS_TABLE)
                    .select(selCols)
                    .eq("item_type", activeMode)
                    .in("isbn", isbns);
                (exRows || []).forEach(ex => {
                    const k = `${String(ex.project || "Others").toLowerCase().trim()}|${normCode(ex.isbn)}`;
                    if (!existingMap.has(k)) existingMap.set(k, ex);
                });
            }

            const toInsert = [];
            for (const r of rawChunk) {
                const addQty = Math.max(1, parseInt(r.quantity || 1, 10) || 1);
                const k = `${String(r.project || "Others").toLowerCase().trim()}|${normCode(r.isbn)}`;
                const ex = existingMap.get(k);
                if (ex) {
                    const prevQty = getRecordQty(ex);
                    const newQty = prevQty + addQty;
                    const upd = { updated_at: nowIso };
                    if (useNativeQty) {
                        upd.quantity = newQty;
                    } else {
                        const cleanRem = stripQtyMetaFromRemarks(ex.remarks);
                        upd.remarks = `[QTY:${newQty}]${cleanRem ? " " + cleanRem : ""}`;
                    }
                    await sb.from(OTHERS_TABLE).update(upd).eq("id", ex.id);
                    ex.quantity = newQty;
                } else {
                    const rowObj = { ...r, created_at: nowIso, updated_at: nowIso };
                    if (useNativeQty) {
                        rowObj.quantity = addQty;
                    } else {
                        delete rowObj.quantity;
                        if (addQty > 1) rowObj.remarks = `[QTY:${addQty}]`;
                    }
                    toInsert.push(rowObj);
                }
            }

            if (toInsert.length > 0) {
                const { error } = await sb.from(OTHERS_TABLE).insert(toInsert);
                if (error) throw error;
            }
        }

        playBeep(true);
        isImporting = false;
        closeImportModal();
        alert(`✅ Successfully imported ${total.toLocaleString()} rows into ${modeLabel}!`);
        await initStationData();
    } catch (err) {
        console.error("DIRECT IMPORT ERROR:", err);
        playBeep(false);
        isImporting = false;
        if (btn) btn.disabled = false;
        if (isMissingTableError(err)) {
            alert("Table 'others_checking_list' does not exist in Supabase yet. Opening SQL Setup modal...");
            closeImportModal();
            openSqlModal();
        } else {
            alert("Import failed: " + (err.message || err));
        }
    }
}

/* ---------------- EXPORT CHECKED REPORT (.xlsx & .csv) ---------------- */
function exportCheckingReport(format = "xlsx") {
    if (!isAdminUser()) {
        alert("⛔ Access Restricted\n\nOnly Administrators can export reports.");
        return;
    }
    const rowsToExport = filteredRecords.length > 0 ? filteredRecords : getScopedRecords();
    if (!rowsToExport.length) {
        alert("No records available to export in the current view.");
        return;
    }

    const modeSlug = activeMode === "book" ? "others_book_checking" : "others_journal_checking";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `${modeSlug}_${stamp}.${format === "xlsx" ? "xlsx" : "csv"}`;

    const data = [];
    rowsToExport.forEach((r) => {
        const mismatchFlags = [];
        if (r.order_mismatch) mismatchFlags.push("Order Mismatch");
        if (r.issn_mismatch) mismatchFlags.push("Print ISSN Mismatch");
        if (r.title_mismatch) mismatchFlags.push("Title Mismatch");
        if (r.was_blank_filled) mismatchFlags.push("Blank Filled");

        const expQty = getRecordQty(r);
        const recvQty = getRecordReceivedQty(r);
        const copies = getRecordCopyDetails(r);

        if (copies.length > 1) {
            copies.forEach((c, idx) => {
                data.push({
                    "Lot No.": cleanManifestVal(r.lotno),
                    "ISBN": cleanManifestVal(r.isbn),
                    "Expected Qty": expQty,
                    "Received Qty": recvQty,
                    "Copy #": `${idx + 1} of ${copies.length}`,
                    "Order": cleanManifestVal(r.order_num),
                    "Print ISSN": cleanManifestVal(r.issn),
                    "Title": cleanManifestVal(r.title),
                    "Publisher": cleanManifestVal(c.publisher || r.publisher),
                    "Publication Year": cleanManifestVal(c.publication_year),
                    "Volume": cleanManifestVal(c.volume),
                    "Issues": cleanManifestVal(c.issues),
                    "Parts": cleanManifestVal(c.parts),
                    "Project": cleanManifestVal(r.project) || "Others",
                    "Checking Status": r.status || "Pending",
                    "Discrepancy / Fill Flags": mismatchFlags.join(" | "),
                    "Original Manifest Order": cleanManifestVal(r.orig_order_num),
                    "Original Manifest Print ISSN": cleanManifestVal(r.orig_issn),
                    "Original Manifest Title": cleanManifestVal(r.orig_title),
                    "Corrected Physical Order": cleanManifestVal(r.corrected_order_num),
                    "Corrected Physical Print ISSN": cleanManifestVal(r.corrected_issn),
                    "Corrected Physical Title": cleanManifestVal(r.corrected_title),
                    "Box No.": cleanManifestVal(c.boxno || r.boxno),
                    "Remarks": cleanManifestVal(c.remarks),
                    "Checked By": r.checked_by || "",
                    "Checked At": r.checked_at ? new Date(r.checked_at).toLocaleString() : ""
                });
            });
        } else {
            data.push({
                "Lot No.": cleanManifestVal(r.lotno),
                "ISBN": cleanManifestVal(r.isbn),
                "Expected Qty": expQty,
                "Received Qty": recvQty,
                "Copy #": expQty > 1 ? `1 of ${recvQty}` : "1",
                "Order": cleanManifestVal(r.order_num),
                "Print ISSN": cleanManifestVal(r.issn),
                "Title": cleanManifestVal(r.title),
                "Publisher": cleanManifestVal(r.publisher),
                "Publication Year": cleanManifestVal(r.publication_year),
                "Volume": cleanManifestVal(r.volume),
                "Issues": cleanManifestVal(r.issues),
                "Parts": cleanManifestVal(r.parts),
                "Project": cleanManifestVal(r.project) || "Others",
                "Checking Status": r.status || "Pending",
                "Discrepancy / Fill Flags": mismatchFlags.join(" | "),
                "Original Manifest Order": cleanManifestVal(r.orig_order_num),
                "Original Manifest Print ISSN": cleanManifestVal(r.orig_issn),
                "Original Manifest Title": cleanManifestVal(r.orig_title),
                "Corrected Physical Order": cleanManifestVal(r.corrected_order_num),
                "Corrected Physical Print ISSN": cleanManifestVal(r.corrected_issn),
                "Corrected Physical Title": cleanManifestVal(r.corrected_title),
                "Box No.": cleanManifestVal(r.boxno),
                "Remarks": stripQtyMetaFromRemarks(r.remarks),
                "Checked By": r.checked_by || "",
                "Checked At": r.checked_at ? new Date(r.checked_at).toLocaleString() : ""
            });
        }
    });

    if (format === "xlsx" && typeof XLSX !== "undefined") {
        const ws = XLSX.utils.json_to_sheet(data);
        ws["!cols"] = [
            { wch: 13 }, { wch: 16 }, { wch: 20 }, { wch: 14 }, { wch: 40 },
            { wch: 26 }, { wch: 16 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
            { wch: 12 }, { wch: 20 }, { wch: 28 }, { wch: 20 }, { wch: 16 },
            { wch: 34 }, { wch: 20 }, { wch: 16 }, { wch: 34 }, { wch: 12 },
            { wch: 28 }, { wch: 18 }, { wch: 22 }
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, activeMode === "book" ? "Others Book Checking" : "Others Journal Checking");
        XLSX.writeFile(wb, fileName);
    } else {
        const headers = Object.keys(data[0]);
        const csvLines = [
            headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(","),
            ...data.map((row) => headers.map((h) => `"${String(row[h] ?? "").replace(/"/g, '""')}"`).join(","))
        ];
        const blob = new Blob([csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName.replace(/\.xlsx$/i, ".csv");
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
}

function downloadOthersTemplate() {
    if (!isAdminUser()) {
        alert("⛔ Access Restricted\n\nOnly Administrators can download manifest templates.");
        return;
    }
    const headers = [
        "Lot No.", "ISBN", "Order", "Print ISSN", "Title",
        "Publisher", "Publication Year", "Volume", "Issues", "Parts", "Project"
    ];
    const sample = activeMode === "book"
        ? [
            ["Lot-160", "9780140449136", "Jaguar order 1", "", "The Odyssey", "", "", "", "", "", "Others"],
            ["Lot-160", "5665656588", "", "", "", "", "", "", "", "", "Others"]
        ]
        : [
            ["Lot-160J", "3146598843", "Jaguar order 1", "0001-6489", "Acta Oto-Laryngologica", "", "", "", "", "", "Others"],
            ["Lot-160", "5665656588", "Others", "", "", "", "", "", "", "", "Others"]
        ];
    const fileName = activeMode === "book"
        ? "others_book_checking_template.xlsx"
        : "others_journal_checking_template.xlsx";

    if (typeof XLSX !== "undefined") {
        const ws = XLSX.utils.aoa_to_sheet([headers, ...sample]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Manifest");
        XLSX.writeFile(wb, fileName);
    } else {
        const csv = [headers, ...sample].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName.replace(".xlsx", ".csv");
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
}

/* ---------------- SQL MODAL ---------------- */
function openSqlModal() {
    const m = $("othersSqlModal");
    if (m) m.classList.remove("hidden");
}

function closeSqlModal() {
    const m = $("othersSqlModal");
    if (m) m.classList.add("hidden");
}

async function copyOthersSql() {
    const ta = $("othersSqlText");
    if (!ta) return;
    try {
        await navigator.clipboard.writeText(ta.value);
        if ($("copyOthersSqlIcon")) $("copyOthersSqlIcon").textContent = "✅";
        if ($("copyOthersSqlLabel")) $("copyOthersSqlLabel").textContent = "Copied to Clipboard!";
        setTimeout(() => {
            if ($("copyOthersSqlIcon")) $("copyOthersSqlIcon").textContent = "📋";
            if ($("copyOthersSqlLabel")) $("copyOthersSqlLabel").textContent = "Copy SQL to Clipboard";
        }, 2400);
    } catch (e) {
        ta.select();
        document.execCommand("copy");
        alert("SQL copied to clipboard!");
    }
}

// Expose handlers globally for inline onclick attributes
window.switchCheckingMode = switchCheckingMode;
window.reloadActiveScope = reloadActiveScope;
window.onProjectChange = onProjectChange;
window.onLotChange = onLotChange;
window.setStatusFilter = setStatusFilter;
window.onTableSearchInput = onTableSearchInput;
window.clearTableSearch = clearTableSearch;
window.changeTablePage = changeTablePage;
window.handleBarcodeScan = handleBarcodeScan;
window.clearScannerInput = clearScannerInput;
window.toggleAudioBeep = toggleAudioBeep;
window.openCameraBarcodeScanner = openCameraBarcodeScanner;
window.openCheckModalById = openCheckModalById;
window.openQtyPromptModal = openQtyPromptModal;
window.closeQtyPromptModal = closeQtyPromptModal;
window.adjustQtyPromptInput = adjustQtyPromptInput;
window.confirmQtyAndProceed = confirmQtyAndProceed;
window.reopenQtyPromptFromModal = reopenQtyPromptFromModal;
window.switchActiveCopyTab = switchActiveCopyTab;
window.copyFromFirstCopy = copyFromFirstCopy;
window.closeCheckModal = closeCheckModal;
window.toggleMismatchField = toggleMismatchField;
window.saveCheckingRecord = saveCheckingRecord;
window.reEditLastChecked = reEditLastChecked;
window.openImportModal = openImportModal;
window.closeImportModal = closeImportModal;
window.previewDirectImportFile = previewDirectImportFile;
window.executeDirectImport = executeDirectImport;
window.downloadOthersTemplate = downloadOthersTemplate;
window.exportCheckingReport = exportCheckingReport;
window.openUnlistedModal = openUnlistedModal;
window.closeUnlistedModal = closeUnlistedModal;
window.saveUnlistedCopy = saveUnlistedCopy;
window.openSqlModal = openSqlModal;
window.closeSqlModal = closeSqlModal;
window.copyOthersSql = copyOthersSql;
window.goBackDashboard = goBackDashboard;
window.logout = logout;
