/* =========================================================
   SHEESHABLES WMS — ITEM TRACKING & MULTI-STATION LOCATOR
   File: js/tracking.js
   Clean, passive multi-station lookup tool (Inventory & Reboxing)
   ========================================================= */

/* State & Cache */
let currentActiveBook = null;
let currentAllProjects = [];
let recentLogsCache = [];
let audioBeepEnabled = localStorage.getItem("sheeshables_tracking_audio_beep") !== "false";
let isSearching = false;

/* DOM Helpers */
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

/* =========================================================
   AUTHENTICATION & USER PROFILE
   ========================================================= */
function currentOperator() {
    return localStorage.getItem("userName") || localStorage.getItem("username") || "Staff";
}

function initUserProfile() {
    const user = currentOperator();
    const userEl = $("userName");
    if (userEl) userEl.textContent = user;
}

function goToDashboard() {
    window.location.href = "dashboard.html";
}

function logout() {
    const keys = [
        "userName", "username", "role", "inventoryProject", "inventoryLot",
        "inventoryBox", "endorsementProject", "endorsementLot", "endorsementBox", "endorsementType"
    ];
    keys.forEach(k => localStorage.removeItem(k));
    sessionStorage.removeItem("rebox_session_id");
    window.location.href = "index.html";
}

/* =========================================================
   AUDIO FEEDBACK (SYNTHETIC WEB AUDIO API OSCILLATOR)
   No external audio files required. Reliable on all browsers.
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
            // Pleasant 880Hz high chime (success)
            osc.type = "sine";
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            gain.gain.setValueAtTime(0.12, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
            osc.start();
            osc.stop(ctx.currentTime + 0.12);
        } else {
            // Low 220Hz buzz tone (not found)
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(220, ctx.currentTime);
            gain.gain.setValueAtTime(0.18, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
            osc.start();
            osc.stop(ctx.currentTime + 0.22);
        }
    } catch (e) {
        // Suppress browser autoplay policy exceptions before gesture
    }
}

function toggleAudioBeep() {
    audioBeepEnabled = !audioBeepEnabled;
    localStorage.setItem("sheeshables_tracking_audio_beep", audioBeepEnabled.toString());
    updateAudioBeepButton();
    if (audioBeepEnabled) {
        playScanBeep(true);
    }
}

function updateAudioBeepButton() {
    const btn = $("audioBeepToggle");
    if (!btn) return;
    if (audioBeepEnabled) {
        btn.innerHTML = `<span>🔊</span> <span class="hidden sm:inline">Sound: ON</span>`;
        btn.className = "inline-flex items-center gap-1.5 bg-blue-700/80 hover:bg-blue-700 px-3 py-1.5 rounded-full text-xs font-bold border border-blue-400/30 transition active:scale-95 text-white";
        btn.title = "Scanner Audio is ON (Click to Mute)";
    } else {
        btn.innerHTML = `<span>🔇</span> <span class="hidden sm:inline">Sound: OFF</span>`;
        btn.className = "inline-flex items-center gap-1.5 bg-slate-700/80 hover:bg-slate-700 px-3 py-1.5 rounded-full text-xs font-bold border border-slate-500/30 transition active:scale-95 text-slate-300";
        btn.title = "Scanner Audio is OFF (Click to Enable)";
    }
}

/* =========================================================
   LIVE STATUS BANNER
   ========================================================= */
let bannerTimer = null;

function showBanner(type, message) {
    const banner = $("scanBanner");
    const bannerText = $("bannerText");
    if (!banner || !bannerText) return;

    if (bannerTimer) {
        clearTimeout(bannerTimer);
        bannerTimer = null;
    }

    let timeoutDuration = 3500;

    if (type === "found") {
        banner.className = "w-full py-3.5 px-6 rounded-2xl mb-6 shadow-sm border font-black text-center text-sm sm:text-base flex items-center justify-center gap-2 transition-all duration-300 bg-emerald-50 border-emerald-300 text-emerald-800 animate-pulse";
        banner.innerHTML = `<span>🎉</span> <span>${escapeHtml(message)}</span>`;
    } else if (type === "notfound") {
        banner.className = "w-full py-3.5 px-6 rounded-2xl mb-6 shadow-sm border font-black text-center text-sm sm:text-base flex items-center justify-center gap-2 transition-all duration-300 bg-rose-50 border-rose-300 text-rose-800";
        banner.innerHTML = `<span>❌</span> <span>${escapeHtml(message)}</span>`;
    } else if (type === "searching") {
        banner.className = "w-full py-3.5 px-6 rounded-2xl mb-6 shadow-sm border font-black text-center text-sm sm:text-base flex items-center justify-center gap-2 transition-all duration-300 bg-amber-50 border-amber-300 text-amber-800";
        banner.innerHTML = `<span>⏳</span> <span>Searching across Tracking Table, Inventory Receiving, and Reboxing stations...</span>`;
        return;
    } else {
        // Ready / Idle State
        banner.className = "w-full py-3.5 px-6 rounded-2xl mb-6 shadow-sm border font-black text-center text-sm sm:text-base flex items-center justify-center gap-2 transition-all duration-300 bg-blue-50 border-blue-200 text-blue-700";
        banner.innerHTML = `<span>⚡</span> <span>SCANNER READY — Scan or enter ISBN/Barcode below</span>`;
        return;
    }

    // Auto-revert back to Ready state
    bannerTimer = setTimeout(() => {
        banner.className = "w-full py-3.5 px-6 rounded-2xl mb-6 shadow-sm border font-black text-center text-sm sm:text-base flex items-center justify-center gap-2 transition-all duration-300 bg-blue-50 border-blue-200 text-blue-700";
        banner.innerHTML = `<span>⚡</span> <span>SCANNER READY — Scan or enter ISBN/Barcode below</span>`;
    }, timeoutDuration);
}

