/* ============================================================================
   SHEESHABLES WMS — JOURNAL QA STATION (COLUMNS A–V)
   File: js/journal-qa.js
   Table: public.journal_qa_list
   Rules:
     - Only Admin can Upload / Export / View SQL Setup
     - Upload requires non-blank values in ALL 14 columns A–N (matched by header
       name regardless of column position!)
     - Columns O–U start blank ('For QA') and accept 'OK' or 'Fail: <notes>' during QA
     - All 7 OK  => 'QA PASSED'
     - Any Fail  => 'QA FAILED'
     - Any blank => 'For QA'
     - Completed QA items immediately leave the 'For QA' queue
   ============================================================================ */

const QA_TABLE = "journal_qa_list";
const QA_PAGE_SIZE = 100;

const $ = (id) => document.getElementById(id);

const QA_CHECK_FIELDS = [
    { col: "O", dbKey: "front_cover_image", label: "Front Cover Image (Client)" },
    { col: "P", dbKey: "back_cover_image", label: "Back Cover Image (Internal)" },
    { col: "Q", dbKey: "title_page_image", label: "Title Page Image (Client)" },
    { col: "R", dbKey: "spine_image", label: "Spine Image (Client)" },
    { col: "S", dbKey: "edition_notice_image", label: "Edition Notice Image (Client)" },
    { col: "T", dbKey: "box_a_image", label: "Box A Image (Internal)" },
    { col: "U", dbKey: "box_b_image", label: "Box B Image (Internal)" }
];

// Position-independent header aliases for all 14 required columns A–N
const REQUIRED_QA_HEADERS = [
    { col: "A", key: "lotno", label: "Lot No.", aliases: ["lot no.", "lot no", "lotno", "lot_no", "lot"] },
    { col: "B", key: "boxno", label: "Box No.", aliases: ["box no.", "box no", "boxno", "box_no", "box", "carton"] },
    { col: "C", key: "isbn", label: "ISBN", aliases: ["isbn", "barcode", "item_isbn"] },
    { col: "D", key: "counts", label: "Counts", aliases: ["counts", "count", "qty", "quantity"] },
    { col: "E", key: "order_num", label: "Order", aliases: ["order", "order no", "order no.", "order_num", "order_number"] },
    { col: "F", key: "issn", label: "Print ISSN", aliases: ["print issn", "issn", "print_issn"] },
    { col: "G", key: "title", label: "Journal name", aliases: ["journal name", "journal_name", "title", "journal title", "journal"] },
    { col: "H", key: "publisher", label: "Publisher", aliases: ["publisher", "pub"] },
    { col: "I", key: "publication_year", label: "Publication Year", aliases: ["publication year", "pub year", "publication_year", "year"] },
    { col: "J", key: "volume", label: "Volume", aliases: ["volume", "vol"] },
    { col: "K", key: "issues", label: "Issues", aliases: ["issues", "issue", "issue no", "issue_no"] },
    { col: "L", key: "parts", label: "Parts", aliases: ["parts", "part"] },
    { col: "M", key: "inventory_status_ph", label: "Inventory Status PH (Dropdown)", aliases: ["inventory status  ph (dropdown)", "inventory status ph (dropdown)", "inventory status ph", "inventory status", "inventory_status_ph", "inventory_status"] },
    { col: "N", key: "s3_path_image", label: "S3 Path Image", aliases: ["s3 path image", "s3_path_image", "s3 path", "image path", "s3"] }
];

const OPTIONAL_QA_HEADERS = [
    { key: "front_cover_image", aliases: ["front cover image (client)", "front cover image", "front_cover_image", "front cover"] },
    { key: "back_cover_image", aliases: ["back cover image (internal)", "back cover image", "back_cover_image", "back cover"] },
    { key: "title_page_image", aliases: ["title page image (client)", "title page image", "title_page_image", "title page"] },
    { key: "spine_image", aliases: ["spine image (client)", "spine image", "spine_image", "spine"] },
    { key: "edition_notice_image", aliases: ["edition notice image (client)", "edition notice image", "edition_notice_image", "edition notice"] },
    { key: "box_a_image", aliases: ["box a image (internal)", "box a image", "box_a_image", "box a"] },
    { key: "box_b_image", aliases: ["box b image (internal)", "box b image", "box_b_image", "box b"] }
];

/* ---------------- STATE ---------------- */
let allQaRecords = [];
let filteredQaRecords = [];
let activeQaTab = "for_qa"; // DEFAULT: 'for_qa' (done items auto-disappear from For QA!)
let qaCurrentPage = 1;
let activeQaIsbnOwners = new Map();
let activeQaRecord = null;
let modalQaValues = {}; // { front_cover_image: 'OK' | 'Fail: ...' | '', ... }
let lastQaRecordId = null;

// Admin Upload State
let selectedQaFile = null;
let parsedQaValidRows = [];
let parsedQaInvalidRows = [];
let isQaUploading = false;

/* ---------------- HELPERS ---------------- */
function n(val) {
    return String(val ?? "").trim();
}

function cleanIsbnVal(val) {
    let s = String(val ?? "").trim();
    // Strip Excel float formatting like "4679377686.00" -> "4679377686"
    if (/^\d+\.0+$/.test(s)) {
        s = s.replace(/\.0+$/, "");
    }
    return s;
}

function normalizeQaIsbn(val) {
    return cleanIsbnVal(val).replace(/[\s-]/g, "").toUpperCase();
}

function parseQaCheckValue(val) {
    const raw = String(val ?? "").trim();
    if (!raw) return { state: "", note: "", dbValue: "" };
    const up = raw.toUpperCase();
    if (up === "OK" || up === "Y" || up === "YES") {
        return { state: "OK", note: "", dbValue: "OK" };
    }
    if (up === "N" || up === "NO" || up === "FAIL") {
        return { state: "FAIL", note: "", dbValue: "Fail" };
    }
    const strippedNote = raw.replace(/^fail\s*[:\-–]\s*/i, "").trim();
    return {
        state: "FAIL",
        note: strippedNote,
        dbValue: strippedNote ? `Fail: ${strippedNote}` : "Fail"
    };
}

function normalizeYN(val) {
    return parseQaCheckValue(val).dbValue;
}

function computeQaStatus(row) {
    if (String(row.qa_status || "").trim() === "For Retake") return "For Retake";
    const states = QA_CHECK_FIELDS.map((f) => parseQaCheckValue(row[f.dbKey]).state);
    // If ANY of O-U is blank, it is either 'Ongoing QA' (claimed by an operator) or 'For QA'
    if (states.some((s) => s === "")) {
        if (String(row.qa_status || "").trim() === "Ongoing QA" || n(row.qa_by)) {
            return "Ongoing QA";
        }
        return "For QA";
    }
    // If ANY of O-U is 'FAIL', automatically 'QA FAILED'
    if (states.some((s) => s === "FAIL")) return "QA FAILED";
    // All 7 are 'OK' => 'QA PASSED'
    return "QA PASSED";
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
        n(localStorage.getItem("userName")) ||
        n(localStorage.getItem("username")) ||
        n(localStorage.getItem("fullname")) ||
        "Operator"
    );
}

function isAdminUser() {
    return (localStorage.getItem("role") || "").trim().toLowerCase() === "admin";
}

function canEditQaRecord(rec) {
    if (!rec) return false;
    const st = computeQaStatus(rec);
    // Anyone can QA a pending 'For QA' item
    if (st === "For QA") return true;
    // Completed QA (QA PASSED / QA FAILED): ONLY the user who QA'd it OR Admin can edit
    if (isAdminUser()) return true;
    const owner = n(rec.qa_by).toLowerCase();
    const meList = [
        n(localStorage.getItem("userName")).toLowerCase(),
        n(localStorage.getItem("username")).toLowerCase(),
        n(localStorage.getItem("fullname")).toLowerCase()
    ].filter(Boolean);
    return Boolean(owner && meList.includes(owner));
}

function applyQaAdminVisibility() {
    const admin = isAdminUser();
    ["btnQaUpload", "btnQaExportXlsx", "btnQaExportCsv", "btnExportForRetake", "btnQaSqlSetup", "btnBannerSqlSetup"].forEach((id) => {
        const el = $(id);
        if (!el) return;
        if (admin) el.classList.remove("hidden");
        else el.classList.add("hidden");
    });
}

