/* =========================================================
   JOURNAL-REBOXING.JS
   =========================================================
   Station: Stage 2 — Dedicated Journal Reboxing Terminal
   TABLE:   public.journal_rebox_packing_list
   ISOLATION: Strictly separated from Books (rebox_packing_list)
   DEFAULT REBOX STATUS: 'Ok For Scanning'
   ========================================================= */

/* =========================================================
   DOM HELPERS & UTILITIES
========================================================= */

const $ = id => document.getElementById(id);
const n = val => String(val ?? "").trim();

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}


const JOURNAL_REBOX_TABLE = "journal_rebox_packing_list";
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
    const sel = $("issueType");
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

    if (status === "fail" && failDisposition) {
        const sel = $("issueType");
        if (sel) {
            sel.value = failDisposition;
            onFinalDispositionChanged(failDisposition);
        }
    } else if (status === "pass") {
        const allPass = INSPECTION_CHECK_IDS.every(id => currentInspectionChecks[id] === "pass");
        if (allPass) {
            const sel = $("issueType");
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
        modal.classList.remove("hidden");
        modal.style.display = "flex";
    }
}

function closeInspectionGuidelinesModal() {
    const modal = $("inspectionGuidelinesModal");
    if (modal) {
        modal.classList.add("hidden");
        modal.style.display = "none";
    }
}

function markModalAsQuickOk() {
    passAllInspectionChecks();
    saveIssue();
}

/* =========================================================
   STATE MANAGEMENT
========================================================= */

let selectedProject = "";
let selectedLot = "";
let currentBox = null;
let scannedJournals = [];
let lotRecordsCache = [];
let sessionId = null;
let activeIssueJournalId = null;
let activeIssueJournalObj = null;
let reboxViewMode = "table"; // Default to "table" (14-column Manifest view, matching Journal Inventory)
let currentStatusFilterTab = "all"; // 'all' | 'ok' | 'issues'
let tableFilterQuery = "";
let audioBeepEnabled = localStorage.getItem("sheeshables_rebox_audio_beep") !== "false";

// Physical Verification & Box Confirmation state
let pendingBoxConfirmBook = null;
let pendingBoxConfirmTargetBox = null;
let pendingBoxConfirmQtyPart = 1;
let currentSelectedHoldReason = "";
let selectedHoldReasonsSet = new Set();

/* =========================================================
   METADATA PARSER / SANITIZER FOR JOURNALS
========================================================= */

function parseJournalMetadata(record) {
    if (!record) return {};
    let issn = n(record.issn);
    let orderNum = n(record.order_num);
    let publisher = n(record.publisher);
    let pubYear = n(record.publication_year);
    let volume = n(record.volume);
    let issues = n(record.issues);
    let parts = n(record.parts) || "0";

    const remarks = String(record.remarks || "");
    if (remarks.includes("[JOURNAL_META:")) {
        try {
            const start = remarks.indexOf("[JOURNAL_META:") + 14;
            const end = remarks.indexOf("]", start);
            if (end > start) {
                const jsonStr = remarks.substring(start, end);
                const meta = JSON.parse(jsonStr);
                if (!issn && meta.issn) issn = n(meta.issn);
                if (!orderNum && meta.order_num) orderNum = n(meta.order_num);
                if (!publisher && meta.publisher) publisher = n(meta.publisher);
                if (!pubYear && meta.publication_year) pubYear = n(meta.publication_year);
                if (!volume && meta.volume) volume = n(meta.volume);
                if (!issues && meta.issues) issues = n(meta.issues);
                if (meta.parts) parts = n(meta.parts);
            }
        } catch (e) {
            console.warn("Could not parse JOURNAL_META payload:", e);
        }
    }

    return {
        issn: issn || "—",
        order_num: orderNum || "—",
        publisher: publisher || "—",
        publication_year: pubYear || "—",
        volume: volume || "—",
        issues: issues || "—",
        parts: parts || "0"
    };
}

function getCleanRemarks(remarks) {
    if (!remarks) return "";
    let str = String(remarks);
    str = str.replace(/\[\s*JOURNAL_META\s*:[\s\S]*?\]/gi, "").trim();
    str = str.replace(/\[\s*(?:Qty\/Part|Quantity\/Part|Parts?|Qty)\s*:.*?\]/gi, "").trim();
    str = str.replace(/^[|\s,;-]+|[|\s,;-]+$/g, "").trim();
    return str;
}

function getJournalQuantity(record) {
    if (!record) return 1;
    if (record.parts !== undefined && record.parts !== null && !isNaN(parseInt(record.parts, 10))) {
        const val = parseInt(record.parts, 10);
        if (val >= 1) return val;
    }
    if (record.quantity_part !== undefined && record.quantity_part !== null && !isNaN(parseInt(record.quantity_part, 10))) {
        const val = parseInt(record.quantity_part, 10);
        if (val >= 1) return val;
    }
    const meta = parseJournalMetadata(record);
    if (meta && meta.parts && !isNaN(parseInt(meta.parts, 10))) {
        const val = parseInt(meta.parts, 10);
        if (val >= 1) return val;
    }
    const remarks = String(record.remarks || "");
    const match = remarks.match(/"parts"\s*:\s*"?(\d+)"?/i) || remarks.match(/(?:Parts?|Part|Qty|Volumes?)\s*:\s*(\d+)/i);
    if (match && match[1]) {
        const val = parseInt(match[1], 10);
        if (val >= 1) return val;
    }
    return 1;
}
const getQuantityPart = getJournalQuantity;

function isJournalIssue(j) {
    if (!j) return false;
    const status = n(j.status);
    if (status && status !== "Pending" && status !== "Ok For Scanning" && status !== "OK for Scanning" && status !== "Processable") return true;
    return Boolean(n(j.issue_type) || n(j.issue_reason));
}

function getUserName() {
    return (
        localStorage.getItem("userName") ||
        localStorage.getItem("username") ||
        "Staff User"
    );
}

function createSession() {
    if (window.crypto && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return Date.now().toString(36) + Math.random().toString(36).substring(2);
}

/* =========================================================
   AUDIO FEEDBACK (WEB AUDIO API BEEP)
========================================================= */

function playScanBeep(success = true) {
    if (!audioBeepEnabled) return;
    try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        const ctx = new AudioContextClass();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.connect(gain);
        gain.connect(ctx.destination);

        if (success) {
            osc.type = "sine";
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            gain.gain.setValueAtTime(0.12, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.16);
        } else {
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(220, ctx.currentTime);
            gain.gain.setValueAtTime(0.2, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.32);
        }
    } catch (e) {
        console.warn("AudioContext error:", e);
    }
}

function toggleAudioBeep() {
    audioBeepEnabled = !audioBeepEnabled;
    localStorage.setItem("sheeshables_rebox_audio_beep", audioBeepEnabled ? "true" : "false");
    updateAudioBeepButton();
}

function updateAudioBeepButton() {
    const btn = $("audioBeepToggle");
    if (btn) {
        if (audioBeepEnabled) {
            btn.classList.add("active");
            btn.innerHTML = `<span>🔊</span> Sound: ON`;
        } else {
            btn.classList.remove("active");
            btn.innerHTML = `<span>🔇</span> Sound: OFF`;
        }
    }
    const quickBtn = $("scannerQuickBeepBtn");
    if (quickBtn) {
        if (audioBeepEnabled) {
            quickBtn.classList.remove("muted");
            quickBtn.innerHTML = `<span>🔊</span> <span>Sound: ON</span>`;
            quickBtn.title = "Scanner Audio Feedback: ON (Click to mute)";
        } else {
            quickBtn.classList.add("muted");
            quickBtn.innerHTML = `<span>🔇</span> <span>Sound: OFF</span>`;
            quickBtn.title = "Scanner Audio Feedback: OFF (Click to unmute)";
        }
    }
}

/* =========================================================
   INITIALIZATION
========================================================= */

document.addEventListener("DOMContentLoaded", async () => {
    const headerUser = $("headerUser");
    if (headerUser) {
        headerUser.textContent = getUserName();
    }
    updateAudioBeepButton();

    sessionId = sessionStorage.getItem("journal_rebox_session_id");
    if (!sessionId) {
        sessionId = createSession();
        sessionStorage.setItem("journal_rebox_session_id", sessionId);
    }

    $("projectSelect")?.addEventListener("change", async () => {
        selectedProject = n($("projectSelect")?.value);
        selectedLot = "";
        currentBox = null;
        scannedJournals = [];
        resetScannerArea();
        resetLotBoxesControls();
        toggleReboxSetupFields(true);
        await loadLots();
    });

    $("lotSelect")?.addEventListener("change", () => {
        selectedLot = n($("lotSelect")?.value);
        currentBox = null;
        scannedJournals = [];
        resetScannerArea();

        if (selectedProject && selectedLot) {
            const savedLotCat = localStorage.getItem(`sheeshables_lot_category_${selectedProject}_${selectedLot}`) || localStorage.getItem(`sheeshables_scanner_hw_${selectedProject}_${selectedLot}`);
            if (savedLotCat) {
                currentScannerHardware = savedLotCat;
                updateScannerHardwareBadge();
            }
            promptScannerSelectionThen(() => {
                activateReboxLot();
                loadExistingLotBoxes();
            });
        } else {
            resetLotBoxesControls();
            toggleReboxSetupFields(true);
        }
    });

    await loadProjects();

    // Check URL parameters for project and lot (e.g. when navigated from Lot Progress Tracker)
    try {
        const urlParams = new URLSearchParams(window.location.search);
        const urlProject = urlParams.get("project");
        const urlLot = urlParams.get("lot");
        if (urlProject && $("projectSelect")) {
            $("projectSelect").value = urlProject;
            selectedProject = urlProject;
            await loadLots();
            if (urlLot && $("lotSelect")) {
                $("lotSelect").value = urlLot;
                selectedLot = urlLot;
                activateReboxLot();
                loadExistingLotBoxes();
            }
        }
    } catch (e) {
        console.warn("Error parsing URL params in journal-reboxing:", e);
    }
});

/* =========================================================
   PROJECT & LOT DATA LOADERS
========================================================= */