/* =========================================================
   MULTI-STATION RECORD SEARCH (TRACKING TABLE, INVENTORY & REBOXING)
   Queries:
   1. tracking (Tracking Master Table - 4,200+ records)
   2. packing_list (Receiving Inventory)
   3. rebox_packing_list (Reboxing Station)
   ========================================================= */

function isRecordReceived(rec) {
    if (!rec) return false;
    const st = String(rec.status || rec.inventory_status || "").trim().toLowerCase();
    const hasScanDate = Boolean(rec.inventory_date || rec.scanned_at || rec.scanned_date || rec.inventory_user || rec.scanned_by);

    if (st === "pending" || st === "awaiting scan" || st === "not received" || st === "manifest" || st === "unassigned") {
        return false;
    }

    if (hasScanDate) return true;
    if (["processable", "ok for scanning", "completed", "endorsed", "reboxed", "reject unscannable", "hold volume incomplete", "missing book", "mismatch processable"].includes(st) ||
        /counterfeit|duplicate|damaged|unscannable|incorrect/i.test(st)) {
        return true;
    }
    if (st.includes("found in box")) return true;

    return false;
}

function parseTrackingRow(row, rawTerm) {
    const projName = n(row.project) || "Tracking Master";
    let title = n(row.title);
    if (!title || title.toUpperCase() === "#N/A" || title.toLowerCase() === "null") {
        title = `Book Item (${row.isbn || rawTerm})`;
    }

    const st = n(row.status) || "Tracked";
    const lowerSt = st.toLowerCase();
    const isRtv = lowerSt.includes("return to vendor") || lowerSt.includes("rtv");
    const isReject = lowerSt.includes("reject");

    let displayBox = n(row.boxno);
    if (!displayBox || displayBox.toLowerCase() === "null") {
        if (isRtv) {
            displayBox = "RTV / Return to Vendor";
        } else if (lowerSt.includes("for process")) {
            displayBox = "Pending Rebox";
        } else {
            displayBox = "—";
        }
    }

    return {
        source: "tracking",
        station: "🎯 Tracking Master Table",
        stationCode: "tracking",
        isbn: n(row.isbn) || rawTerm,
        title: title,
        project: projName,
        lotno: n(row.lotno) || "—",
        boxno: displayBox,
        status: st,
        operator: "Tracking System",
        timestamp: "",
        issue: (isRtv || isReject) ? st : null,
        isReceived: true,
        hasSpecificBox: Boolean(row.boxno && row.boxno !== "—" && row.boxno.toLowerCase() !== "null"),
        rawRow: row,
        uniqueKey: `tracking_${projName.toLowerCase()}_${n(row.lotno).toLowerCase()}_${n(row.isbn)}`
    };
}

function parsePackingRow(row, rawTerm) {
    const projName = n(row.project) || "Unassigned";
    const isRec = isRecordReceived(row);
    return {
        source: "packing_list",
        station: isRec ? "📦 Inventory Receiving" : "📋 Inbound Manifest (Pending)",
        stationCode: "inventory",
        isbn: row.isbn || rawTerm,
        title: row.title || row.physical_title || `Book Item (${row.isbn || rawTerm})`,
        project: projName,
        lotno: row.lotno || "—",
        boxno: row.boxno || "—",
        status: row.inventory_status || (isRec ? "Processable" : "Pending"),
        operator: row.inventory_user || (isRec ? "Staff" : "—"),
        timestamp: row.inventory_date || row.updated_at || row.created_at || "",
        issue: row.issue_type ? `${row.issue_type}${row.issue_reason ? ': ' + row.issue_reason : ''}` : null,
        isReceived: isRec,
        hasSpecificBox: Boolean(row.boxno && row.boxno !== "—"),
        rawRow: row,
        uniqueKey: `inventory_${projName.toLowerCase()}_${n(row.lotno).toLowerCase()}_${n(row.isbn)}`
    };
}