function playQaBeep(success = true) {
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

function goBackDashboard() {
    const role = (localStorage.getItem("role") || "").trim().toLowerCase();
    if (role === "admin" && document.referrer && document.referrer.includes("admin-dashboard")) {
        window.location.href = "admin-dashboard.html";
    } else {
        window.location.href = "dashboard.html";
    }
}

function logout() {
    ["userName", "username", "role", "inventoryProject", "inventoryLot", "inventoryBox"].forEach((k) => localStorage.removeItem(k));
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

/* ---------------- INIT ---------------- */
document.addEventListener("DOMContentLoaded", () => {
    if ($("operatorNameBadge")) $("operatorNameBadge").textContent = getOperatorName();
    applyQaAdminVisibility();

    document.addEventListener("keydown", (e) => {
        const qaModal = $("qaCheckModal");
        const isQaOpen = qaModal && !qaModal.classList.contains("hidden");
        if (e.key === "Escape") {
            if (isQaOpen) closeQaModal();
            else if ($("qaImportModal") && !$("qaImportModal").classList.contains("hidden")) closeQaImportModal();
            else if ($("qaSqlModal") && !$("qaSqlModal").classList.contains("hidden")) closeQaSqlModal();
        } else if (isQaOpen && (e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            saveQaResult();
        }
    });

    loadQaData();
    initQaRealtimeSync();
});

let qaRealtimeChannel = null;
function initQaRealtimeSync() {
    if (qaRealtimeChannel || typeof sb === "undefined" || typeof sb.channel !== "function") return;
    try {
        qaRealtimeChannel = sb
            .channel("journal-qa-live-sync")
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: QA_TABLE },
                (payload) => {
                    const ev = payload.eventType;
                    if (ev === "INSERT" && payload.new) {
                        const row = { ...payload.new, qa_status: computeQaStatus(payload.new) };
                        const idx = allQaRecords.findIndex((r) => r.id === row.id);
                        if (idx === -1) allQaRecords.push(row);
                        else allQaRecords[idx] = row;
                        applyQaFilters();
                    } else if (ev === "UPDATE" && payload.new) {
                        const row = { ...payload.new, qa_status: computeQaStatus(payload.new) };
                        const idx = allQaRecords.findIndex((r) => r.id === row.id);
                        if (idx !== -1) allQaRecords[idx] = row;
                        else allQaRecords.push(row);
                        applyQaFilters();
                    } else if (ev === "DELETE" && payload.old) {
                        allQaRecords = allQaRecords.filter((r) => r.id !== payload.old.id);
                        applyQaFilters();
                    }
                }
            )
            .subscribe();
    } catch (e) {
        console.warn("QA Realtime subscription warning:", e);
    }

    // Realtime postgres_changes handles live updates; manual Sync button is available if needed.
    // (Removed 15s full-table setInterval polling to prevent excessive Supabase egress.)
}

/* ---------------- DATA LOADING (PAGINATED FOR LARGE DATASETS) ---------------- */
async function loadQaData() {
    const icon = $("qaSyncIcon");
    if (icon) icon.classList.add("animate-spin");
    if ($("qaScopeSummary")) $("qaScopeSummary").textContent = "⏳ Syncing Journal QA records...";

    try {
        const CHUNK = 1000;
        let offset = 0;
        let rows = [];
        while (true) {
            const { data, error } = await sb
                .from(QA_TABLE)
                .select("*")
                .order("id", { ascending: true })
                .range(offset, offset + CHUNK - 1);
            if (error) throw error;
            const batch = data || [];
            rows = rows.concat(batch);
            if (batch.length < CHUNK) break;
            offset += CHUNK;
        }

        // Normalize derived status on every row so blank O–U is ALWAYS 'For QA'
        allQaRecords = rows.map((r) => ({
            ...r,
            qa_status: computeQaStatus(r)
        }));

        if ($("qaTableMissingBanner")) $("qaTableMissingBanner").classList.add("hidden");
        populateQaDropdowns();
        applyQaFilters();
    } catch (err) {
        console.error("JOURNAL QA LOAD ERROR:", err);
        if (isMissingTableError(err)) {
            if ($("qaTableMissingBanner")) $("qaTableMissingBanner").classList.remove("hidden");
            if ($("qaScopeSummary")) $("qaScopeSummary").textContent = "⚠️ Table journal_qa_list not created yet.";
            renderEmptyQaTable("Table <code>journal_qa_list</code> has not been created in Supabase yet.");
        } else {
            if ($("qaScopeSummary")) $("qaScopeSummary").textContent = `❌ Failed to load: ${err.message || err}`;
            renderEmptyQaTable(`Error loading QA queue: ${escapeHtml(err.message || err)}`);
        }
    } finally {
        if (icon) icon.classList.remove("animate-spin");
    }
}

/* ---------------- DROPDOWNS & FILTERING ---------------- */
function populateQaDropdowns() {
    const projSel = $("qaProjectSelect");
    const prevProj = projSel ? projSel.value : "__ALL__";
    const projects = [...new Set(allQaRecords.map((r) => n(r.project)).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

    if (projSel) {
        projSel.innerHTML = `<option value="__ALL__">All Projects (${projects.length})</option>` +
            projects.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join("");
        projSel.value = projects.includes(prevProj) ? prevProj : "__ALL__";
    }
    populateQaLotsBoxesOrders();
}

function populateQaLotsBoxesOrders() {
    const projVal = $("qaProjectSelect") ? $("qaProjectSelect").value : "__ALL__";
    const scopedProj = projVal === "__ALL__" ? allQaRecords : allQaRecords.filter((r) => n(r.project) === projVal);

    const lotSel = $("qaLotSelect");
    const prevLot = lotSel ? lotSel.value : "__ALL__";
    const lots = [...new Set(scopedProj.map((r) => n(r.lotno)).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

    if (lotSel) {
        lotSel.innerHTML = `<option value="__ALL__">All Lots (${lots.length})</option>` +
            lots.map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join("");
        lotSel.value = lots.includes(prevLot) ? prevLot : "__ALL__";
    }
    populateQaBoxAndOrder();
}

function populateQaBoxAndOrder() {
    const projVal = $("qaProjectSelect") ? $("qaProjectSelect").value : "__ALL__";
    const lotVal = $("qaLotSelect") ? $("qaLotSelect").value : "__ALL__";
    const scopedLot = allQaRecords.filter((r) => {
        if (projVal !== "__ALL__" && n(r.project) !== projVal) return false;
        if (lotVal !== "__ALL__" && n(r.lotno) !== lotVal) return false;
        return true;
    });

    const boxSel = $("qaBoxSelect");
    const prevBox = boxSel ? boxSel.value : "__ALL__";
    const boxes = [...new Set(scopedLot.map((r) => n(r.boxno)).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

    if (boxSel) {
        boxSel.innerHTML = `<option value="__ALL__">All Boxes (${boxes.length})</option>` +
            boxes.map((b) => `<option value="${escapeHtml(b)}">Box ${escapeHtml(b)}</option>`).join("");
        boxSel.value = boxes.includes(prevBox) ? prevBox : "__ALL__";
    }

    const boxVal = boxSel ? boxSel.value : "__ALL__";
    const scopedBox = boxVal === "__ALL__" ? scopedLot : scopedLot.filter((r) => n(r.boxno) === boxVal);

    const ordSel = $("qaOrderSelect");
    const prevOrd = ordSel ? ordSel.value : "__ALL__";
    const orders = [...new Set(scopedBox.map((r) => n(r.order_num)).filter(Boolean))].sort();
    if (ordSel) {
        ordSel.innerHTML = `<option value="__ALL__">All Orders (${orders.length})</option>` +
            orders.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join("");
        ordSel.value = orders.includes(prevOrd) ? prevOrd : "__ALL__";
    }
}

function onQaProjectChange() {
    populateQaLotsBoxesOrders();
    qaCurrentPage = 1;
    applyQaFilters();
}

function onQaLotChange() {
    populateQaBoxAndOrder();
    qaCurrentPage = 1;
    applyQaFilters();
}

function onQaBoxChange() {
    populateQaBoxAndOrder();
    qaCurrentPage = 1;
    applyQaFilters();
}

function getQaScopedRecords() {
    const projVal = $("qaProjectSelect") ? $("qaProjectSelect").value : "__ALL__";
    const lotVal = $("qaLotSelect") ? $("qaLotSelect").value : "__ALL__";
    const boxVal = $("qaBoxSelect") ? $("qaBoxSelect").value : "__ALL__";
    const ordVal = $("qaOrderSelect") ? $("qaOrderSelect").value : "__ALL__";

    return allQaRecords.filter((r) => {
        if (projVal !== "__ALL__" && n(r.project) !== projVal) return false;
        if (lotVal !== "__ALL__" && n(r.lotno) !== lotVal) return false;
        if (boxVal !== "__ALL__" && n(r.boxno) !== boxVal) return false;
        if (ordVal !== "__ALL__" && n(r.order_num) !== ordVal) return false;
        return true;
    });
}

function setQaQueueTab(tab) {
    activeQaTab = tab;
    qaCurrentPage = 1;
    updateQaTabStyles();
    applyQaFilters();
}

function updateQaTabStyles() {
    const styles = {
        for_qa: { id: "qaTabForQa", on: "px-3.5 py-1.5 rounded-xl text-xs font-black bg-amber-500 text-white shadow-xs transition", off: "px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 hover:bg-amber-100 transition" },
        ongoing: { id: "qaTabOngoing", on: "px-3.5 py-1.5 rounded-xl text-xs font-black bg-blue-600 text-white shadow-xs transition", off: "px-3.5 py-1.5 rounded-xl text-xs font-bold bg-blue-50 text-blue-800 hover:bg-blue-100 transition" },
        passed: { id: "qaTabPassed", on: "px-3.5 py-1.5 rounded-xl text-xs font-black bg-emerald-600 text-white shadow-xs transition", off: "px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition" },
        failed: { id: "qaTabFailed", on: "px-3.5 py-1.5 rounded-xl text-xs font-black bg-rose-600 text-white shadow-xs transition", off: "px-3.5 py-1.5 rounded-xl text-xs font-bold bg-rose-50 text-rose-800 hover:bg-rose-100 transition" },
        retake: { id: "qaTabRetake", on: "px-3.5 py-1.5 rounded-xl text-xs font-black bg-orange-500 text-white shadow-xs transition", off: "px-3.5 py-1.5 rounded-xl text-xs font-bold bg-orange-50 text-orange-800 hover:bg-orange-100 transition" },
        all: { id: "qaTabAll", on: "px-3.5 py-1.5 rounded-xl text-xs font-black bg-slate-900 text-white shadow-xs transition", off: "px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 transition" }
    };
    Object.keys(styles).forEach((k) => {
        const el = $(styles[k].id);
        if (el) el.className = activeQaTab === k ? styles[k].on : styles[k].off;
    });
}

let qaSearchTimer = null;
function onQaSearchInput() {
    clearTimeout(qaSearchTimer);
    qaSearchTimer = setTimeout(() => {
        qaCurrentPage = 1;
        applyQaFilters();
    }, 150);
}

function clearQaSearch() {
    if ($("qaTableSearch")) $("qaTableSearch").value = "";
    qaCurrentPage = 1;
    applyQaFilters();
}

function applyQaFilters() {
    const scoped = getQaScopedRecords();
    activeQaIsbnOwners = new Map();
    allQaRecords.forEach((r) => {
        if (computeQaStatus(r) === "Ongoing QA") {
            const isbnKey = normalizeQaIsbn(r.isbn);
            if (isbnKey && !activeQaIsbnOwners.has(isbnKey)) activeQaIsbnOwners.set(isbnKey, r);
        }
    });

    const total = scoped.length;
    let cntForQa = 0;
    let cntOngoing = 0;
    let cntPassed = 0;
    let cntFailed = 0;
    let cntRetake = 0;

    scoped.forEach((r) => {
        const st = computeQaStatus(r);
        r.qa_status = st;
        if (st === "QA PASSED") cntPassed++;
        else if (st === "QA FAILED") cntFailed++;
        else if (st === "For Retake") cntRetake++;
        else if (st === "Ongoing QA") cntOngoing++;
        else if (!activeQaIsbnOwners.has(normalizeQaIsbn(r.isbn))) cntForQa++;
    });

    const done = cntPassed + cntFailed + cntRetake;
    const pct = total > 0 ? ((done / total) * 100).toFixed(1) : "0.0";

    if ($("kpiQaTotal")) $("kpiQaTotal").textContent = total.toLocaleString();
    if ($("kpiQaPending")) $("kpiQaPending").textContent = cntForQa.toLocaleString();
    if ($("kpiQaPassed")) $("kpiQaPassed").textContent = cntPassed.toLocaleString();
    if ($("kpiQaFailed")) $("kpiQaFailed").textContent = cntFailed.toLocaleString();
    if ($("kpiQaProgressPct")) $("kpiQaProgressPct").textContent = `${pct}%`;
    if ($("kpiQaProgressBar")) $("kpiQaProgressBar").style.width = `${pct}%`;

    if ($("cntTabForQa")) $("cntTabForQa").textContent = cntForQa.toLocaleString();
    if ($("cntTabOngoing")) $("cntTabOngoing").textContent = cntOngoing.toLocaleString();
    if ($("cntTabPassed")) $("cntTabPassed").textContent = cntPassed.toLocaleString();
    if ($("cntTabFailed")) $("cntTabFailed").textContent = cntFailed.toLocaleString();
    if ($("cntTabRetake")) $("cntTabRetake").textContent = cntRetake.toLocaleString();
    if ($("cntTabAll")) $("cntTabAll").textContent = total.toLocaleString();

    if ($("qaScopeSummary")) {
        if (total === 0) {
            $("qaScopeSummary").textContent = isAdminUser()
                ? "No Journal QA records yet. Click Upload QA Manifest above to import your file."
                : "No Journal QA records available yet. Ask an Administrator to upload the QA manifest.";
        } else {
            $("qaScopeSummary").textContent = `${total.toLocaleString()} total • ${cntForQa.toLocaleString()} waiting in For QA • ${done.toLocaleString()} completed`;
        }
    }

    renderMyQaAssignment();

    const q = n($("qaTableSearch")?.value).toLowerCase();
    filteredQaRecords = scoped.filter((r) => {
        const st = r.qa_status;
        const activeIsbnOwner = activeQaIsbnOwners.get(normalizeQaIsbn(r.isbn));
        const duplicateIsbnReserved = activeIsbnOwner && activeIsbnOwner.id !== r.id;
        if (activeQaTab === "for_qa" && (st !== "For QA" || duplicateIsbnReserved)) return false;
        if (activeQaTab === "ongoing" && st !== "Ongoing QA") return false;
        if (activeQaTab === "passed" && st !== "QA PASSED") return false;
        if (activeQaTab === "failed" && st !== "QA FAILED") return false;
        if (activeQaTab === "retake" && st !== "For Retake") return false;

        if (q) {
            const hay = [
                r.project, r.lotno, r.boxno, r.isbn, r.order_num, r.issn, r.title,
                r.publisher, r.publication_year, r.volume, r.issues,
                r.qa_status, r.qa_by, r.qa_remarks
            ].join(" ").toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    updateQaTabStyles();
    renderQaTablePage();
}

function renderEmptyQaTable(msgHtml) {
    const tbody = $("qaTableBody");
    if (tbody) {
        tbody.innerHTML = `<tr><td colspan="18" class="py-12 px-4 text-center text-slate-400 font-semibold">${msgHtml}</td></tr>`;
    }
    if ($("qaPageInfo")) $("qaPageInfo").textContent = "Showing 0 records";
    if ($("qaPageIndicator")) $("qaPageIndicator").textContent = "Page 1 / 1";
    if ($("btnQaPrevPage")) $("btnQaPrevPage").disabled = true;
    if ($("btnQaNextPage")) $("btnQaNextPage").disabled = true;
}

function getMyOngoingQaRecord() {
    const me = getOperatorName().toLowerCase();
    return allQaRecords.find((r) =>
        computeQaStatus(r) === "Ongoing QA" &&
        n(r.qa_by).toLowerCase() === me
    ) || null;
}

function renderMyQaAssignment() {
    const summary = $("qaAssignmentSummary");
    const button = $("btnResumeAssignedQa");
    if (!summary) return;

    const rec = getMyOngoingQaRecord();
    if (!rec) {
        summary.innerHTML = "No ISBN assigned. Choose one from the <strong>For QA</strong> list below.";
        summary.className = "p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 qa-subtle text-sm font-semibold text-slate-500 qa-text-muted";
        if (button) button.classList.add("hidden");
        return;
    }

    summary.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[10px] font-black uppercase tracking-wider text-blue-700">🔄 Ongoing QA — Assigned to you</span>
            <span class="font-mono font-black text-purple-800">${escapeHtml(rec.isbn)}</span>
        </div>
        <div class="mt-1 font-extrabold text-slate-900 qa-text-main">${escapeHtml(rec.title)}</div>
        <div class="mt-1 text-[11px] text-slate-500 qa-text-muted">Lot ${escapeHtml(rec.lotno)} · Box ${escapeHtml(rec.boxno)}. This assignment remains yours after refresh; ask an admin to reset it before switching ISBNs.</div>
    `;
    summary.className = "p-4 rounded-xl border border-blue-300 bg-blue-50";
    if (button) button.classList.remove("hidden");
}

function resumeMyQaAssignment() {
    const rec = getMyOngoingQaRecord();
    if (rec) openQaModal(rec);
}

function formatYnCell(val) {
    const parsed = parseQaCheckValue(val);
    if (parsed.state === "OK") return `<span class="inline-flex px-2 h-6 items-center justify-center rounded-md bg-emerald-100 text-emerald-800 font-black text-[10.5px]">OK</span>`;
    if (parsed.state === "FAIL") {
        const tip = parsed.note ? `Fail: ${parsed.note}` : "Fail";
        return `<span class="inline-flex px-2 h-6 items-center justify-center rounded-md bg-rose-100 text-rose-800 font-black text-[10.5px] cursor-help" title="${escapeHtml(tip)}">Fail</span>`;
    }
    return `<span class="text-slate-300 font-mono">—</span>`;
}

function renderQaTablePage() {
    const total = filteredQaRecords.length;
    if (total === 0) {
        if (activeQaTab === "for_qa" && allQaRecords.length > 0) {
            const scoped = getQaScopedRecords();
            const hasOngoing = scoped.some((r) => computeQaStatus(r) === "Ongoing QA");
            renderEmptyQaTable(hasOngoing
                ? `🔒 <strong>No ISBNs are available to select right now.</strong> Items in <em>Ongoing QA</em> are assigned to their operators.`
                : `🎉 <strong>All items in this scope have completed QA!</strong> Switch to <em>QA Passed</em> or <em>QA Failed</em> to review completed records.`);
        } else {
            renderEmptyQaTable(`No records found for this filter.`);
        }
        return;
    }

    const totalPages = Math.max(1, Math.ceil(total / QA_PAGE_SIZE));
    if (qaCurrentPage > totalPages) qaCurrentPage = totalPages;
    if (qaCurrentPage < 1) qaCurrentPage = 1;

    const start = (qaCurrentPage - 1) * QA_PAGE_SIZE;
    const end = Math.min(start + QA_PAGE_SIZE, total);
    const slice = filteredQaRecords.slice(start, end);

    if ($("qaPageInfo")) $("qaPageInfo").textContent = `Showing ${(start + 1).toLocaleString()}–${end.toLocaleString()} of ${total.toLocaleString()} records`;
    if ($("qaPageIndicator")) $("qaPageIndicator").textContent = `Page ${qaCurrentPage} / ${totalPages}`;
    if ($("btnQaPrevPage")) $("btnQaPrevPage").disabled = qaCurrentPage <= 1;
    if ($("btnQaNextPage")) $("btnQaNextPage").disabled = qaCurrentPage >= totalPages;

    const tbody = $("qaTableBody");
    if (!tbody) return;

    tbody.innerHTML = slice.map((r, i) => {
        const idx = start + i + 1;
        const st = r.qa_status;
        let badge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300">⏳ For QA</span>`;
        let rowCls = "hover:bg-purple-50/50 cursor-pointer transition";
        if (st === "Ongoing QA") {
            badge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-900 border border-blue-300">🔄 Ongoing QA</span>`;
            rowCls = "bg-blue-50/35 hover:bg-blue-50/70 cursor-pointer transition";
        } else if (st === "QA PASSED") {
            badge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">✅ QA PASSED</span>`;
            rowCls = "bg-emerald-50/25 hover:bg-emerald-50/60 cursor-pointer transition";
        } else if (st === "QA FAILED") {
            badge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-300">❌ QA FAILED</span>`;
            rowCls = "bg-rose-50/35 hover:bg-rose-50/70 cursor-pointer transition";
        } else if (st === "For Retake") {
            badge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-orange-100 text-orange-800 border border-orange-300">📸 For Retake</span>`;
            rowCls = "bg-orange-50/35 hover:bg-orange-50/70 cursor-pointer transition";
        }

        const isDone = st === "QA PASSED" || st === "QA FAILED" || st === "For Retake";
        const canEdit = canEditQaRecord(r);
        const isAdmin = isAdminUser();
        const myAssignment = getMyOngoingQaRecord();

        let actionHtml = "";
        if (!isDone) {
            const isbnOwner = activeQaIsbnOwners.get(normalizeQaIsbn(r.isbn));
            const claimedBy = n(r.qa_by) || (isbnOwner && isbnOwner.id !== r.id ? n(isbnOwner.qa_by) : "");
            const me = getOperatorName();
            const isClaimedByOther = claimedBy && claimedBy.toLowerCase() !== me.toLowerCase();
            if (isClaimedByOther) {
                actionHtml = `<span class="inline-flex items-center px-2 py-1 rounded-lg bg-amber-100 text-amber-900 text-[10.5px] font-bold border border-amber-300" title="Currently being QA'd by ${escapeHtml(claimedBy)}">🔒 In QA (${escapeHtml(claimedBy)})</span>`;
            } else if (myAssignment && myAssignment.id !== r.id) {
                actionHtml = `<span class="inline-flex items-center px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-[10.5px] font-bold border border-slate-200" title="Finish or ask an admin to reset your assigned ISBN first">🔒 Finish assigned ISBN first</span>`;
            } else {
                actionHtml = `<button type="button" onclick="event.stopPropagation(); openQaModalById(${r.id})" class="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-black shadow-xs transition">${claimedBy ? "▶ Continue QA" : "✅ Select & QA"}</button>`;
            }
            if (isAdmin && (n(r.qa_by) || st === "Ongoing QA")) {
                actionHtml += ` <button type="button" onclick="event.stopPropagation(); resetQaRecordById(${r.id})" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-700 border border-rose-200 text-[11px] font-black transition" title="Admin Only: Reset this assignment so it can be reassigned">🔄 Reset / Reassign</button>`;
            }
        } else {
            const editBtn = canEdit
                ? `<button type="button" onclick="event.stopPropagation(); openQaModalById(${r.id})" class="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-purple-600 hover:text-white text-slate-700 text-[11px] font-bold transition">✏️ Edit</button>`
                : `<span class="inline-flex items-center px-2 py-1 rounded-lg bg-slate-100 text-slate-400 text-[10.5px] font-bold border border-slate-200" title="Only ${escapeHtml(r.qa_by || 'QA operator')} or Admin can edit">🔒 Locked</span>`;
            const resetBtn = isAdmin
                ? ` <button type="button" onclick="event.stopPropagation(); resetQaRecordById(${r.id})" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-700 border border-rose-200 text-[11px] font-black transition" title="Admin Only: Reset this record so it can be reassigned">🔄 Reset / Reassign</button>`
                : "";
            actionHtml = `<div class="inline-flex items-center gap-1">${editBtn}${resetBtn}</div>`;
        }

        return `
            <tr class="${rowCls}" onclick="openQaModalById(${r.id})">
                <td class="py-2.5 px-2.5 font-mono text-slate-400 text-[11px]">${idx}</td>
                <td class="py-2.5 px-2.5 whitespace-nowrap">${badge}</td>
                <td class="py-2.5 px-2.5 font-bold text-slate-700 qa-text-main whitespace-nowrap">${escapeHtml(n(r.project) || "—")}</td>
                <td class="py-2.5 px-2.5 font-mono font-bold text-slate-700 qa-text-main whitespace-nowrap">${escapeHtml(r.lotno)}</td>
                <td class="py-2.5 px-2.5 font-mono font-bold text-slate-700 qa-text-main whitespace-nowrap">${escapeHtml(r.boxno)}</td>
                <td class="py-2.5 px-2.5 font-mono font-black text-slate-900 qa-text-main whitespace-nowrap">${escapeHtml(r.isbn)}</td>
                <td class="py-2.5 px-2.5 font-mono font-bold text-slate-700 qa-text-main whitespace-nowrap">${escapeHtml(r.issn)}</td>
                <td class="py-2.5 px-2.5"><div class="max-w-[230px] truncate font-bold text-slate-900 qa-text-main" title="${escapeHtml(r.title)}">${escapeHtml(r.title)}</div></td>
                <td class="py-2.5 px-2.5 text-center font-mono text-[11px] text-slate-600 qa-text-muted whitespace-nowrap">${escapeHtml(r.publication_year)} / v${escapeHtml(r.volume)} / i${escapeHtml(r.issues)}</td>
                <td class="py-2.5 px-2 text-center">${formatYnCell(r.front_cover_image)}</td>
                <td class="py-2.5 px-2 text-center">${formatYnCell(r.back_cover_image)}</td>
                <td class="py-2.5 px-2 text-center">${formatYnCell(r.title_page_image)}</td>
                <td class="py-2.5 px-2 text-center">${formatYnCell(r.spine_image)}</td>
                <td class="py-2.5 px-2 text-center">${formatYnCell(r.edition_notice_image)}</td>
                <td class="py-2.5 px-2 text-center">${formatYnCell(r.box_a_image)}</td>
                <td class="py-2.5 px-2 text-center">${formatYnCell(r.box_b_image)}</td>
                <td class="py-2.5 px-2.5 text-[11px] text-slate-500 qa-text-muted whitespace-nowrap">${escapeHtml(r.qa_by || "—")}</td>
                <td class="py-2.5 px-2.5 text-right whitespace-nowrap">${actionHtml}</td>
            </tr>
        `;
    }).join("");
}

function changeQaPage(delta) {
    qaCurrentPage += delta;
    renderQaTablePage();
}

/* ---------------- OPERATOR ASSIGNMENT ---------------- */
function showQaFeedback(html, type = "info") {
    const box = $("qaAssignmentFeedback");
    if (!box) return;
    box.innerHTML = html;
    box.classList.remove("hidden");
    if (type === "ok") box.className = "mt-3 p-3 rounded-xl text-xs font-bold bg-emerald-50 border border-emerald-300 text-emerald-900";
    else if (type === "bad") box.className = "mt-3 p-3 rounded-xl text-xs font-bold bg-rose-50 border border-rose-300 text-rose-900";
    else box.className = "mt-3 p-3 rounded-xl text-xs font-bold bg-amber-50 border border-amber-300 text-amber-950";
}

/* ---------------- QA INSPECTION MODAL (COLUMNS O–U) ---------------- */
async function claimQaRecord(rec) {
    const curSt = computeQaStatus(rec);
    if (!rec || curSt === "QA PASSED" || curSt === "QA FAILED") return { ok: true, rec };
    const me = getOperatorName();

    try {
        const { data, error } = await sb.rpc("claim_journal_qa_record", {
            p_operator: me,
            p_record_id: rec.id
        });
        if (error) throw error;
        if (!data || typeof data !== "object") {
            throw new Error("The QA claim function returned no record. Ask an admin to run the updated Journal QA SQL setup.");
        }

        Object.assign(rec, data, { qa_status: computeQaStatus(data) });
        applyQaFilters();
        return { ok: true, rec };
    } catch (err) {
        console.error("QA CLAIM ERROR:", err);
        return { ok: false, reason: err.message || String(err) };
    }
}

function openQaModalById(id) {
    const rec = allQaRecords.find((r) => r.id === id);
    if (rec) openQaModal(rec);
}

async function openQaModal(rec) {
    const activeIsbnOwner = activeQaIsbnOwners.get(normalizeQaIsbn(rec.isbn));
    if (computeQaStatus(rec) === "For QA" && activeIsbnOwner && activeIsbnOwner.id !== rec.id) {
        const reason = `ISBN ${rec.isbn} is already assigned to ${activeIsbnOwner.qa_by || "another operator"}.`;
        showQaFeedback(escapeHtml(reason), "bad");
        alert(reason);
        return;
    }

    const currentAssignment = getMyOngoingQaRecord();
    if (computeQaStatus(rec) === "For QA" && currentAssignment && currentAssignment.id !== rec.id) {
        const reason = `You already have ISBN ${currentAssignment.isbn} assigned. Finish it or ask an admin to reset it before selecting another.`;
        showQaFeedback(escapeHtml(reason), "bad");
        alert(reason);
        return;
    }

    if (!canEditQaRecord(rec)) {
        playQaBeep(false);
        alert(`🔒 Edit Restricted\n\nThis journal was already QA'd by "${n(rec.qa_by) || "another operator"}" (${computeQaStatus(rec)}).\nOnly ${n(rec.qa_by) || "the user who QA'd it"} or an Administrator can edit it.`);
        return;
    }

    const openSt = computeQaStatus(rec);
    if (openSt === "For QA" || openSt === "Ongoing QA") {
        const claimRes = await claimQaRecord(rec);
        if (!claimRes.ok) {
            playQaBeep(false);
            showQaFeedback(claimRes.reason, "bad");
            alert(claimRes.reason);
            return;
        }
    }

    activeQaRecord = rec;
    modalQaValues = {};
    QA_CHECK_FIELDS.forEach((f) => {
        modalQaValues[f.dbKey] = normalizeYN(rec[f.dbKey]);
    });

    // Admins may clear an in-progress assignment or reset completed QA.
    const resetBtn = $("btnModalResetQa");
    if (resetBtn) {
        const isDone = computeQaStatus(rec) !== "For QA";
        if (isAdminUser() && isDone) resetBtn.classList.remove("hidden");
        else resetBtn.classList.add("hidden");
    }

    // Admins may move a QA Failed journal to For Retake.
    const retakeBtn = $("btnModalForRetake");
    if (retakeBtn) {
        if (isAdminUser() && computeQaStatus(rec) === "QA FAILED") retakeBtn.classList.remove("hidden");
        else retakeBtn.classList.add("hidden");
    }

    // Admins may move a For Retake journal back to QA Failed.
    const backToFailedBtn = $("btnModalBackToFailed");
    if (backToFailedBtn) {
        if (isAdminUser() && computeQaStatus(rec) === "For Retake") backToFailedBtn.classList.remove("hidden");
        else backToFailedBtn.classList.add("hidden");
    }

    if ($("qaModalProject")) $("qaModalProject").textContent = n(rec.project) || "—";
    if ($("qaModalLot")) $("qaModalLot").textContent = rec.lotno || "—";
    if ($("qaModalBox")) $("qaModalBox").textContent = rec.boxno || "—";
    const cleanModalIsbn = cleanIsbnVal(rec.isbn) || "—";
    if ($("qaModalIsbn")) $("qaModalIsbn").textContent = cleanModalIsbn;
    if ($("qaModalIsbnCopyText")) $("qaModalIsbnCopyText").textContent = cleanModalIsbn;
    if ($("qaModalTitle")) $("qaModalTitle").textContent = rec.title || "—";
    if ($("qaModalOrder")) $("qaModalOrder").textContent = rec.order_num || "—";
    if ($("qaModalInvStatus")) $("qaModalInvStatus").textContent = rec.inventory_status_ph || "—";
    if ($("qaModalIssn")) $("qaModalIssn").textContent = rec.issn || "—";
    if ($("qaModalYear")) $("qaModalYear").textContent = rec.publication_year || "—";
    if ($("qaModalVolume")) $("qaModalVolume").textContent = rec.volume || "—";
    if ($("qaModalIssues")) $("qaModalIssues").textContent = rec.issues || "—";
    if ($("qaModalParts")) $("qaModalParts").textContent = `${rec.parts || "0"} / Cnt: ${rec.counts || "1"}`;
    if ($("qaModalPublisher")) $("qaModalPublisher").textContent = rec.publisher || "—";
    if ($("qaModalRemarks")) $("qaModalRemarks").value = n(rec.qa_remarks);
    if ($("qaModalError")) $("qaModalError").classList.add("hidden");

    renderQaChecklistRows();
    updateQaAutoStatusBanner();

    $("qaCheckModal")?.classList.remove("hidden");
}

function closeQaModal() {
    $("qaCheckModal")?.classList.add("hidden");
    activeQaRecord = null;
}

function renderQaChecklistRows() {
    const wrap = $("qaChecklistRows");
    if (!wrap) return;
    wrap.innerHTML = QA_CHECK_FIELDS.map((f) => {
        const parsed = parseQaCheckValue(modalQaValues[f.dbKey]);
        const state = parsed.state;
        const note = parsed.note;
        const statusText = state === "OK"
            ? "✓ Marked OK"
            : (state === "FAIL"
                ? (note ? `✕ Fail: ${escapeHtml(note)}` : "✕ Marked Fail — Please enter fail notes below")
                : "⏳ Blank — Select OK or Fail");
        const statusCls = state === "OK" ? "text-emerald-600" : (state === "FAIL" ? "text-rose-600" : "text-amber-600");

        return `
            <div class="py-2.5 space-y-2">
                <div class="flex items-center justify-between gap-3">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <span class="w-7 h-7 rounded-lg bg-purple-100 text-purple-900 font-mono font-black text-xs flex items-center justify-center shrink-0">${f.col}</span>
                        <div class="min-w-0">
                            <div class="text-xs sm:text-sm font-extrabold text-slate-800 qa-text-main truncate">${escapeHtml(f.label)}</div>
                            <div id="qaRowStatus_${f.dbKey}" class="text-[10px] font-bold ${statusCls} truncate">${statusText}</div>
                        </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button type="button" onclick="setQaFieldVal('${f.dbKey}','OK')" class="qa-yn-btn btn-y ${state === "OK" ? "active" : ""}">OK</button>
                        <button type="button" onclick="setQaFieldVal('${f.dbKey}','FAIL')" class="qa-yn-btn btn-n ${state === "FAIL" ? "active" : ""}">Fail</button>
                    </div>
                </div>
                ${state === "FAIL" ? `
                <div class="pl-9">
                    <input
                        type="text"
                        id="qaFailNote_${f.dbKey}"
                        value="${escapeHtml(note)}"
                        oninput="onQaFailNoteInput('${f.dbKey}', this.value)"
                        placeholder="Enter fail notes for ${escapeHtml(f.label)} (required)..."
                        class="qa-input w-full h-9 px-3 rounded-xl border-2 border-rose-300 bg-rose-50/50 text-xs font-semibold text-rose-950 placeholder-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-500"
                    >
                </div>` : ""}
            </div>
        `;
    }).join("");
}

function setQaFieldVal(dbKey, val) {
    if (val === "OK") {
        modalQaValues[dbKey] = "OK";
    } else if (val === "FAIL") {
        const cur = parseQaCheckValue(modalQaValues[dbKey]);
        modalQaValues[dbKey] = cur.note ? `Fail: ${cur.note}` : "Fail";
    } else {
        modalQaValues[dbKey] = "";
    }
    renderQaChecklistRows();
    updateQaAutoStatusBanner();
    if ($("qaModalError")) $("qaModalError").classList.add("hidden");
    if (val === "FAIL") {
        const inp = $(`qaFailNote_${dbKey}`);
        if (inp) inp.focus();
    }
}

function onQaFailNoteInput(dbKey, noteVal) {
    const clean = String(noteVal ?? "").trim();
    modalQaValues[dbKey] = clean ? `Fail: ${clean}` : "Fail";
    const statusEl = $(`qaRowStatus_${dbKey}`);
    if (statusEl) {
        statusEl.textContent = clean ? `✕ Fail: ${clean}` : "✕ Marked Fail — Please enter fail notes below";
    }
    if ($("qaModalError")) $("qaModalError").classList.add("hidden");
}

function setAllQaChecks(val) {
    QA_CHECK_FIELDS.forEach((f) => {
        modalQaValues[f.dbKey] = val === "OK" || val === "Y" ? "OK" : "";
    });
    renderQaChecklistRows();
    updateQaAutoStatusBanner();
    if ($("qaModalError")) $("qaModalError").classList.add("hidden");
}

function clearAllQaChecks() {
    QA_CHECK_FIELDS.forEach((f) => {
        modalQaValues[f.dbKey] = "";
    });
    renderQaChecklistRows();
    updateQaAutoStatusBanner();
}

function updateQaAutoStatusBanner() {
    const banner = $("qaAutoStatusBanner");
    const saveLbl = $("btnSaveQaLabel");
    if (!banner) return;

    const blanks = QA_CHECK_FIELDS.filter((f) => !parseQaCheckValue(modalQaValues[f.dbKey]).state);
    const failed = QA_CHECK_FIELDS.filter((f) => parseQaCheckValue(modalQaValues[f.dbKey]).state === "FAIL");

    if (blanks.length > 0) {
        if (failed.length > 0) {
            banner.className = "p-3.5 rounded-2xl border-2 text-center font-black text-xs sm:text-sm bg-rose-50 border-rose-300 text-rose-800";
            banner.textContent = `❌ Will be QA FAILED (${failed.map((f) => f.col).join(", ")} = Fail) — Still need OK or Fail for: ${blanks.map((f) => f.col).join(", ")}`;
        } else {
            banner.className = "p-3.5 rounded-2xl border-2 text-center font-black text-xs sm:text-sm bg-amber-50 border-amber-300 text-amber-900";
            banner.textContent = `⏳ FOR QA — Please select OK or Fail (with notes) for remaining columns: ${blanks.map((f) => f.col).join(", ")}`;
        }
        if (saveLbl) saveLbl.textContent = "Save QA Result";
    } else if (failed.length > 0) {
        banner.className = "p-3.5 rounded-2xl border-2 text-center font-black text-sm bg-rose-100 border-rose-500 text-rose-900";
        banner.textContent = `❌ AUTO STATUS: QA FAILED (Failed: ${failed.map((f) => `${f.col} - ${f.label}`).join(", ")})`;
        if (saveLbl) saveLbl.textContent = "Save as QA FAILED";
    } else {
        banner.className = "p-3.5 rounded-2xl border-2 text-center font-black text-sm bg-emerald-100 border-emerald-500 text-emerald-900";
        banner.textContent = `✅ AUTO STATUS: QA PASSED (All 7 Checks O–U are OK)`;
        if (saveLbl) saveLbl.textContent = "Save as QA PASSED";
    }
}

async function copyQaIsbn() {
    const txt = cleanIsbnVal($("qaModalIsbnCopyText")?.textContent || activeQaRecord?.isbn || "");
    if (!txt || txt === "—") return;
    try {
        await navigator.clipboard.writeText(txt);
        const btn = $("btnCopyIsbn");
        if (btn) {
            btn.textContent = "✅ Copied ISBN!";
            setTimeout(() => { btn.textContent = "📋 Copy ISBN"; }, 1800);
        }
    } catch (e) {
        const tmp = document.createElement("textarea");
        tmp.value = txt;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand("copy");
        document.body.removeChild(tmp);
    }
}

async function saveQaResult() {
    if (!activeQaRecord) return;
    if (!canEditQaRecord(activeQaRecord)) {
        alert("🔒 Only the user who QA'd this item or an Administrator can save changes.");
        return;
    }

    const blanks = QA_CHECK_FIELDS.filter((f) => !parseQaCheckValue(modalQaValues[f.dbKey]).state);
    if (blanks.length > 0) {
        playQaBeep(false);
        const errBox = $("qaModalError");
        if (errBox) {
            errBox.innerHTML = `⚠️ Please select <strong>OK</strong> or <strong>Fail (with notes)</strong> for all 7 columns (O–U). Missing: <strong>${blanks.map((f) => `${f.col} (${f.label})`).join(", ")}</strong>`;
            errBox.classList.remove("hidden");
        }
        return;
    }

    const missingFailNotes = QA_CHECK_FIELDS.filter((f) => {
        const p = parseQaCheckValue(modalQaValues[f.dbKey]);
        return p.state === "FAIL" && !p.note;
    });
    if (missingFailNotes.length > 0) {
        playQaBeep(false);
        const errBox = $("qaModalError");
        if (errBox) {
            errBox.innerHTML = `⚠️ Please enter <strong>Fail Notes</strong> for: <strong>${missingFailNotes.map((f) => `${f.col} (${f.label})`).join(", ")}</strong>`;
            errBox.classList.remove("hidden");
        }
        const firstInp = $(`qaFailNote_${missingFailNotes[0].dbKey}`);
        if (firstInp) firstInp.focus();
        return;
    }

    const computedStatus = computeQaStatus(modalQaValues); // 'QA PASSED' or 'QA FAILED'
    const nowIso = new Date().toISOString();
    const existingQaBy = n(activeQaRecord.qa_by);
    const preservedQaBy = (isAdminUser() && existingQaBy) ? existingQaBy : getOperatorName();
    const payload = {
        front_cover_image: parseQaCheckValue(modalQaValues.front_cover_image).dbValue,
        back_cover_image: parseQaCheckValue(modalQaValues.back_cover_image).dbValue,
        title_page_image: parseQaCheckValue(modalQaValues.title_page_image).dbValue,
        spine_image: parseQaCheckValue(modalQaValues.spine_image).dbValue,
        edition_notice_image: parseQaCheckValue(modalQaValues.edition_notice_image).dbValue,
        box_a_image: parseQaCheckValue(modalQaValues.box_a_image).dbValue,
        box_b_image: parseQaCheckValue(modalQaValues.box_b_image).dbValue,
        qa_status: computedStatus,
        qa_remarks: n($("qaModalRemarks")?.value) || null,
        qa_by: preservedQaBy,
        qa_at: nowIso,
        updated_at: nowIso
    };

    const btn = $("btnSaveQa");
    if (btn) btn.disabled = true;

    try {
        const { error } = await sb.from(QA_TABLE).update(payload).eq("id", activeQaRecord.id);
        if (error) throw error;

        Object.assign(activeQaRecord, payload);
        lastQaRecordId = activeQaRecord.id;
        const savedIsbn = activeQaRecord.isbn;

        playQaBeep(computedStatus === "QA PASSED");
        renderLastQaCard(activeQaRecord);
        applyQaFilters(); // Immediately removes completed item from 'For QA' tab!
        closeQaModal();

        showQaFeedback(
            `${computedStatus === "QA PASSED" ? "✅" : "❌"} Saved <code class="font-mono">${escapeHtml(savedIsbn)}</code> as <strong>${computedStatus}</strong> — removed from <em>For QA</em> queue.`,
            computedStatus === "QA PASSED" ? "ok" : "bad"
        );
    } catch (err) {
        console.error("SAVE QA ERROR:", err);
        playQaBeep(false);
        const errBox = $("qaModalError");
        if (errBox) {
            errBox.textContent = `❌ Failed to save QA: ${err.message || err}`;
            errBox.classList.remove("hidden");
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

function renderLastQaCard(rec) {
    const body = $("lastQaBody");
    const btn = $("btnReEditLastQa");
    if (btn) btn.classList.remove("hidden");
    if (!body) return;

    const isPass = rec.qa_status === "QA PASSED";
    body.className = `flex-1 rounded-xl border p-3 text-left space-y-1.5 ${isPass ? "border-emerald-200 bg-emerald-50/50" : "border-rose-200 bg-rose-50/50"} qa-subtle`;
    body.innerHTML = `
        <div class="flex items-center justify-between gap-2">
            <span class="font-mono font-black text-xs text-slate-900 qa-text-main">${escapeHtml(rec.isbn)} • Box ${escapeHtml(rec.boxno)}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-black ${isPass ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}">${escapeHtml(rec.qa_status)}</span>
        </div>
        <div class="text-xs font-extrabold text-slate-800 qa-text-main truncate">${escapeHtml(rec.title)}</div>
        <div class="flex flex-wrap gap-1 text-[10px] font-mono font-black">
            ${QA_CHECK_FIELDS.map((f) => {
                const p = parseQaCheckValue(rec[f.dbKey]);
                const lbl = p.state === "OK" ? "OK" : "Fail";
                const tip = p.note ? `Fail: ${p.note}` : lbl;
                return `<span class="px-1.5 py-0.5 rounded ${p.state === "OK" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}" title="${escapeHtml(tip)}">${f.col}:${lbl}</span>`;
            }).join("")}
        </div>
    `;
}

function reEditLastQa() {
    if (lastQaRecordId) openQaModalById(lastQaRecordId);
}

/* ---------------- ADMIN-ONLY RESET / REASSIGN QA ---------------- */
async function resetQaRecordById(id) {
    if (!isAdminUser()) {
        alert("⛔ Access Denied\n\nOnly Administrators can reset or reassign Journal QA records.");
        return;
    }
    const rec = allQaRecords.find((r) => r.id === id);
    if (!rec) return;

    const curStatus = computeQaStatus(rec);
    if (curStatus === "For QA") {
        alert("This record is already in 'For QA' status.");
        return;
    }

    const ok = confirm(
        `🔄 RESET JOURNAL QA TO 'For QA'?\n\n` +
        `ISBN: ${rec.isbn}\n` +
        `Title: ${rec.title}\n` +
        `Current Status: ${curStatus} (QA By: ${rec.qa_by || "—"})\n\n` +
        `Columns O–U (Y/N), QA Remarks, QA By, and QA Time will be cleared and the item will return to the 'For QA' queue.`
    );
    if (!ok) return;

    const resetPayload = {
        front_cover_image: null,
        back_cover_image: null,
        title_page_image: null,
        spine_image: null,
        edition_notice_image: null,
        box_a_image: null,
        box_b_image: null,
        qa_status: "For QA",
        qa_remarks: null,
        qa_by: null,
        qa_at: null,
        updated_at: new Date().toISOString()
    };

    try {
        const { error } = await sb.from(QA_TABLE).update(resetPayload).eq("id", rec.id);
        if (error) throw error;

        Object.assign(rec, resetPayload);
        if (activeQaRecord && activeQaRecord.id === rec.id) {
            closeQaModal();
        }
        playQaBeep(true);
        applyQaFilters();
        showQaFeedback(`🔄 Admin Reset: <code class="font-mono">${escapeHtml(rec.isbn)}</code> returned to <strong>For QA</strong> (Columns O–U cleared).`, "info");
    } catch (err) {
        console.error("RESET QA ERROR:", err);
        playQaBeep(false);
        alert("Failed to reset QA record: " + (err.message || err));
    }
}

async function resetActiveQaToForQa() {
    if (activeQaRecord) {
        await resetQaRecordById(activeQaRecord.id);
    }
}

async function markQaRecordForRetake(id) {
    if (!isAdminUser()) {
        alert("⛔ Access Denied\n\nOnly Administrators can mark Journal QA records as For Retake.");
        return;
    }
    const rec = allQaRecords.find((r) => r.id === id);
    if (!rec) return;

    const curStatus = computeQaStatus(rec);
    if (curStatus === "For Retake") {
        alert("This record is already marked as 'For Retake'.");
        return;
    }

    const ok = confirm(
        `📸 MARK JOURNAL AS 'For Retake'?\n\n` +
        `ISBN: ${rec.isbn}\n` +
        `Title: ${rec.title}\n` +
        `Current Status: ${curStatus} (QA By: ${rec.qa_by || "—"})\n\n` +
        `The failed inspection details (Columns O–U), QA Remarks, and QA By will be kept, and the status will change to 'For Retake'.`
    );
    if (!ok) return;

    const retakePayload = {
        qa_status: "For Retake",
        updated_at: new Date().toISOString()
    };

    try {
        const { error } = await sb.from(QA_TABLE).update(retakePayload).eq("id", rec.id);
        if (error) throw error;

        Object.assign(rec, retakePayload);
        if (activeQaRecord && activeQaRecord.id === rec.id) {
            closeQaModal();
        }
        playQaBeep(true);
        applyQaFilters();
        showQaFeedback(`📸 Marked <code class="font-mono">${escapeHtml(rec.isbn)}</code> as <strong>For Retake</strong>.`, "info");
    } catch (err) {
        console.error("FOR RETAKE QA ERROR:", err);
        playQaBeep(false);
        alert("Failed to mark record as For Retake: " + (err.message || err));
    }
}

async function markActiveQaForRetake() {
    if (activeQaRecord) {
        await markQaRecordForRetake(activeQaRecord.id);
    }
}

async function markQaRecordBackToFailed(id) {
    if (!isAdminUser()) {
        alert("⛔ Access Denied\n\nOnly Administrators can move Journal QA records back to QA Failed.");
        return;
    }
    const rec = allQaRecords.find((r) => r.id === id);
    if (!rec) return;

    const curStatus = computeQaStatus(rec);
    if (curStatus !== "For Retake") {
        alert("This record is not currently in 'For Retake' status.");
        return;
    }

    const ok = confirm(
        `↩️ RETURN JOURNAL TO 'QA FAILED'?\n\n` +
        `ISBN: ${rec.isbn}\n` +
        `Title: ${rec.title}\n` +
        `Current Status: ${curStatus} (QA By: ${rec.qa_by || "—"})\n\n` +
        `The status will change back to 'QA FAILED' with all failed details (Columns O–U), QA Remarks, and QA By intact.`
    );
    if (!ok) return;

    const payload = {
        qa_status: "QA FAILED",
        updated_at: new Date().toISOString()
    };

    try {
        const { error } = await sb.from(QA_TABLE).update(payload).eq("id", rec.id);
        if (error) throw error;

        Object.assign(rec, payload);
        if (activeQaRecord && activeQaRecord.id === rec.id) {
            closeQaModal();
        }
        playQaBeep(true);
        applyQaFilters();
        showQaFeedback(`↩️ Returned <code class="font-mono">${escapeHtml(rec.isbn)}</code> back to <strong>QA FAILED</strong>.`, "info");
    } catch (err) {
        console.error("BACK TO QA FAILED ERROR:", err);
        playQaBeep(false);
        alert("Failed to return record to QA Failed: " + (err.message || err));
    }
}

async function markActiveQaBackToFailed() {
    if (activeQaRecord) {
        await markQaRecordBackToFailed(activeQaRecord.id);
    }
}

/* ---------------- ADMIN-ONLY UPLOAD (POSITION-INDEPENDENT STRICT A–N) ---------------- */
function openQaImportModal() {
    if (!isAdminUser()) {
        alert("⛔ Access Denied\n\nOnly Administrators can upload Journal QA manifests.");
        return;
    }
    selectedQaFile = null;
    parsedQaValidRows = [];
    parsedQaInvalidRows = [];
    if ($("qaImportFileInput")) $("qaImportFileInput").value = "";
    if ($("qaImportPreviewBox")) $("qaImportPreviewBox").classList.add("hidden");
    if ($("qaImportProgressWrap")) $("qaImportProgressWrap").classList.add("hidden");
    if ($("btnStartQaImport")) {
        $("btnStartQaImport").disabled = true;
        $("btnStartQaImport").textContent = "⬆️ Upload Valid Rows";
    }
    $("qaImportModal")?.classList.remove("hidden");
}

function closeQaImportModal() {
    if (isQaUploading) return;
    $("qaImportModal")?.classList.add("hidden");
}

function parseCsvText(text) {
    const rows = [];
    let row = [];
    let val = "";
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const next = text[i + 1];
        if (ch === '"') {
            if (inQuotes && next === '"') { val += '"'; i++; }
            else { inQuotes = !inQuotes; }
            continue;
        }
        if (ch === "," && !inQuotes) { row.push(val.trim()); val = ""; continue; }
        if ((ch === "\n" || ch === "\r") && !inQuotes) {
            if (ch === "\r" && next === "\n") i++;
            row.push(val.trim()); val = "";
            if (row.some((c) => c !== "")) rows.push(row);
            row = [];
            continue;
        }
        val += ch;
    }
    if (val !== "" || row.length) {
        row.push(val.trim());
        if (row.some((c) => c !== "")) rows.push(row);
    }
    return rows;
}

function matchHeaderIndex(headers, aliases) {
    // 1. Exact lowercase match (collapsing multiple spaces)
    const normHeaders = headers.map((h) => h.replace(/\s+/g, " ").trim());
    for (const a of aliases) {
        const cleanA = a.replace(/\s+/g, " ").trim();
        const idx = normHeaders.indexOf(cleanA);
        if (idx !== -1) return idx;
    }
    // 2. Alphanumeric normalized match (handles punctuation/spacing differences regardless of column position)
    const alnumHeaders = headers.map((h) => h.replace(/[^a-z0-9]/g, ""));
    for (const a of aliases) {
        const alnumA = a.replace(/[^a-z0-9]/g, "");
        if (!alnumA) continue;
        const idx = alnumHeaders.indexOf(alnumA);
        if (idx !== -1) return idx;
    }
    return -1;
}

async function handleQaImportFileSelect(event) {
    const file = event.target?.files?.[0];
    if (!file) return;
    selectedQaFile = file;
    await parseSelectedQaFile();
}

function reparseQaFileIfLoaded() {
    if (selectedQaFile) parseSelectedQaFile();
}

async function parseSelectedQaFile() {
    const box = $("qaImportPreviewBox");
    const btn = $("btnStartQaImport");
    if (!selectedQaFile) return;

    try {
        let rawRows = [];
        const lower = selectedQaFile.name.toLowerCase();
        if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
            if (typeof XLSX === "undefined") throw new Error("SheetJS engine not loaded.");
            const buf = await selectedQaFile.arrayBuffer();
            const wb = XLSX.read(buf, { type: "array" });
            const sheet = wb.Sheets[wb.SheetNames[0]];
            rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" })
                .filter((r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim() !== ""))
                .map((r) => r.map((c) => String(c ?? "").trim()));
        } else {
            rawRows = parseCsvText(await selectedQaFile.text());
        }

        if (rawRows.length < 2) throw new Error("The file contains no data rows.");

        const headers = rawRows[0].map((h) => String(h || "").trim().replace(/^\uFEFF/, "").toLowerCase());

        // Resolve all 14 required columns A–N by header name (position-independent!)
        const reqIdxMap = {};
        const missingHeaders = [];
        REQUIRED_QA_HEADERS.forEach((colDef) => {
            const idx = matchHeaderIndex(headers, colDef.aliases);
            if (idx === -1) missingHeaders.push(`${colDef.col}: ${colDef.label}`);
            else reqIdxMap[colDef.key] = idx;
        });

        if (missingHeaders.length > 0) {
            throw new Error(`Missing required header column(s): ${missingHeaders.join(", ")}`);
        }

        // Resolve optional O–U headers by name
        const optIdxMap = {};
        OPTIONAL_QA_HEADERS.forEach((colDef) => {
            const idx = matchHeaderIndex(headers, colDef.aliases);
            if (idx !== -1) optIdxMap[colDef.key] = idx;
        });

        const forceBlankOToU = Boolean($("chkForceBlankOToU")?.checked);
        parsedQaValidRows = [];
        parsedQaInvalidRows = [];

        rawRows.slice(1).forEach((r, idx) => {
            const rowNum = idx + 2;
            const record = {};
            const missingCols = [];

            REQUIRED_QA_HEADERS.forEach((colDef) => {
                let val = n(r[reqIdxMap[colDef.key]]);
                if (colDef.key === "isbn") val = cleanIsbnVal(val);
                if (!val) missingCols.push(colDef.label);
                record[colDef.key] = val;
            });

            if (missingCols.length > 0) {
                parsedQaInvalidRows.push({ rowNum, isbn: record.isbn || "(No ISBN)", missingCols });
                return;
            }

            // Columns O–U: blank by default (For QA), or preserve valid Y/N if checkbox unchecked
            QA_CHECK_FIELDS.forEach((f) => {
                if (forceBlankOToU) {
                    record[f.dbKey] = null;
                } else {
                    const rawVal = optIdxMap[f.dbKey] !== undefined ? normalizeYN(r[optIdxMap[f.dbKey]]) : "";
                    record[f.dbKey] = rawVal || null;
                }
            });

            record.qa_status = computeQaStatus(record);
            parsedQaValidRows.push(record);
        });

        const forQaCnt = parsedQaValidRows.filter((r) => r.qa_status === "For QA").length;
        const doneCnt = parsedQaValidRows.length - forQaCnt;

        if (box) {
            box.classList.remove("hidden");
            let html = `
                <div class="font-black text-emerald-700">✅ Ready to Upload: <strong>${parsedQaValidRows.length.toLocaleString()}</strong> valid row(s) (All 14 columns A–N present)</div>
                <div class="text-slate-600 qa-text-muted">Queue Split: <strong class="text-amber-700">${forQaCnt.toLocaleString()} For QA</strong>${doneCnt > 0 ? ` • <strong class="text-emerald-700">${doneCnt.toLocaleString()} Already QA Done</strong>` : ""}</div>
            `;
            if (parsedQaInvalidRows.length > 0) {
                const sampleErrs = parsedQaInvalidRows.slice(0, 6).map((e) =>
                    `<li>Row ${e.rowNum} (${escapeHtml(e.isbn)}): missing <strong>${escapeHtml(e.missingCols.join(", "))}</strong></li>`
                ).join("");
                html += `
                    <div class="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
                        <div class="font-black">❌ Rejected: ${parsedQaInvalidRows.length.toLocaleString()} row(s) missing required values in Columns A–N (will NOT be uploaded)</div>
                        <ul class="list-disc list-inside text-[11px] mt-1 space-y-0.5">${sampleErrs}${parsedQaInvalidRows.length > 6 ? `<li>...and ${parsedQaInvalidRows.length - 6} more row(s)</li>` : ""}</ul>
                    </div>
                `;
            }
            box.innerHTML = html;
        }

        if (btn) {
            btn.disabled = parsedQaValidRows.length === 0;
            btn.textContent = parsedQaValidRows.length > 0
                ? `⬆️ Upload ${parsedQaValidRows.length.toLocaleString()} Valid Rows`
                : "⬆️ Upload Valid Rows";
        }
    } catch (err) {
        parsedQaValidRows = [];
        parsedQaInvalidRows = [];
        if (box) {
            box.classList.remove("hidden");
            box.innerHTML = `<div class="font-black text-rose-700">❌ ${escapeHtml(err.message || err)}</div>`;
        }
        if (btn) btn.disabled = true;
    }
}

async function executeQaImport() {
    if (!isAdminUser()) {
        alert("⛔ Only Administrators can upload Journal QA manifests.");
        return;
    }
    if (!parsedQaValidRows.length || isQaUploading) return;

    const msg = `Upload ${parsedQaValidRows.length.toLocaleString()} valid row(s) to Journal QA (${QA_TABLE})?` +
        (parsedQaInvalidRows.length > 0 ? `\n\n(${parsedQaInvalidRows.length} invalid row(s) missing A–N values will be skipped.)` : "");
    if (!confirm(msg)) return;

    isQaUploading = true;
    const btn = $("btnStartQaImport");
    const progWrap = $("qaImportProgressWrap");
    const progText = $("qaImportProgressText");
    const progPct = $("qaImportProgressPct");
    const progBar = $("qaImportProgressBar");

    if (btn) btn.disabled = true;
    if (progWrap) progWrap.classList.remove("hidden");

    const BATCH = 250;
    const total = parsedQaValidRows.length;
    const nowIso = new Date().toISOString();

    try {
        for (let i = 0; i < total; i += BATCH) {
            const chunk = parsedQaValidRows.slice(i, i + BATCH).map((r) => ({
                ...r,
                created_at: nowIso,
                updated_at: nowIso
            }));
            const done = Math.min(i + BATCH, total);
            const pct = Math.round((done / total) * 100);
            if (progText) progText.textContent = `Uploading ${done.toLocaleString()} / ${total.toLocaleString()} rows...`;
            if (progPct) progPct.textContent = `${pct}%`;
            if (progBar) progBar.style.width = `${pct}%`;

            const { error } = await sb.from(QA_TABLE).insert(chunk);
            if (error) throw error;
        }

        playQaBeep(true);
        isQaUploading = false;
        closeQaImportModal();
        alert(`✅ Successfully uploaded ${total.toLocaleString()} Journal QA record(s)!`);
        await loadQaData();
    } catch (err) {
        console.error("QA IMPORT ERROR:", err);
        playQaBeep(false);
        isQaUploading = false;
        if (btn) btn.disabled = false;
        if (isMissingTableError(err)) {
            alert("Table 'journal_qa_list' does not exist in Supabase yet. Opening SQL Setup modal...");
            closeQaImportModal();
            openQaSqlModal();
        } else {
            alert("Upload failed: " + (err.message || err));
        }
    }
}

/* ---------------- ADMIN-ONLY EXPORT (EXACT 22 COLUMNS A–V + AUDIT) ---------------- */
function exportQaReport(format = "xlsx") {
    if (!isAdminUser()) {
        alert("⛔ Only Administrators can export Journal QA reports.");
        return;
    }
    const rows = filteredQaRecords.length > 0 ? filteredQaRecords : getQaScopedRecords();
    if (!rows.length) {
        alert("No Journal QA records available to export.");
        return;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `journal_qa_${activeQaTab}_${stamp}.${format === "xlsx" ? "xlsx" : "csv"}`;

    downloadQaRowsFile(rows, fileName, "Journal QA", format);
}

function exportForRetakeReport(format = "xlsx") {
    if (!isAdminUser()) {
        alert("⛔ Only Administrators can export For Retake ISBNs.");
        return;
    }
    const rows = getQaScopedRecords().filter((r) => computeQaStatus(r) === "For Retake");
    if (!rows.length) {
        alert("No journals currently marked as 'For Retake' in this selection.");
        return;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `journal_qa_for_retake_${stamp}.${format === "xlsx" ? "xlsx" : "csv"}`;

    const data = rows.map((r, i) => ({
        "#": i + 1,
        "QA Status": computeQaStatus(r),
        "Project": n(r.project),
        "Lot No.": n(r.lotno),
        "Box No.": n(r.boxno),
        "ISBN": cleanIsbnVal(r.isbn),
        "Print ISSN": n(r.issn),
        "Journal Name": n(r.title)
    }));

    if (format === "xlsx" && typeof XLSX !== "undefined") {
        const ws = XLSX.utils.json_to_sheet(data);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "For Retake");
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

function downloadQaRowsFile(rows, fileName, sheetName = "Journal QA", format = "xlsx") {
    const data = rows.map((r) => ({
        "Lot No.": n(r.lotno),
        "Box No.": n(r.boxno),
        "ISBN": cleanIsbnVal(r.isbn),
        "Counts": n(r.counts),
        "Order": n(r.order_num),
        "Print ISSN": n(r.issn),
        "Journal name": n(r.title),
        "Publisher": n(r.publisher),
        "Publication Year": n(r.publication_year),
        "Volume": n(r.volume),
        "Issues": n(r.issues),
        "Parts": n(r.parts),
        "Inventory Status  PH (Dropdown)": n(r.inventory_status_ph),
        "S3 Path Image": n(r.s3_path_image),
        "Front Cover Image (Client)": normalizeYN(r.front_cover_image),
        "Back Cover Image (Internal)": normalizeYN(r.back_cover_image),
        "Title Page Image (Client)": normalizeYN(r.title_page_image),
        "Spine Image (Client)": normalizeYN(r.spine_image),
        "Edition Notice Image (Client)": normalizeYN(r.edition_notice_image),
        "Box A Image (Internal)": normalizeYN(r.box_a_image),
        "Box B Image (Internal)": normalizeYN(r.box_b_image),
        "QA STATUS": computeQaStatus(r),
        "QA Remarks": n(r.qa_remarks),
        "QA By": n(r.qa_by),
        "QA At": r.qa_at ? new Date(r.qa_at).toLocaleString() : ""
    }));

    if (format === "xlsx" && typeof XLSX !== "undefined") {
        const ws = XLSX.utils.json_to_sheet(data);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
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

function downloadQaTemplate(format = "xlsx") {
    if (!isAdminUser()) {
        alert("⛔ Only Administrators can download QA templates.");
        return;
    }
    const headers = [
        "Lot No.", "Box No.", "ISBN", "Counts", "Order", "Print ISSN",
        "Journal name", "Publisher", "Publication Year", "Volume", "Issues", "Parts",
        "Inventory Status  PH (Dropdown)", "S3 Path Image",
        "Front Cover Image (Client)", "Back Cover Image (Internal)", "Title Page Image (Client)",
        "Spine Image (Client)", "Edition Notice Image (Client)", "Box A Image (Internal)",
        "Box B Image (Internal)", "QA STATUS"
    ];
    const sample = [
        ["Lot-160J", "192", "4679377686", "1", "Jag Journals Order 2", "0010-3616", "Communications in Mathematical Physics", "Springer Nature Journals", "2017", "355", "3", "1", "Ok For Scanning", "innoscanjagjx1-s3/Phase-09/Lot-160J/2026-12-03/4679377686", "", "", "", "", "", "", "", ""],
        ["Lot-160J", "192", "8932564150", "1", "Jag Journals Order 2", "0022-3239", "Journal of Optimization Theory and Applications", "Springer Nature Journals", "2018", "179", "3", "1", "Ok For Scanning", "innoscanjagjx1-s3/Phase-09/Lot-160J/2026-12-03/8932564150", "", "", "", "", "", "", "", ""]
    ];
    const fileName = format === "xlsx" ? "journal_qa_template.xlsx" : "journal_qa_template.csv";
    if (format === "xlsx" && typeof XLSX !== "undefined") {
        const ws = XLSX.utils.aoa_to_sheet([headers, ...sample]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Journal QA");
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
function openQaSqlModal() {
    if (!isAdminUser()) {
        alert("⛔ Only Administrators can view SQL Setup.");
        return;
    }
    $("qaSqlModal")?.classList.remove("hidden");
}

function closeQaSqlModal() {
    $("qaSqlModal")?.classList.add("hidden");
}

async function copyQaSql() {
    const ta = $("qaSqlText");
    if (!ta) return;
    try {
        await navigator.clipboard.writeText(ta.value);
        if ($("copyQaSqlIcon")) $("copyQaSqlIcon").textContent = "✅";
        if ($("copyQaSqlLabel")) $("copyQaSqlLabel").textContent = "Copied to Clipboard!";
        setTimeout(() => {
            if ($("copyQaSqlIcon")) $("copyQaSqlIcon").textContent = "📋";
            if ($("copyQaSqlLabel")) $("copyQaSqlLabel").textContent = "Copy SQL to Clipboard";
        }, 2200);
    } catch (e) {
        ta.select();
        document.execCommand("copy");
    }
}

// Expose global handlers
window.loadQaData = loadQaData;
window.onQaProjectChange = onQaProjectChange;
window.onQaLotChange = onQaLotChange;
window.onQaBoxChange = onQaBoxChange;
window.applyQaFilters = applyQaFilters;
window.setQaQueueTab = setQaQueueTab;
window.onQaSearchInput = onQaSearchInput;
window.clearQaSearch = clearQaSearch;
window.changeQaPage = changeQaPage;
window.openQaModalById = openQaModalById;
window.closeQaModal = closeQaModal;
window.setQaFieldVal = setQaFieldVal;
window.onQaFailNoteInput = onQaFailNoteInput;
window.setAllQaChecks = setAllQaChecks;
window.clearAllQaChecks = clearAllQaChecks;
window.copyQaIsbn = copyQaIsbn;
window.saveQaResult = saveQaResult;
window.reEditLastQa = reEditLastQa;
window.resetQaRecordById = resetQaRecordById;
window.resetActiveQaToForQa = resetActiveQaToForQa;
window.markQaRecordForRetake = markQaRecordForRetake;
window.markActiveQaForRetake = markActiveQaForRetake;
window.markQaRecordBackToFailed = markQaRecordBackToFailed;
window.markActiveQaBackToFailed = markActiveQaBackToFailed;
window.openQaImportModal = openQaImportModal;
window.closeQaImportModal = closeQaImportModal;
window.handleQaImportFileSelect = handleQaImportFileSelect;
window.reparseQaFileIfLoaded = reparseQaFileIfLoaded;
window.executeQaImport = executeQaImport;
window.exportQaReport = exportQaReport;
window.exportForRetakeReport = exportForRetakeReport;
window.downloadQaTemplate = downloadQaTemplate;
window.openQaSqlModal = openQaSqlModal;
window.closeQaSqlModal = closeQaSqlModal;
window.copyQaSql = copyQaSql;
window.resumeMyQaAssignment = resumeMyQaAssignment;
window.goBackDashboard = goBackDashboard;
window.logout = logout;