async function loadProjects() {
    console.log("Loading projects from journal_rebox_packing_list...");
    const projectSet = new Set();
    const PAGE_SIZE = 1000;
    let from = 0;

    try {
        while (true) {
            const to = from + PAGE_SIZE - 1;
            const { data, error } = await sb
                .from("journal_rebox_packing_list")
                .select("project")
                .order("id", { ascending: true })
                .range(from, to);

            if (error) {
                const errStr = String(error.message || "");
                // If table doesn't exist yet, offer easy SQL setup
                if (
                    error.code === "42P01" ||
                    error.code === "PGRST205" ||
                    errStr.includes("schema cache") ||
                    errStr.includes("does not exist") ||
                    errStr.includes("journal_rebox_packing_list")
                ) {
                    showTableNotFoundPrompt();
                    return;
                }
                console.error("LOAD PROJECTS ERROR:", error);
                showMessage("Failed to load journal projects: " + error.message, "error");
                return;
            }

            const rows = data || [];
            rows.forEach(r => {
                const p = n(r.project);
                if (p) projectSet.add(p);
            });

            if (rows.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
        }

        const projects = [...projectSet];
        projects.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

        const select = $("projectSelect");
        if (!select) return;

        if (projects.length === 0) {
            select.innerHTML = `<option value="">No Journal Projects Found</option>`;
            select.disabled = true;
            try {
                const { count } = await sb.from("journal_packing_list").select("id", { count: "exact", head: true });
                if (count && count > 0) {
                    showMessage("📢 No records in Journal Rebox ('journal_rebox_packing_list'). Manifests were detected in Journal Inventory — switch stations to process Inbound Receiving!", "warning");
                } else {
                    showMessage("No projects found in Journal Rebox ('journal_rebox_packing_list'). Upload a manifest via Admin Upload Center.", "warning");
                }
            } catch (e) {
                showMessage("No projects found in Journal Rebox. Upload a manifest via Admin Upload Center.", "warning");
            }
            return;
        }

        select.disabled = false;
        select.innerHTML = `<option value="">Select Journal Project...</option>`;
        projects.forEach(p => {
            select.add(new Option(p, p));
        });
    } catch (e) {
        console.error("Error loading journal rebox projects:", e);
    }
}

async function loadLots() {
    const project = n($("projectSelect")?.value);
    const select = $("lotSelect");
    if (!select) return;

    select.innerHTML = `<option value="">Select Lot...</option>`;
    select.disabled = true;

    if (!project) return;

    const lotSet = new Set();
    const PAGE_SIZE = 1000;
    let from = 0;

    try {
        while (true) {
            const to = from + PAGE_SIZE - 1;
            const { data, error } = await sb
                .from("journal_rebox_packing_list")
                .select("lotno")
                .eq("project", project)
                .order("id", { ascending: true })
                .range(from, to);

            if (error) {
                console.error("LOAD LOTS ERROR:", error);
                showMessage("Failed to load lots: " + error.message, "error");
                return;
            }

            const rows = data || [];
            rows.forEach(r => {
                const l = n(r.lotno);
                if (l) lotSet.add(l);
            });

            if (rows.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
        }

        const lots = [...lotSet];
        lots.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

        lots.forEach(l => {
            select.add(new Option(l, l));
        });
        select.disabled = false;
    } catch (e) {
        console.error("Error loading lots:", e);
    }
}

/* =========================================================
   ZONE 1 AUTO-HIDE / COLLAPSE LOT SETUP
========================================================= */

function activateReboxLot() {
    openScanner();

    // Auto-hide Zone 1 setup dropdowns and show active lot summary card
    const setupFields = $("reboxSetupFields");
    const summaryCard = $("activeLotSummaryCard");
    const summaryTitle = $("activeLotSummaryTitle");
    const summaryProject = $("activeLotSummaryProject");

    if (summaryTitle) summaryTitle.textContent = selectedLot || "—";
    if (summaryProject) summaryProject.textContent = selectedProject || "—";

    if (setupFields) setupFields.style.display = "none";
    if (summaryCard) {
        summaryCard.classList.remove("hidden");
        summaryCard.style.display = "block";
    }

    const savedLotHw = localStorage.getItem(`sheeshables_scanner_hw_${selectedProject}_${selectedLot}`);
    if (savedLotHw) {
        currentScannerHardware = savedLotHw;
    }
    if (typeof updateScannerHardwareBadge === "function") {
        updateScannerHardwareBadge();
    }

    loadLotSummary();
    showMessage(`✅ Activated Lot "${selectedLot}" in Project "${selectedProject}". Ready to scan journals!`, "success");
}

function resetLotStats() {
    lotRecordsCache = [];
    const setKpi = (id, val) => { const el = $(id); if (el) el.textContent = val; };
    setKpi("expected", "0");
    setKpi("scanned", "0");
    setKpi("issuesCount", "0");
    setKpi("remaining", "0");
    setKpi("expectedSub", "0 Titles");
    setKpi("scannedSub", "0 Titles");
    setKpi("issuesSub", "0 Titles");
    setKpi("remainingSub", "0 Titles");
    setKpi("percent", "0%");
    const pb = $("progressBar");
    if (pb) pb.style.width = "0%";
}

function updateLotProgressUi(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const scannedById = new Map();
    scannedJournals.forEach(j => {
        if (j && j.id !== undefined && j.id !== null) scannedById.set(String(j.id), j);
    });

    const merged = list.map(r => {
        const local = scannedById.get(String(r.id));
        if (local) {
            return {
                ...r,
                status: local.status || r.status || DEFAULT_JOURNAL_OK_STATUS,
                issue_type: local.issue_type !== undefined ? local.issue_type : r.issue_type,
                issue_reason: local.issue_reason !== undefined ? local.issue_reason : r.issue_reason,
                boxno: local.boxno || r.boxno || "__ACTIVE_SESSION__"
            };
        }
        return r;
    });

    const totalRows = merged.length;
    const isOkRecord = r => {
        const st = n(r.status);
        const hasBoxOrSession = Boolean(n(r.boxno));
        if (isJournalIssue(r)) return false;
        return hasBoxOrSession || st === "OK for Scanning" || st === "Ok For Scanning" || st === "Processable";
    };
    const isIssueRecord = r => isJournalIssue(r);

    const okRowsList = merged.filter(isOkRecord);
    const issueRowsList = merged.filter(isIssueRecord);

    const totalBooks = merged.reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const okBooks = okRowsList.reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const issueBooks = issueRowsList.reduce((sum, b) => sum + getJournalQuantity(b), 0);
    const accountedBooks = okBooks + issueBooks;
    const remainingBooks = Math.max(0, totalBooks - accountedBooks);
    const remainingRows = Math.max(0, totalRows - (okRowsList.length + issueRowsList.length));
    const percent = totalBooks > 0 ? Math.min(100, Math.round((accountedBooks / totalBooks) * 100)) : 0;

    const setKpi = (id, val) => { const el = $(id); if (el) el.textContent = val; };
    setKpi("expected", String(totalBooks));
    setKpi("scanned", String(okBooks));
    setKpi("issuesCount", String(issueBooks));
    setKpi("remaining", String(remainingBooks));
    setKpi("expectedSub", `${totalRows} ${totalRows === 1 ? "Title" : "Titles"}`);
    setKpi("scannedSub", `${okRowsList.length} ${okRowsList.length === 1 ? "Title" : "Titles"}`);
    setKpi("issuesSub", `${issueRowsList.length} ${issueRowsList.length === 1 ? "Title" : "Titles"}`);
    setKpi("remainingSub", `${remainingRows} ${remainingRows === 1 ? "Title" : "Titles"}`);
    setKpi("percent", `${percent}%`);
    const pb = $("progressBar");
    if (pb) pb.style.width = `${percent}%`;
}

async function loadLotSummary() {
    if (!selectedProject || !selectedLot) {
        resetLotStats();
        return;
    }
    try {
        const allRows = [];
        const PAGE_SIZE = 1000;
        let from = 0;
        while (true) {
            const { data, error } = await sb
                .from(JOURNAL_REBOX_TABLE)
                .select("id, boxno, status, issue_type, issue_reason, parts, quantity_part, remarks")
                .eq("project", selectedProject)
                .eq("lotno", selectedLot)
                .range(from, from + PAGE_SIZE - 1);
            if (error) throw error;
            const batch = data || [];
            allRows.push(...batch);
            if (batch.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
        }
        lotRecordsCache = allRows;
        updateLotProgressUi(lotRecordsCache);
    } catch (err) {
        console.warn("Notice loading journal rebox lot summary:", err);
    }
}
window.loadLotSummary = loadLotSummary;

function toggleReboxSetupFields(forceShow = false) {
    const setupFields = $("reboxSetupFields");
    const summaryCard = $("activeLotSummaryCard");

    if (forceShow || setupFields.style.display === "none") {
        if (setupFields) setupFields.style.display = "block";
        if (summaryCard) {
            summaryCard.classList.add("hidden");
            summaryCard.style.display = "none";
        }
    } else {
        if (setupFields) setupFields.style.display = "none";
        if (summaryCard) {
            summaryCard.classList.remove("hidden");
            summaryCard.style.display = "block";
        }
    }
}

/* =========================================================
   EXISTING LOT BOXES & AUDIT INSPECTOR
========================================================= */

async function loadExistingLotBoxes() {
    const boxSelect = $("rbBoxListSelect");
    const searchInput = $("searchRbBoxInput");
    const inspectBtn = $("viewRbBoxBtn");

    if (!selectedProject || !selectedLot) return;

    if (boxSelect) {
        boxSelect.innerHTML = `<option value="">Loading boxes in lot...</option>`;
        boxSelect.disabled = true;
    }

    try {
        const { data, error } = await sb
            .from("journal_rebox_packing_list")
            .select("boxno")
            .eq("project", selectedProject)
            .eq("lotno", selectedLot)
            .not("boxno", "is", null);

        if (error) {
            console.error("Error loading existing boxes:", error);
            return;
        }

        const boxSet = new Set();
        (data || []).forEach(r => {
            const b = n(r.boxno);
            if (b) boxSet.add(b);
        });

        // Sort descending: latest box number appears at the TOP of the dropdown
        const boxes = [...boxSet].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

        if (boxSelect) {
            boxSelect.innerHTML = `<option value="">Select Existing Box in Lot (${boxes.length})...</option>`;
            boxes.forEach(b => {
                boxSelect.add(new Option(b, b));
            });
            boxSelect.disabled = false;
        }

        if (searchInput) searchInput.disabled = false;
        if (inspectBtn) inspectBtn.disabled = boxes.length === 0;
    } catch (e) {
        console.error("Error in loadExistingLotBoxes:", e);
    }
}
const loadRbBoxesInLot = loadExistingLotBoxes;
window.loadRbBoxesInLot = loadExistingLotBoxes;

function handleRbBoxSearchInput() {
    const term = n($("searchRbBoxInput")?.value).toLowerCase();
    const select = $("rbBoxListSelect");
    if (!select) return;

    for (let i = 0; i < select.options.length; i++) {
        const opt = select.options[i];
        if (!opt.value) continue;
        if (opt.value.toLowerCase().includes(term)) {
            select.selectedIndex = i;
            $("viewRbBoxBtn").disabled = false;
            return;
        }
    }
}

function handleRbBoxSearchKeydown(event) {
    if (event.key === "Enter") {
        event.preventDefault();
        openRbBoxLookupModal();
    }
}

function handleRbBoxSelectChange() {
    const val = $("rbBoxListSelect")?.value;
    const btn = $("viewRbBoxBtn");
    if (btn) btn.disabled = !val;
}

let currentLookupJournals = [];
let currentLookupBox = "";

async function openRbBoxLookupModal() {
    const select = $("rbBoxListSelect");
    const targetBox = select?.value || n($("searchRbBoxInput")?.value);

    if (!targetBox) {
        showMessage("Select or type an RB box number first to inspect.", "error");
        return;
    }
    currentLookupBox = targetBox;

    const modal = $("rbBoxLookupModal");
    const modalTitle = $("lookupModalTitle");
    const modalSubtitle = $("lookupModalSubtitle");
    const modalBody = $("lookupModalBody");

    if (modalTitle) modalTitle.textContent = `Journal RB Box: ${targetBox}`;
    if (modalSubtitle) modalSubtitle.textContent = `Project: ${selectedProject} • Lot: ${selectedLot}`;
    if (modalBody) modalBody.innerHTML = `<div class="p-8 text-center text-slate-400 text-xs font-bold">Loading journals for ${targetBox}...</div>`;

    if (modal) modal.classList.add("active");

    try {
        const { data, error } = await sb
            .from("journal_rebox_packing_list")
            .select("*")
            .eq("project", selectedProject)
            .eq("lotno", selectedLot)
            .eq("boxno", targetBox)
            .order("scanned_at", { ascending: true, nullsFirst: false })
            .order("id", { ascending: true });

        if (error) {
            if (modalBody) modalBody.innerHTML = `<div class="p-6 text-center text-rose-500 font-bold">Error loading contents: ${escapeHtml(error.message)}</div>`;
            return;
        }

        const items = sortJournalsFirstScannedFirst(data || []);
        currentLookupJournals = items;
        if (!items.length) {
            if (modalBody) modalBody.innerHTML = `<div class="p-8 text-center text-slate-400 font-bold">No journals found assigned to ${escapeHtml(targetBox)}.</div>`;
            return;
        }

        let html = `
            <div class="mb-3 flex items-center justify-between text-xs font-bold text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <span>Total Journals in Carton: <strong class="text-emerald-700">${items.length}</strong></span>
                <span>Carton: <strong class="text-slate-900">${escapeHtml(targetBox)}</strong></span>
            </div>
            <div class="overflow-x-auto">
                <table class="w-full text-left text-xs border-collapse">
                    <thead>
                        <tr class="bg-slate-900 text-white text-[10px] uppercase font-bold tracking-wider">
                            <th class="p-2.5 rounded-l-lg">ISBN</th>
                            <th class="p-2.5">ISSN</th>
                            <th class="p-2.5">Journal Name</th>
                            <th class="p-2.5">Vol / Issue</th>
                            <th class="p-2.5">Publisher & Year</th>
                            <th class="p-2.5">Status</th>
                            <th class="p-2.5 rounded-r-lg">Scanned By</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
        `;

        items.forEach(j => {
            const meta = parseJournalMetadata(j);
            const status = n(j.status) || "Ok For Scanning";
            const isOk = status === "Ok For Scanning";
            html += `
                <tr class="hover:bg-slate-50 transition">
                    <td class="p-2.5 font-mono font-bold text-slate-900">${escapeHtml(j.isbn)}</td>
                    <td class="p-2.5 font-mono font-bold text-emerald-700">${escapeHtml(meta.issn)}</td>
                    <td class="p-2.5 font-extrabold text-slate-800 max-w-[220px] truncate" title="${escapeHtml(j.title)}">${escapeHtml(j.title)}</td>
                    <td class="p-2.5 font-bold text-slate-700">Vol ${escapeHtml(meta.volume)} • Iss ${escapeHtml(meta.issues)}</td>
                    <td class="p-2.5 text-slate-600 text-[11px] truncate max-w-[160px]">${escapeHtml(meta.publisher)} (${escapeHtml(meta.publication_year)})</td>
                    <td class="p-2.5">
                        <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${isOk ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">
                            ${escapeHtml(status)}
                        </span>
                    </td>
                    <td class="p-2.5 text-[11px] text-slate-500">${escapeHtml(j.scanned_by || 'Staff')}</td>
                </tr>
            `;
        });

        html += `</tbody></table></div>`;
        if (modalBody) modalBody.innerHTML = html;
    } catch (e) {
        if (modalBody) modalBody.innerHTML = `<div class="p-6 text-center text-rose-500 font-bold">Inspector Exception: ${escapeHtml(e.message)}</div>`;
    }
}

function closeRbBoxLookupModal(e) {
    if (e && e.target && e.target.classList.contains("modal-dialog-card")) return;
    const modal = $("rbBoxLookupModal");
    if (modal) modal.classList.remove("active");
}

function printCurrentLookupJournalBox(template = "box") {
    const select = $("rbBoxListSelect");
    const targetBox = select?.value || n($("searchRbBoxInput")?.value);
    if (!targetBox) {
        alert("Please select or type an RB box number first.");
        return;
    }
    const proj = encodeURIComponent(selectedProject || "");
    const lot = encodeURIComponent(selectedLot || "");
    const box = encodeURIComponent(targetBox);
    const pScanner = encodeURIComponent(currentScannerHardware || localStorage.getItem("sheeshables_active_category") || localStorage.getItem("sheeshables_active_scanner_hw") || "");
    const pTpl = encodeURIComponent(template);

    if (Array.isArray(currentLookupJournals) && currentLookupJournals.length > 0) {
        try {
            sessionStorage.setItem("sheeshables_print_books", JSON.stringify(currentLookupJournals));
            sessionStorage.setItem("sheeshables_print_box_key", `journal_rebox||${selectedProject || ""}||${selectedLot || ""}||${targetBox}`);
        } catch (e) {
            console.warn("Notice saving lookup journals for print station:", e);
        }
    }

    window.open(`print-station.html?source=journal_rebox&project=${proj}&lot=${lot}&box=${box}&scannerType=${pScanner}&category=${pScanner}&template=${pTpl}`, "_blank");
}

function printActiveJournalBox(template = "box") {
    const boxNum = currentBox || ($("currentBox") ? $("currentBox").textContent.trim() : "");
    if (!boxNum || boxNum === "NOT ASSIGNED") {
        alert("No active carton assigned yet. Select a lot or scan and close a carton first.");
        return;
    }
    const proj = encodeURIComponent(selectedProject || "");
    const lot = encodeURIComponent(selectedLot || "");
    const box = encodeURIComponent(boxNum);
    const boxJournals = Array.isArray(scannedJournals) ? scannedJournals : [];
    const physQty = boxJournals.reduce((sum, j) => sum + (getQuantityPart(j) || 1), 0);
    const isbnQty = boxJournals.length;
    let op = "";
    for (let i = boxJournals.length - 1; i >= 0; i--) {
        const u = boxJournals[i].scanned_by || boxJournals[i].inventory_user;
        if (u && String(u).trim()) {
            op = String(u).trim();
            break;
        }
    }
    if (!op) op = getUserName();
    const pScanner = encodeURIComponent(currentScannerHardware || localStorage.getItem("sheeshables_active_category") || localStorage.getItem("sheeshables_active_scanner_hw") || "");
    const pTpl = encodeURIComponent(template);

    // Save active journals to sessionStorage for instant print station rendering
    try {
        sessionStorage.setItem("sheeshables_print_books", JSON.stringify(boxJournals));
        sessionStorage.setItem("sheeshables_print_box_key", `journal_rebox||${selectedProject || ""}||${selectedLot || ""}||${boxNum}`);
    } catch (e) {
        console.warn("Notice saving active journals for print station:", e);
    }

    window.open(`print-station.html?source=journal_rebox&project=${proj}&lot=${lot}&box=${box}&qty=${physQty}&isbns=${isbnQty}&operator=${encodeURIComponent(op)}&scannerType=${pScanner}&category=${pScanner}&template=${pTpl}`, "_blank");
}

window.printCurrentLookupJournalBox = printCurrentLookupJournalBox;
window.printActiveJournalBox = printActiveJournalBox;

/* =========================================================
   BARCODE SCANNING & VERIFICATION
========================================================= */

function openScanner() {
    const input = $("isbnInput");
    const camBtn = $("openCameraBtn");
    const scanBtn = $("scanBtn");
    const customBoxInput = $("customBoxNoInput");
    if (input) {
        input.disabled = false;
        input.focus();
    }
    if (camBtn) camBtn.disabled = false;
    if (scanBtn) scanBtn.disabled = false;
    if (customBoxInput) customBoxInput.disabled = false;
    updateButtons();
}

function resetScannerArea() {
    currentScannerHardware = "";
    if (typeof updateScannerHardwareBadge === "function") {
        updateScannerHardwareBadge();
    }
    const input = $("isbnInput");
    if (input) {
        input.value = "";
        input.disabled = true;
    }
    if ($("openCameraBtn")) $("openCameraBtn").disabled = true;
    if ($("scanBtn")) $("scanBtn").disabled = true;
    if ($("customBoxNoInput")) {
        $("customBoxNoInput").value = "";
        $("customBoxNoInput").disabled = true;
    }
    if ($("currentBox")) $("currentBox").textContent = "NOT ASSIGNED";
    scannedJournals = [];
    resetLotStats();
    renderBooks();
    updateButtons();
}

function onCustomBoxNoInput() {
    if (currentBox) return; // Already closed/assigned
    const customVal = n($("customBoxNoInput")?.value);
    const boxEl = $("currentBox");
    if (boxEl) {
        boxEl.textContent = customVal ? customVal : "NOT ASSIGNED";
    }
}

function triggerManualScan() {
    const barcode = n($("isbnInput")?.value);
    if (barcode) {
        processBarcode(barcode);
    } else {
        $("isbnInput")?.focus();
    }
}

window.onCustomBoxNoInput = onCustomBoxNoInput;
window.triggerManualScan = triggerManualScan;

function resetLotBoxesControls() {
    $("searchRbBoxInput") && ($("searchRbBoxInput").disabled = true);
    $("rbBoxListSelect") && ($("rbBoxListSelect").disabled = true, $("rbBoxListSelect").innerHTML = `<option value="">Select Lot first...</option>`);
    $("viewRbBoxBtn") && ($("viewRbBoxBtn").disabled = true);
}

function handleISBNKeydown(event) {
    if (event.key === "Enter") {
        event.preventDefault();
        const barcode = n($("isbnInput")?.value);
        if (barcode) {
            processBarcode(barcode);
        }
    }
}

async function processBarcode(rawCode) {
    const input = $("isbnInput");
    if (input) input.value = "";

    const query = n(rawCode);
    if (!query) return;

    if (!selectedProject || !selectedLot) {
        playScanBeep(false);
        showMessage("Select and load a Journal Project and Lot first.", "error");
        return;
    }

    // Check if journal was already scanned into the current active batch
    const alreadyInBox = scannedJournals.find(
        j => n(j.isbn).toLowerCase() === query.toLowerCase() || n(j.issn).toLowerCase() === query.toLowerCase()
    );
    if (alreadyInBox) {
        playScanBeep(false);
        showMessage(`⚠️ Already Scanned into this box: "${escapeHtml(alreadyInBox.title)}" (${alreadyInBox.isbn})`, "error");
        input?.focus();
        return;
    }

    try {
        // Query journal_rebox_packing_list matching by ISBN OR ISSN
        const { data, error } = await sb
            .from("journal_rebox_packing_list")
            .select("*")
            .or(`isbn.eq.${query},issn.eq.${query}`);

        if (error) {
            playScanBeep(false);
            console.error("Barcode lookup error:", error);
            showMessage("Database search error: " + error.message, "error");
            input?.focus();
            return;
        }

        const matches = data || [];
        if (!matches.length) {
            playScanBeep(false);
            showMessage(`❌ Barcode "${escapeHtml(query)}" not found in Journal Reboxing manifest.`, "error");
            input?.focus();
            return;
        }

        // Case 1: Match in Current Project & Lot
        const currentLotMatches = matches.filter(
            r => n(r.project).toLowerCase() === selectedProject.toLowerCase() &&
                 n(r.lotno).toLowerCase() === selectedLot.toLowerCase()
        );

        if (currentLotMatches.length > 0) {
            const pendingRecord = currentLotMatches.find(r => !n(r.boxno));
            const assignedRecord = currentLotMatches.find(r => Boolean(n(r.boxno)));

            if (pendingRecord) {
                const targetBox = typeof currentBox === "string" ? currentBox : (currentBox?.boxno || "");
                const qtyPart = getJournalQuantity(pendingRecord);
                promptBoxConfirmation(pendingRecord, targetBox, qtyPart);
                return;
            }

            if (assignedRecord) {
                playScanBeep(false);
                showMessage(`ℹ️ This journal is already packed into carton "${escapeHtml(assignedRecord.boxno)}".`, "error");
                input?.focus();
                return;
            }
        }

        // Case 2: Cross Project or Lot routing alert
        playScanBeep(false);
        const actualProj = matches[0].project || "Unknown Project";
        const actualLot = matches[0].lotno || "Unknown Lot";
        const actualTitle = matches[0].title || "Unknown Title";

        showRoutingAlert(`
            <div style="font-size:14.5px; font-weight:800; line-height:1.45;">
                🚨 WRONG PROJECT / LOT<br><br>
                Journal belongs to: Project "<strong>${escapeHtml(actualProj)}</strong>" (Lot: ${escapeHtml(actualLot)})<br>
                You selected: Project "${escapeHtml(selectedProject)}" (Lot: ${escapeHtml(selectedLot)})<br><br>
                Title: <em>${escapeHtml(actualTitle)}</em><br>
                ❌ This journal was NOT added to this box.
            </div>
        `);
        input?.focus();
    } catch (e) {
        playScanBeep(false);
        console.error("Scanning exception:", e);
        showMessage("Scanning exception: " + e.message, "error");
        input?.focus();
    }
}

/* =========================================================
   QA-STYLE JOURNAL REBOXING INSPECTION PROMPT (COLUMNS O–S)
   Exact parity with Journal Inventory: OK / Hold + Physical + No Copyrights on Col S
   ========================================================= */
let invQaModalState = {};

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
    { key: "issue", label: "Incorrect Issue", inputLabel: "Physical Issue", placeholder: "Enter physical Issue (e.g. 3)...", metaKey: "issues", requiresInput: true },
    { key: "year", label: "Incorrect Publication Year", inputLabel: "Physical Publication Year", placeholder: "Enter physical Publication Year (e.g. 2017)...", metaKey: "year", requiresInput: true },
    { key: "publisher", label: "Incorrect Publisher", inputLabel: "Physical Publisher", placeholder: "Enter physical Publisher name...", metaKey: "publisher", requiresInput: true },
    { key: "title", label: "Mismatch Title", inputLabel: "Physical Title", placeholder: "Enter physical Journal Title...", metaKey: "title", requiresInput: true },
    { key: "no_copyrights", label: "No Copyrights", inputLabel: "", placeholder: "", metaKey: "", requiresInput: false, onlyForDbKey: "edition_notice_image" }
];

let lastJournalScanTsMs = 0;
function getNextJournalScanTimestamp() {
    const nowMs = Date.now();
    lastJournalScanTsMs = nowMs > lastJournalScanTsMs ? nowMs : lastJournalScanTsMs + 1;
    return new Date(lastJournalScanTsMs).toISOString();
}

function sortJournalsFirstScannedFirst(list) {
    if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? [...list] : [];
    const getScanMs = (j) => {
        const raw = j?.scanned_at || j?.inventory_date || j?.scannedAt || j?.inventoryDate;
        if (!raw) return Number.POSITIVE_INFINITY;
        const ms = new Date(raw).getTime();
        return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
    };
    return list
        .map((item, idx) => ({ item, idx, ms: getScanMs(item) }))
        .sort((a, b) => (a.ms !== b.ms ? a.ms - b.ms : a.idx - b.idx))
        .map(entry => entry.item);
}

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

function promptBoxConfirmation(journal, targetBox, qtyPart = 1) {
    pendingBoxConfirmBook = journal;
    pendingBoxConfirmTargetBox = targetBox;
    pendingBoxConfirmQtyPart = qtyPart;

    const modal = $("boxConfirmModal");
    if (!modal) {
        acceptJournalIntoCurrentBox(journal);
        return;
    }

    const isMulti = qtyPart >= 2;
    const meta = parseJournalMetadata(journal);
    const customBoxVal = n($("customBoxNoInput")?.value);
    const displayTargetBox = targetBox || currentBox || customBoxVal;
    const boxText = displayTargetBox ? `Carton ${displayTargetBox}` : "Provided on Close (Auto RB-XXXX)";

    invQaModalState = {};
    INV_QA_CHECK_FIELDS.forEach(f => {
        invQaModalState[f.dbKey] = parseInvQaDbValueToState(journal[f.dbKey]);
    });

    if ($("invQaModalProject")) $("invQaModalProject").textContent = n(journal.project || selectedProject) || "—";
    if ($("invQaModalLot")) $("invQaModalLot").textContent = n(journal.lotno || selectedLot) || "—";
    if ($("invQaModalBox")) $("invQaModalBox").textContent = displayTargetBox || "Auto RB";
    if ($("boxConfirmTargetBox")) $("boxConfirmTargetBox").textContent = boxText;

    const cleanIsbn = n(journal.isbn) || "—";
    if ($("boxConfirmIsbn")) $("boxConfirmIsbn").textContent = cleanIsbn;
    if ($("invQaModalIsbnCopyText")) $("invQaModalIsbnCopyText").textContent = cleanIsbn;
    if ($("boxConfirmTitle")) $("boxConfirmTitle").textContent = journal.title || "Untitled Journal";
    if ($("verifyModalPublisher")) $("verifyModalPublisher").textContent = meta.publisher || journal.publisher || "—";
    if ($("verifyModalOrder")) $("verifyModalOrder").textContent = meta.order || journal.order_num || "—";
    if ($("invQaModalCurrentStatus")) $("invQaModalCurrentStatus").textContent = n(journal.status || journal.inventory_status) || "Pending";

    if ($("verifyModalIssn")) $("verifyModalIssn").textContent = meta.issn || journal.issn || "N/A";
    if ($("verifyModalYear")) $("verifyModalYear").textContent = meta.year || journal.publication_year || "—";
    if ($("verifyModalVolume")) $("verifyModalVolume").textContent = meta.volume || journal.volume || "—";
    if ($("verifyModalIssue")) $("verifyModalIssue").textContent = meta.issues || journal.issues || "—";

    const partsStr = isMulti
        ? `${qtyPart} Parts`
        : (meta.parts ? `${meta.parts} Part(s)` : "1 Part");
    if ($("verifyModalParts")) $("verifyModalParts").textContent = partsStr;

    const multiBadge = $("boxConfirmMultiPartBadge");
    if (multiBadge) {
        multiBadge.style.display = isMulti ? "inline-block" : "none";
        if (isMulti) multiBadge.textContent = `${qtyPart} Physical Parts`;
    }

    const remarksEl = $("invQaModalRemarks");
    if (remarksEl) remarksEl.value = getCleanRemarks(journal.remarks || "");
    const errEl = $("invQaModalError");
    if (errEl) {
        errEl.classList.add("hidden");
        errEl.textContent = "";
    }

    renderInvQaChecklistRows();
    updateInvQaAutoStatusBanner();

    const savedWindowScrollY = window.scrollY || window.pageYOffset || 0;
    modal.classList.remove("hidden");
    modal.classList.add("active", "show");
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

    const meta = pendingBoxConfirmBook ? parseJournalMetadata(pendingBoxConfirmBook) : {};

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
                ? `⚠️ ${escapeHtml(serialized)}`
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
                                    <span>${escapeHtml(c.label)}</span>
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
                                        ${escapeHtml(c.inputLabel)} <span class="text-rose-600">*</span>
                                    </label>
                                    <span class="text-[10px] text-slate-500 font-semibold">Manifest: <strong class="font-mono text-rose-700">${escapeHtml(origVal)}</strong></span>
                                </div>
                                <input
                                    type="text"
                                    id="invQaCorrect_${f.dbKey}_${c.key}"
                                    value="${escapeHtml(r.val)}"
                                    oninput="onInvQaCorrectValInput('${f.dbKey}','${c.key}', this.value)"
                                    placeholder="${escapeHtml(c.placeholder)}"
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
                            <div class="text-xs sm:text-sm font-extrabold text-slate-800 qa-text-main truncate">${escapeHtml(f.label)}</div>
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
        playScanBeep(false);
        return;
    }
    if (missingChoices.length > 0) {
        showErr(`Please select at least one Hold reason for: ${missingChoices.join(", ")}`);
        playScanBeep(false);
        return;
    }
    if (missingCorrectVals.length > 0) {
        showErr(`Please enter the required physical value for: ${missingCorrectVals.join(" | ")}`);
        playScanBeep(false);
        return;
    }

    const journal = pendingBoxConfirmBook;
    const meta = parseJournalMetadata(journal);
    const hasHold = holdReasonWithPhysicalParts.length > 0;
    const holdStatusStr = hasHold ? `Hold - ${Array.from(uniqueHoldReasons).join(", ")}` : DEFAULT_JOURNAL_OK_STATUS;
    const holdReasonsWithPhysicalStr = holdReasonWithPhysicalParts.join(" | ");
    // Additional Remarks is strictly manual user comments (NOT automated)
    const manualUserRemarks = n($("invQaModalRemarks")?.value) || null;
    const now = getNextJournalScanTimestamp();

    const oToSPayload = {};
    INV_QA_CHECK_FIELDS.forEach(f => {
        oToSPayload[f.dbKey] = serializeInvQaRowState(invQaModalState[f.dbKey]);
    });

    const corePayload = {
        status: holdStatusStr,
        issue_type: hasHold ? holdStatusStr : null,
        issue_reason: hasHold ? holdReasonsWithPhysicalStr : null,
        remarks: manualUserRemarks,
        scanned_by: getUserName(),
        scanned_at: now,
        session_id: sessionId,
        updated_at: now
    };

    const saveBtn = $("btnSaveInvQa");
    if (saveBtn) saveBtn.disabled = true;

    try {
        if (journal.id && typeof sb !== "undefined" && sb.from) {
            const { error } = await sb
                .from(JOURNAL_REBOX_TABLE)
                .update({ ...corePayload, ...oToSPayload })
                .eq("id", journal.id);
            if (error) {
                const msg = String(error.message || "").toLowerCase();
                if (error.code === "PGRST204" || error.code === "42703" || msg.includes("column") || msg.includes("schema cache")) {
                    await sb.from(JOURNAL_REBOX_TABLE).update(corePayload).eq("id", journal.id);
                } else {
                    console.warn("Notice updating journal rebox inspection:", error);
                }
            }
        }

        const itemToAdd = {
            ...journal,
            ...corePayload,
            ...oToSPayload,
            meta: meta
        };

        const existingIdx = scannedJournals.findIndex(j => String(j.id) === String(journal.id));
        if (existingIdx !== -1) {
            scannedJournals[existingIdx] = itemToAdd;
        } else {
            scannedJournals.push(itemToAdd);
        }

        playScanBeep(!hasHold);
        renderBooks();
        updateLastScannedJournal(itemToAdd);
        updateButtons();
        updateLotProgressUi(lotRecordsCache);

        closeBoxConfirmModal(true);

        if (hasHold) {
            showMessage(`⚠️ ${escapeHtml(holdReasonsWithPhysicalStr)}`, "warning");
        } else {
            showMessage(`✅ Added to Carton: "${escapeHtml(itemToAdd.title)}" • All O–S checks OK`, "success");
        }
    } catch (err) {
        console.error("Error saving rebox O–S inspection:", err);
        showErr("Failed to save inspection: " + (err.message || err));
        playScanBeep(false);
    } finally {
        if (saveBtn) saveBtn.disabled = false;
        setTimeout(() => {
            const input = $("isbnInput");
            if (input) {
                input.value = "";
                input.focus({ preventScroll: true });
                input.select();
            }
        }, 50);
    }
}

async function confirmJournalVerificationOk() {
    setAllInvQaChecks("OK");
    await saveInvQaInspectionResult();
}

function openFullSopFromVerifyModal() {
    const journal = pendingBoxConfirmBook;
    closeBoxConfirmModal(false);
    if (journal) {
        openIssueModalById(journal.id, journal);
    }
}

function closeBoxConfirmModal(confirmed = false) {
    const savedWindowScrollY = window.scrollY || window.pageYOffset || 0;
    const modal = $("boxConfirmModal");
    if (modal) {
        modal.classList.add("hidden");
        modal.classList.remove("active", "show");
        modal.style.display = "none";
    }
    invQaModalState = {};
    if (!confirmed) {
        pendingBoxConfirmBook = null;
        pendingBoxConfirmTargetBox = null;
        pendingBoxConfirmQtyPart = 1;
        const input = $("isbnInput");
        if (input) input.value = "";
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
window.openFullSopFromVerifyModal = openFullSopFromVerifyModal;
window.closeBoxConfirmModal = closeBoxConfirmModal;

function acceptJournalIntoCurrentBox(journal) {
    const meta = parseJournalMetadata(journal);

    // Default status in Journal Reboxing is 'OK for Scanning'
    const itemToAdd = {
        ...journal,
        status: journal.status === "Pending" || !journal.status ? DEFAULT_JOURNAL_OK_STATUS : journal.status,
        meta: meta,
        scanned_by: getUserName(),
        scanned_at: getNextJournalScanTimestamp(),
        session_id: sessionId
    };

    scannedJournals.push(itemToAdd);
    playScanBeep(true);
    renderBooks();
    updateLastScannedJournal(itemToAdd);
    updateButtons();
    updateLotProgressUi(lotRecordsCache);

    showMessage(`✅ Added to Carton: "${escapeHtml(itemToAdd.title)}" • ISSN: ${escapeHtml(meta.issn)} • Vol: ${escapeHtml(meta.volume)}`, "success");
    setTimeout(() => {
        const input = $("isbnInput");
        if (input) {
            input.focus({ preventScroll: true });
            input.select();
        }
    }, 50);
}

function updateLastScannedJournal(j) {
    const card = $("lastJournalCard");
    if (!card) return;

    card.classList.remove("hidden");
    card.style.display = "block";

    const meta = j.meta || parseJournalMetadata(j);
    const status = n(j.status) || DEFAULT_JOURNAL_OK_STATUS;
    const isOk = !isJournalIssue(j);

    if ($("lastJournalTitle")) $("lastJournalTitle").textContent = j.title || "—";
    if ($("lastJournalIsbn")) $("lastJournalIsbn").textContent = j.isbn || "—";
    if ($("lastJournalIssn")) $("lastJournalIssn").textContent = meta.issn || "—";
    if ($("lastJournalVolume")) $("lastJournalVolume").textContent = meta.volume || "—";
    if ($("lastJournalIssues")) $("lastJournalIssues").textContent = meta.issues || "—";
    const qty = getJournalQuantity(j);
    if ($("lastJournalParts")) $("lastJournalParts").textContent = qty > 1 ? `${qty} Parts` : (meta.parts && meta.parts !== "0" ? `${meta.parts} Part(s)` : "1 Part");
    if ($("lastJournalOrder")) $("lastJournalOrder").textContent = meta.order_num && meta.order_num !== "—" ? meta.order_num : (j.order_num || "—");
    if ($("lastJournalPubYear")) $("lastJournalPubYear").textContent = `${meta.publisher || '—'} (${meta.publication_year || '—'})`;
    
    const badge = $("lastJournalStatusBadge");
    if (badge) {
        badge.textContent = status;
        badge.className = isOk
            ? "text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800"
            : "text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800";
    }
}

/* =========================================================
   RENDER SCANNED JOURNALS (FEED & AUDIT)
========================================================= */

function renderBooks() {
    const container = $("booksContainer");
    if (!container) return;

    const count = scannedJournals.length;
    const totalPhysBooks = scannedJournals.reduce((sum, j) => sum + getJournalQuantity(j), 0);
    if ($("scannedCount")) $("scannedCount").textContent = totalPhysBooks;
    if ($("boxTotalPill")) $("boxTotalPill").textContent = totalPhysBooks;

    const okCount = scannedJournals.filter(j => !isJournalIssue(j)).length;
    const issuesCount = scannedJournals.filter(j => isJournalIssue(j)).length;

    // Update Tab Counters
    if ($("tabCountAll")) $("tabCountAll").textContent = `(${count})`;
    if ($("tabCountOk")) $("tabCountOk").textContent = `(${okCount})`;
    if ($("tabCountIssues")) $("tabCountIssues").textContent = `(${issuesCount})`;

    const issuesPill = $("boxIssuesPill");
    if (issuesPill) {
        if (issuesCount > 0) {
            issuesPill.style.display = "inline-flex";
            issuesPill.innerHTML = `🚩 Issues: <strong class="ml-0.5">${issuesCount}</strong>`;
        } else {
            issuesPill.style.display = "none";
        }
    }

    if (!count) {
        if ($("tableShowingCount")) $("tableShowingCount").textContent = "Showing 0 journals";
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">📰</div>
                <h3>No Journals Scanned Yet</h3>
                <p>Select your journal project and lot to activate the barcode scanner.</p>
            </div>
        `;
        return;
    }

    // Filter items by status tab
    let filtered = [...scannedJournals];
    if (currentStatusFilterTab === "ok") {
        filtered = filtered.filter(j => !isJournalIssue(j));
    } else if (currentStatusFilterTab === "issues") {
        filtered = filtered.filter(j => isJournalIssue(j));
    }

    // Filter items by quick search query
    if (tableFilterQuery) {
        const q = tableFilterQuery.toLowerCase();
        filtered = filtered.filter(j => {
            const meta = j.meta || parseJournalMetadata(j);
            const title = String(j.title || "").toLowerCase();
            const isbn = String(j.isbn || "").toLowerCase();
            const issn = String(meta.issn || "").toLowerCase();
            const vol = String(meta.volume || "").toLowerCase();
            const iss = String(meta.issues || "").toLowerCase();
            const pub = String(meta.publisher || "").toLowerCase();
            const status = String(j.status || "").toLowerCase();
            const remarks = String(j.remarks || "").toLowerCase();
            return title.includes(q) || isbn.includes(q) || issn.includes(q) || vol.includes(q) || iss.includes(q) || pub.includes(q) || status.includes(q) || remarks.includes(q);
        });
    }

    if ($("tableShowingCount")) {
        $("tableShowingCount").textContent = `Showing ${filtered.length} of ${count} journals`;
    }

    const reversed = [...filtered].reverse();

    if (reversed.length === 0) {
        container.innerHTML = `
            <div class="empty-state" style="padding: 28px 16px;">
                <div class="empty-icon">🔍</div>
                <h3 style="font-size:13px; font-weight:800; color:#475569;">No Matching Journals Found</h3>
                <p style="font-size:11px; color:#64748b;">Try adjusting your search query or status filter tab.</p>
            </div>
        `;
        return;
    }

    if (reboxViewMode === "table") {
        renderTableView(reversed, container);
    } else {
        renderListView(reversed, container);
    }
}

function setStatusFilterTab(tab) {
    currentStatusFilterTab = tab;
    ["filterTabAll", "filterTabOk", "filterTabIssues"].forEach(id => {
        const btn = $(id);
        if (btn) btn.classList.remove("active");
    });
    if (tab === "ok" && $("filterTabOk")) $("filterTabOk").classList.add("active");
    else if (tab === "issues" && $("filterTabIssues")) $("filterTabIssues").classList.add("active");
    else if ($("filterTabAll")) $("filterTabAll").classList.add("active");

    renderBooks();
}

function filterJournalRebox() {
    const input = $("tableSearchInput");
    tableFilterQuery = n(input?.value);
    const clearBtn = $("btnClearSearch");
    if (clearBtn) {
        clearBtn.style.display = tableFilterQuery ? "inline-flex" : "none";
    }
    renderBooks();
}

function clearTableSearch() {
    const input = $("tableSearchInput");
    if (input) input.value = "";
    tableFilterQuery = "";
    const clearBtn = $("btnClearSearch");
    if (clearBtn) clearBtn.style.display = "none";
    renderBooks();
    input?.focus();
}

window.setStatusFilterTab = setStatusFilterTab;
window.filterJournalRebox = filterJournalRebox;
window.clearTableSearch = clearTableSearch;

function buildQuickStatusSelectHtml(j) {
    const rawStatus = n(j.status || DEFAULT_JOURNAL_OK_STATUS);
    const isOk = !isJournalIssue(j);
    return `
        <select class="quick-flag-select" onchange="quickStatusChange('${escapeHtml(j.id)}', this.value)" title="Change Journal Status">
            <option value="OK for Scanning" ${isOk ? 'selected' : ''}>✅ OK for Scanning</option>
            <option value="Hold - Wrong Print ISSN" ${rawStatus === "Hold - Wrong Print ISSN" ? 'selected' : ''}>🏷️ Hold - Wrong Print ISSN</option>
            <option value="Hold - Wrong Year" ${rawStatus === "Hold - Wrong Year" ? 'selected' : ''}>📅 Hold - Wrong Year</option>
            <option value="Hold - Wrong Volume" ${rawStatus === "Hold - Wrong Volume" ? 'selected' : ''}>📚 Hold - Wrong Volume</option>
            <option value="Hold - Wrong Issue" ${rawStatus === "Hold - Wrong Issue" ? 'selected' : ''}>📑 Hold - Wrong Issue</option>
            <option value="Hold - Wrong Publisher" ${rawStatus === "Hold - Wrong Publisher" ? 'selected' : ''}>🏢 Hold - Wrong Publisher</option>
            <option value="Hold - No part indicator in packing list but physical book has part" ${rawStatus === "Hold - No part indicator in packing list but physical book has part" ? 'selected' : ''}>⚠️ Hold - No Part Indicator</option>
            <option value="Hold - Part not complete" ${rawStatus === "Hold - Part not complete" ? 'selected' : ''}>🧩 Hold - Part Not Complete</option>
            <option value="Counterfeit / Authenticity or Provenance Unverified" ${rawStatus.startsWith("Counterfeit") ? 'selected' : ''}>🚨 Counterfeit</option>
            <option value="Duplicate" ${rawStatus.startsWith("Duplicate") ? 'selected' : ''}>📋 Duplicate</option>
            <option value="Damaged / Incomplete / Unscannable" ${rawStatus.startsWith("Damaged") ? 'selected' : ''}>⚠️ Damaged/Unscannable</option>
            <option value="Incorrect / Not an Approved Title" ${rawStatus.startsWith("Incorrect") ? 'selected' : ''}>❌ Incorrect Title</option>
            <option value="On Hold — For Review" ${rawStatus.startsWith("On Hold") ? 'selected' : ''}>⏸️ On Hold — Review</option>
            <option value="Incomplete Part Set – No part number listed in the packing list but with part number in the physical copy" ${rawStatus.startsWith("Incomplete Part") ? 'selected' : ''}>🧩 Incomplete Part Set</option>
            <option value="Excess – Physical copy received but not listed in the packing list and ILMS." ${rawStatus.startsWith("Excess") ? 'selected' : ''}>📦 Excess</option>
            <option value="Others – Physical copy received but not found in ILMS." ${rawStatus.startsWith("Others") ? 'selected' : ''}>🔍 Others (Not in ILMS)</option>
        </select>
    `;
}

async function quickStatusChange(journalId, newStatus) {
    if (!newStatus) return;
    const journal = scannedJournals.find(j => String(j.id) === String(journalId));
    if (!journal) return;

    const isOk = newStatus === "OK for Scanning" || newStatus === "Ok For Scanning" || newStatus === "Processable";
    const now = new Date().toISOString();

    journal.status = newStatus;
    journal.issue_type = isOk ? null : newStatus;
    if (isOk) {
        journal.issue_reason = null;
    } else if (!journal.issue_reason) {
        journal.issue_reason = newStatus;
    }

    if (journal.id && typeof sb !== "undefined" && sb.from) {
        try {
            const payload = {
                status: newStatus,
                issue_type: isOk ? null : newStatus,
                issue_reason: isOk ? null : (journal.issue_reason || newStatus),
                scanned_by: getUserName(),
                scanned_at: now,
                updated_at: now
            };
            await sb.from(JOURNAL_REBOX_TABLE).update(payload).eq("id", journal.id);
        } catch (err) {
            console.warn("Notice saving quick status change:", err);
        }
    }

    renderBooks();
    updateLastScannedJournal(journal);
    updateLotProgressUi(lotRecordsCache);
    showMessage(`Status updated for "${escapeHtml(journal.title)}": ${escapeHtml(newStatus)}.`, isOk ? "success" : "warning");
}
window.quickStatusChange = quickStatusChange;

function renderListView(items, container) {
    container.innerHTML = items.map(j => {
        const meta = j.meta || parseJournalMetadata(j);
        const status = n(j.status) || DEFAULT_JOURNAL_OK_STATUS;
        const hasIssue = isJournalIssue(j);
        const qty = getJournalQuantity(j);

        return `
            <div class="p-3.5 rounded-2xl border ${hasIssue ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 bg-white'} shadow-sm hover:shadow-md transition">
                <div class="flex items-start justify-between gap-2.5 flex-wrap">
                    <div class="flex-1 min-w-0">
                        <div class="flex items-center gap-2 flex-wrap mb-1">
                            <span class="font-mono text-xs font-bold text-slate-800">${escapeHtml(j.isbn)}</span>
                            <span class="journal-tag journal-tag-issn">ISSN: ${escapeHtml(meta.issn)}</span>
                            <span class="journal-tag journal-tag-meta">Vol ${escapeHtml(meta.volume)} • Iss ${escapeHtml(meta.issues)}</span>
                            ${qty > 1 ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">📚 ${qty} Parts</span>` : ''}
                            <span class="${hasIssue ? 'status-pill-issue' : 'status-pill-ok'}">
                                ${hasIssue ? '⚠️' : '✅'} ${escapeHtml(status)}
                            </span>
                        </div>
                        <h4 class="font-extrabold text-xs text-slate-900 leading-snug truncate" title="${escapeHtml(j.title)}">
                            ${escapeHtml(j.title)}
                        </h4>
                        <div class="text-[11px] text-slate-500 font-semibold mt-0.5 truncate">
                            ${escapeHtml(meta.publisher)} • Year: ${escapeHtml(meta.publication_year)} ${meta.order_num && meta.order_num !== '—' ? '• Order: ' + escapeHtml(meta.order_num) : ''}
                        </div>
                        ${j.issue_reason ? `
                            <div class="mt-1.5 p-1.5 rounded-lg bg-rose-100/70 border border-rose-200 text-[10.5px] font-bold text-rose-800">
                                ⚠️ ${escapeHtml(j.issue_reason)} ${j.remarks && !String(j.remarks).includes(j.issue_reason) ? '— ' + escapeHtml(getCleanRemarks(j.remarks)) : ''}
                            </div>
                        ` : ''}
                    </div>

                    <div class="flex items-center gap-1.5 shrink-0" onclick="event.stopPropagation()">
                        ${buildQuickStatusSelectHtml(j)}
                        <button type="button" onclick="openIssueModalById(${j.id})" class="table-action-btn issue" title="Physical Inspection & Checklist">
                            📝
                        </button>
                        <button type="button" onclick="removeJournalFromBox(${j.id})" class="cancel-isbn-btn" title="Cancel / Remove ISBN from this box">
                            ✕ Cancel
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join("");
}

function renderTableView(items, container) {
    const activeBoxLabel = currentBox || n($("customBoxNoInput")?.value) || "Auto RB";
    let html = `
        <div class="manifest-table-wrapper">
            <table class="manifest-table">
                <thead>
                    <tr>
                        <th style="min-width:130px;">Status</th>
                        <th style="min-width:55px;">Order</th>
                        <th style="min-width:75px;">Box No.</th>
                        <th style="min-width:110px;">ISBN</th>
                        <th style="min-width:95px;">Print ISSN</th>
                        <th style="min-width:210px;">Journal Name</th>
                        <th style="min-width:140px;">Publisher</th>
                        <th style="min-width:55px;">Year</th>
                        <th style="min-width:60px;">Volume</th>
                        <th style="min-width:55px;">Issues</th>
                        <th style="min-width:55px;">Parts</th>
                        <th style="min-width:190px;text-align:center;">Actions</th>
                    </tr>
                </thead>
                <tbody>
    `;

    items.forEach(j => {
        const meta = j.meta || parseJournalMetadata(j);
        const status = n(j.status) || DEFAULT_JOURNAL_OK_STATUS;
        const hasIssue = isJournalIssue(j);
        const rowClass = hasIssue ? "bad" : "ok";
        const statusBadge = hasIssue
            ? `<span class="status-pill-issue" title="${escapeHtml(status)}">⚠️ ${escapeHtml(status)}</span>`
            : `<span class="status-pill-ok">✅ ${escapeHtml(status)}</span>`;

        const qty = getJournalQuantity(j);
        const partsDisplay = qty > 1
            ? `<span style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;padding:2px 6px;border-radius:4px;font-weight:800;font-size:11px;display:inline-block;">📚 ${qty} Parts</span>`
            : `<span style="font-family:'JetBrains Mono',monospace;color:#64748b;">${escapeHtml(meta.parts !== "" ? meta.parts : "1")}</span>`;

        html += `
            <tr class="${rowClass}" onclick="openIssueModalById(${j.id})" style="cursor:pointer;" title="Click row to open inspection checklist">
                <td style="white-space:nowrap;">${statusBadge}</td>
                <td style="font-family:'JetBrains Mono',monospace;color:#64748b;font-weight:700;">${escapeHtml(meta.order_num || '—')}</td>
                <td style="font-family:'JetBrains Mono',monospace;font-weight:800;color:#059669;">${escapeHtml(j.boxno || activeBoxLabel)}</td>
                <td style="font-family:'JetBrains Mono',monospace;font-weight:800;color:#0f172a;">${escapeHtml(j.isbn || '—')}</td>
                <td style="font-family:'JetBrains Mono',monospace;font-weight:800;color:#059669;">${escapeHtml(meta.issn || '—')}</td>
                <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800;color:#0f172a;" title="${escapeHtml(j.title)}">${escapeHtml(j.title || 'Untitled Journal')}</td>
                <td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#475569;font-weight:600;" title="${escapeHtml(meta.publisher)}">${escapeHtml(meta.publisher || '—')}</td>
                <td style="font-family:'JetBrains Mono',monospace;color:#475569;">${escapeHtml(meta.publication_year || '—')}</td>
                <td style="font-family:'JetBrains Mono',monospace;font-weight:700;color:#0f172a;">${escapeHtml(meta.volume || '—')}</td>
                <td style="font-family:'JetBrains Mono',monospace;font-weight:700;color:#0f172a;">${escapeHtml(meta.issues || '—')}</td>
                <td>${partsDisplay}</td>
                <td style="text-align:center;" onclick="event.stopPropagation()">
                    <div style="display:inline-flex;align-items:center;gap:4px;">
                        ${buildQuickStatusSelectHtml(j)}
                        <button type="button" class="table-action-btn issue" onclick="openIssueModalById(${j.id})" title="Physical Inspection & Checklist">📝</button>
                        <button type="button" onclick="removeJournalFromBox(${j.id})" class="cancel-isbn-btn" style="padding:3px 7px; font-size:10px;" title="Cancel / Remove ISBN from this box">✕</button>
                    </div>
                </td>
            </tr>
        `;
    });

    html += `</tbody></table></div>`;
    container.innerHTML = html;
}

function setReboxViewMode(mode) {
    reboxViewMode = mode;
    const btnList = $("btnViewList");
    const btnTable = $("btnViewTable");

    if (mode === "table") {
        if (btnTable) btnTable.className = "px-2 py-0.5 text-[10.5px] font-extrabold rounded bg-white text-emerald-800 shadow-xs";
        if (btnList) btnList.className = "px-2 py-0.5 text-[10.5px] font-extrabold rounded text-slate-600 hover:text-slate-900";
    } else {
        if (btnList) btnList.className = "px-2 py-0.5 text-[10.5px] font-extrabold rounded bg-white text-emerald-800 shadow-xs";
        if (btnTable) btnTable.className = "px-2 py-0.5 text-[10.5px] font-extrabold rounded text-slate-600 hover:text-slate-900";
    }
    renderBooks();
}

async function removeJournalFromBox(id) {
    const journal = scannedJournals.find(j => String(j.id) === String(id));
    if (!journal) return;

    const isbn = journal.isbn || "this item";
    const title = journal.title || "Untitled Journal";

    if (!confirm(`Cancel and remove ISBN "${isbn}" (${title}) from this box?`)) {
        return;
    }

    if (currentBox && journal.boxno) {
        try {
            const { error } = await sb
                .from(JOURNAL_REBOX_TABLE)
                .update({
                    boxno: null,
                    status: "Pending",
                    scanned_by: null,
                    scanned_at: null,
                    updated_at: new Date().toISOString()
                })
                .eq("id", journal.id);

            if (error) throw error;
        } catch (err) {
            console.error("Failed to unassign journal in Supabase:", err);
            alert("Could not remove journal from database: " + err.message);
            return;
        }
    }

    scannedJournals = scannedJournals.filter(j => String(j.id) !== String(id));
    renderBooks();
    updateButtons();
    loadLotSummary();
    showMessage(`🗑️ Cancelled ISBN "${isbn}" — removed from box.`, "warn");
    $("isbnInput")?.focus();
}

window.removeJournalFromBox = removeJournalFromBox;
window.cancelJournalFromBox = removeJournalFromBox;

/* =========================================================
   JOURNAL ISSUE MODAL & FLAGGING
========================================================= */

function openIssueModalById(id, fallbackJournal = null) {
    const journal = scannedJournals.find(j => String(j.id) === String(id)) || fallbackJournal;
    if (!journal) return;

    activeIssueJournalId = journal.id;
    activeIssueJournalObj = journal;
    const modal = $("issueModal");
    const meta = journal.meta || parseJournalMetadata(journal);

    // 1. Populate Identification Grid (10 fields)
    const setTextVal = (elId, val) => {
        const el = $(elId);
        if (el) el.textContent = val || "—";
    };

    setTextVal("chkIssn", meta.issn || "—");
    setTextVal("chkVolume", meta.volume || "—");
    setTextVal("chkIsbn", journal.isbn || "—");
    setTextVal("chkYear", meta.publication_year || "—");
    setTextVal("chkTitle", journal.title || "Untitled Journal");
    setTextVal("chkLotBox", `${journal.lotno || selectedLot} / ${journal.boxno || currentBox || '—'}`);
    setTextVal("chkIssue", meta.issues || "—");
    setTextVal("chkPublisher", meta.publisher || "—");
    setTextVal("chkParts", meta.parts !== "" ? meta.parts : "0");

    const imgInput = $("chkImagePath");
    if (imgInput) {
        imgInput.value = journal.image_verification_path || meta.image_path || "";
    }

    // 2. Reset Checklist Buttons
    resetInspectionChecks();
    if (journal.inspection_checks && typeof journal.inspection_checks === "object") {
        Object.keys(journal.inspection_checks).forEach(cid => {
            setCheckItem(cid, journal.inspection_checks[cid]);
        });
    }

    // 3. Populate Final Disposition Dropdown
    const select = $("issueType");
    if (select) {
        const currentSt = n(journal.issue_type || journal.status || "OK for Scanning");
        if (JOURNAL_FINAL_DISPOSITIONS.includes(currentSt)) {
            select.value = currentSt;
        } else if (currentSt === "Ok For Scanning" || currentSt === "OK for Scanning" || currentSt === "Processable") {
            select.value = "OK for Scanning";
        } else if (currentSt.startsWith("Counterfeit")) {
            select.value = "Counterfeit / Authenticity or Provenance Unverified";
        } else if (currentSt.startsWith("Duplicate")) {
            select.value = "Duplicate";
        } else if (currentSt.startsWith("Damaged") || currentSt.startsWith("Unscannable")) {
            select.value = "Damaged / Incomplete / Unscannable";
        } else if (currentSt.startsWith("Incorrect")) {
            select.value = "Incorrect / Not an Approved Title";
        } else if (currentSt.startsWith("On Hold")) {
            select.value = "On Hold — For Review";
        } else if (currentSt.startsWith("Incomplete Part")) {
            select.value = "Incomplete Part Set – No part number listed in the packing list but with part number in the physical copy";
        } else if (currentSt.startsWith("Excess")) {
            select.value = "Excess – Physical copy received but not listed in the packing list and ILMS.";
        } else if (currentSt.startsWith("Others")) {
            select.value = "Others – Physical copy received but not found in ILMS.";
        } else {
            select.value = "OK for Scanning";
        }
        onFinalDispositionChanged(select.value);
    }

    // 4. Remarks
    const remarks = $("issueRemarks");
    if (remarks) remarks.value = getCleanRemarks(journal.remarks || journal.issue_reason || "");

    if (modal) {
        modal.classList.add("active");
        modal.style.display = "flex";
    }
}

function closeIssueModal(e) {
    if (e && e.target && e.target.closest(".inspection-modal-dialog") && !e.target.classList.contains("modal-close")) return;
    const modal = $("issueModal");
    if (modal) {
        modal.classList.remove("active");
        modal.style.display = "none";
    }
    activeIssueJournalId = null;
    activeIssueJournalObj = null;
    $("isbnInput")?.focus();
}

function appendIssueRemarkChip(chipText) {
    const textarea = $("issueRemarks");
    if (!textarea) return;
    const current = textarea.value.trim();
    if (current) {
        if (!current.includes(chipText)) {
            textarea.value = `${current} | ${chipText}`;
        }
    } else {
        textarea.value = chipText;
    }
}

async function saveIssue() {
    if (!activeIssueJournalId && !activeIssueJournalObj) return;
    let journal = scannedJournals.find(j => String(j.id) === String(activeIssueJournalId));
    let isNewToBox = false;
    if (!journal && activeIssueJournalObj) {
        journal = {
            ...activeIssueJournalObj,
            meta: activeIssueJournalObj.meta || parseJournalMetadata(activeIssueJournalObj),
            scanned_by: getUserName(),
            scanned_at: getNextJournalScanTimestamp(),
            session_id: sessionId
        };
        isNewToBox = true;
    }
    if (!journal) return;

    const select = $("issueType");
    const issueVal = select?.value || DEFAULT_JOURNAL_OK_STATUS;
    const isOk = issueVal === "OK for Scanning" || issueVal === "Ok For Scanning";
    const now = new Date().toISOString();

    journal.issue_type = isOk ? null : issueVal;
    journal.status = issueVal;
    journal.issue_reason = isOk ? null : ($("issueRemarks")?.value.trim() || issueVal);
    journal.image_verification_path = $("chkImagePath")?.value.trim() || null;
    journal.inspection_checks = currentInspectionChecks;

    const userRemarks = $("issueRemarks")?.value.trim();
    journal.remarks = getCleanRemarks(userRemarks) || null;

    if (isNewToBox) {
        scannedJournals.push(journal);
    }

    // Persist immediately to Supabase so Admin Dashboard captures inspection updates right away
    if (journal.id && typeof sb !== "undefined" && sb.from) {
        try {
            const payload = {
                status: issueVal,
                issue_type: journal.issue_type,
                issue_reason: journal.issue_reason,
                remarks: journal.remarks,
                scanned_by: getUserName(),
                scanned_at: journal.scanned_at || now,
                updated_at: now
            };
            await sb.from(JOURNAL_REBOX_TABLE).update(payload).eq("id", journal.id);
        } catch (err) {
            console.warn("Notice persisting inspection record:", err);
        }
    }

    renderBooks();
    updateLastScannedJournal(journal);
    updateButtons();
    updateLotProgressUi(lotRecordsCache);
    closeIssueModal();
    showMessage(`Inspection recorded for "${escapeHtml(journal.title)}": ${escapeHtml(issueVal)}.`, isOk ? "success" : "warning");
}

/* =========================================================
   CARTON CLOSURE & ASSIGNMENT (BATCH UPDATE)
========================================================= */

async function assignBox() {
    if (!scannedJournals.length) {
        showMessage("Scan at least one journal first before closing carton.", "error");
        return;
    }
    if (currentBox) {
        showMessage("This box package is already closed. Click 'Start Next Box'.", "error");
        return;
    }

    const validJournals = scannedJournals.filter(j => j && j.id);
    if (!validJournals.length) {
        showMessage("There are no valid journal records to assign.", "error");
        return;
    }

    const assignButton = $("assignBoxBtn");
    const originalHtml = assignButton ? assignButton.innerHTML : `<span class="text-base">📦</span> <span>Assign Box No. & Close</span>`;

    try {
        if (assignButton) {
            assignButton.disabled = true;
            assignButton.innerHTML = `
                <svg class="animate-spin -ml-1 mr-2 h-4 w-4 text-white inline-block" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                </svg>
                <span>Generating Box & Closing...</span>
            `;
        }

        showMessage(`⏳ Assigning carton number and closing ${validJournals.length} journal(s)...`, "success");

        // 1. Use provided custom Box No. if entered, otherwise auto-generate next sequential RB-XXXX
        const providedBoxNo = n($("customBoxNoInput")?.value);
        const boxno = providedBoxNo || (await generateJournalReboxBoxNo());
        if (!boxno) {
            showMessage("Failed to generate carton number. Please retry.", "error");
            if (assignButton) assignButton.innerHTML = originalHtml;
            updateButtons();
            return;
        }

        const nowMs = Date.now();
        const now = new Date(nowMs).toISOString();
        const userName = getUserName();

        // 2. High-speed parallel batch updates to journal_rebox_packing_list (preserving exact first-scan-first order)
        let prevAssignedMs = 0;
        const updatePromises = validJournals.map((j, idx) => {
            const finalStatus = (j.status === "Pending" || !j.status) ? DEFAULT_JOURNAL_OK_STATUS : j.status;
            let scanMs = j.scanned_at ? new Date(j.scanned_at).getTime() : NaN;
            if (!Number.isFinite(scanMs)) {
                scanMs = nowMs + idx;
            }
            if (scanMs <= prevAssignedMs) {
                scanMs = prevAssignedMs + 1;
            }
            prevAssignedMs = scanMs;
            const journalScanIso = new Date(scanMs).toISOString();
            j.scanned_at = journalScanIso;

            const updatePayload = {
                boxno: boxno,
                status: finalStatus,
                scanned_by: userName,
                scanned_at: journalScanIso,
                session_id: sessionId,
                physical_title: j.physical_title || null,
                physical_author: j.physical_author || null,
                issue_type: j.issue_type || null,
                issue_reason: j.issue_reason || null,
                remarks: getCleanRemarks(j.remarks) || null,
                updated_at: now
            };
            if (j.issn) updatePayload.issn = j.issn;
            if (j.publisher) updatePayload.publisher = j.publisher;
            if (j.publication_year) updatePayload.publication_year = j.publication_year;
            if (j.volume) updatePayload.volume = j.volume;
            if (j.issues) updatePayload.issues = j.issues;
            if (j.parts !== undefined) updatePayload.parts = j.parts;
            if (j.quantity_part !== undefined) updatePayload.quantity_part = j.quantity_part;

            const oToSCols = {};
            if (j.front_cover_image !== undefined) oToSCols.front_cover_image = j.front_cover_image;
            if (j.back_cover_image !== undefined) oToSCols.back_cover_image = j.back_cover_image;
            if (j.title_page_image !== undefined) oToSCols.title_page_image = j.title_page_image;
            if (j.spine_image !== undefined) oToSCols.spine_image = j.spine_image;
            if (j.edition_notice_image !== undefined) oToSCols.edition_notice_image = j.edition_notice_image;

            return sb
                .from(JOURNAL_REBOX_TABLE)
                .update({ ...updatePayload, ...oToSCols })
                .eq("id", j.id)
                .then(res => {
                    if (res?.error && Object.keys(oToSCols).length > 0) {
                        const msg = String(res.error.message || "").toLowerCase();
                        if (res.error.code === "PGRST204" || res.error.code === "42703" || msg.includes("column") || msg.includes("schema cache")) {
                            return sb.from(JOURNAL_REBOX_TABLE).update(updatePayload).eq("id", j.id);
                        }
                    }
                    return res;
                });
        });

        const results = await Promise.all(updatePromises);
        const updateError = results.find(r => r.error);
        if (updateError) {
            throw updateError.error;
        }

        currentBox = boxno;
        if ($("currentBox")) $("currentBox").textContent = boxno;
        if ($("customBoxNoInput")) $("customBoxNoInput").disabled = true;

        showMessage(`🎉 Successfully packed ${validJournals.length} journal(s) into Carton "${escapeHtml(boxno)}"!`, "success");

        // Update in-memory items
        validJournals.forEach(j => {
            j.boxno = boxno;
            if (j.status === "Pending" || !j.status) j.status = DEFAULT_JOURNAL_OK_STATUS;
        });
        renderBooks();
        updateButtons();
        await Promise.all([loadExistingLotBoxes(), loadLotSummary()]);

        if (assignButton) assignButton.innerHTML = `<span>✅ Assigned ${escapeHtml(boxno)}</span>`;
    } catch (e) {
        console.error("Carton assignment failed:", e);
        showMessage("Carton assignment failed: " + e.message, "error");
        if (assignButton) assignButton.innerHTML = originalHtml;
        updateButtons();
    }
}

function parseRbBoxNumber(boxno) {
    const match = n(boxno).match(/^RB\s*-?\s*(\d+)$/i);
    if (!match) return 0;
    const num = parseInt(match[1], 10);
    return Number.isFinite(num) && num > 0 ? num : 0;
}

async function getMaxLotJournalReboxNumber(targetProject, targetLot) {
    if (!targetProject || !targetLot) return 0;
    let maxNum = 0;
    const scanRows = (rows) => {
        (rows || []).forEach(r => {
            const num = parseRbBoxNumber(r.boxno);
            if (num > maxNum) maxNum = num;
        });
    };

    await Promise.all([
        (async () => {
            try {
                const { data } = await sb
                    .from("journal_rebox_packing_list")
                    .select("boxno")
                    .eq("project", targetProject)
                    .eq("lotno", targetLot)
                    .not("boxno", "is", null)
                    .ilike("boxno", "RB%")
                    .order("boxno", { ascending: false })
                    .limit(50);
                scanRows(data);
            } catch (e) {}
        })(),
        (async () => {
            try {
                const { data } = await sb
                    .from("journal_rebox_packing_list")
                    .select("boxno")
                    .eq("project", targetProject)
                    .eq("lotno", targetLot)
                    .not("boxno", "is", null)
                    .ilike("boxno", "RB%")
                    .order("id", { ascending: false })
                    .limit(50);
                scanRows(data);
            } catch (e) {}
        })(),
        (async () => {
            try {
                const { data } = await sb
                    .from("box_status")
                    .select("boxno")
                    .eq("project", targetProject)
                    .eq("lotno", targetLot)
                    .ilike("boxno", "RB%")
                    .limit(2000);
                scanRows(data);
            } catch (e) {}
        })()
    ]);

    return maxNum;
}

async function generateJournalReboxBoxNo(projectArg, lotArg) {
    const targetProject = n(projectArg || selectedProject || scannedJournals?.[0]?.project);
    const targetLot = n(lotArg || selectedLot || scannedJournals?.[0]?.lotno);
    const maxNum = await getMaxLotJournalReboxNumber(targetProject, targetLot);

    // 1. Per-(project, lotno) atomic sequence in box_status.
    // Every new Project or Lot starts cleanly at RB-0001 while concurrent workers
    // on the same Project + Lot cannot grab the same box number.
    if (targetProject && targetLot) {
        const seqLotKey = `__JOURNAL_REBOX_SEQ__::${targetProject.trim().toLowerCase()}::${targetLot.trim().toLowerCase()}`;
        try {
            for (let attempt = 0; attempt < 5; attempt++) {
                const { data: syncRow, error: syncErr } = await sb
                    .from("box_status")
                    .select("id, boxno")
                    .eq("project", "__SYSTEM__")
                    .eq("lotno", seqLotKey)
                    .order("id", { ascending: true })
                    .limit(1)
                    .maybeSingle();

                if (syncErr) break;

                if (syncRow && syncRow.boxno !== undefined && syncRow.boxno !== null) {
                    const currentNum = parseRbBoxNumber(syncRow.boxno);
                    const nextNum = Math.max(currentNum, maxNum) + 1;
                    const nextBoxNo = "RB-" + String(nextNum).padStart(4, "0");

                    const { data: claimed, error: claimErr } = await sb
                        .from("box_status")
                        .update({
                            boxno: nextBoxNo,
                            status: "ACTIVE_SEQUENCE",
                            updated_at: new Date().toISOString()
                        })
                        .eq("id", syncRow.id)
                        .eq("boxno", syncRow.boxno)
                        .select("boxno");

                    if (!claimErr && Array.isArray(claimed) && claimed.length > 0) {
                        console.log("✅ Reserved per-lot Journal Rebox box number:", nextBoxNo, `(${targetProject} / ${targetLot})`);
                        return nextBoxNo;
                    }
                } else {
                    const nextBoxNo = "RB-" + String(maxNum + 1).padStart(4, "0");
                    const { data: inserted, error: insertErr } = await sb
                        .from("box_status")
                        .insert({
                            project: "__SYSTEM__",
                            lotno: seqLotKey,
                            boxno: nextBoxNo,
                            status: "ACTIVE_SEQUENCE",
                            updated_at: new Date().toISOString()
                        })
                        .select("boxno");

                    if (!insertErr && Array.isArray(inserted) && inserted.length > 0) {
                        console.log("✅ Initialized per-lot Journal Rebox sequence:", nextBoxNo, `(${targetProject} / ${targetLot})`);
                        return nextBoxNo;
                    }
                }
            }
        } catch (seqErr) {
            console.warn("Per-lot managed sequence note:", seqErr);
        }
    }

    // 2. Fallback: next RB number strictly within this Project + Lot (RB-0001 if none yet)
    const fallbackBoxNo = "RB-" + String(maxNum + 1).padStart(4, "0");
    console.log("✅ Generated per-lot Journal Rebox box number from lot scan:", fallbackBoxNo, `(${targetProject} / ${targetLot})`);
    return fallbackBoxNo;
}

function startNextBox() {
    scannedJournals = [];
    currentBox = null;

    if ($("currentBox")) $("currentBox").textContent = "NOT ASSIGNED";
    if ($("customBoxNoInput")) {
        $("customBoxNoInput").value = "";
        $("customBoxNoInput").disabled = false;
    }
    if ($("assignBoxBtn")) {
        $("assignBoxBtn").innerHTML = `<span class="text-base">📦</span> <span>Assign Box No. & Close</span>`;
    }

    renderBooks();
    updateButtons();
    $("isbnInput")?.focus();
    showMessage("➜ Started new carton package. Ready to scan journals!", "success");
}

function updateButtons() {
    const hasJournals = scannedJournals.length > 0;
    const isClosed = Boolean(currentBox);

    const assignBtn = $("assignBoxBtn");
    const nextBtn = $("nextBoxBtn");
    const resetActiveBtn = $("resetActiveJournalBoxBtn");

    if (assignBtn) {
        assignBtn.disabled = !hasJournals || isClosed;
    }
    if (nextBtn) {
        nextBtn.disabled = !isClosed && !hasJournals;
    }
    if (resetActiveBtn) {
        resetActiveBtn.disabled = !isClosed && !hasJournals;
    }
}

/* =========================================================
   ZONE 1 & INSPECTOR: RESET RB BOXES (RETURN ALL TO PENDING)
   ========================================================= */

async function confirmResetActiveJournalBox() {
    if (!selectedProject || !selectedLot) {
        alert("Please select Project and Lot first.");
        return;
    }

    const boxToReset = currentBox;
    if (!boxToReset) {
        if (scannedJournals.length > 0) {
            if (confirm(`Clear all ${scannedJournals.length} unsaved journal(s) from current session?`)) {
                scannedJournals = [];
                renderBooks();
                updateButtons();
                showMessage("Session cleared.", "success");
            }
        } else {
            alert("No active carton assigned to reset.");
        }
        return;
    }

    const confirmMsg =
        `⚠️ RESET ACTIVE RB BOX "${boxToReset}"?\n\n` +
        `Project: ${selectedProject}\n` +
        `Lot: ${selectedLot}\n` +
        `Carton: ${boxToReset}\n\n` +
        `What will happen:\n` +
        `1. Carton number "${boxToReset}" will be removed from all journals inside (boxno = null).\n` +
        `2. All journals will return to default "Pending" status.\n` +
        `3. Operator scan tags will be cleared.\n\n` +
        `Proceed with resetting ${boxToReset}?`;

    if (!confirm(confirmMsg)) return;

    const resetBtn = $("resetActiveJournalBoxBtn");
    if (resetBtn) {
        resetBtn.disabled = true;
        resetBtn.innerHTML = `<span>⏳ Resetting...</span>`;
    }

    try {
        const now = new Date().toISOString();
        const { data: updated, error } = await sb
            .from("journal_rebox_packing_list")
            .update({
                boxno: null,
                status: "Pending",
                scanned_by: null,
                scanned_at: null,
                session_id: null,
                issue_type: null,
                issue_reason: null,
                updated_at: now
            })
            .eq("project", selectedProject)
            .eq("lotno", selectedLot)
            .eq("boxno", boxToReset)
            .select("id");

        if (error) throw error;

        currentBox = null;
        if ($("currentBox")) $("currentBox").textContent = "NOT ASSIGNED";
        scannedJournals = [];
        renderBooks();
        updateButtons();

        await loadLotSummary();
        await loadRbBoxesInLot();

        const count = updated?.length || 0;
        showMessage(`✅ Carton "${boxToReset}" has been reset! ${count} journal(s) returned to Pending pool.`, "success");
        playScanBeep(true);
        alert(`✅ Carton "${boxToReset}" reset successfully!\n\n${count} journal(s) unassigned and returned to Pending.`);

    } catch (err) {
        console.error("RESET ACTIVE RB BOX ERROR:", err);
        showMessage(`❌ Failed to reset carton: ${err.message || err}`, "error");
        playScanBeep(false);
        alert(`❌ Failed to reset carton: ${err.message || err}`);
    } finally {
        if (resetBtn) {
            resetBtn.disabled = !currentBox && scannedJournals.length === 0;
            resetBtn.innerHTML = `<span>🔄</span> <span>Reset Active RB Box</span>`;
        }
    }
}

async function confirmResetCurrentLookupJournalBox() {
    const select = $("rbBoxListSelect");
    const targetBox = select?.value || n($("searchRbBoxInput")?.value);

    if (!targetBox) {
        alert("No RB box selected to reset.");
        return;
    }

    const confirmMsg =
        `⚠️ RESET RB BOX "${targetBox}"?\n\n` +
        `Project: ${selectedProject}\n` +
        `Lot: ${selectedLot}\n` +
        `Carton: ${targetBox}\n\n` +
        `What will happen:\n` +
        `1. Carton number "${targetBox}" will be removed from all journals inside (boxno = null).\n` +
        `2. All journals will return to default "Pending" status.\n` +
        `3. Operator scan tags will be cleared.\n\n` +
        `Proceed with resetting ${targetBox}?`;

    if (!confirm(confirmMsg)) return;

    const resetBtn = $("lookupModalResetBtn");
    if (resetBtn) {
        resetBtn.disabled = true;
        resetBtn.innerHTML = `<span>⏳ Resetting...</span>`;
    }

    try {
        const now = new Date().toISOString();
        const { data: updated, error } = await sb
            .from("journal_rebox_packing_list")
            .update({
                boxno: null,
                status: "Pending",
                scanned_by: null,
                scanned_at: null,
                session_id: null,
                issue_type: null,
                issue_reason: null,
                updated_at: now
            })
            .eq("project", selectedProject)
            .eq("lotno", selectedLot)
            .eq("boxno", targetBox)
            .select("id");

        if (error) throw error;

        if (currentBox === targetBox) {
            currentBox = null;
            if ($("currentBox")) $("currentBox").textContent = "NOT ASSIGNED";
            scannedJournals = [];
            renderBooks();
            updateButtons();
        }

        closeRbBoxLookupModal();

        await loadLotSummary();
        await loadRbBoxesInLot();

        const count = updated?.length || 0;
        showMessage(`✅ Carton "${targetBox}" has been reset! ${count} journal(s) returned to Pending pool.`, "success");
        playScanBeep(true);
        alert(`✅ Carton "${targetBox}" reset successfully!\n\n${count} journal(s) returned to Pending pool.`);

    } catch (err) {
        console.error("RESET LOOKUP RB BOX ERROR:", err);
        showMessage(`❌ Failed to reset carton: ${err.message || err}`, "error");
        playScanBeep(false);
        alert(`❌ Failed to reset carton: ${err.message || err}`);
    } finally {
        if (resetBtn) {
            resetBtn.disabled = false;
            resetBtn.innerHTML = `<span>🔄</span> <span>Reset RB Box</span>`;
        }
    }
}

window.confirmResetActiveJournalBox = confirmResetActiveJournalBox;
window.confirmResetCurrentLookupJournalBox = confirmResetCurrentLookupJournalBox;

/* =========================================================
   UI ALERTS & NOTIFICATIONS
========================================================= */

function showMessage(text, type = "success") {
    const box = $("message");
    if (!box) return;

    box.innerHTML = text;
    if (type === "error") {
        box.className = "mt-4 p-3 rounded-xl text-xs font-bold transition bg-rose-50 border border-rose-200 text-rose-800";
    } else if (type === "warning" || type === "warn") {
        box.className = "mt-4 p-3 rounded-xl text-xs font-bold transition bg-amber-50 border border-amber-200 text-amber-900";
    } else {
        box.className = "mt-4 p-3 rounded-xl text-xs font-bold transition bg-emerald-50 border border-emerald-200 text-emerald-800";
    }
    box.style.display = "block";
}

function showRoutingAlert(htmlContent) {
    const box = $("message");
    if (!box) return;

    box.innerHTML = htmlContent;
    box.className = "message-routing";
    box.style.display = "block";
}

function showTableNotFoundPrompt() {
    const select = $("projectSelect");
    if (select) {
        select.innerHTML = `<option value="">⚠️ Table journal_rebox_packing_list not found</option>`;
    }
    showRoutingAlert(`
        <div style="font-size:14px; font-weight:800; line-height:1.45;">
            ⚠️ <strong>Dedicated Table 'journal_rebox_packing_list' Not Found!</strong><br><br>
            To keep journals separated from books, please click the <strong>SQL Setup</strong> button above, or click below to view the SQL schema script to run in your Supabase SQL Editor.
            <div style="margin-top:10px;">
                <button type="button" onclick="openJournalReboxSqlModal()" style="background:#059669; color:#fff; font-weight:800; font-size:12px; padding:6px 14px; border-radius:8px; border:none; cursor:pointer;">
                    ⚡ View & Copy SQL Setup Script
                </button>
            </div>
        </div>
    `);
}

/* =========================================================
   SQL SETUP MODAL FOR JOURNAL REBOXING
========================================================= */

function openJournalReboxSqlModal() {
    const modal = $("journalReboxSqlModal");
    if (modal) {
        modal.classList.remove("hidden");
        modal.style.display = "flex";
    }
}

function closeJournalReboxSqlModal() {
    const modal = $("journalReboxSqlModal");
    if (modal) {
        modal.classList.add("hidden");
        modal.style.display = "none";
    }
}

function copyJournalReboxSqlScript() {
    const textarea = $("journalReboxSqlScriptText");
    const btn = $("btnCopyJournalReboxSql");
    if (!textarea) return;

    navigator.clipboard.writeText(textarea.value).then(() => {
        if (btn) {
            const original = btn.innerHTML;
            btn.innerHTML = `<span>✅</span> <span>Copied to Clipboard!</span>`;
            btn.classList.add("bg-emerald-700");
            setTimeout(() => {
                btn.innerHTML = original;
                btn.classList.remove("bg-emerald-700");
            }, 2500);
        }
    }).catch(err => {
        textarea.select();
        document.execCommand("copy");
        alert("SQL script copied to clipboard!");
    });
}

/* =========================================================
   MOBILE CAMERA SCANNER HOOK
========================================================= */

function openCameraScanner() {
    if (typeof window.startCameraScanner === "function") {
        window.startCameraScanner((scannedBarcode) => {
            if (scannedBarcode) {
                processBarcode(scannedBarcode);
            }
        });
    } else {
        alert("Mobile camera barcode scanner module is initializing. Please try again or use physical laser scanner.");
    }
}

/* =========================================================
   NAVIGATION & LOGOUT
========================================================= */

function goDashboard() {
    window.location.href = "dashboard.html";
}

function logout() {
    sessionStorage.clear();
    localStorage.removeItem("userName");
    localStorage.removeItem("username");
    window.location.href = "index.html";
}


window.setCheckItem = setCheckItem;
window.passAllInspectionChecks = passAllInspectionChecks;
window.resetInspectionChecks = resetInspectionChecks;
window.onFinalDispositionChanged = onFinalDispositionChanged;
window.openInspectionGuidelinesModal = openInspectionGuidelinesModal;
window.closeInspectionGuidelinesModal = closeInspectionGuidelinesModal;
window.markModalAsQuickOk = markModalAsQuickOk;
window.openIssueModalById = openIssueModalById;
window.closeIssueModal = closeIssueModal;
window.appendIssueRemarkChip = appendIssueRemarkChip;
window.saveIssue = saveIssue;

/* =========================================================
   BOX CATEGORY SELECTION (Ricoh/Canon vs IBML)
   Where to send the box
   ========================================================= */

let currentScannerHardware = localStorage.getItem("sheeshables_active_category") || localStorage.getItem("sheeshables_active_scanner_hw") || "";
let pendingScannerCallback = null;

function updateCategoryButtonsUi() {
    const btnRicoh = $("catBtnRicoh");
    const btnIbml = $("catBtnIbml");
    if (btnRicoh) {
        btnRicoh.classList.toggle("active-ricoh", currentScannerHardware === "Ricoh/Canon");
    }
    if (btnIbml) {
        btnIbml.classList.toggle("active-ibml", currentScannerHardware === "IBML");
    }
    const catRow = $("activeBoxCategoryRow");
    const catText = $("activeBoxCategoryText");
    const catIcon = $("activeBoxCategoryIcon");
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
    const badge = $("scannerLineHeaderBadge");
    const text = $("scannerLineHeaderText");
    const icon = $("scannerLineHeaderIcon");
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
    const modal = $("scannerSelectModalOverlay");
    if (!modal) {
        if (pendingScannerCallback) pendingScannerCallback(currentScannerHardware);
        return;
    }

    const cardRicoh = $("scannerCardRicoh");
    const cardIbml = $("scannerCardIbml");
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
    const modal = $("scannerSelectModalOverlay");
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
    currentScannerHardware = type;
    localStorage.setItem("sheeshables_active_scanner_hw", type);
    localStorage.setItem("sheeshables_active_category", type);
    if (selectedProject && selectedLot) {
        localStorage.setItem(`sheeshables_scanner_hw_${selectedProject}_${selectedLot}`, type);
        localStorage.setItem(`sheeshables_lot_category_${selectedProject}_${selectedLot}`, type);
    }
    updateScannerHardwareBadge();

    const modal = $("scannerSelectModalOverlay");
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
                                 localStorage.getItem("sheeshables_active_scanner_hw") || "";
    }
    if (currentScannerHardware) {
        updateScannerHardwareBadge();
        if (typeof callback === "function") callback(currentScannerHardware);
        return;
    }
    openScannerSelectModal((type) => {
        if (typeof callback === "function") callback(type);
    });
}

// Global keyboard shortcut for Ricoh/Canon (1/R) or IBML (2/I) while modal is open
window.addEventListener("keydown", (e) => {
    const modal = $("scannerSelectModalOverlay");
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

// Graceful reconnect when navigating back/forward (Back-Forward Cache)
window.addEventListener("pageshow", (e) => {
    if (e.persisted) {
        if (typeof loadAllProjects === "function") {
            try { loadAllProjects(); } catch (err) {}
        }
    }
});

window.openScannerSelectModal = openScannerSelectModal;
window.closeScannerSelectModal = closeScannerSelectModal;
window.selectScannerHardware = selectScannerHardware;
window.selectBoxCategory = selectBoxCategory;
window.promptScannerSelectionThen = promptScannerSelectionThen;

/* =========================================================
   EXTRACT ALL ISBN SHORTCUT CONTROLLER (JOURNAL FEED & LOOKUP)
========================================================= */

function extractCurrentJournalBoxFeedIsbns() {
    const isbns = (scannedJournals || []).map(j => String(j.isbn || j.issn || j.print_issn || "").trim()).filter(Boolean);
    if (!isbns.length) {
        showMessage("No journals or ISBN/ISSNs in the active box to extract.", "warn");
        return;
    }
    openExtractIsbnModalWithData(`Box: ${currentBox || "Active Box"}`, isbns);
}

function extractCurrentJournalLookupIsbns() {
    const isbns = (currentLookupJournals || []).map(j => String(j.isbn || j.issn || j.print_issn || "").trim()).filter(Boolean);
    if (!isbns.length) {
        showMessage("No journals or ISBN/ISSNs found in this box inspection.", "warn");
        return;
    }
    openExtractIsbnModalWithData(`RB Box: ${currentLookupBox || "Box"}`, isbns);
}

function openExtractIsbnModalWithData(title, isbns) {
    const text = isbns.join("\n");
    if ($("extractIsbnModalTitle")) $("extractIsbnModalTitle").textContent = `Extract All ISBN — ${title}`;
    if ($("extractIsbnModalSubtitle")) $("extractIsbnModalSubtitle").textContent = `${selectedProject || ""} / Lot: ${selectedLot || ""} • ${isbns.length} total items`;
    if ($("extractIsbnCount")) $("extractIsbnCount").textContent = isbns.length;
    if ($("extractedIsbnTextarea")) $("extractedIsbnTextarea").value = text;
    if ($("extractIsbnCopyFeedback")) $("extractIsbnCopyFeedback").style.display = "none";
    if ($("btnCopyText")) $("btnCopyText").textContent = "Copy All to Clipboard";
    if ($("btnCopyIcon")) $("btnCopyIcon").textContent = "📋";

    const modal = $("extractIsbnModal");
    if (modal) {
        modal.style.display = "flex";
        setTimeout(() => {
            const ta = $("extractedIsbnTextarea");
            if (ta) {
                ta.focus();
                ta.select();
            }
        }, 50);
    }

    // Auto-copy to clipboard right away
    try {
        navigator.clipboard.writeText(text).then(() => {
            if ($("extractIsbnCopyFeedback")) $("extractIsbnCopyFeedback").style.display = "block";
            if ($("btnCopyText")) $("btnCopyText").textContent = "Copied to Clipboard! ✓";
            if ($("btnCopyIcon")) $("btnCopyIcon").textContent = "✅";
            showMessage(`📋 Extracted & copied ${isbns.length} ISBN/ISSNs to clipboard!`, "success");
        }).catch(() => {});
    } catch (_) {}
}

function copyExtractedIsbnTextarea() {
    const ta = $("extractedIsbnTextarea");
    if (!ta || !ta.value) return;
    ta.select();
    navigator.clipboard.writeText(ta.value).then(() => {
        if ($("extractIsbnCopyFeedback")) $("extractIsbnCopyFeedback").style.display = "block";
        if ($("btnCopyText")) $("btnCopyText").textContent = "Copied to Clipboard! ✓";
        if ($("btnCopyIcon")) $("btnCopyIcon").textContent = "✅";
        setTimeout(() => {
            if ($("btnCopyText")) $("btnCopyText").textContent = "Copy All to Clipboard";
            if ($("btnCopyIcon")) $("btnCopyIcon").textContent = "📋";
        }, 2500);
    }).catch(() => {
        document.execCommand("copy");
        if ($("extractIsbnCopyFeedback")) $("extractIsbnCopyFeedback").style.display = "block";
    });
}

function downloadExtractedIsbnTxt() {
    const text = $("extractedIsbnTextarea")?.value || "";
    if (!text) return;
    const title = $("extractIsbnModalTitle")?.textContent || "box-isbns";
    const filename = `${title.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.txt`;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
}

function downloadExtractedIsbnCsv() {
    const text = $("extractedIsbnTextarea")?.value || "";
    if (!text) return;
    const lines = text.split("\n").map(l => `"${l.replace(/"/g, '""')}"`);
    const csvContent = "ISBN\n" + lines.join("\n");
    const title = $("extractIsbnModalTitle")?.textContent || "box-isbns";
    const filename = `${title.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.csv`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
}

function closeExtractIsbnModal(e) {
    if (e && e.target !== e.currentTarget && e.target !== $("extractIsbnModal")) return;
    const modal = $("extractIsbnModal");
    if (modal) modal.style.display = "none";
    setTimeout(() => { $("isbnInput")?.focus(); }, 50);
}

// Global Keyboard Shortcut: Alt + E to extract ISBNs from active box
window.addEventListener("keydown", (e) => {
    if ((e.altKey && (e.key === "e" || e.key === "E")) || (e.ctrlKey && e.shiftKey && (e.key === "e" || e.key === "E"))) {
        const modal = $("extractIsbnModal");
        if (modal && modal.style.display === "flex") {
            closeExtractIsbnModal();
            return;
        }
        e.preventDefault();
        const lookupModal = $("rbBoxLookupModal");
        if (lookupModal && (lookupModal.classList.contains("show") || lookupModal.classList.contains("active"))) {
            extractCurrentJournalLookupIsbns();
        } else {
            extractCurrentJournalBoxFeedIsbns();
        }
    } else if (e.key === "Escape") {
        closeExtractIsbnModal();
    }
});

window.extractCurrentJournalBoxFeedIsbns = extractCurrentJournalBoxFeedIsbns;
window.extractCurrentJournalLookupIsbns = extractCurrentJournalLookupIsbns;
window.copyExtractedIsbnTextarea = copyExtractedIsbnTextarea;
window.downloadExtractedIsbnTxt = downloadExtractedIsbnTxt;
window.downloadExtractedIsbnCsv = downloadExtractedIsbnCsv;
window.closeExtractIsbnModal = closeExtractIsbnModal;