function parseJournalRow(row, rawTerm) {
    const projName = n(row.project) || "Journal Inventory";
    const rawSt = n(row.inventory_status || row.status || "Pending");
    const isOk = rawSt === "Ok For Scanning" || rawSt === "Processable";
    const hasIssue = /reject|hold|missing|counterfeit|duplicate|damaged|unscannable|incorrect/i.test(rawSt);
    const isRec = isOk || hasIssue;

    return {
        source: "journal_packing_list",
        station: isRec ? "📰 Journal Inventory" : "📰 Journal Inbound (Pending)",
        stationCode: "journal",
        isbn: row.isbn || rawTerm,
        title: row.title || row.journal_name || `Journal Item (${row.isbn || rawTerm})`,
        project: projName,
        lotno: row.lotno || "—",
        boxno: row.boxno || "—",
        status: rawSt,
        operator: row.inventory_user || (isRec ? "Staff" : "—"),
        timestamp: row.inventory_date || row.updated_at || row.created_at || "",
        issue: row.issue_type ? `${row.issue_type}${row.issue_reason ? ': ' + row.issue_reason : ''}` : (hasIssue ? rawSt : null),
        isReceived: isRec,
        hasSpecificBox: Boolean(row.boxno && row.boxno !== "—"),
        rawRow: row,
        uniqueKey: `journal_${projName.toLowerCase()}_${n(row.lotno).toLowerCase()}_${n(row.isbn)}`
    };
}

function parseReboxRow(row, rawTerm) {
    const projName = n(row.project) || "Unassigned";
    const isReboxed = Boolean(n(row.boxno));
    return {
        source: "rebox_packing_list",
        station: isReboxed ? "🔄 Reboxing Station" : "🔄 Reboxing (Pending)",
        stationCode: "rebox",
        isbn: row.isbn || rawTerm,
        title: row.title || row.physical_title || `Book Item (${row.isbn || rawTerm})`,
        project: projName,
        lotno: row.lotno || "—",
        boxno: row.boxno || "—",
        status: row.status || (isReboxed ? "Reboxed" : "Pending"),
        operator: row.scanned_by || (isReboxed ? "Staff" : "—"),
        timestamp: row.scanned_at || row.updated_at || row.created_at || "",
        issue: row.issue_type ? `${row.issue_type}${row.issue_reason ? ': ' + row.issue_reason : ''}` : null,
        isReceived: isReboxed,
        hasSpecificBox: isReboxed,
        rawRow: row,
        uniqueKey: `rebox_${projName.toLowerCase()}_${n(row.lotno).toLowerCase()}_${n(row.isbn)}`
    };
}

function parseJournalReboxRow(row, rawTerm) {
    const projName = n(row.project) || "Unassigned";
    const isReboxed = Boolean(n(row.boxno));
    return {
        source: "journal_rebox_packing_list",
        station: isReboxed ? "📰 Journal Rebox" : "📰 Journal Rebox (Pending)",
        stationCode: "journal_rebox",
        isbn: row.isbn || rawTerm,
        title: row.title || `Journal Item (${row.isbn || rawTerm})`,
        project: projName,
        lotno: row.lotno || "—",
        boxno: row.boxno || "—",
        status: row.status || (isReboxed ? "Ok For Scanning" : "Pending"),
        operator: row.scanned_by || (isReboxed ? "Staff" : "—"),
        timestamp: row.scanned_at || row.updated_at || row.created_at || "",
        issue: row.issue_type ? `${row.issue_type}${row.issue_reason ? ': ' + row.issue_reason : ''}` : null,
        isReceived: isReboxed,
        hasSpecificBox: isReboxed,
        rawRow: row,
        uniqueKey: `journal_rebox_${projName.toLowerCase()}_${n(row.lotno).toLowerCase()}_${n(row.isbn)}`
    };
}

