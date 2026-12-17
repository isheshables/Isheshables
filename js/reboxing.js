/* =========================================================
   REBOXING.JS
   =========================================================

   TABLE:
   rebox_packing_list

   COLUMNS:
   id, isbn, title, project, lotno, boxno, status, scanned_by, 
   scanned_at, physical_title, physical_author, issue_type, 
   issue_reason, remarks, created_at, updated_at, session_id

   ========================================================= */

/* =========================================================
   HELPERS
========================================================= */

const $ = id => document.getElementById(id);

const n = value => String(value ?? "").trim();

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

/* =========================================================
   STATE
========================================================= */

let selectedProject = "";
let selectedLot = "";
let currentBox = null;
let scannedBooks = [];
let sessionId = null;
let issueBook = null;
let audioBeepEnabled = localStorage.getItem("sheeshables_rebox_audio_beep") !== "false";

let pendingMultiPartBook = null;
let pendingMultiPartOtherProjects = [];
let hasDbQuantityPartCol = false;

function getQuantityPart(record) {
    if (!record) return 1;
    if (record.quantity_part !== undefined && record.quantity_part !== null && !isNaN(Number(record.quantity_part))) {
        const v = parseInt(record.quantity_part, 10);
        if (v > 0) return v;
    }
    if (record.quantity !== undefined && record.quantity !== null && !isNaN(Number(record.quantity))) {
        const v = parseInt(record.quantity, 10);
        if (v > 0) return v;
    }
    if (record.part !== undefined && record.part !== null && !isNaN(Number(record.part))) {
        const v = parseInt(record.part, 10);
        if (v > 0) return v;
    }
    const remarks = String(record.remarks || "");
    const match = remarks.match(/(?:Qty\/Part|Quantity\/Part|Quantitiy\/Part|Part|Qty|Volumes?)\s*:\s*(\d+)/i);
    if (match && match[1]) {
        const v = parseInt(match[1], 10);
        if (v > 0) return v;
    }
    return 1;
}

function getEffectiveIssueRemarks(remarks) {
    if (!remarks) return "";
    let str = String(remarks).trim();
    if (!str) return "";

    // 1. Strip [JOURNAL_META: ...] JSON block if present
    str = str.replace(/\[\s*JOURNAL_META\s*:[\s\S]*?\]/gi, "").trim();

    // 2. Strip [Qty/Part: X] tags FIRST so 'Part:' inside it doesn't get partially matched
    str = str.replace(/\[\s*(?:Qty\/Part|Quantity\/Part|Quantitiy\/Part|Part|Qty|Volumes?)\s*:\s*\d+\s*\]/gi, "").trim();

    // 3. Strip standalone Qty/Part tags
    str = str.replace(/^(?:Qty\/Part|Quantity\/Part|Quantitiy\/Part|Part|Qty|Volumes?)\s*:\s*\d+$/gi, "").trim();

    // 4. Strip journal metadata display string (Order: ... | ISSN: ... | Pub: ... | Year: ... | Vol: ... | Issue: ... | Parts: ...)
    str = str.replace(/(?:^|\b)(?:Order|Print\s+ISSN|ISSN|Pub(?:lisher)?|Year|Vol(?:ume)?|Issues?|Parts?)\s*:\s*[^|]+/gi, "").trim();
    str = str.replace(/^[|\s\-_/•]+|[|\s\-_/•]+$/g, "").trim();
    str = str.replace(/\|\s*/g, " ").trim();

    return str.trim();
}

function isBookIssue(b) {
    if (!b) return false;
    if (Boolean(n(b.issue_type) || n(b.issue_reason))) return true;
    const status = n(b.inventory_status || b.status);
    if (/reject|flagged|hold|missing|damage|discrepancy|counterfeit|duplicate|unscannable|incorrect/i.test(status)) {
        return true;
    }
    if (!status || status.toLowerCase() === "pending") return false;
    return Boolean(getEffectiveIssueRemarks(b.remarks));
}

function getBookIssueText(b) {
    if (!b) return "";
    if (n(b.issue_type) && n(b.issue_reason)) return `${n(b.issue_type)}: ${n(b.issue_reason)}`;
    if (n(b.issue_type)) return n(b.issue_type);
    if (n(b.issue_reason)) return n(b.issue_reason);
    const status = n(b.inventory_status || b.status);
    if (/reject|flagged|hold|missing|damage|discrepancy|counterfeit|duplicate|unscannable|incorrect/i.test(status)) return status;
    if (!status || status.toLowerCase() === "pending") return "";
    return getEffectiveIssueRemarks(b.remarks) || "";
}

async function checkDatabaseQuantityPartColumn() {
    try {
        const { data, error } = await sb.from("rebox_packing_list").select("*").limit(1);
        hasDbQuantityPartCol = Boolean(!error && data && data.length > 0 && "quantity_part" in data[0]);
    } catch (e) {
        hasDbQuantityPartCol = false;
    }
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
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
            osc.start();
            osc.stop(ctx.currentTime + 0.12);
        } else {
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(220, ctx.currentTime);
            gain.gain.setValueAtTime(0.2, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
            osc.start();
            osc.stop(ctx.currentTime + 0.22);
        }
    } catch (e) {
        // AudioContext blocked by browser policy until gesture
    }
}

function toggleAudioBeep() {
    audioBeepEnabled = !audioBeepEnabled;
    localStorage.setItem("sheeshables_rebox_audio_beep", audioBeepEnabled.toString());
    updateAudioBeepButton();
    if (audioBeepEnabled) {
        playScanBeep(true);
    }
}