async function searchBookRecord(term) {
    const raw = n(term);
    if (!raw) return null;
    const cleanIsbn = raw.replace(/[-\s]/g, "");

    const foundItems = [];

    // Helper to build queries with dual raw/clean ISBN support
    const buildIsbnQuery = (table) => {
        let q = sb.from(table).select("*");
        if (cleanIsbn && cleanIsbn !== raw) {
            return q.or(`isbn.eq.${raw},isbn.eq.${cleanIsbn}`);
        }
        return q.eq("isbn", raw);
    };

    // 1. Concurrently query Tracking Master Table, Inventory Receiving, Journal Inventory, and Reboxing Station
    try {
        const [trackingRes, packingRes, journalRes, reboxRes, journalReboxRes] = await Promise.all([
            buildIsbnQuery("tracking").limit(50),
            buildIsbnQuery("packing_list").limit(50),
            buildIsbnQuery("journal_packing_list").limit(50),
            buildIsbnQuery("rebox_packing_list").limit(50),
            buildIsbnQuery("journal_rebox_packing_list").limit(50)
        ]);

        if (!trackingRes.error && trackingRes.data && trackingRes.data.length > 0) {
            trackingRes.data.forEach(row => foundItems.push(parseTrackingRow(row, raw)));
        }

        if (!packingRes.error && packingRes.data && packingRes.data.length > 0) {
            packingRes.data.forEach(row => foundItems.push(parsePackingRow(row, raw)));
        }

        if (!journalRes.error && journalRes.data && journalRes.data.length > 0) {
            journalRes.data.forEach(row => foundItems.push(parseJournalRow(row, raw)));
        }

        if (!reboxRes.error && reboxRes.data && reboxRes.data.length > 0) {
            reboxRes.data.forEach(row => foundItems.push(parseReboxRow(row, raw)));
        }

        if (!journalReboxRes.error && journalReboxRes.data && journalReboxRes.data.length > 0) {
            journalReboxRes.data.forEach(row => foundItems.push(parseJournalReboxRow(row, raw)));
        }
    } catch (e) {
        console.warn("Concurrent multi-station search warning:", e);
    }

    // 2. Fallback: Partial ISBN search if nothing matched exactly and query has at least 7 chars
    if (foundItems.length === 0 && cleanIsbn.length >= 7) {
        try {
            const [tPart, pPart, jPart, rPart, jrPart] = await Promise.all([
                sb.from("tracking").select("*").ilike("isbn", `%${cleanIsbn}%`).limit(20),
                sb.from("packing_list").select("*").ilike("isbn", `%${cleanIsbn}%`).limit(20),
                sb.from("journal_packing_list").select("*").ilike("isbn", `%${cleanIsbn}%`).limit(20),
                sb.from("rebox_packing_list").select("*").ilike("isbn", `%${cleanIsbn}%`).limit(20),
                sb.from("journal_rebox_packing_list").select("*").ilike("isbn", `%${cleanIsbn}%`).limit(20)
            ]);

            if (!tPart.error && tPart.data) {
                tPart.data.forEach(row => foundItems.push(parseTrackingRow(row, raw)));
            }
            if (!pPart.error && pPart.data) {
                pPart.data.forEach(row => foundItems.push(parsePackingRow(row, raw)));
            }
            if (!jPart.error && jPart.data) {
                jPart.data.forEach(row => foundItems.push(parseJournalRow(row, raw)));
            }
            if (!rPart.error && rPart.data) {
                rPart.data.forEach(row => foundItems.push(parseReboxRow(row, raw)));
            }
            if (!jrPart.error && jrPart.data) {
                jrPart.data.forEach(row => foundItems.push(parseJournalReboxRow(row, raw)));
            }
        } catch (e) {
            console.warn("Partial ISBN lookup warning:", e);
        }
    }

    // 3. Fallback: Title text search if input looks like a title (contains letters, >= 3 chars)
    if (foundItems.length === 0 && raw.length >= 3 && isNaN(Number(cleanIsbn))) {
        try {
            const [tTitle, pTitle, jTitle, jrTitle] = await Promise.all([
                sb.from("tracking").select("*").ilike("title", `%${raw}%`).limit(20),
                sb.from("packing_list").select("*").ilike("title", `%${raw}%`).limit(20),
                sb.from("journal_packing_list").select("*").ilike("title", `%${raw}%`).limit(20),
                sb.from("journal_rebox_packing_list").select("*").ilike("title", `%${raw}%`).limit(20)
            ]);

            if (!tTitle.error && tTitle.data) {
                tTitle.data.forEach(row => foundItems.push(parseTrackingRow(row, raw)));
            }
            if (!pTitle.error && pTitle.data) {
                pTitle.data.forEach(row => foundItems.push(parsePackingRow(row, raw)));
            }
            if (!jTitle.error && jTitle.data) {
                jTitle.data.forEach(row => foundItems.push(parseJournalRow(row, raw)));
            }
            if (!jrTitle.error && jrTitle.data) {
                jrTitle.data.forEach(row => foundItems.push(parseJournalReboxRow(row, raw)));
            }
        } catch (e) {
            console.warn("Title lookup warning:", e);
        }
    }

    if (foundItems.length === 0) return null;

    // Cross-enhance titles: if any record has a genuine descriptive title, apply it to all items
    const genuineTitle = foundItems.find(it => {
        const t = n(it.title);
        return t && !t.startsWith("Book Item (") && t.toUpperCase() !== "#N/A" && t.toLowerCase() !== "null";
    })?.title;

    if (genuineTitle) {
        foundItems.forEach(it => {
            const t = n(it.title);
            if (!t || t.startsWith("Book Item (") || t.toUpperCase() === "#N/A" || t.toLowerCase() === "null") {
                it.title = genuineTitle;
            }
        });
    }

    // Deduplicate while preserving distinct stations/projects
    const uniqueMap = new Map();
    foundItems.forEach(item => {
        if (!uniqueMap.has(item.uniqueKey)) {
            uniqueMap.set(item.uniqueKey, item);
        }
    });

    const allProjects = Array.from(uniqueMap.values());

    // Selection priority:
    // 1. Items with physical carton assigned (e.g. reboxed)
    // 2. Official Tracking Table entries
    // 3. Inventory received items
    // 4. Any first record
    let defaultBook = allProjects.find(p => p.hasSpecificBox) ||
                      allProjects.find(p => p.source === "tracking") ||
                      allProjects.find(p => p.isReceived) ||
                      allProjects[0];

    return {
        book: defaultBook,
        allProjects: allProjects
    };
}

/* =========================================================
   UI SPEC SHEET RENDERING
   ========================================================= */
function renderBookDetails(book, allProjects = []) {
    currentActiveBook = book;
    if (allProjects && allProjects.length > 0) currentAllProjects = allProjects;

    const emptyState = $("detailsEmptyState");
    const filledState = $("detailsFilledState");
    const actionsBar = $("detailsActionsBar");

    if (emptyState) emptyState.classList.add("hidden");
    if (filledState) filledState.classList.remove("hidden");
    if (actionsBar) actionsBar.classList.remove("hidden");

    // Render Multi-Project Switcher Pills if item exists in multiple projects
    renderMultiProjectSwitcher(currentAllProjects, book);

    // Populate Spec Fields
    if ($("title")) $("title").textContent = book.title || "Untitled";
    if ($("isbn")) $("isbn").textContent = book.isbn || "—";
    if ($("stationName")) $("stationName").textContent = book.station || "—";
    if ($("boxno")) $("boxno").textContent = book.boxno || "—";
    if ($("project")) $("project").textContent = book.project || "—";
    if ($("lotno")) $("lotno").textContent = book.lotno || "—";
    if ($("operatorName")) $("operatorName").textContent = book.operator || "—";

    // Status Badge Styling
    const statusEl = $("status");
    if (statusEl) {
        const st = book.status || "—";
        statusEl.textContent = st;
        const lower = st.toLowerCase();
        if (lower.includes("reject") || lower.includes("missing") || lower.includes("mismatch") || lower.includes("return") || lower.includes("rtv") || lower.includes("vendor") || lower.includes("counterfeit") || lower.includes("duplicate") || lower.includes("damaged") || lower.includes("unscannable") || lower.includes("incorrect")) {
            statusEl.className = "text-xs sm:text-sm font-black text-rose-600 block mt-0.5";
        } else if (lower.includes("hold") || lower.includes("pending")) {
            statusEl.className = "text-xs sm:text-sm font-black text-amber-600 block mt-0.5";
        } else if (lower.includes("endorsed") || lower.includes("completed") || lower.includes("reboxed")) {
            statusEl.className = "text-xs sm:text-sm font-black text-blue-600 block mt-0.5";
        } else if (lower.includes("for process") || lower.includes("processable") || lower.includes("ok for scanning")) {
            statusEl.className = "text-xs sm:text-sm font-black text-emerald-600 block mt-0.5";
        } else {
            statusEl.className = "text-xs sm:text-sm font-black text-slate-700 block mt-0.5";
        }
    }

    // Warehouse Station Header Pill
    const stationContainer = $("stationPillContainer");
    if (stationContainer) {
        let pillClass = "bg-blue-100 text-blue-800 border-blue-200";
        if (book.stationCode === "rebox") {
            pillClass = "bg-purple-100 text-purple-800 border-purple-200";
        } else if (book.stationCode === "tracking") {
            pillClass = "bg-emerald-100 text-emerald-800 border-emerald-200";
        }
        stationContainer.innerHTML = `
            <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black border ${pillClass}">
                ${escapeHtml(book.station)}
            </span>
        `;
    }

    // Issues Box
    const issueBox = $("itemIssueBox");
    const issueText = $("itemIssueText");
    if (issueBox && issueText) {
        if (book.issue) {
            issueText.textContent = book.issue;
            issueBox.classList.remove("hidden");
        } else {
            issueBox.classList.add("hidden");
        }
    }

    // Timestamp
    if ($("lastLookupTime")) {
        const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        $("lastLookupTime").textContent = `Verified at ${timeStr}`;
    }
}

/* Multi-Project Switcher Pills */
function renderMultiProjectSwitcher(allProjects, activeBook) {
    const container = $("multiProjectSwitcherContainer");
    if (!container) return;

    if (!allProjects || allProjects.length <= 1) {
        container.innerHTML = "";
        container.classList.add("hidden");
        return;
    }

    container.classList.remove("hidden");

    const buttonsHtml = allProjects.map(p => {
        const isCurrent = activeBook && (activeBook.uniqueKey === p.uniqueKey || (activeBook.source === p.source && activeBook.project === p.project));
        const activeClass = isCurrent
            ? "bg-blue-600 text-white shadow-sm font-black border-blue-600"
            : "bg-white text-slate-700 hover:bg-slate-100 border-slate-300 font-bold";

        let icon = "📦";
        if (p.source === "tracking") icon = "🎯";
        else if (p.source === "rebox_packing_list") icon = "🔄";

        return `
            <button type="button" onclick="switchProjectSpec('${escapeHtml(p.uniqueKey)}')" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs transition active:scale-95 ${activeClass}">
                <span>${icon} ${escapeHtml(p.project)}</span>
                <span class="text-[10px] opacity-80">(${escapeHtml(p.station)})</span>
            </button>
        `;
    }).join("");

    container.innerHTML = `
        <div class="bg-slate-50 border border-slate-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex items-center gap-2">
                <span class="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1">
                    <span>📂</span> Found in ${allProjects.length} Records / Stations:
                </span>
            </div>
            <div class="flex flex-wrap items-center gap-2">
                ${buttonsHtml}
            </div>
        </div>
    `;
}