function updateAudioBeepButton() {
    const btn = $("audioBeepToggle");
    if (btn) {
        if (audioBeepEnabled) {
            btn.classList.add("active");
            btn.innerHTML = `<span>🔊</span> Sound: ON`;
            btn.title = "Scanner Audio Feedback is ON (Click to Mute)";
        } else {
            btn.classList.remove("active");
            btn.innerHTML = `<span>🔇</span> Sound: OFF`;
            btn.title = "Scanner Audio Feedback is OFF (Click to Enable)";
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
   USER
========================================================= */

function getUserName() {
    return (
        localStorage.getItem("userName") ||
        localStorage.getItem("username") ||
        "User"
    );
}

/* =========================================================
   CREATE SESSION
========================================================= */

function createSession() {
    if (window.crypto && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return (
        Date.now().toString(36) +
        Math.random().toString(36).substring(2)
    );
}

/* =========================================================
   INITIALIZE
========================================================= */

document.addEventListener("DOMContentLoaded", async () => {
    const headerUser = $("headerUser");
    if (headerUser) {
        headerUser.textContent = getUserName();
    }
    updateAudioBeepButton();

    sessionId = sessionStorage.getItem("rebox_session_id");
    if (!sessionId) {
        sessionId = createSession();
        sessionStorage.setItem("rebox_session_id", sessionId);
    }

    checkDatabaseQuantityPartColumn();

    $("projectSelect")?.addEventListener("change", async () => {
        selectedProject = n($("projectSelect")?.value);
        selectedLot = "";
        currentBox = null;
        scannedBooks = [];
        resetScannerArea();
        resetLotBoxesControls();
        await loadLots();
    });

    $("lotSelect")?.addEventListener("change", () => {
        selectedLot = n($("lotSelect")?.value);
        currentBox = null;
        scannedBooks = [];
        resetScannerArea();

        if (selectedProject && selectedLot) {
            const savedLotCat = localStorage.getItem(`sheeshables_lot_category_${selectedProject}_${selectedLot}`) || localStorage.getItem(`sheeshables_scanner_hw_${selectedProject}_${selectedLot}`);
            if (savedLotCat) {
                currentScannerHardware = savedLotCat;
                updateScannerHardwareBadge();
            }
            promptScannerSelectionThen(() => {
                openScanner();
                loadExistingLotBoxes();
            });
        } else {
            resetLotBoxesControls();
        }
    });

    await loadProjects();
});

/* =========================================================
   LOAD PROJECTS
========================================================= */

async function loadProjects() {
    console.log("Loading ALL projects from rebox_packing_list...");
    const projectSet = new Set();
    const PAGE_SIZE = 1000;
    let from = 0;

    while (true) {
        const to = from + PAGE_SIZE - 1;
        const { data, error } = await sb
            .from("rebox_packing_list")
            .select("project")
            .range(from, to);

        if (error) {
            console.error("LOAD PROJECTS ERROR:", error);
            showMessage("Failed to load projects: " + error.message, "error");
            return;
        }

        const rows = data || [];
        rows.forEach(row => {
            const project = n(row.project);
            if (project) {
                projectSet.add(project);
            }
        });

        if (rows.length < PAGE_SIZE) {
            break;
        }
        from += PAGE_SIZE;
    }

    const projects = [...projectSet];
    projects.sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
    );

    console.log(`✅ Loaded ${projects.length} project(s):`, projects);

    const select = $("projectSelect");
    if (!select) return;

    select.innerHTML = `<option value="">Select Project</option>`;
    projects.forEach(project => {
        select.add(new Option(project, project));
    });
}

/* =========================================================
   LOAD LOTS
========================================================= */

async function loadLots() {
    const project = n($("projectSelect")?.value);
    const select = $("lotSelect");
    if (!select) return;

    select.innerHTML = `<option value="">Select Lot</option>`;
    select.disabled = true;

    if (!project) return;

    const lotSet = new Set();
    const PAGE_SIZE = 1000;
    let from = 0;

    while (true) {
        const to = from + PAGE_SIZE - 1;
        const { data, error } = await sb
            .from("rebox_packing_list")
            .select("lotno")
            .eq("project", project)
            .range(from, to);

        if (error) {
            console.error("LOAD LOTS ERROR:", error);
            showMessage("Failed to load lots: " + error.message, "error");
            return;
        }

        const rows = data || [];
        rows.forEach(row => {
            const lot = n(row.lotno);
            if (lot) {
                lotSet.add(lot);
            }
        });

        if (rows.length < PAGE_SIZE) {
            break;
        }
        from += PAGE_SIZE;
    }

    const lots = [...lotSet];
    lots.sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
    );

    lots.forEach(lot => {
        select.add(new Option(lot, lot));
    });

    select.disabled = lots.length === 0;
}

/* =========================================================
   OPEN SCANNER
========================================================= */

function openScanner() {
    currentBox = null;
    scannedBooks = [];

    const boxEl = $("currentBox");
    if (boxEl) {
        boxEl.textContent = "NOT ASSIGNED";
        boxEl.classList.remove("assigned");
    }
    $("isbnInput").disabled = false;
    $("isbnInput").value = "";
    if ($("openCameraBtn")) $("openCameraBtn").disabled = false;

    updateCount();
    renderBooks();
    updateButtons();

    showMessage("Ready. Scan the physical books for this new box.", "success");
    setTimeout(() => {
        $("isbnInput")?.focus();
    }, 50);
}

/* =========================================================
   RESET SCANNER AREA
========================================================= */

function resetScannerArea() {
    currentScannerHardware = "";
    if (typeof updateScannerHardwareBadge === "function") {
        updateScannerHardwareBadge();
    }
    if ($("isbnInput")) {
        $("isbnInput").disabled = true;
        $("isbnInput").value = "";
    }
    if ($("openCameraBtn")) {
        $("openCameraBtn").disabled = true;
    }

    const boxEl = $("currentBox");
    if (boxEl) {
        boxEl.textContent = "NOT ASSIGNED";
        boxEl.classList.remove("assigned");
    }

    updateCount();
    renderBooks();
    updateButtons();
    clearMessage();
}

/* =========================================================
   SCANNER ENTER
========================================================= */

function handleISBNKeydown(event) {
    if (event.key !== "Enter") return;
    event.preventDefault();

    const isbn = n($("isbnInput")?.value);
    if (!isbn) return;

    scanISBN(isbn);
}

/* =========================================================
   SCAN ISBN
========================================================= */

async function scanISBN(inputIsbn) {
    const rawIsbn = n(inputIsbn || $("isbnInput")?.value);
    if (!rawIsbn) return;
    const cleanIsbn = rawIsbn.replace(/[-\s]/g, "");

    if (!selectedProject || !selectedLot) {
        showMessage("Please select Project and Lot first.", "error");
        playScanBeep(false);
        return;
    }

    if (currentBox) {
        showMessage("This box is already closed. Click START NEXT BOX before scanning again.", "error");
        playScanBeep(false);
        $("isbnInput").value = "";
        $("isbnInput").focus();
        return;
    }

    if (
        scannedBooks.some(book => {
            const bRaw = n(book.isbn);
            const bClean = bRaw.replace(/[-\s]/g, "");
            return bRaw.toUpperCase() === rawIsbn.toUpperCase() ||
                   (cleanIsbn && bClean.toUpperCase() === cleanIsbn.toUpperCase());
        })
    ) {
        showMessage("This ISBN is already scanned in the current box.", "error");
        playScanBeep(false);
        $("isbnInput").value = "";
        $("isbnInput").focus();
        return;
    }

    let query = sb.from("rebox_packing_list").select("*");
    if (cleanIsbn && cleanIsbn !== rawIsbn) {
        query = query.in("isbn", [rawIsbn, cleanIsbn]);
    } else {
        query = query.eq("isbn", rawIsbn);
    }

    let { data, error } = await query;

    if (error) {
        console.error("SCAN ERROR:", error);
        showMessage("Scan failed: " + error.message, "error");
        playScanBeep(false);
        $("isbnInput").value = "";
        $("isbnInput").focus();
        return;
    }

    // Fallback: Check dash-tolerant partial match if exact match returned nothing
    if ((!data || data.length === 0) && cleanIsbn.length >= 8) {
        try {
            const { data: altData } = await sb
                .from("rebox_packing_list")
                .select("*")
                .ilike("isbn", `%${cleanIsbn}%`)
                .limit(20);
            if (altData && altData.length > 0) {
                data = altData;
            }
        } catch (e) {
            console.warn("ilike fallback error:", e);
        }
    }

    $("isbnInput").value = "";

    if (!data || data.length === 0) {
        showNotFoundMessage(rawIsbn);
        playScanBeep(false);
        return;
    }

    const normalizedProject = selectedProject.trim().toLowerCase();
    const normalizedLot = selectedLot.trim().toLowerCase();

    // 1. Records matching current selected project & lot
    const currentLotMatches = data.filter(
        row => n(row.project).toLowerCase() === normalizedProject &&
               n(row.lotno).toLowerCase() === normalizedLot
    );

    // 2. Records in OTHER projects
    const otherProjectRows = data.filter(
        row => n(row.project).toLowerCase() !== normalizedProject
    );

    // Other projects where this ISBN is ALREADY received/assigned to a box
    const otherReceivedProjects = [
        ...new Map(
            otherProjectRows
                .filter(row => Boolean(n(row.boxno)))
                .map(row => [n(row.project).toLowerCase(), { project: n(row.project), boxno: n(row.boxno), lotno: n(row.lotno), title: n(row.title) }])
        ).values()
    ];

    // Other projects where this ISBN is PENDING (not yet received in a box)
    const otherPendingProjects = [
        ...new Map(
            otherProjectRows
                .filter(row => !n(row.boxno))
                .map(row => [n(row.project).toLowerCase(), { project: n(row.project), lotno: n(row.lotno), title: n(row.title) }])
        ).values()
    ];

    // =========================================================
    // CASE 1: MATCH IN CURRENT PROJECT & LOT
    // =========================================================
    if (currentLotMatches.length > 0) {
        const pendingRecord = currentLotMatches.find(row => !n(row.boxno));
        const assignedRecord = currentLotMatches.find(row => Boolean(n(row.boxno)));

        // 1A. Ready to be added to current box
        if (pendingRecord) {
            const book = pendingRecord;
            const qtyPart = getQuantityPart(book);

            if (qtyPart >= 2) {
                // Multi-part book set detected! Notify operator and verify if complete books received
                playScanBeep(true);
                promptMultiPartVerification(book, qtyPart, otherReceivedProjects);
                return;
            }

            acceptBookIntoCurrentBox(book, 1, otherReceivedProjects);
            return;
        }

        // 1B. Already assigned a box in the current lot
        if (assignedRecord) {
            playScanBeep(false);

            // If pending in another project, instruct operator to process for that pending project
            if (otherPendingProjects.length > 0) {
                const targetProj = otherPendingProjects[0];
                showRoutingMessage(`
                    <div style="font-size:14px; font-weight:900; line-height:1.45;">
                        📢 ROUTING DIRECTIVE:<br>
                        Already reboxed in <strong>"${escapeHtml(selectedProject)}"</strong> (Box ${escapeHtml(assignedRecord.boxno)}).<br>
                        ⏳ NOT received yet in Project <strong>"${escapeHtml(targetProj.project)}"</strong> (Lot: ${escapeHtml(targetProj.lotno)})!<br><br>
                        👉 <span style="text-decoration:underline;">Please process this book for Project "${escapeHtml(targetProj.project)}"</span>!
                    </div>
                `, "routing");
            } else {
                showMessage(`ℹ️ This ISBN is already assigned to ${n(assignedRecord.boxno)}.`, "error");
            }

            $("isbnInput").focus();
            return;
        }
    }

    // =========================================================
    // CASE 2: NOT IN CURRENT LOT (Different project or lot)
    // =========================================================
    playScanBeep(false);

    // 2A. Same project, different lot
    const sameProjMatches = data.filter(
        row => n(row.project).toLowerCase() === normalizedProject
    );
    if (sameProjMatches.length > 0) {
        const lots = [...new Set(sameProjMatches.map(r => n(r.lotno)).filter(Boolean))].join(", ");
        showWrongProjectMessage(
            rawIsbn,
            selectedProject,
            selectedLot,
            selectedProject,
            lots,
            n(data[0].title)
        );
        $("isbnInput").focus();
        return;
    }

    // 2B. Cross-project routing: Already received in Project A, Pending in Project B
    if (otherReceivedProjects.length > 0 && otherPendingProjects.length > 0) {
        const targetProj = otherPendingProjects[0];
        const recListStr = otherReceivedProjects.map(p => `${p.project} (Box ${p.boxno})`).join(", ");
        showRoutingMessage(`
            <div style="font-size:14px; font-weight:900; line-height:1.45;">
                📢 ROUTING DIRECTIVE:<br>
                👉 Process for Project <strong>"${escapeHtml(targetProj.project)}"</strong> (Lot: ${escapeHtml(targetProj.lotno)})!<br><br>
                ✅ Already received in: <strong>${escapeHtml(recListStr)}</strong><br>
                ⏳ NOT received yet in: <strong>"${escapeHtml(targetProj.project)}"</strong><br><br>
                Please switch your station to Project "${escapeHtml(targetProj.project)}" to rebox this book.
            </div>
        `, "routing");
    } else if (otherPendingProjects.length > 0) {
        const targetProj = otherPendingProjects[0];
        showRoutingMessage(`
            <div style="font-size:14px; font-weight:900; line-height:1.45;">
                📢 ROUTING DIRECTIVE:<br>
                This ISBN belongs to Project <strong>"${escapeHtml(targetProj.project)}"</strong> (Lot: ${escapeHtml(targetProj.lotno)} • Pending).<br><br>
                👉 Please switch to Project "${escapeHtml(targetProj.project)}" to process it!
            </div>
        `, "routing");
    } else if (otherReceivedProjects.length > 0) {
        const recListStr = otherReceivedProjects.map(p => `${p.project} (${p.boxno})`).join(", ");
        showRoutingMessage(`
            <div style="font-size:14px; font-weight:900; line-height:1.45;">
                ⚠️ Already Reboxed in All Matching Projects:<br>
                ${escapeHtml(recListStr)}<br><br>
                Not found in current project "${escapeHtml(selectedProject)}".
            </div>
        `, "error");
    } else {
        const actualProj = otherProjectRows[0]?.project || "Unknown Project";
        const actualLot = otherProjectRows[0]?.lotno || "Unknown Lot";
        showWrongProjectMessage(
            rawIsbn,
            selectedProject,
            selectedLot,
            actualProj,
            actualLot,
            n(data[0].title)
        );
    }

    $("isbnInput").focus();
}

/* =========================================================
   WRONG PROJECT / LOT & ROUTING MESSAGES
   ========================================================= */

function showRoutingMessage(htmlContent, type = "routing") {
    const box = $("message");
    if (!box) return;

    box.innerHTML = htmlContent;
    if (type === "routing") {
        box.className = "message-routing";
    } else if (type === "error") {
        box.className = "message-error";
    } else {
        box.className = "message-success";
    }
    box.style.display = "block";
}

function showWrongProjectMessage(isbn, selectedProj, selectedLt, actualProj, actualLt, bookTitle) {
    const box = $("message");
    if (!box) return;

    box.innerHTML = `
        <div style="font-size:16px; font-weight:800; line-height:1.45;">
            🚨 WRONG PROJECT / LOT<br><br>
            Book belongs to: Project "<strong>${escapeHtml(actualProj)}</strong>" (Lot: ${escapeHtml(actualLt)})<br>
            You selected: Project "${escapeHtml(selectedProj)}" (Lot: ${escapeHtml(selectedLt)})<br><br>
            ❌ This book was not added.
        </div>
    `;
    box.className = "message-not-found";
    box.style.display = "flex";

    $("isbnInput").value = "";
    $("isbnInput").focus();
}

/* =========================================================
   MULTI-PART BOOK VERIFICATION & NOTIFICATION
========================================================= */

let lastReboxScanTsMs = 0;
function getNextReboxScanTimestamp() {
    const nowMs = Date.now();
    lastReboxScanTsMs = nowMs > lastReboxScanTsMs ? nowMs : lastReboxScanTsMs + 1;
    return new Date(lastReboxScanTsMs).toISOString();
}

function sortBooksFirstScannedFirst(list) {
    if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? [...list] : [];
    const getScanMs = (b) => {
        const raw = b?.scanned_at || b?.inventory_date || b?.scannedAt || b?.inventoryDate;
        if (!raw) return Number.POSITIVE_INFINITY;
        const ms = new Date(raw).getTime();
        return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
    };
    return list
        .map((item, idx) => ({ item, idx, ms: getScanMs(item) }))
        .sort((a, b) => {
            if (a.ms !== b.ms) return a.ms - b.ms;
            return a.idx - b.idx;
        })
        .map(entry => entry.item);
}

function acceptBookIntoCurrentBox(book, qtyPart = 1, otherReceivedProjects = []) {
    scannedBooks.push({
        ...book,
        quantity_part: qtyPart,
        status: "Pending",
        scanned_by: getUserName(),
        scanned_at: getNextReboxScanTimestamp(),
        session_id: sessionId
    });

    renderBooks();
    updateCount();
    updateButtons();
    playScanBeep(true);

    if (otherReceivedProjects.length > 0) {
        // Cross-project notification directive
        const recListStr = otherReceivedProjects.map(p => `${p.project} (Box ${p.boxno})`).join(", ");
        showRoutingMessage(`
            <div style="font-size:14px; font-weight:900; margin-bottom:4px;">
                📢 Process for Project "${escapeHtml(selectedProject)}"!
            </div>
            <div style="font-size:12px; font-weight:600;">
                ✅ Added to Box • (Note: Already received in Project: <strong>${escapeHtml(recListStr)}</strong>)
            </div>
        `, "routing");
    } else {
        const partNote = qtyPart >= 2 ? ` (Complete ${qtyPart}-part set verified)` : "";
        showMessage(`✅ ISBN verified${partNote} — ${n(book.isbn)} belongs to ${n(book.project)} / ${n(book.lotno)}.`, "success");
    }

    $("isbnInput")?.focus();
}

function promptMultiPartVerification(book, qtyPart, otherReceivedProjects = []) {
    pendingMultiPartBook = book;
    pendingMultiPartOtherProjects = otherReceivedProjects;

    const modal = $("multiPartModal");
    if (!modal) {
        // Browser fallback confirm if modal DOM element not found
        const isComplete = confirm(
            `📚 Multi-Part Book Detected!\n\n` +
            `This title has ${qtyPart} books / parts.\n` +
            `ISBN: ${n(book.isbn)}\n` +
            `Title: ${n(book.title)}\n\n` +
            `Did we receive the COMPLETE ${qtyPart} books?\n\n` +
            `Click OK (Yes) to proceed.\n` +
            `Click Cancel (No) to ignore and not add to box.`
        );
        if (isComplete) {
            acceptBookIntoCurrentBox(book, qtyPart, otherReceivedProjects);
        } else {
            ignoreMultiPartScan(book, qtyPart);
        }
        return;
    }

    if ($("multiPartIsbn")) $("multiPartIsbn").textContent = n(book.isbn);
    if ($("multiPartTitle")) $("multiPartTitle").textContent = n(book.title) || "Untitled Book";
    if ($("multiPartProject")) $("multiPartProject").textContent = n(book.project) || selectedProject;
    if ($("multiPartLot")) $("multiPartLot").textContent = n(book.lotno) || selectedLot;
    if ($("multiPartCountBadge")) $("multiPartCountBadge").textContent = `${qtyPart} Parts`;
    if ($("multiPartQtyNumber")) $("multiPartQtyNumber").textContent = qtyPart;
    if ($("multiPartQtyNumber2")) $("multiPartQtyNumber2").textContent = qtyPart;
    if ($("multiPartYesCount")) $("multiPartYesCount").textContent = qtyPart;

    modal.classList.add("show");
    modal.classList.add("active");

    setTimeout(() => {
        $("multiPartYesBtn")?.focus();
    }, 60);
}

function confirmMultiPartComplete(isComplete) {
    const modal = $("multiPartModal");
    if (modal) {
        modal.classList.remove("show");
        modal.classList.remove("active");
    }

    const book = pendingMultiPartBook;
    const otherProjects = pendingMultiPartOtherProjects;
    pendingMultiPartBook = null;
    pendingMultiPartOtherProjects = [];

    if (!book) return;
    const qtyPart = getQuantityPart(book);

    if (isComplete) {
        // "if they yes they can proceed"
        acceptBookIntoCurrentBox(book, qtyPart, otherProjects);
    } else {
        // "if no just ignore it."
        ignoreMultiPartScan(book, qtyPart);
    }
}

function closeMultiPartModal(isComplete = false) {
    confirmMultiPartComplete(isComplete);
}

function ignoreMultiPartScan(book, qtyPart) {
    playScanBeep(false);
    showMessage(`⚠️ Scan Ignored: Book has ${qtyPart} parts and was reported incomplete. It was NOT added to the box.`, "error");
    if ($("isbnInput")) {
        $("isbnInput").value = "";
        $("isbnInput").focus();
    }
}

function flagIncompleteMultiPart() {
    const book = pendingMultiPartBook;
    const qtyPart = book ? getQuantityPart(book) : 2;

    const modal = $("multiPartModal");
    if (modal) {
        modal.classList.remove("show");
        modal.classList.remove("active");
    }

    pendingMultiPartBook = null;
    pendingMultiPartOtherProjects = [];

    if (!book) return;

    let holdRemarks = book.remarks || "";
    if (qtyPart >= 2) {
        const qtyTag = `[Qty/Part: ${qtyPart}]`;
        if (!holdRemarks.includes(qtyTag)) {
            holdRemarks = holdRemarks ? `${qtyTag} ${holdRemarks}` : qtyTag;
        }
    }

    // Add into current box with Hold status and open issue dialog
    const flaggedBook = {
        ...book,
        quantity_part: qtyPart,
        status: "Hold",
        issue_type: "Hold - Volume Not Complete",
        issue_reason: `Incomplete multi-part set: Expected ${qtyPart} parts`,
        remarks: holdRemarks,
        scanned_by: getUserName(),
        scanned_at: getNextReboxScanTimestamp(),
        session_id: sessionId
    };

    scannedBooks.push(flaggedBook);
    renderBooks();
    updateCount();
    updateButtons();

    openIssueModalById(flaggedBook.id);
}

/* =========================================================
   RENDER BOOKS
========================================================= */

function renderBooks() {
    const container = $("booksContainer");
    if (!container) return;

    if (!scannedBooks.length) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">📚</div>
                <h3>No Books Scanned</h3>
                <p>Scan the physical books that will go into this box.</p>
            </div>
        `;
        return;
    }

    const displayBooks = [...scannedBooks].reverse();

    container.innerHTML = displayBooks.map((book, index) => {
        const actualIndex = scannedBooks.length - index;
        const status = n(book.status) || "Pending";

        let statusClass = "status-pending";
        let cardClass = "pending";

        if (status === "Processable") {
            statusClass = "status-processable";
            cardClass = "processable";
        } else if (status === "Rejected" || status === "Reject") {
            statusClass = "status-reject";
        } else if (status.toLowerCase().includes("hold") || status === "Flagged") {
            statusClass = "status-hold";
        }

        const issueText = getBookIssueText(book);
        const issueExists = Boolean(issueText);
        const issueButtonText = issueExists ? "🚩 ISSUE FLAGGED" : "🚩 ISSUE";
        const issueClass = issueExists ? "issue-btn issue-flagged" : "issue-btn";

        const qtyPart = getQuantityPart(book);
        const qtyBadge = qtyPart >= 2
            ? `<span class="qty-part-badge multi-part" title="${qtyPart} parts / volumes (Complete)">📚 Part: <strong>${qtyPart}</strong></span>`
            : `<span class="qty-part-badge" title="Single book">Part: <strong>1</strong></span>`;

        return `
            <div class="book-card ${cardClass}">
                <div class="book-number">${actualIndex}</div>
                <div class="book-info">
                    <div style="display:flex; align-items:center; gap:6px; margin-bottom:3px; flex-wrap:wrap;">
                        <span class="book-isbn">${escapeHtml(n(book.isbn))}</span>
                        ${qtyBadge}
                    </div>
                    <span class="book-title" title="${escapeHtml(n(book.title))}">
                        ${escapeHtml(n(book.title) || "Book")}
                    </span>
                    ${book.physical_title ? `<small style="display:block; color:#b45309;">Physical: ${escapeHtml(book.physical_title)}</small>` : ""}
                </div>
                <div class="status ${statusClass}">${escapeHtml(status)}</div>
                <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
                    <button type="button" class="${issueClass}" onclick="openIssueModalById(${Number(book.id)})" title="Flag or edit discrepancy">
                        ${issueButtonText}
                    </button>
                    <button type="button" class="cancel-isbn-btn" onclick="cancelBookFromBox(${Number(book.id)})" title="Cancel / Remove ISBN from this box">
                        ✕ Cancel
                    </button>
                </div>
            </div>
        `;
    }).join("");

    container.scrollTop = 0;
}

/* =========================================================
   CANCEL / REMOVE ISBN FROM BOX CONTENTS FEED
========================================================= */

async function cancelBookFromBox(bookId) {
    const book = scannedBooks.find(b => String(b.id) === String(bookId));
    if (!book) return;

    const isbn = book.isbn || "this item";
    const title = book.title || "Untitled";

    if (!confirm(`Cancel and remove ISBN "${isbn}" (${title}) from this box?`)) {
        return;
    }

    // If box was already closed/assigned in Supabase, unassign it in the DB
    if (currentBox && book.boxno) {
        try {
            const { error } = await sb
                .from("rebox_packing_list")
                .update({
                    boxno: null,
                    status: "Pending",
                    scanned_by: null,
                    scanned_at: null,
                    updated_at: new Date().toISOString()
                })
                .eq("id", book.id);

            if (error) throw error;
        } catch (err) {
            console.error("Failed to unassign book in Supabase:", err);
            alert("Could not remove book from database: " + err.message);
            return;
        }
    }

    // Remove from in-memory scannedBooks array
    scannedBooks = scannedBooks.filter(b => String(b.id) !== String(bookId));

    renderBooks();
    updateCount();
    updateButtons();

    showMessage(`🗑️ Cancelled ISBN "${isbn}" — removed from box.`, "warn");
    playScanBeep(false);

    $("isbnInput")?.focus();
}

window.cancelBookFromBox = cancelBookFromBox;

/* =========================================================
   COUNT & BUTTONS
========================================================= */

function updateCount() {
    const count = $("scannedCount");
    if (count) count.textContent = scannedBooks.length;

    const totalPill = $("boxTotalPill");
    if (totalPill) totalPill.textContent = scannedBooks.length;

    const issuesPill = $("boxIssuesPill");
    if (issuesPill) {
        const issuesCount = scannedBooks.filter(isBookIssue).length;
        const countStrong = issuesPill.querySelector("strong");
        if (countStrong) countStrong.textContent = issuesCount;
        issuesPill.style.display = issuesCount > 0 ? "inline-flex" : "none";
    }
}

function updateButtons() {
    const hasBooks = scannedBooks.length > 0;
    const assignButton = $("assignBoxBtn");
    const nextButton = $("nextBoxBtn");
    const resetActiveBtn = $("resetActiveBoxBtn");

    if (assignButton) {
        assignButton.disabled = !hasBooks || Boolean(currentBox);
        if (!assignButton.disabled && !assignButton.innerHTML.includes("Assign Box No. & Close")) {
            assignButton.innerHTML = `<span class="text-base">📦</span> <span>Assign Box No. & Close</span>`;
        }
    }
    if (nextButton) {
        nextButton.disabled = !currentBox;
    }
    if (resetActiveBtn) {
        resetActiveBtn.disabled = !currentBox && !hasBooks;
    }
}

/* =========================================================
   GENERATE BOX NUMBER
========================================================= */

function parseRbBoxNumber(boxno) {
    const match = n(boxno).match(/^RB\s*-?\s*(\d+)$/i);
    if (!match) return 0;
    const num = parseInt(match[1], 10);
    return Number.isFinite(num) && num > 0 ? num : 0;
}

async function getMaxLotReboxNumber(targetProject, targetLot) {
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
                    .from("rebox_packing_list")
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
                    .from("rebox_packing_list")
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

async function generateReboxBoxNo(projectArg, lotArg) {
    const targetProject = n(projectArg || selectedProject || scannedBooks?.[0]?.project);
    const targetLot = n(lotArg || selectedLot || scannedBooks?.[0]?.lotno);
    const maxNum = await getMaxLotReboxNumber(targetProject, targetLot);

    // 1. Per-(project, lotno) atomic sequence in box_status.
    // Every new Project or Lot starts cleanly at RB-0001 while concurrent workers
    // on the same Project + Lot cannot grab the same box number.
    if (targetProject && targetLot) {
        const seqLotKey = `__REBOX_SEQ__::${targetProject.trim().toLowerCase()}::${targetLot.trim().toLowerCase()}`;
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
                        console.log("✅ Reserved per-lot box number:", nextBoxNo, `(${targetProject} / ${targetLot})`);
                        return { boxno: nextBoxNo, advancePromise: null };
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
                        console.log("✅ Initialized per-lot box sequence:", nextBoxNo, `(${targetProject} / ${targetLot})`);
                        return { boxno: nextBoxNo, advancePromise: null };
                    }
                }
            }
        } catch (seqErr) {
            console.warn("Per-lot managed sequence note:", seqErr);
        }
    }

    // 2. Fallback: next RB number strictly within this Project + Lot (RB-0001 if none yet)
    const fallbackBoxNo = "RB-" + String(maxNum + 1).padStart(4, "0");
    console.log("✅ Generated per-lot box number from lot scan:", fallbackBoxNo, `(${targetProject} / ${targetLot})`);
    return { boxno: fallbackBoxNo, advancePromise: null };
}

/* =========================================================
   ASSIGN BOX / CLOSE BOX (HIGH-PERFORMANCE BATCH UPDATE)
========================================================= */

async function assignBox() {
    if (!scannedBooks.length) {
        showMessage("Scan at least one book first.", "error");
        return;
    }
    if (currentBox) {
        showMessage("This box is already closed.", "error");
        return;
    }

    const validBooks = scannedBooks.filter(book => book && book.id);
    if (!validBooks.length) {
        showMessage("There are no valid books to assign.", "error");
        return;
    }

    const assignButton = $("assignBoxBtn");
    const originalButtonHtml = assignButton ? assignButton.innerHTML : `<span class="text-base">📦</span> <span>Assign Box No. & Close</span>`;

    try {
        // Immediate visual progress indicator
        if (assignButton) {
            assignButton.disabled = true;
            assignButton.innerHTML = `
                <svg class="animate-spin -ml-1 mr-2 h-4 w-4 text-white inline-block" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                </svg>
                <span>Assigning Box...</span>
            `;
        }
        showMessage(`⏳ Assigning carton number and closing ${validBooks.length} book(s)...`, "success");

        // 1. Generate next sequential box number
        const genResult = await generateReboxBoxNo();
        const boxno = typeof genResult === "object" && genResult?.boxno ? genResult.boxno : genResult;
        const advancePromise = typeof genResult === "object" ? genResult.advancePromise : null;

        if (!boxno) {
            showMessage("Failed to generate a valid carton number. Please retry.", "error");
            if (assignButton) assignButton.innerHTML = originalButtonHtml;
            updateButtons();
            return;
        }

        const nowMs = Date.now();
        const now = new Date(nowMs).toISOString();
        const userName = getUserName();

        // 2. Preserve exact first-scan-first order by saving each book's individual scan timestamp
        const updatePromises = [];
        if (advancePromise) {
            updatePromises.push(advancePromise);
        }

        let prevAssignedMs = 0;
        validBooks.forEach((book, idx) => {
            const finalStatus = (book.status === "Pending" || !book.status) ? "Processable" : book.status;
            const qtyPart = getQuantityPart(book);
            let remarksVal = book.remarks || null;
            if (!hasDbQuantityPartCol && qtyPart > 1 && (!remarksVal || !remarksVal.includes("[Qty/Part:"))) {
                remarksVal = remarksVal ? `[Qty/Part: ${qtyPart}] ${remarksVal}` : `[Qty/Part: ${qtyPart}]`;
            }

            let scanMs = book.scanned_at ? new Date(book.scanned_at).getTime() : NaN;
            if (!Number.isFinite(scanMs)) {
                scanMs = nowMs + idx;
            }
            if (scanMs <= prevAssignedMs) {
                scanMs = prevAssignedMs + 1;
            }
            prevAssignedMs = scanMs;
            const bookScanIso = new Date(scanMs).toISOString();
            book.scanned_at = bookScanIso;

            const bookPayload = {
                boxno: boxno,
                status: finalStatus,
                scanned_by: userName,
                scanned_at: bookScanIso,
                session_id: sessionId,
                physical_title: book.physical_title || null,
                physical_author: book.physical_author || null,
                issue_type: book.issue_type || null,
                issue_reason: book.issue_reason || null,
                remarks: remarksVal,
                updated_at: now
            };
            if (hasDbQuantityPartCol) {
                bookPayload.quantity_part = qtyPart;
            }

            updatePromises.push(
                sb.from("rebox_packing_list")
                    .update(bookPayload)
                    .eq("id", book.id)
                    .select()
            );
        });

        // 4. Fire all updates concurrently in parallel!
        const batchResults = await Promise.all(updatePromises);

        let hasError = false;
        const updatedRows = [];
        for (const res of batchResults) {
            if (!res) continue;
            // The advancePromise might return void or standard response
            if (res.error) {
                console.error("Batch update error:", res.error);
                hasError = true;
            } else if (Array.isArray(res.data)) {
                updatedRows.push(...res.data);
            }
        }

        // 5. Fallback safety: If any batch failed or row count mismatched, retry missing IDs
        if (hasError || updatedRows.length !== validBooks.length) {
            console.warn("Batch count check: got", updatedRows.length, "expected", validBooks.length, "- Running fast fallback sync...");
            const updatedIds = new Set(updatedRows.map(r => r.id));
            const missingBooks = validBooks.filter(b => !updatedIds.has(b.id));

            if (missingBooks.length > 0) {
                const fallbackPromises = missingBooks.map(book => {
                    const finalStatus = (book.status === "Pending" || !book.status) ? "Processable" : book.status;
                    const qtyPart = getQuantityPart(book);
                    let remarksVal = book.remarks || null;
                    if (!hasDbQuantityPartCol && qtyPart > 1 && (!remarksVal || !remarksVal.includes("[Qty/Part:"))) {
                        remarksVal = remarksVal ? `[Qty/Part: ${qtyPart}] ${remarksVal}` : `[Qty/Part: ${qtyPart}]`;
                    }
                    const payload = {
                        boxno: boxno,
                        status: finalStatus,
                        scanned_by: userName,
                        scanned_at: book.scanned_at || now,
                        session_id: sessionId,
                        physical_title: book.physical_title || null,
                        physical_author: book.physical_author || null,
                        issue_type: book.issue_type || null,
                        issue_reason: book.issue_reason || null,
                        remarks: remarksVal,
                        updated_at: now
                    };
                    if (hasDbQuantityPartCol) {
                        payload.quantity_part = qtyPart;
                    }
                    return sb
                        .from("rebox_packing_list")
                        .update(payload)
                        .eq("id", book.id)
                        .select()
                        .maybeSingle();
                });

                const fallbackResults = await Promise.all(fallbackPromises);
                fallbackResults.forEach(r => {
                    if (r?.data) updatedRows.push(r.data);
                });
            }
        }

        if (updatedRows.length !== validBooks.length) {
            showMessage("⚠️ Some books could not be saved to Supabase. Please retry.", "error");
            if (assignButton) assignButton.innerHTML = originalButtonHtml;
            updateButtons();
            return;
        }

        // 6. Instantly complete box on frontend
        currentBox = boxno;
        const boxEl = $("currentBox");
        if (boxEl) {
            boxEl.textContent = boxno;
            boxEl.classList.add("assigned");
        }
        $("isbnInput").disabled = true;
        $("isbnInput").value = "";
        if ($("openCameraBtn")) $("openCameraBtn").disabled = true;

        const map = new Map(updatedRows.map(row => [String(row.id), row]));
        scannedBooks = scannedBooks.map(book => map.get(String(book.id)) || { ...book, boxno: boxno, status: "Processable" });

        renderBooks();
        updateCount();
        updateButtons();

        if (assignButton) {
            assignButton.innerHTML = originalButtonHtml;
        }

        playScanBeep(true);
        showMessage(`✅ ${boxno} closed successfully. ${validBooks.length} book(s) assigned.`, "success");

        // 7. Refresh lot boxes dropdown in background without delaying user
        loadExistingLotBoxes();

    } catch (err) {
        console.error("assignBox error:", err);
        showMessage(`❌ Failed to assign carton: ${err.message || err}`, "error");
        if (assignButton) assignButton.innerHTML = originalButtonHtml;
        updateButtons();
    }
}

/* =========================================================
   START NEXT BOX
========================================================= */

function startNextBox() {
    if (!currentBox) return;

    currentBox = null;
    scannedBooks = [];
    const boxEl = $("currentBox");
    if (boxEl) {
        boxEl.textContent = "NOT ASSIGNED";
        boxEl.classList.remove("assigned");
    }
    $("isbnInput").value = "";
    $("isbnInput").disabled = false;
    if ($("openCameraBtn")) $("openCameraBtn").disabled = false;

    renderBooks();
    updateCount();
    updateButtons();
    playScanBeep(true);
    showMessage("📦 New rebox started. Scan the next physical books.", "success");
    $("isbnInput").focus();
}

/* =========================================================
   NOT FOUND MESSAGE & UTILS
========================================================= */

function showNotFoundMessage(isbn) {
    const box = $("message");
    if (!box) return;

    box.innerHTML = `
        <div style="font-size:18px; font-weight:800; line-height:1.4;">
            ⚠️ BOOK NOT FOUND<br>ISBN: ${escapeHtml(isbn)}<br>Not in Packing List.
        </div>
    `;
    box.className = "message-not-found";
    box.style.display = "flex";
    $("isbnInput").value = "";
    $("isbnInput").focus();
}

function showMessage(text, type) {
    const box = $("message");
    if (!box) return;
    box.textContent = text;
    box.className = type === "error" ? "message-error" : "message-success";
    box.style.display = "block";
}

function clearMessage() {
    const box = $("message");
    if (!box) return;
    box.textContent = "";
    box.className = "";
    box.style.display = "none";
}

/* =========================================================
   ISSUE MODAL LOGIC
========================================================= */

function openIssueModalById(id) {
    const book = scannedBooks.find(item => Number(item.id) === Number(id));
    if (!book) return;

    issueBook = book;
    $("issueBookInfo").textContent = `${n(book.isbn)} — ${n(book.title)}`;
    $("issueType").value = n(book.issue_type);
    $("physicalTitleInput").value = n(book.physical_title);
    $("physicalAuthorInput").value = n(book.physical_author);
    $("issueReason").value = n(book.issue_reason);
    $("issueRemarks").value = getEffectiveIssueRemarks(book.remarks);

    $("issueModal").classList.add("show");
    setTimeout(() => $("issueType")?.focus(), 50);
}

function closeIssueModal() {
    issueBook = null;
    $("issueModal")?.classList.remove("show");
    if ($("issueType")) $("issueType").value = "";
    if ($("physicalTitleInput")) $("physicalTitleInput").value = "";
    if ($("physicalAuthorInput")) $("physicalAuthorInput").value = "";
    if ($("issueReason")) $("issueReason").value = "";
    if ($("issueRemarks")) $("issueRemarks").value = "";
}

async function saveIssue() {
    if (!issueBook) return;

    const issueType = n($("issueType")?.value);
    const physicalTitle = n($("physicalTitleInput")?.value);
    const physicalAuthor = n($("physicalAuthorInput")?.value);
    const issueReason = n($("issueReason")?.value);
    const remarks = n($("issueRemarks")?.value);

    if (!issueType) {
        alert("Please select an Issue Type.");
        return;
    }

    let newStatus = "Pending";
    if (issueType === "Reject") {
        newStatus = "Rejected";
    } else if (issueType.includes("Hold")) {
        newStatus = "Hold";
    } else if (issueType === "Mismatch" || issueType === "Damaged") {
        newStatus = "Flagged";
    }

    const index = scannedBooks.findIndex(
        book => Number(book.id) === Number(issueBook.id)
    );
    if (index < 0) return;

    const existingQty = getQuantityPart(scannedBooks[index]);
    let finalRemarks = remarks;
    if (!hasDbQuantityPartCol && existingQty > 1) {
        finalRemarks = remarks ? `[Qty/Part: ${existingQty}] ${remarks}` : `[Qty/Part: ${existingQty}]`;
    }

    scannedBooks[index] = {
        ...scannedBooks[index],
        status: newStatus,
        issue_type: issueType,
        physical_title: physicalTitle,
        physical_author: physicalAuthor,
        issue_reason: issueReason,
        remarks: finalRemarks
    };

    closeIssueModal();
    renderBooks();
    updateCount();
    updateButtons();

    showMessage(`🚩 Issue saved locally. Will sync to Supabase when box is closed.`, "success");
    $("isbnInput").focus();
}

document.addEventListener("click", event => {
    const modal = $("issueModal");
    if (modal && event.target === modal) {
        closeIssueModal();
    }
    const lookupModal = $("rbBoxLookupModal");
    if (lookupModal && event.target === lookupModal) {
        closeRbBoxLookupModal();
    }
});

function goDashboard() {
    window.location.href = "dashboard.html";
}

/* =========================================================
   LOT RB BOXES PIPELINE & LOOKUP
========================================================= */

let currentLotBoxes = [];

function resetLotBoxesControls() {
    currentLotBoxes = [];
    if ($("searchRbBoxInput")) {
        $("searchRbBoxInput").value = "";
        $("searchRbBoxInput").disabled = true;
    }
    if ($("rbBoxListSelect")) {
        $("rbBoxListSelect").innerHTML = `<option value="">Select Lot first...</option>`;
        $("rbBoxListSelect").disabled = true;
    }
    if ($("viewRbBoxBtn")) {
        $("viewRbBoxBtn").disabled = true;
    }
}

async function loadExistingLotBoxes() {
    if (!selectedProject || !selectedLot) {
        resetLotBoxesControls();
        return;
    }

    const input = $("searchRbBoxInput");
    const select = $("rbBoxListSelect");
    const btn = $("viewRbBoxBtn");

    if (select) select.innerHTML = `<option value="">Loading all RB boxes...</option>`;

    try {
        const boxMap = new Map();
        const PAGE_SIZE = 1000;
        let from = 0;

        // Paginate through ALL rows in this Lot (bypasses Supabase 1000-row limit)
        while (true) {
            const to = from + PAGE_SIZE - 1;
            const { data, error } = await sb
                .from("rebox_packing_list")
                .select("boxno")
                .eq("project", selectedProject)
                .eq("lotno", selectedLot)
                .not("boxno", "is", null)
                .range(from, to);

            if (error) throw error;

            const rows = data || [];
            rows.forEach(row => {
                const bx = n(row.boxno);
                if (bx) boxMap.set(bx, (boxMap.get(bx) || 0) + 1);
            });

            if (rows.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
        }

        // Sort descending: latest box number appears at the TOP of the dropdown
        currentLotBoxes = [...boxMap.entries()].sort((a, b) =>
            b[0].localeCompare(a[0], undefined, { numeric: true, sensitivity: "base" })
        );

        if (input) input.disabled = false;
        if (select) {
            select.disabled = currentLotBoxes.length === 0;
            select.innerHTML = currentLotBoxes.length
                ? `<option value="">Select RB Box (${currentLotBoxes.length} in Lot)...</option>`
                : `<option value="">No RB boxes created in this Lot yet</option>`;

            currentLotBoxes.forEach(([boxno, count]) => {
                select.add(new Option(`${boxno} (${count} books)`, boxno));
            });
        }
        if (btn) btn.disabled = currentLotBoxes.length === 0;
    } catch (err) {
        console.error("LOAD LOT BOXES ERROR:", err);
        if (select) select.innerHTML = `<option value="">Error loading RB boxes</option>`;
    }
}

function handleRbBoxSearchInput() {
    const rawVal = n($("searchRbBoxInput")?.value);
    const val = rawVal.toLowerCase();
    const select = $("rbBoxListSelect");
    const btn = $("viewRbBoxBtn");
    if (!select) return;

    if (!val) {
        if (btn) btn.disabled = !select.value;
        return;
    }

    const digits = val.replace(/\D/g, "");
    let matched = false;

    // 1. Direct text match or digit match against existing options
    for (let i = 0; i < select.options.length; i++) {
        const opt = select.options[i];
        const optVal = opt.value ? opt.value.toLowerCase() : "";
        const optDigits = optVal.replace(/\D/g, "");

        if (optVal && (optVal.includes(val) || (digits && optDigits === digits) || (digits && optDigits.endsWith(digits)))) {
            select.selectedIndex = i;
            if (btn) btn.disabled = false;
            matched = true;
            break;
        }
    }

    // Enable inspection button if user typed any text
    if (!matched && btn && rawVal.trim()) {
        btn.disabled = false;
    }
}

function handleRbBoxSearchKeydown(event) {
    if (event.key === "Enter") {
        event.preventDefault();
        openRbBoxLookupModal();
    }
}

function handleRbBoxSelectChange() {
    const select = $("rbBoxListSelect");
    const input = $("searchRbBoxInput");
    const btn = $("viewRbBoxBtn");
    if (select && select.value) {
        if (input) input.value = select.value;
        if (btn) btn.disabled = false;
    }
}

let currentLookupBox = null;
let currentLookupCount = 0;
let currentLookupPhysicalCount = 0;
let currentLookupScanner = "";
let currentLookupBooks = [];

async function openRbBoxLookupModal() {
    let boxno = n($("rbBoxListSelect")?.value) || n($("searchRbBoxInput")?.value);
    if (!boxno) {
        alert("Please select or type an RB Box number.");
        return;
    }

    // Auto-normalize if user typed bare digits (e.g. "86" -> "RB-0086")
    if (!boxno.toUpperCase().startsWith("RB-")) {
        const digits = boxno.replace(/\D/g, "");
        if (digits) {
            const formatted = "RB-" + digits.padStart(4, "0");
            const match = currentLotBoxes.find(([b]) => b.toUpperCase() === formatted || b.replace(/\D/g, "") === digits);
            if (match) {
                boxno = match[0];
            } else {
                boxno = formatted;
            }
        }
    }

    const modal = $("rbBoxLookupModal");
    if (!modal) return;

    $("lookupModalTitle").textContent = `RB BOX: ${boxno}`;
    $("lookupModalSubtitle").textContent = `${selectedProject || "—"} / Lot: ${selectedLot || "—"}`;
    $("lookupModalTableBody").innerHTML = `<tr><td colspan="4" class="p-4 text-center text-slate-400">Loading box books...</td></tr>`;
    modal.classList.add("show");

    try {
        const { data, error } = await sb
            .from("rebox_packing_list")
            .select("*")
            .eq("boxno", boxno)
            .order("scanned_at", { ascending: true, nullsFirst: false })
            .order("id", { ascending: true });

        if (error) throw error;
        const books = sortBooksFirstScannedFirst(data || []);

        const total = books.length;
        currentLookupBox = boxno;
        currentLookupCount = total;
        currentLookupBooks = books;
        const physicalTotal = books.reduce((sum, b) => sum + getQuantityPart(b), 0);
        currentLookupPhysicalCount = physicalTotal;
        const processable = books.filter(b => n(b.status).toLowerCase() === "processable").length;
        const issues = books.filter(isBookIssue).length;

        const latest = books.slice().sort((a, b) => new Date(b.scanned_at || 0) - new Date(a.scanned_at || 0))[0];
        const scanner = latest?.scanned_by || "—";
        currentLookupScanner = scanner !== "—" ? scanner : "";
        const scannedAt = latest?.scanned_at ? new Date(latest.scanned_at).toLocaleString() : "—";

        $("lookupModalTotal").textContent = total !== physicalTotal ? `${physicalTotal} phys (${total} isbns)` : total;
        $("lookupModalProcessable").textContent = processable;
        $("lookupModalIssues").textContent = issues;
        $("lookupModalScanner").textContent = scanner;
        $("lookupModalDate").textContent = scannedAt;

        if (!books.length) {
            $("lookupModalTableBody").innerHTML = `<tr><td colspan="5" class="p-4 text-center text-slate-400">No books found in this box.</td></tr>`;
            return;
        }

        $("lookupModalTableBody").innerHTML = books.map((b, idx) => {
            const issueText = getBookIssueText(b);
            const hasIssue = Boolean(issueText);
            const issueBadge = hasIssue ? `<div class="text-[11px] text-rose-600 font-bold mt-0.5">🚩 ${escapeHtml(issueText)}</div>` : "";
            const qty = getQuantityPart(b);
            const qtyDisplay = qty > 1
                ? `<span class="qty-part-badge multi-part">📚 ${qty}</span>`
                : `<span class="qty-part-badge">${qty}</span>`;

            return `
                <tr class="hover:bg-slate-50">
                    <td class="p-2.5 text-slate-400 font-medium">${idx + 1}</td>
                    <td class="p-2.5 font-bold text-slate-800 font-mono">${escapeHtml(b.isbn)}</td>
                    <td class="p-2.5 text-slate-600">
                        <div class="font-semibold text-slate-800">${escapeHtml(b.title || "—")}</div>
                        ${b.physical_title ? `<small class="text-amber-700 block">Physical: ${escapeHtml(b.physical_title)}</small>` : ""}
                    </td>
                    <td class="p-2.5 text-center">${qtyDisplay}</td>
                    <td class="p-2.5">
                        <span class="inline-block px-2 py-0.5 rounded text-[10px] font-bold ${hasIssue ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"}">${escapeHtml(b.status || "Processable")}</span>
                        ${issueBadge}
                    </td>
                </tr>
            `;
        }).join("");
    } catch (err) {
        console.error("LOOKUP MODAL ERROR:", err);
        $("lookupModalTableBody").innerHTML = `<tr><td colspan="5" class="p-4 text-center text-rose-500">Failed to load box: ${escapeHtml(err.message)}</td></tr>`;
    }
}

function closeRbBoxLookupModal() {
    const modal = $("rbBoxLookupModal");
    if (modal) modal.classList.remove("show");
}

function printCurrentLookupBox(template = "box") {
    if (!currentLookupBox) return;
    const proj = encodeURIComponent(selectedProject || "");
    const lot = encodeURIComponent(selectedLot || "");
    const box = encodeURIComponent(currentLookupBox || "");
    const qty = encodeURIComponent(currentLookupPhysicalCount || currentLookupCount || "");
    const isbns = encodeURIComponent(currentLookupCount || "");
    const op = encodeURIComponent(currentLookupScanner || "");
    const pScanner = encodeURIComponent(currentScannerHardware || localStorage.getItem("sheeshables_active_category") || localStorage.getItem("sheeshables_active_scanner_hw") || "");
    const pTpl = encodeURIComponent(template);

    if (Array.isArray(currentLookupBooks) && currentLookupBooks.length > 0) {
        try {
            sessionStorage.setItem("sheeshables_print_books", JSON.stringify(currentLookupBooks));
            sessionStorage.setItem("sheeshables_print_box_key", `rebox||${selectedProject || ""}||${selectedLot || ""}||${currentLookupBox}`);
        } catch (e) {
            console.warn("Notice saving lookup books for print station:", e);
        }
    }

    window.open(`print-station.html?source=rebox&project=${proj}&lot=${lot}&box=${box}&qty=${qty}&isbns=${isbns}&operator=${op}&scannerType=${pScanner}&category=${pScanner}&template=${pTpl}`, "_blank");
}

function printCurrentActiveBox(template = "box") {
    const boxNum = currentBox || ($("currentBox") ? $("currentBox").textContent.trim() : "");
    if (!boxNum || boxNum === "NOT ASSIGNED") {
        alert("No active carton assigned yet. Select a lot or scan and close a carton first.");
        return;
    }
    const proj = encodeURIComponent(selectedProject || "");
    const lot = encodeURIComponent(selectedLot || "");
    const box = encodeURIComponent(boxNum);
    const boxBooks = (Array.isArray(scannedBooks) && scannedBooks.length > 0) ? scannedBooks : (currentBoxContents || []);
    const physQty = boxBooks.reduce((sum, b) => sum + (getQuantityPart(b) || 1), 0);
    const isbnQty = boxBooks.length;
    let op = "";
    for (let i = boxBooks.length - 1; i >= 0; i--) {
        const u = boxBooks[i].scanned_by || boxBooks[i].inventory_user;
        if (u && String(u).trim()) {
            op = String(u).trim();
            break;
        }
    }
    if (!op) op = getUserName();
    const pScanner = encodeURIComponent(currentScannerHardware || localStorage.getItem("sheeshables_active_category") || localStorage.getItem("sheeshables_active_scanner_hw") || "");
    const pTpl = encodeURIComponent(template);

    // Save active box contents to sessionStorage for instant print station rendering
    try {
        sessionStorage.setItem("sheeshables_print_books", JSON.stringify(boxBooks));
        sessionStorage.setItem("sheeshables_print_box_key", `rebox||${selectedProject || ""}||${selectedLot || ""}||${boxNum}`);
    } catch (e) {
        console.warn("Notice saving active books for print station:", e);
    }

    window.open(`print-station.html?source=rebox&project=${proj}&lot=${lot}&box=${box}&qty=${physQty}&isbns=${isbnQty}&operator=${encodeURIComponent(op)}&scannerType=${pScanner}&category=${pScanner}&template=${pTpl}`, "_blank");
}

window.printCurrentActiveBox = printCurrentActiveBox;

async function confirmResetActiveBox() {
    if (!selectedProject || !selectedLot) {
        alert("Please select Project and Lot first.");
        return;
    }

    const boxToReset = currentBox;
    if (!boxToReset) {
        if (scannedBooks.length > 0) {
            if (confirm(`Clear all ${scannedBooks.length} unsaved book(s) from current session?`)) {
                scannedBooks = [];
                renderBooks();
                updateCount();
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
        `1. Carton number "${boxToReset}" will be removed from all books inside (boxno = null).\n` +
        `2. All books will return to default "Pending" status.\n` +
        `3. Operator scan tags will be cleared.\n\n` +
        `Proceed with resetting ${boxToReset}?`;

    if (!confirm(confirmMsg)) return;

    try {
        showMessage(`⏳ Resetting ${boxToReset}...`, "success");
        const { error } = await sb
            .from("rebox_packing_list")
            .update({
                boxno: null,
                status: "Pending",
                scanned_by: null,
                scanned_at: null,
                session_id: null,
                updated_at: new Date().toISOString()
            })
            .eq("project", selectedProject)
            .eq("lotno", selectedLot)
            .eq("boxno", boxToReset);

        if (error) {
            console.error("Reset active box error:", error);
            showMessage("Failed to reset carton: " + error.message, "error");
            return;
        }

        currentBox = null;
        scannedBooks = [];
        if ($("currentBox")) {
            $("currentBox").textContent = "NOT ASSIGNED";
            $("currentBox").classList.remove("assigned");
        }
        $("isbnInput").value = "";
        $("isbnInput").disabled = false;
        if ($("openCameraBtn")) $("openCameraBtn").disabled = false;

        renderBooks();
        updateCount();
        updateButtons();
        await loadExistingLotBoxes();

        showMessage(`✅ Successfully reset ${boxToReset}. All books returned to Pending.`, "success");
    } catch (e) {
        console.error("Reset active box error:", e);
        showMessage("Reset error: " + e.message, "error");
    }
}

window.confirmResetActiveBox = confirmResetActiveBox;

function logout() {
    const keys = [
        "userName", "username", "role", "inventoryProject", "inventoryLot",
        "inventoryBox", "endorsementProject", "endorsementLot", "endorsementBox", "endorsementType"
    ];
    keys.forEach(k => localStorage.removeItem(k));
    sessionStorage.removeItem("rebox_session_id");
    window.location.href = "index.html";
}

// Keyboard shortcut listener for multi-part modal
window.addEventListener("keydown", event => {
    const modal = $("multiPartModal");
    if (modal && (modal.classList.contains("show") || modal.classList.contains("active"))) {
        if (event.key === "Enter") {
            event.preventDefault();
            confirmMultiPartComplete(true);
        } else if (event.key === "Escape") {
            event.preventDefault();
            confirmMultiPartComplete(false);
        }
    }
});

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

/* =========================================================
   GLOBAL WINDOW EXPOSURES
========================================================= */
window.handleISBNKeydown = handleISBNKeydown;
window.scanISBN = scanISBN;
window.assignBox = assignBox;
window.startNextBox = startNextBox;
window.goDashboard = goDashboard;
window.logout = logout;
window.openIssueModalById = openIssueModalById;
window.closeIssueModal = closeIssueModal;
window.saveIssue = saveIssue;
window.confirmMultiPartComplete = confirmMultiPartComplete;
window.closeMultiPartModal = closeMultiPartModal;
window.flagIncompleteMultiPart = flagIncompleteMultiPart;
window.getQuantityPart = getQuantityPart;
window.handleRbBoxSearchInput = handleRbBoxSearchInput;
window.handleRbBoxSearchKeydown = handleRbBoxSearchKeydown;
window.handleRbBoxSelectChange = handleRbBoxSelectChange;
window.openRbBoxLookupModal = openRbBoxLookupModal;
window.closeRbBoxLookupModal = closeRbBoxLookupModal;
window.printCurrentLookupBox = printCurrentLookupBox;
window.toggleAudioBeep = toggleAudioBeep;
window.openScannerSelectModal = openScannerSelectModal;
window.closeScannerSelectModal = closeScannerSelectModal;
window.selectScannerHardware = selectScannerHardware;
window.selectBoxCategory = selectBoxCategory;
window.promptScannerSelectionThen = promptScannerSelectionThen;
window.playScanBeep = playScanBeep;

/* =========================================================
   EXTRACT ALL ISBN SHORTCUT CONTROLLER (FEED & LOOKUP)
========================================================= */

function extractCurrentBoxFeedIsbns() {
    const isbns = (scannedBooks || []).map(b => String(b.isbn || "").trim()).filter(Boolean);
    if (!isbns.length) {
        showMessage("No books or ISBNs in the active box to extract.", "warn");
        return;
    }
    openExtractIsbnModalWithData(`Box: ${currentBox || "Active Box"}`, isbns);
}

function extractCurrentLookupIsbns() {
    const isbns = (currentLookupBooks || []).map(b => String(b.isbn || "").trim()).filter(Boolean);
    if (!isbns.length) {
        showMessage("No books or ISBNs found in this box inspection.", "warn");
        return;
    }
    openExtractIsbnModalWithData(`RB Box: ${currentLookupBox || "Box"}`, isbns);
}

function openExtractIsbnModalWithData(title, isbns) {
    const text = isbns.join("\n");
    if ($("extractIsbnModalTitle")) $("extractIsbnModalTitle").textContent = `Extract All ISBN — ${title}`;
    if ($("extractIsbnModalSubtitle")) $("extractIsbnModalSubtitle").textContent = `${selectedProject || ""} / Lot: ${selectedLot || ""} • ${isbns.length} total books`;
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
            showMessage(`📋 Extracted & copied ${isbns.length} ISBNs to clipboard!`, "success");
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
        if (lookupModal && lookupModal.classList.contains("show")) {
            extractCurrentLookupIsbns();
        } else {
            extractCurrentBoxFeedIsbns();
        }
    } else if (e.key === "Escape") {
        closeExtractIsbnModal();
    }
});

window.extractCurrentBoxFeedIsbns = extractCurrentBoxFeedIsbns;
window.extractCurrentLookupIsbns = extractCurrentLookupIsbns;
window.copyExtractedIsbnTextarea = copyExtractedIsbnTextarea;
window.downloadExtractedIsbnTxt = downloadExtractedIsbnTxt;
window.downloadExtractedIsbnCsv = downloadExtractedIsbnCsv;
window.closeExtractIsbnModal = closeExtractIsbnModal;