function switchProjectSpec(key) {
    if (!currentAllProjects || currentAllProjects.length === 0) return;
    const target = currentAllProjects.find(p => p.uniqueKey === key || p.project.toLowerCase() === key.toLowerCase());
    if (target) {
        renderBookDetails(target, currentAllProjects);
    }
}

function clearBookDetails() {
    currentActiveBook = null;
    currentAllProjects = [];

    const emptyState = $("detailsEmptyState");
    const filledState = $("detailsFilledState");
    const actionsBar = $("detailsActionsBar");

    if (emptyState) emptyState.classList.remove("hidden");
    if (filledState) filledState.classList.add("hidden");
    if (actionsBar) actionsBar.classList.add("hidden");

    const switcherContainer = $("multiProjectSwitcherContainer");
    if (switcherContainer) {
        switcherContainer.innerHTML = "";
        switcherContainer.classList.add("hidden");
    }

    if ($("title")) $("title").textContent = "—";
    if ($("isbn")) $("isbn").textContent = "—";
    if ($("stationName")) $("stationName").textContent = "—";
    if ($("boxno")) $("boxno").textContent = "—";
    if ($("status")) $("status").textContent = "—";
    if ($("project")) $("project").textContent = "—";
    if ($("lotno")) $("lotno").textContent = "—";
    if ($("operatorName")) $("operatorName").textContent = "—";

    const issueBox = $("itemIssueBox");
    if (issueBox) issueBox.classList.add("hidden");

    const stationContainer = $("stationPillContainer");
    if (stationContainer) {
        stationContainer.innerHTML = `
            <span class="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-slate-100 text-slate-600 border border-slate-200">
                Awaiting Scan
            </span>
        `;
    }
}

/* =========================================================
   SEARCH EXECUTION CONTROLLER
   ========================================================= */
async function searchBook(providedTerm = null) {
    if (isSearching) return;

    const input = $("isbnInput");
    const term = n(providedTerm !== null ? providedTerm : (input ? input.value : ""));

    if (!term) {
        if (input) {
            input.focus();
            input.classList.add("ring-4", "ring-amber-200");
            setTimeout(() => input.classList.remove("ring-4", "ring-amber-200"), 1000);
        }
        return;
    }

    isSearching = true;
    showBanner("searching");

    try {
        const result = await searchBookRecord(term);

        if (result && result.book) {
            const book = result.book;
            const allProjects = result.allProjects;

            playScanBeep(true);
            renderBookDetails(book, allProjects);

            const locationDescriptor = (book.boxno && book.boxno !== "—" && book.boxno !== "null") 
                ? `Box ${book.boxno}` 
                : (book.lotno && book.lotno !== "—" ? `Lot ${book.lotno}` : book.status);

            showBanner("found", `FOUND: "${book.title}" • ${locationDescriptor} (${book.station})`);

            // Log to search_logs
            await saveSearchLog(
                book.isbn,
                book.title,
                book.project,
                book.status,
                true
            );

            // Trigger clean modal celebration
            openFoundModal(book);
        } else {
            // Not Found Case
            playScanBeep(false);
            clearBookDetails();
            showBanner("notfound", `NOT FOUND: No record matched "${term}" in Tracking or Stations`);

            // Log not found to search_logs
            await saveSearchLog(
                term,
                "",
                "",
                "Not Found",
                false
            );
        }
    } catch (err) {
        console.error("Search error:", err);
        showBanner("notfound", `Error searching database: ${err.message || err}`);
    } finally {
        isSearching = false;
        await loadSessionMetrics();
        if (input) {
            input.value = "";
            input.focus();
        }
    }
}

/* Fast input clear */
function clearSearchInput() {
    const input = $("isbnInput");
    if (input) {
        input.value = "";
        input.focus();
    }
}

/* Reset scanner */
function resetScanner() {
    clearSearchInput();
    showBanner("ready");
}

/* Quick lookup for history table */
function quickLookup(isbn) {
    if (!isbn) return;
    const input = $("isbnInput");
    if (input) input.value = isbn;
    searchBook(isbn);
}

/* =========================================================
   FOUND MODAL POPUP
   ========================================================= */
let modalAutoCloseTimer = null;

function openFoundModal(book) {
    const modal = $("foundModal");
    const msg = $("modalFoundMsg");
    if (!modal) return;

    if (msg) {
        const boxLabel = (book.boxno && book.boxno !== "—" && book.boxno !== "null") 
            ? `Box ${escapeHtml(book.boxno)}` 
            : (book.lotno && book.lotno !== "—" ? `Lot ${escapeHtml(book.lotno)}` : escapeHtml(book.status));

        msg.innerHTML = `
            <strong class="text-slate-900 text-sm block mb-1">${escapeHtml(book.title)}</strong>
            <div class="text-xs text-blue-700 font-extrabold mt-1">${boxLabel} • ${escapeHtml(book.station)}</div>
            <div class="text-[11px] text-slate-500 font-semibold mt-1">Project: ${escapeHtml(book.project)} | Lot: ${escapeHtml(book.lotno || '—')} | Status: ${escapeHtml(book.status || '—')}</div>
        `;
    }

    modal.classList.remove("hidden");

    if (modalAutoCloseTimer) clearTimeout(modalAutoCloseTimer);
    modalAutoCloseTimer = setTimeout(() => {
        closeFoundModal();
    }, 2800);
}

function closeFoundModal() {
    const modal = $("foundModal");
    if (modal) modal.classList.add("hidden");
    if (modalAutoCloseTimer) {
        clearTimeout(modalAutoCloseTimer);
        modalAutoCloseTimer = null;
    }
    const input = $("isbnInput");
    if (input) input.focus();
}

/* =========================================================
   SESSION METRICS & KPI COUNTERS
   ========================================================= */
async function loadSessionMetrics() {
    const operator = currentOperator();
    const today = new Date().toISOString().split("T")[0];
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];

    try {
        const { data, error } = await sb
            .from("search_logs")
            .select("found")
            .eq("user_name", operator)
            .gte("searched_at", today)
            .lt("searched_at", tomorrow);

        if (error) {
            console.warn("Metrics load error:", error);
            return;
        }

        const logs = data || [];
        const total = logs.length;
        const foundCount = logs.filter(l => l.found === true).length;
        const notFoundCount = total - foundCount;
        const successRate = total > 0 ? Math.round((foundCount / total) * 100) : 100;

        if ($("sessionCount")) $("sessionCount").textContent = total.toLocaleString();
        if ($("foundCountDisplay")) $("foundCountDisplay").textContent = foundCount.toLocaleString();
        if ($("notFoundCountDisplay")) $("notFoundCountDisplay").textContent = notFoundCount.toLocaleString();
        if ($("successRateDisplay")) $("successRateDisplay").textContent = `${successRate}%`;
    } catch (e) {
        console.warn("loadSessionMetrics exception:", e);
    }
}

/* =========================================================
   HISTORY & ACTIVITY LOG
   ========================================================= */
async function saveSearchLog(isbn, title, project, status, found) {
    try {
        const { error } = await sb
            .from("search_logs")
            .insert({
                user_name: currentOperator(),
                isbn: isbn,
                title: title || "",
                project: project || "",
                status: status || "",
                found: !!found,
                searched_at: new Date().toISOString()
            });

        if (error) {
            console.error("Save search log error:", error);
        }
    } catch (e) {
        console.warn("saveSearchLog exception:", e);
    }

    await loadHistory();
}

async function loadHistory() {
    const operator = currentOperator();
    const historyTbody = $("history");
    if (!historyTbody) return;

    try {
        const { data, error } = await sb
            .from("search_logs")
            .select("*")
            .eq("user_name", operator)
            .order("searched_at", { ascending: false })
            .limit(25);

        if (error) {
            console.error("History query error:", error);
            historyTbody.innerHTML = `
                <tr>
                    <td colspan="7" class="text-center py-6 text-rose-500 font-bold">
                        Failed to load search logs: ${escapeHtml(error.message)}
                    </td>
                </tr>
            `;
            return;
        }

        recentLogsCache = data || [];

        if (recentLogsCache.length === 0) {
            historyTbody.innerHTML = `
                <tr>
                    <td colspan="7" class="text-center py-10 text-slate-400 font-semibold">
                        No recent scans logged today. Ready for your first item scan!
                    </td>
                </tr>
            `;
            return;
        }

        let html = "";
        recentLogsCache.forEach((item, index) => {
            const isFound = item.found === true;
            const statusBadgeClass = isFound ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-rose-50 text-rose-700 border-rose-200";

            html += `
                <tr class="hover:bg-slate-50/80 transition-colors">
                    <td class="py-3 px-3.5 text-center font-bold text-slate-400 text-[11px]">${index + 1}</td>
                    <td class="py-3 px-3.5 font-mono font-bold text-slate-900">${escapeHtml(item.isbn)}</td>
                    <td class="py-3 px-3.5 max-w-[240px] truncate font-semibold text-slate-800" title="${escapeHtml(item.title || '—')}">
                        ${escapeHtml(item.title || "—")}
                    </td>
                    <td class="py-3 px-3.5 text-slate-600 font-medium">
                        ${escapeHtml(item.project || "—")}
                    </td>
                    <td class="py-3 px-3.5">
                        <span class="inline-block px-2 py-0.5 rounded text-[10px] font-bold ${statusBadgeClass} border">
                            ${escapeHtml(item.status || (isFound ? "Found" : "Not Found"))}
                        </span>
                    </td>
                    <td class="py-3 px-3.5 text-center font-black">
                        ${isFound ? '<span class="text-emerald-600 text-xs">🟢 FOUND</span>' : '<span class="text-rose-600 text-xs">❌ NOT FOUND</span>'}
                    </td>
                    <td class="py-3 px-3.5 text-right">
                        <button type="button" onclick="quickLookup('${escapeHtml(item.isbn)}')" class="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg font-bold text-[11px] transition active:scale-95" title="Re-inspect this item">
                            <span>🔍 Inspect</span>
                        </button>
                    </td>
                </tr>
            `;
        });

        historyTbody.innerHTML = html;
    } catch (e) {
        console.error("loadHistory exception:", e);
    }
}

/* =========================================================
   EXPORT ACTIVITY HISTORY AS CSV
   ========================================================= */
function exportHistoryCSV() {
    if (!recentLogsCache || recentLogsCache.length === 0) {
        alert("No recent scan history available to export.");
        return;
    }

    const headers = ["Index", "Searched At", "ISBN", "Title", "Project", "Status", "Result", "Operator"];
    const rows = recentLogsCache.map((item, index) => [
        index + 1,
        item.searched_at ? new Date(item.searched_at).toLocaleString() : "",
        item.isbn || "",
        (item.title || "").replace(/"/g, '""'),
        item.project || "",
        item.status || "",
        item.found ? "FOUND" : "NOT FOUND",
        item.user_name || currentOperator()
    ]);

    let csvContent = headers.join(",") + "\n";
    rows.forEach(row => {
        csvContent += row.map(cell => `"${cell}"`).join(",") + "\n";
    });

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const todayStr = new Date().toISOString().split("T")[0];
    link.setAttribute("href", url);
    link.setAttribute("download", `Sheeshables_Tracking_Log_${todayStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

/* =========================================================
   CLIPBOARD UTILITIES
   ========================================================= */
async function copyIsbnToClipboard() {
    const isbnVal = $("isbn") ? $("isbn").textContent.trim() : "";
    if (!isbnVal || isbnVal === "—") return;

    try {
        await navigator.clipboard.writeText(isbnVal);
        showBanner("found", `📋 Copied ISBN: ${isbnVal}`);
    } catch (e) {
        // Fallback for older browsers
        const temp = document.createElement("input");
        temp.value = isbnVal;
        document.body.appendChild(temp);
        temp.select();
        document.execCommand("copy");
        document.body.removeChild(temp);
        showBanner("found", `📋 Copied ISBN: ${isbnVal}`);
    }
}

async function copyFullLocationInfo() {
    if (!currentActiveBook) {
        alert("No item is currently loaded.");
        return;
    }

    const b = currentActiveBook;
    const summary = [
        `Book: ${b.title}`,
        `ISBN: ${b.isbn}`,
        `Station: ${b.station}`,
        `Box #: ${b.boxno}`,
        `Status: ${b.status}`,
        `Project: ${b.project}`,
        `Lot: ${b.lotno}`,
        `Operator: ${b.operator}`
    ].join("\n");

    try {
        await navigator.clipboard.writeText(summary);
        showBanner("found", `📋 Full location details copied to clipboard!`);
    } catch (e) {
        prompt("Copy location info below:", summary);
    }
}

/* =========================================================
   TRACKING TABLE STATUS & RECORD COUNT BADGE
   ========================================================= */
async function checkTrackingTableStatus() {
    const badge = $("trackingRecordCount");
    if (!badge) return;

    try {
        const { count, error } = await sb
            .from("tracking")
            .select("isbn", { count: "exact", head: true });

        if (!error && typeof count === "number") {
            badge.textContent = `🎯 ${count.toLocaleString()} Records Active`;
            badge.className = "text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200";
            badge.title = `Tracking Master Table has ${count.toLocaleString()} verified records ready for lookup`;
        } else {
            badge.textContent = `🎯 Tracking Connected`;
        }
    } catch (e) {
        console.warn("Tracking table status check:", e);
        badge.textContent = `🎯 Tracking Connected`;
    }
}

/* =========================================================
   LIFECYCLE INITIALIZATION
   ========================================================= */
document.addEventListener("DOMContentLoaded", async () => {
    initUserProfile();
    updateAudioBeepButton();

    // Verify Tracking Table connection & record count
    checkTrackingTableStatus();

    const input = $("isbnInput");
    if (input) {
        input.focus();
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                searchBook();
            }
        });
    }

    // Escape key closes modal
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            closeFoundModal();
        }
    });

    // Auto-focus input on background clicks (when not clicking buttons/inputs/tables)
    document.addEventListener("click", (e) => {
        const target = e.target;
        if (!target.closest("button") && !target.closest("input") && !target.closest("table") && !target.closest("#foundModal")) {
            if (input) input.focus();
        }
    });

    // Initial data hydration
    await loadSessionMetrics();
    await loadHistory();
});

/* =========================================================
   EXPOSE GLOBALS TO WINDOW (HTML onclick Handlers)
   ========================================================= */
window.searchBook = searchBook;
window.clearSearchInput = clearSearchInput;
window.resetScanner = resetScanner;
window.quickLookup = quickLookup;
window.toggleAudioBeep = toggleAudioBeep;
window.closeFoundModal = closeFoundModal;
window.copyIsbnToClipboard = copyIsbnToClipboard;
window.copyFullLocationInfo = copyFullLocationInfo;
window.exportHistoryCSV = exportHistoryCSV;
window.loadHistory = loadHistory;
window.goToDashboard = goToDashboard;
window.logout = logout;
window.switchProjectSpec = switchProjectSpec;
window.checkTrackingTableStatus = checkTrackingTableStatus;