/* =========================================================
   SHEESHABLES WMS — ADMIN RESETS & OPERATIONS CONTROL (JS)
   File: js/admin-resets.js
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

/* =========================================================
   ADMIN AUTH CHECK & PROFILE
   ========================================================= */
function adminOnly() {
    const role = (localStorage.getItem("role") || "").trim().toLowerCase();
    if (role !== "admin") {
        alert("⛔ Access Denied\n\nAdministrator privileges are required to access this terminal.");
        window.location.href = "dashboard.html";
        return false;
    }
    return true;
}

function userName() {
    return localStorage.getItem("userName") || localStorage.getItem("username") || "Admin";
}

function goDashboard() {
    window.location.href = "admin-dashboard.html";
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
   SUPABASE PAGINATION (PAGED FETCH ALL)
   ========================================================= */
async function fetchAllRows(table, select = "*", filters = [], orderColumn = null) {
    const pageSize = 1000;
    let allRows = [];
    let from = 0;

    while (true) {
        let query = sb
            .from(table)
            .select(select)
            .range(from, from + pageSize - 1);

        for (const f of filters) {
            if (f.type === "eq") {
                query = query.eq(f.column, f.value);
            } else if (f.type === "not") {
                query = query.not(f.column, f.operator, f.value);
            }
        }

        if (orderColumn) {
            query = query.order(orderColumn, { ascending: true });
        }

        const { data, error } = await query;
        if (error) throw error;

        const rows = data || [];
        allRows.push(...rows);

        if (rows.length < pageSize) break;
        from += pageSize;
    }

    return allRows;
}

/* =========================================================
   PAGE INITIALIZATION
   ========================================================= */
document.addEventListener("DOMContentLoaded", async () => {
    if (!adminOnly()) return;

    const userEl = $("userName");
    if (userEl) userEl.textContent = userName();

    await refreshAllResetData();
});

async function refreshAllResetData() {
    await Promise.all([
        loadReboxProjects(),
        loadInvProjects()
    ]);
}

/* =========================================================================
   MODULE 1: REBOXING RESETS & CARTON MANAGEMENT
   ========================================================================= */

let activeReboxSource = "book"; // "book" | "journal"
let activeInvSource = "book"; // "book" | "journal"

function getReboxTableName() {
    return activeReboxSource === "journal" ? "journal_rebox_packing_list" : "rebox_packing_list";
}

function getInvTableName() {
    return activeInvSource === "journal" ? "journal_packing_list" : "packing_list";
}

async function setReboxResetSource(source) {
    if (activeReboxSource === source) return;
    activeReboxSource = source;

    const bookBtn = $("reboxSourceBookBtn");
    const journalBtn = $("reboxSourceJournalBtn");

    if (source === "journal") {
        if (bookBtn) {
            bookBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold transition bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer";
        }
        if (journalBtn) {
            journalBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold transition bg-amber-600 text-white shadow-xs cursor-pointer";
        }
    } else {
        if (bookBtn) {
            bookBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold transition bg-amber-600 text-white shadow-xs cursor-pointer";
        }
        if (journalBtn) {
            journalBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold transition bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer";
        }
    }

    activeReboxBox = "";
    await loadReboxProjects();
}

async function setInvResetSource(source) {
    if (activeInvSource === source) return;
    activeInvSource = source;

    const bookBtn = $("invSourceBookBtn");
    const journalBtn = $("invSourceJournalBtn");

    if (source === "journal") {
        if (bookBtn) {
            bookBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold transition bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer";
        }
        if (journalBtn) {
            journalBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold transition bg-blue-600 text-white shadow-xs cursor-pointer";
        }
    } else {
        if (bookBtn) {
            bookBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold transition bg-blue-600 text-white shadow-xs cursor-pointer";
        }
        if (journalBtn) {
            journalBtn.className = "px-3 py-1.5 rounded-xl text-xs font-bold transition bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer";
        }
    }

    await loadInvProjects();
}

let activeReboxBox = "";
let currentCartonBooks = [];
let currentPendingBooks = [];
let audioBeepEnabled = true;

/* Synthetic Web Audio API Beep */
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
        // audio context blocked until gesture
    }
}

async function loadReboxProjects() {
    const select = $("reboxProjectSelect");
    const lotSelect = $("reboxLotSelect");
    const boxSelect = $("reboxBoxSelect");

    if (select) {
        select.disabled = true;
        select.innerHTML = `<option value="">Loading Projects...</option>`;
    }
    if (lotSelect) {
        lotSelect.disabled = true;
        lotSelect.innerHTML = `<option value="">Select Lot</option>`;
    }
    if (boxSelect) {
        boxSelect.disabled = true;
        boxSelect.innerHTML = `<option value="">Select RB Box</option>`;
    }
    activeReboxBox = "";
    updateReboxSelectionInfo();

    try {
        const rows = await fetchAllRows(getReboxTableName(), "project");
        const projects = [...new Set(rows.map(r => n(r.project)).filter(Boolean))];
        projects.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

        if (select) {
            select.innerHTML = `<option value="">Select Project</option>`;
            projects.forEach(p => select.add(new Option(p, p)));
            select.disabled = projects.length === 0;
            if (projects.length === 0) {
                select.innerHTML = `<option value="">No ${activeReboxSource === 'journal' ? 'Journal' : 'Rebox'} projects found</option>`;
            }
        }
    } catch (e) {
        console.error("LOAD REBOX PROJECTS ERROR:", e);
        showReboxStatus(`❌ Error loading rebox projects: ${e.message}`, "bad");
    }
}

async function loadReboxLots() {
    const project = n($("reboxProjectSelect")?.value);
    const lotSelect = $("reboxLotSelect");
    const boxSelect = $("reboxBoxSelect");

    if (lotSelect) {
        lotSelect.disabled = true;
        lotSelect.innerHTML = `<option value="">Select Lot</option>`;
    }
    if (boxSelect) {
        boxSelect.disabled = true;
        boxSelect.innerHTML = `<option value="">Select RB Box</option>`;
    }
    activeReboxBox = "";
    updateReboxSelectionInfo();

    if (!project) return;

    try {
        const rows = await fetchAllRows(
            getReboxTableName(),
            "lotno",
            [{ type: "eq", column: "project", value: project }]
        );

        const lots = [...new Set(rows.map(r => n(r.lotno)).filter(Boolean))];
        lots.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

        if (lotSelect) {
            lotSelect.innerHTML = `<option value="">Select Lot</option>`;
            lots.forEach(l => lotSelect.add(new Option(l, l)));
            lotSelect.disabled = lots.length === 0;
        }
    } catch (e) {
        console.error("LOAD REBOX LOTS ERROR:", e);
        showReboxStatus(`❌ Error loading rebox lots: ${e.message}`, "bad");
    }
}

async function loadReboxBoxes() {
    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);
    const boxSelect = $("reboxBoxSelect");

    if (boxSelect) {
        boxSelect.disabled = true;
        boxSelect.innerHTML = `<option value="">Select RB Box</option>`;
    }
    activeReboxBox = "";
    updateReboxSelectionInfo();

    if (!project || !lot) return;

    try {
        // 1. Fetch assigned boxes
        const rows = await fetchAllRows(
            getReboxTableName(),
            "boxno",
            [
                { type: "eq", column: "project", value: project },
                { type: "eq", column: "lotno", value: lot },
                { type: "not", column: "boxno", operator: "is", value: null }
            ]
        );

        const boxCounts = new Map();
        rows.forEach(r => {
            const b = n(r.boxno);
            if (b) boxCounts.set(b, (boxCounts.get(b) || 0) + 1);
        });

        // Sort descending: latest box number appears at the TOP of the dropdown
        const boxes = [...boxCounts.keys()].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

        // 2. Count pending unassigned items in this lot
        const { count: pendingCount } = await sb
            .from(getReboxTableName())
            .select("id", { count: "exact", head: true })
            .eq("project", project)
            .eq("lotno", lot)
            .is("boxno", null);

        const itemWord = activeReboxSource === "journal" ? "journals" : "books";

        if (boxSelect) {
            boxSelect.innerHTML = `<option value="">Select RB Box</option>`;

            // Option to enter any custom or reset box
            const customLabel = (pendingCount && pendingCount > 0)
                ? `➕ Enter Target RB Box (e.g. RB-0001, ${pendingCount} pending ${itemWord})...`
                : `➕ Enter Target RB Box (e.g. RB-0001)...`;
            boxSelect.add(new Option(customLabel, "__CUSTOM__"));

            boxes.forEach(b => {
                const count = boxCounts.get(b) || 0;
                boxSelect.add(new Option(`${b} (${count} ${itemWord})`, b));
            });

            boxSelect.disabled = false;
        }
    } catch (e) {
        console.error("LOAD REBOX BOXES ERROR:", e);
        showReboxStatus(`❌ Error loading RB boxes: ${e.message}`, "bad");
    }
}

function handleReboxBoxSelectChange() {
    const boxSelect = $("reboxBoxSelect");
    const val = n(boxSelect?.value);
    const customDrawer = $("reboxCustomBoxContainer");

    if (val === "__CUSTOM__") {
        if (customDrawer) customDrawer.classList.remove("hidden");
        const input = $("reboxCustomBoxInput");
        if (input) {
            if (!input.value.trim()) input.value = "RB-0001";
            input.focus();
            input.select();
        }
        activeReboxBox = "";
        updateReboxSelectionInfo();
        return;
    }

    if (customDrawer) customDrawer.classList.add("hidden");

    if (val) {
        activeReboxBox = val;
        loadCartonWorkstation();
    } else {
        activeReboxBox = "";
        updateReboxSelectionInfo();
    }
}

function applyCustomReboxBox() {
    const raw = n($("reboxCustomBoxInput")?.value);
    let boxVal = raw.toUpperCase();
    if (!boxVal) boxVal = "RB-0001";
    if (!boxVal.startsWith("RB-") && /^\d+$/.test(boxVal)) {
        boxVal = "RB-" + boxVal.padStart(4, "0");
    }

    activeReboxBox = boxVal;
    const customDrawer = $("reboxCustomBoxContainer");
    if (customDrawer) customDrawer.classList.add("hidden");

    const boxSelect = $("reboxBoxSelect");
    if (boxSelect) {
        let opt = Array.from(boxSelect.options).find(o => o.value === boxVal);
        if (!opt) {
            opt = new Option(`Target: ${boxVal}`, boxVal);
            boxSelect.add(opt);
        }
        boxSelect.value = boxVal;
    }

    loadCartonWorkstation();
}

function cancelCustomReboxBox() {
    const customDrawer = $("reboxCustomBoxContainer");
    if (customDrawer) customDrawer.classList.add("hidden");
    const boxSelect = $("reboxBoxSelect");
    if (boxSelect) {
        boxSelect.value = activeReboxBox || "";
    }
    if (!activeReboxBox) {
        updateReboxSelectionInfo();
    }
}

async function updateReboxSelectionInfo() {
    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);
    const box = activeReboxBox;
    const infoEl = $("reboxSelectionInfo");
    const btn = $("resetReboxBoxBtn");
    const workstation = $("reboxCartonWorkstation");

    if (!project || !lot || !box) {
        if (infoEl) {
            infoEl.innerHTML = `<span>Select Project, Lot and RB Box above to inspect or add books.</span>`;
            infoEl.className = "p-3.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-500 mb-4 flex items-center justify-between";
        }
        if (btn) btn.disabled = true;
        if (workstation) workstation.classList.add("hidden");
        return;
    }
}

/* ---------------------------------------------------------
   LOAD CARTON WORKSTATION & SYNC DATA
   --------------------------------------------------------- */
async function loadCartonWorkstation() {
    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);
    const box = activeReboxBox;

    const workstation = $("reboxCartonWorkstation");
    const btn = $("resetReboxBoxBtn");
    const infoEl = $("reboxSelectionInfo");

    if (!project || !lot || !box) {
        if (workstation) workstation.classList.add("hidden");
        if (btn) btn.disabled = true;
        updateReboxSelectionInfo();
        return;
    }

    if (workstation) workstation.classList.remove("hidden");
    if (btn) btn.disabled = false;

    // Update target titles
    const targetLabels = ["addBooksTargetBox", "cartonListTargetBox"];
    targetLabels.forEach(id => {
        const el = $(id);
        if (el) el.textContent = box;
    });

    if (infoEl) {
        infoEl.className = "p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2";
        infoEl.innerHTML = `
            <div>
                <span>Selected (${activeReboxSource === 'journal' ? 'Journal' : 'Book'}): <strong>${escapeHtml(project)}</strong> / Lot <strong>${escapeHtml(lot)}</strong> / <code class="bg-amber-200 text-amber-900 px-2 py-0.5 rounded font-mono font-black text-xs">${escapeHtml(box)}</code></span>
                <div class="text-[11px] font-semibold text-amber-700 mt-0.5" id="cartonSubInfoText">Loading carton records...</div>
            </div>
            <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black bg-amber-200 text-amber-800 shrink-0">
                Active Carton
            </span>
        `;
    }

    try {
        const targetTable = getReboxTableName();

        // 1. Fetch current items in this box
        const { data: inBoxData, error: inBoxErr } = await sb
            .from(targetTable)
            .select("*")
            .eq("project", project)
            .eq("lotno", lot)
            .eq("boxno", box)
            .order("id", { ascending: true });

        if (inBoxErr) throw inBoxErr;
        currentCartonBooks = inBoxData || [];

        // 2. Fetch pending (unassigned) items in this lot
        const { data: pendingData, error: pendingErr } = await sb
            .from(targetTable)
            .select("*")
            .eq("project", project)
            .eq("lotno", lot)
            .is("boxno", null)
            .order("id", { ascending: true });

        if (pendingErr) throw pendingErr;
        currentPendingBooks = pendingData || [];

        // 3. Render items in Carton
        renderCartonBooksList();

        // 4. Render Pending dropdown
        renderPendingBooksSelect();

        // 5. Update info text
        const itemWord = activeReboxSource === "journal" ? "journal(s)" : "book(s)";
        const subText = $("cartonSubInfoText");
        if (subText) {
            const issues = currentCartonBooks.filter(b => Boolean(n(b.issue_type) || n(b.issue_reason))).length;
            subText.innerHTML = `Carton contains <strong>${currentCartonBooks.length}</strong> ${itemWord}${issues > 0 ? ` (${issues} issues)` : ''} • <strong>${currentPendingBooks.length}</strong> unassigned ${itemWord} available in Lot pool`;
        }

        // 6. Update counts
        const countBadge = $("cartonBooksCountBadge");
        if (countBadge) countBadge.textContent = `${currentCartonBooks.length} ${itemWord}`;

        const pBadge = $("pendingCountBadge");
        if (pBadge) pBadge.textContent = `${currentPendingBooks.length} pending`;

    } catch (err) {
        console.error("LOAD WORKSTATION ERROR:", err);
        showAddBookFeedback(`❌ Failed to load carton data: ${err.message}`, "bad");
    }
}

/* ---------------------------------------------------------
   RENDER CARTON BOOKS
   --------------------------------------------------------- */
function renderCartonBooksList() {
    const container = $("cartonBooksContainer");
    if (!container) return;

    const itemNounLower = activeReboxSource === "journal" ? "journals" : "books";

    if (currentCartonBooks.length === 0) {
        container.innerHTML = `
            <div class="p-6 text-center bg-slate-50 border border-dashed border-slate-300 rounded-2xl">
                <div class="text-3xl mb-1">📭</div>
                <h6 class="text-xs font-black uppercase text-slate-700 tracking-wider">Carton ${escapeHtml(activeReboxBox)} is Empty</h6>
                <p class="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    Scan or enter a barcode/ISBN, or pick from the pending list above to add ${itemNounLower} into this box.
                </p>
            </div>
        `;
        return;
    }

    const filter = n($("cartonBooksFilterInput")?.value).toLowerCase();
    const filtered = filter
        ? currentCartonBooks.filter(b =>
            n(b.isbn).toLowerCase().includes(filter) ||
            n(b.barcode).toLowerCase().includes(filter) ||
            n(b.title).toLowerCase().includes(filter) ||
            n(b.physical_title).toLowerCase().includes(filter)
        )
        : currentCartonBooks;

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="p-4 text-center text-xs text-slate-400 font-semibold">
                No ${itemNounLower} in carton match "${escapeHtml(filter)}".
            </div>
        `;
        return;
    }

    container.innerHTML = filtered.map((book, idx) => {
        const st = n(book.status) || "Processable";
        let badgeClass = "bg-emerald-100 text-emerald-800 border-emerald-200";
        if (st === "Pending") badgeClass = "bg-amber-100 text-amber-800 border-amber-200";
        else if (st === "Rejected" || st === "Reject") badgeClass = "bg-rose-100 text-rose-800 border-rose-200";
        else if (st.includes("Hold") || st === "Flagged") badgeClass = "bg-purple-100 text-purple-800 border-purple-200";

        const hasIssue = n(book.issue_type) || n(book.issue_reason);
        const issueBadge = hasIssue
            ? `<span class="px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-100 text-rose-700 border border-rose-200 uppercase">🚩 ${escapeHtml(book.issue_type || 'Issue')}</span>`
            : '';

        const codeVal = book.barcode || book.isbn || `ID: ${book.id}`;

        return `
            <div class="p-2.5 bg-slate-50 hover:bg-amber-50/50 border border-slate-200 rounded-xl flex items-center justify-between gap-3 transition">
                <div class="flex items-center gap-2.5 min-w-0">
                    <span class="w-6 h-6 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[10px] font-black text-slate-500 font-mono shrink-0 shadow-2xs">
                        ${idx + 1}
                    </span>
                    <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="font-mono text-xs font-black text-slate-900 tracking-tight">${escapeHtml(codeVal)}</span>
                            <span class="px-2 py-0.2 rounded-full text-[9px] font-extrabold uppercase border ${badgeClass}">${escapeHtml(st)}</span>
                            ${issueBadge}
                        </div>
                        <div class="text-[11px] font-semibold text-slate-700 truncate max-w-xs sm:max-w-md" title="${escapeHtml(book.title)}">
                            ${escapeHtml(book.title || 'Untitled')}
                        </div>
                        ${book.physical_title ? `<div class="text-[10px] text-amber-700 font-semibold truncate">Physical: ${escapeHtml(book.physical_title)}</div>` : ''}
                    </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onclick="removeBookFromCurrentBox(${book.id}, '${escapeHtml(codeVal)}')"
                        class="px-2.5 py-1.5 bg-white hover:bg-rose-50 text-rose-600 hover:text-rose-700 border border-rose-200 rounded-lg text-xs font-bold transition active:scale-95 flex items-center gap-1 shadow-2xs"
                        title="Remove this item from carton and return to Pending pool"
                    >
                        <span>✕</span> <span class="hidden sm:inline">Remove</span>
                    </button>
                </div>
            </div>
        `;
    }).join("");
}

function filterCartonBooksDisplay() {
    renderCartonBooksList();
}

/* ---------------------------------------------------------
   RENDER PENDING BOOKS SELECT
   --------------------------------------------------------- */
function renderPendingBooksSelect() {
    const select = $("reboxPendingBooksSelect");
    if (!select) return;

    const itemNounLower = activeReboxSource === "journal" ? "journals" : "books";

    if (currentPendingBooks.length === 0) {
        select.innerHTML = `<option value="">No unassigned ${itemNounLower} in this Lot pool</option>`;
        select.disabled = true;
        const btn = $("addPendingBookBtn");
        if (btn) btn.disabled = true;
        return;
    }

    select.disabled = false;
    const btn = $("addPendingBookBtn");
    if (btn) btn.disabled = false;

    select.innerHTML = `<option value="">Select unassigned ${activeReboxSource === 'journal' ? 'journal' : 'book'} (${currentPendingBooks.length} available)...</option>`;
    currentPendingBooks.forEach(b => {
        const codeVal = b.barcode || b.isbn || `ID: ${b.id}`;
        const label = `${codeVal} — ${b.title || 'Untitled'} (ID: ${b.id})`;
        select.add(new Option(label, String(b.id)));
    });
}

/* ---------------------------------------------------------
   METHOD 1: ADD BOOK BY SCAN / ISBN INPUT
   --------------------------------------------------------- */
function handleAddReboxIsbnKeydown(event) {
    if (event.key === "Enter") {
        event.preventDefault();
        addBookByIsbnToCurrentBox();
    }
}

async function addBookByIsbnToCurrentBox() {
    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);
    const box = activeReboxBox;
    const input = $("addReboxIsbnInput");
    const rawIsbn = n(input?.value);

    if (!project || !lot || !box) {
        alert("Please select Project, Lot, and active RB Box first.");
        return;
    }

    if (!rawIsbn) {
        showAddBookFeedback("⚠️ Please scan or enter an ISBN / Barcode.", "bad");
        input?.focus();
        return;
    }

    const btn = $("addReboxIsbnBtn");
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span>⏳ Adding...</span>`;
    }

    try {
        const targetReboxTable = getReboxTableName();
        const targetInvTable = getInvTableName();

        // 1. Search in target rebox table
        let query = sb.from(targetReboxTable).select("*").eq("project", project);
        if (activeReboxSource === "journal") {
            query = query.or(`barcode.eq."${rawIsbn}",isbn.eq."${rawIsbn}"`);
        } else {
            query = query.eq("isbn", rawIsbn);
        }

        const { data: matches, error: sErr } = await query;
        if (sErr) throw sErr;

        let targetBook = null;

        if (matches && matches.length > 0) {
            // Check in the same lot first
            const sameLotMatches = matches.filter(m => n(m.lotno) === lot);

            if (sameLotMatches.length > 0) {
                // Check if already in this box
                const inThisBox = sameLotMatches.find(m => n(m.boxno) === box);
                if (inThisBox) {
                    playScanBeep(false);
                    showAddBookFeedback(`⚠️ Item <strong>${escapeHtml(rawIsbn)}</strong> is already inside carton <strong>${escapeHtml(box)}</strong>!`, "bad");
                    input.select();
                    return;
                }

                // Check for unassigned copy
                const unassigned = sameLotMatches.find(m => !m.boxno);
                if (unassigned) {
                    targetBook = unassigned;
                } else {
                    // In another box: confirm move
                    const otherBox = sameLotMatches[0];
                    const moveConfirm = confirm(
                        `Item ${rawIsbn} is currently assigned to carton "${otherBox.boxno}".\n\nDo you want to MOVE it into "${box}"?`
                    );
                    if (!moveConfirm) {
                        return;
                    }
                    targetBook = otherBox;
                }
            } else {
                // Item is in another lot of the same project
                const otherLot = matches[0].lotno;
                const moveLotConfirm = confirm(
                    `Item ${rawIsbn} was found in Lot "${otherLot}" (Selected Lot is "${lot}").\n\nDo you want to reassign this item into Lot "${lot}" and Carton "${box}"?`
                );
                if (!moveLotConfirm) {
                    return;
                }
                targetBook = matches[0];
            }
        } else {
            // Not in rebox table: check inventory receiving
            let invQuery = sb.from(targetInvTable).select("*").eq("project", project);
            if (activeReboxSource === "journal") {
                invQuery = invQuery.or(`barcode.eq."${rawIsbn}",isbn.eq."${rawIsbn}"`);
            } else {
                invQuery = invQuery.eq("isbn", rawIsbn);
            }
            const { data: invMatches } = await invQuery;

            if (invMatches && invMatches.length > 0) {
                const invBook = invMatches.find(m => n(m.lotno) === lot) || invMatches[0];
                const itemTypeLabel = activeReboxSource === "journal" ? "Journal" : "Book";
                const importConfirm = confirm(
                    `${itemTypeLabel} ${rawIsbn} was found in Inventory Receiving (${invBook.project} / Lot ${invBook.lotno}), but has not yet been processed in Reboxing.\n\nDo you want to insert and assign it directly into Carton "${box}"?`
                );
                if (!importConfirm) return;

                const now = new Date().toISOString();
                const insertPayload = {
                    project: project,
                    lotno: lot,
                    boxno: box,
                    title: invBook.title || itemTypeLabel,
                    status: "Processable",
                    scanned_by: userName(),
                    scanned_at: now,
                    created_at: now,
                    updated_at: now
                };
                if (invBook.isbn) insertPayload.isbn = invBook.isbn;
                if (invBook.barcode) insertPayload.barcode = invBook.barcode;
                if (!insertPayload.isbn && !insertPayload.barcode) insertPayload.isbn = rawIsbn;

                const { data: inserted, error: insErr } = await sb
                    .from(targetReboxTable)
                    .insert(insertPayload)
                    .select()
                    .single();

                if (insErr) throw insErr;
                playScanBeep(true);
                showAddBookFeedback(`✅ Imported & Added <strong>${escapeHtml(invBook.title || rawIsbn)}</strong> (${escapeHtml(rawIsbn)}) into <strong>${escapeHtml(box)}</strong>!`, "ok");
                if (input) {
                    input.value = "";
                    input.focus();
                }
                await loadCartonWorkstation();
                return;
            } else {
                playScanBeep(false);
                showAddBookFeedback(`❌ Item <strong>${escapeHtml(rawIsbn)}</strong> not found in Reboxing or Inventory for Project <strong>${escapeHtml(project)}</strong>.`, "bad");
                input?.select();
                return;
            }
        }

        // Update targetBook to this box
        const now = new Date().toISOString();
        const { error: updErr } = await sb
            .from(targetReboxTable)
            .update({
                lotno: lot,
                boxno: box,
                status: targetBook.status === "Pending" || !targetBook.status ? "Processable" : targetBook.status,
                scanned_by: userName(),
                scanned_at: now,
                updated_at: now
            })
            .eq("id", targetBook.id);

        if (updErr) throw updErr;

        playScanBeep(true);
        showAddBookFeedback(`✅ Added <strong>${escapeHtml(targetBook.title || rawIsbn)}</strong> (${escapeHtml(rawIsbn)}) to carton <strong>${escapeHtml(box)}</strong>!`, "ok");

        if (input) {
            input.value = "";
            input.focus();
        }

        await loadCartonWorkstation();

    } catch (err) {
        console.error("ADD ITEM ERROR:", err);
        playScanBeep(false);
        showAddBookFeedback(`❌ Error adding item: ${err.message}`, "bad");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<span>➕</span> <span>Add to Box</span>`;
        }
    }
}

/* ---------------------------------------------------------
   METHOD 2: ADD SELECTED PENDING BOOK
   --------------------------------------------------------- */
async function addSelectedPendingBookToCurrentBox() {
    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);
    const box = activeReboxBox;
    const select = $("reboxPendingBooksSelect");
    const bookId = Number(select?.value);

    if (!project || !lot || !box) {
        alert("Please select Project, Lot, and active RB Box first.");
        return;
    }

    if (!bookId) {
        showAddBookFeedback("⚠️ Please select an unassigned item from the dropdown.", "bad");
        return;
    }

    const btn = $("addPendingBookBtn");
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span>⏳ Adding...</span>`;
    }

    try {
        const targetReboxTable = getReboxTableName();
        const now = new Date().toISOString();
        const { data: updRow, error: updErr } = await sb
            .from(targetReboxTable)
            .update({
                boxno: box,
                status: "Processable",
                scanned_by: userName(),
                scanned_at: now,
                updated_at: now
            })
            .eq("id", bookId)
            .select("*")
            .single();

        if (updErr) throw updErr;

        playScanBeep(true);
        const codeVal = updRow?.barcode || updRow?.isbn || `ID: ${bookId}`;
        showAddBookFeedback(`✅ Added <strong>${escapeHtml(updRow?.title || 'Item')}</strong> (${escapeHtml(codeVal)}) to <strong>${escapeHtml(box)}</strong>!`, "ok");

        await loadCartonWorkstation();

    } catch (err) {
        console.error("ADD PENDING ITEM ERROR:", err);
        playScanBeep(false);
        showAddBookFeedback(`❌ Failed to add item: ${err.message}`, "bad");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<span>➕</span> <span>Add Selected</span>`;
        }
    }
}

/* ---------------------------------------------------------
   REMOVE SINGLE BOOK FROM CURRENT BOX
   --------------------------------------------------------- */
async function removeBookFromCurrentBox(bookId, code) {
    const box = activeReboxBox;
    const itemNoun = activeReboxSource === "journal" ? "journal" : "book";
    if (!confirm(`Remove ${itemNoun} "${code}" from carton ${box}?\n\nIt will return to default "Pending" status and can be re-assigned or re-scanned.`)) {
        return;
    }

    try {
        const targetReboxTable = getReboxTableName();
        const now = new Date().toISOString();
        const { error } = await sb
            .from(targetReboxTable)
            .update({
                boxno: null,
                status: "Pending",
                scanned_by: null,
                scanned_at: null,
                session_id: null,
                physical_title: null,
                physical_author: null,
                issue_type: null,
                issue_reason: null,
                updated_at: now
            })
            .eq("id", bookId);

        if (error) throw error;

        playScanBeep(true);
        showAddBookFeedback(`ℹ️ Item <strong>${escapeHtml(code)}</strong> removed from <strong>${escapeHtml(box)}</strong> and returned to Pending pool.`, "ok");

        await loadCartonWorkstation();

    } catch (err) {
        console.error("REMOVE ITEM ERROR:", err);
        playScanBeep(false);
        showAddBookFeedback(`❌ Failed to remove item: ${err.message}`, "bad");
    }
}

/* ---------------------------------------------------------
   FEEDBACK & SHORTCUTS
   --------------------------------------------------------- */
function showAddBookFeedback(html, type = "ok") {
    const el = $("addBookFeedback");
    if (!el) return;
    el.innerHTML = html;
    el.classList.remove("hidden");
    if (type === "ok") {
        el.className = "mt-3 text-xs font-bold p-3 rounded-xl transition bg-emerald-50 border border-emerald-300 text-emerald-800";
    } else {
        el.className = "mt-3 text-xs font-bold p-3 rounded-xl transition bg-rose-50 border border-rose-300 text-rose-800";
    }
    setTimeout(() => {
        if (el && type === "ok") el.classList.add("hidden");
    }, 6000);
}

function openInReboxingStation() {
    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);

    if (project) localStorage.setItem("inventoryProject", project);
    if (lot) localStorage.setItem("inventoryLot", lot);

    window.location.href = "reboxing.html";
}

/* ---------------------------------------------------------
   EXECUTE: RESET SINGLE RB BOX (ENTIRE BOX)
   Removes boxno (boxno = null), sets status = "Pending",
   clears scanned_by/at, and removes reboxing_endorsement.
   --------------------------------------------------------- */
async function executeResetSingleRebox() {
    if (!adminOnly()) return;

    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);
    const box = activeReboxBox;

    if (!project || !lot || !box) {
        alert("Please select Project, Lot, and RB Box.");
        return;
    }

    const itemWord = activeReboxSource === "journal" ? "journals" : "books";
    const confirmText =
        `⚠️ RESET ENTIRE ${activeReboxSource === 'journal' ? 'JOURNAL' : 'BOOK'} REBOX CONTAINER?\n\n` +
        `Project: ${project}\n` +
        `Lot: ${lot}\n` +
        `Carton: ${box}\n\n` +
        `What will happen:\n` +
        `1. The box number "${box}" will be completely removed (boxno = null).\n` +
        `2. All ${itemWord} inside will return to default "Pending" status.\n` +
        `3. Operator scan tags will be cleared.\n` +
        `4. Any QA endorsement records for this box will be cleaned up.\n` +
        `5. Operators or admins will be able to re-scan and assign ${itemWord} to this carton again!\n\n` +
        `Proceed with resetting ${box}?`;

    if (!confirm(confirmText)) return;

    const btn = $("resetReboxBoxBtn");
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span>⏳ Resetting ${escapeHtml(box)} in database...</span>`;
    }

    showReboxStatus(`⏳ Resetting ${box}... Unassigning carton number and restoring ${itemWord} to Pending pool.`, "working");

    try {
        const now = new Date().toISOString();
        const targetReboxTable = getReboxTableName();

        // 1. Update target table: set boxno = null, status = Pending, clear operator/issue tags
        // NOTE: remarks is intentionally preserved so [Qty/Part: X] multi-part tags and manifest notes are NOT lost!
        const { data: updatedRows, error: updateErr } = await sb
            .from(targetReboxTable)
            .update({
                boxno: null,
                status: "Pending",
                scanned_by: null,
                scanned_at: null,
                session_id: null,
                issue_type: null,
                issue_reason: null,
                physical_title: null,
                physical_author: null,
                updated_at: now
            })
            .eq("project", project)
            .eq("lotno", lot)
            .eq("boxno", box)
            .select("id");

        if (updateErr) throw updateErr;

        let extraCount = 0;
        // If resetting book rebox, also check if journal table has any legacy rows with this box
        if (activeReboxSource === "book") {
            try {
                const { data: updatedJournals } = await sb
                    .from("journal_rebox_packing_list")
                    .update({
                        boxno: null,
                        status: "Pending",
                        updated_at: now
                    })
                    .eq("project", project)
                    .eq("lotno", lot)
                    .eq("boxno", box)
                    .select("id");
                extraCount = updatedJournals?.length || 0;
            } catch (jrErr) {}
        }

        const count = (updatedRows?.length || 0) + extraCount;

        // 2. Clean up any endorsement records in reboxing_endorsement
        try {
            await sb
                .from("reboxing_endorsement")
                .delete()
                .eq("project", project)
                .eq("lotno", lot)
                .eq("boxno", box);
        } catch (e) {
            console.warn("reboxing_endorsement cleanup note:", e);
        }

        // 3. UI Success Feedback
        const successMsg = `✅ Carton <strong>${escapeHtml(box)}</strong> has been successfully reset! <strong>${count}</strong> ${itemWord} returned to default <strong>Pending</strong> status and can now be re-processed.`;
        showReboxStatus(successMsg, "ok");

        alert(`✅ Rebox Reset Complete!\n\nCarton ${box} has been unassigned.\n${count} ${itemWord} returned to default Pending status.`);

        // 4. Refresh boxes and reload workstation
        await loadReboxBoxes();
        if (activeReboxBox) {
            await loadCartonWorkstation();
        }
    } catch (err) {
        console.error("RESET REBOX ERROR:", err);
        showReboxStatus(`❌ Failed to reset RB box: ${err.message || err}`, "bad");
        alert("❌ Error: " + (err.message || err));
    } finally {
        if (btn) {
            btn.innerHTML = `<span>🔄</span> <span>Reset Entire RB Box (Remove Box # & Return All to Pending)</span>`;
        }
    }
}

/* ---------------------------------------------------------
   EXECUTE: SET CUSTOM REBOX SEQUENCE COUNTER
   Sets counter so next box assigned in Reboxing is user's choice (e.g. RB-1008)
   --------------------------------------------------------- */
async function setCustomReboxSequence() {
    if (!adminOnly()) return;

    const inputVal = n($("reboxTargetSequenceInput")?.value);
    const digits = inputVal.replace(/\D/g, "");
    const targetNum = parseInt(digits, 10);
    if (!digits || isNaN(targetNum) || targetNum < 1) {
        alert("Please enter a valid positive RB box number (e.g. RB-0551).");
        return;
    }
    const prevNum = Math.max(0, targetNum - 1);
    const prevBoxNo = "RB-" + String(prevNum).padStart(4, "0");
    const nextBoxFormatted = "RB-" + String(targetNum).padStart(4, "0");

    // Guard against accidental backward reset
    let currentLiveNum = 0;
    let currentLiveBox = "";
    try {
        const { data: liveRow } = await sb
            .from("box_status")
            .select("boxno")
            .eq("project", "__SYSTEM__")
            .eq("lotno", "__REBOX_SEQUENCE__")
            .maybeSingle();
        if (liveRow && liveRow.boxno) {
            currentLiveNum = parseInt(String(liveRow.boxno).replace(/\D/g, "") || "0", 10);
            currentLiveBox = "RB-" + String(currentLiveNum).padStart(4, "0");
        }
    } catch (_) {}

    if (currentLiveNum > 0 && targetNum <= currentLiveNum) {
        const typed = prompt(
            `⚠️ DANGER: BACKWARD SEQUENCE RESET!\n\n` +
            `Live sequence is currently at ${currentLiveBox}.\n` +
            `Setting next box to ${nextBoxFormatted} may cause DUPLICATE box numbers!\n\n` +
            `Type RESET to confirm:`
        );
        if (String(typed || "").trim().toUpperCase() !== "RESET") return;
    } else {
        if (!confirm(`Set the Rebox sequence so that the NEXT carton created in Reboxing will start at ${nextBoxFormatted}?`)) return;
    }

    showReboxStatus(`⏳ Setting next carton sequence to ${nextBoxFormatted}...`, "working");

    try {
        const now = new Date().toISOString();

        // Delete existing sequence rows to maintain unique constraint cleanly
        try {
            await sb.from("box_status")
                .delete()
                .eq("project", "__SYSTEM__")
                .or("lotno.eq.__REBOX_SEQUENCE__,lotno.eq.__JOURNAL_REBOX_SEQUENCE__,lotno.like.__REBOX_SEQ__::%,lotno.like.__JOURNAL_REBOX_SEQ__::%");
        } catch (e) {}

        const { error: insertErr } = await sb
            .from("box_status")
            .insert([
                {
                    project: "__SYSTEM__",
                    lotno: "__REBOX_SEQUENCE__",
                    boxno: prevBoxNo,
                    status: "ACTIVE_SEQUENCE",
                    updated_at: now
                },
                {
                    project: "__SYSTEM__",
                    lotno: "__JOURNAL_REBOX_SEQUENCE__",
                    boxno: prevBoxNo,
                    status: "ACTIVE_SEQUENCE",
                    updated_at: now
                }
            ]);

        if (insertErr) throw insertErr;

        try { await sb.rpc("set_rebox_boxno", { val: prevNum }); } catch (e) {}

        showReboxStatus(
            `✅ <strong>Success!</strong> Rebox carton counter is now set to continue from <strong>${nextBoxFormatted}</strong>.<br>• The next carton assigned in Reboxing will automatically be <strong>${nextBoxFormatted}</strong>.<br>• Existing box records were kept intact.`,
            "ok"
        );

        alert(`✅ RB Box Sequence Set!\n\nThe next carton created in Reboxing will start at ${nextBoxFormatted}.`);
    } catch (err) {
        console.error("Rebox custom sequence set error:", err);
        showReboxStatus(`❌ Failed to set RB counter: ${err.message || err}`, "bad");
        alert("❌ Error: " + (err.message || err));
    }
}
window.setCustomReboxSequence = setCustomReboxSequence;

/* ---------------------------------------------------------
   EXECUTE: RESET REBOX SEQUENCE COUNTER
   Resets counter so next box assigned in Reboxing is RB-0001
   --------------------------------------------------------- */
async function resetReboxSequenceCounter(unassignAll = false) {
    if (!adminOnly()) return;

    const typed = prompt(
        (unassignAll
            ? "⚠️ CRITICAL WARNING: You are about to:\n\n1. Reset the Rebox container sequence to RB-0001\n2. UNASSIGN ALL existing RB boxes across the entire warehouse (sets boxno = null, status = Pending)!\n\n"
            : "⚠️ WARNING: Resetting the Rebox container sequence back to RB-0001 while existing boxes exist can cause DUPLICATE box numbers!\n\n") +
        "Type RESET to confirm:"
    );
    if (String(typed || "").trim().toUpperCase() !== "RESET") return;

    showReboxStatus("⏳ Updating sequence counter in database...", "working");

    try {
        const now = new Date().toISOString();

        // 1. Replace both managed sequence rows cleanly in box_status
        try {
            await sb.from("box_status")
                .delete()
                .eq("project", "__SYSTEM__")
                .or("lotno.eq.__REBOX_SEQUENCE__,lotno.eq.__JOURNAL_REBOX_SEQUENCE__,lotno.like.__REBOX_SEQ__::%,lotno.like.__JOURNAL_REBOX_SEQ__::%");
        } catch (e) {}

        const { error: insertErr } = await sb
            .from("box_status")
            .insert([
                {
                    project: "__SYSTEM__",
                    lotno: "__REBOX_SEQUENCE__",
                    boxno: "RB-0000",
                    status: "ACTIVE_SEQUENCE",
                    updated_at: now
                },
                {
                    project: "__SYSTEM__",
                    lotno: "__JOURNAL_REBOX_SEQUENCE__",
                    boxno: "RB-0000",
                    status: "ACTIVE_SEQUENCE",
                    updated_at: now
                }
            ]);
        if (insertErr) throw insertErr;

        // 2. Try Supabase RPCs
        try { await sb.rpc("reset_rebox_boxno"); } catch (e) {}
        try { await sb.rpc("set_rebox_boxno", { val: 0 }); } catch (e) {}

        // 3. If unassign requested, reset boxno in rebox_packing_list
        let unassignedCount = 0;
        if (unassignAll) {
            const { data: updatedRows, error: unassignErr } = await sb
                .from("rebox_packing_list")
                .update({
                    boxno: null,
                    status: "Pending",
                    scanned_by: null,
                    scanned_at: null,
                    session_id: null,
                    updated_at: now
                })
                .not("boxno", "is", null)
                .select("id");

            if (unassignErr) throw unassignErr;
            unassignedCount = updatedRows?.length || 0;

            // Also clean up reboxing_endorsement
            try {
                await sb.from("reboxing_endorsement").delete().neq("id", 0);
            } catch (e) {}
        }

        showReboxStatus(
            `✅ <strong>Success!</strong> Rebox carton counter has been reset.<br>• The next carton assigned in Reboxing will start at <strong>RB-0001</strong>.<br>${unassignAll ? `• Unassigned <strong>${unassignedCount}</strong> book(s) back to Pending pool.` : '• Existing box records were kept intact.'}`,
            "ok"
        );

        alert(`✅ RB Box Counter Reset Complete!\n\nThe next carton created in Reboxing will start at RB-0001.${unassignAll ? `\nUnassigned ${unassignedCount} books back to Pending.` : ''}`);

        if (unassignAll) {
            await loadReboxProjects();
        }
    } catch (err) {
        console.error("Rebox counter reset error:", err);
        showReboxStatus(`❌ Failed to reset RB counter: ${err.message || err}`, "bad");
        alert("❌ Error: " + (err.message || err));
    }
}

function showReboxStatus(html, type = "") {
    const box = $("reboxStatusBox");
    if (!box) return;
    box.innerHTML = html;
    box.classList.remove("hidden");

    if (type === "ok") {
        box.className = "p-3.5 rounded-2xl text-xs font-bold transition bg-emerald-50 border border-emerald-300 text-emerald-800";
    } else if (type === "bad") {
        box.className = "p-3.5 rounded-2xl text-xs font-bold transition bg-rose-50 border border-rose-300 text-rose-800";
    } else {
        box.className = "p-3.5 rounded-2xl text-xs font-bold transition bg-blue-50 border border-blue-300 text-blue-800";
    }
}

/* =========================================================================
   MODULE 2: INVENTORY & ENDORSEMENT RESETS (PACKING LIST)
   ========================================================================= */

async function loadInvProjects() {
    const select = $("invProjectSelect");
    const lotSelect = $("invLotSelect");
    const boxSelect = $("invBoxSelect");

    if (select) {
        select.disabled = true;
        select.innerHTML = `<option value="">Loading Projects...</option>`;
    }
    if (lotSelect) {
        lotSelect.disabled = true;
        lotSelect.innerHTML = `<option value="">Select Lot</option>`;
    }
    if (boxSelect) {
        boxSelect.disabled = true;
        boxSelect.innerHTML = `<option value="">Select Box</option>`;
    }
    updateInvSelectionInfo();

    try {
        const rows = await fetchAllRows(getInvTableName(), "project");
        const projects = [...new Set(rows.map(r => n(r.project)).filter(Boolean))];
        projects.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

        if (select) {
            select.innerHTML = `<option value="">Select Project</option>`;
            projects.forEach(p => select.add(new Option(p, p)));
            select.disabled = projects.length === 0;
            if (projects.length === 0) {
                select.innerHTML = `<option value="">No ${activeInvSource === 'journal' ? 'Journal' : 'Inventory'} projects found</option>`;
            }
        }
    } catch (e) {
        console.error("LOAD INVENTORY PROJECTS ERROR:", e);
        showInvStatus(`❌ Error loading inventory projects: ${e.message}`, "bad");
    }
}

async function loadInvLots() {
    const project = n($("invProjectSelect")?.value);
    const lotSelect = $("invLotSelect");
    const boxSelect = $("invBoxSelect");

    if (lotSelect) {
        lotSelect.disabled = true;
        lotSelect.innerHTML = `<option value="">Select Lot</option>`;
    }
    if (boxSelect) {
        boxSelect.disabled = true;
        boxSelect.innerHTML = `<option value="">Select Box</option>`;
    }
    updateInvSelectionInfo();

    if (!project) return;

    try {
        const rows = await fetchAllRows(
            getInvTableName(),
            "lotno",
            [{ type: "eq", column: "project", value: project }]
        );

        const lots = [...new Set(rows.map(r => n(r.lotno)).filter(Boolean))];
        lots.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

        if (lotSelect) {
            lotSelect.innerHTML = `<option value="">Select Lot</option>`;
            lots.forEach(l => lotSelect.add(new Option(l, l)));
            lotSelect.disabled = lots.length === 0;
        }
    } catch (e) {
        console.error("LOAD INVENTORY LOTS ERROR:", e);
        showInvStatus(`❌ Error loading inventory lots: ${e.message}`, "bad");
    }
}

async function loadInvBoxes() {
    const project = n($("invProjectSelect")?.value);
    const lot = n($("invLotSelect")?.value);
    const boxSelect = $("invBoxSelect");

    if (boxSelect) {
        boxSelect.disabled = true;
        boxSelect.innerHTML = `<option value="">Select Box</option>`;
    }
    updateInvSelectionInfo();

    if (!project || !lot) return;

    try {
        const [rows, boxStatusRes] = await Promise.all([
            fetchAllRows(
                getInvTableName(),
                "boxno, inventory_status, status",
                [
                    { type: "eq", column: "project", value: project },
                    { type: "eq", column: "lotno", value: lot }
                ]
            ),
            sb
                .from("box_status")
                .select("boxno, status")
                .eq("project", project)
                .eq("lotno", lot)
                .ilike("status", "completed")
        ]);

        const completedStatusSet = new Set(
            (!boxStatusRes?.error && Array.isArray(boxStatusRes?.data) ? boxStatusRes.data : [])
                .map(r => n(r.boxno))
                .filter(Boolean)
        );

        const boxStats = new Map();
        rows.forEach(r => {
            const b = n(r.boxno);
            if (!b) return;
            if (!boxStats.has(b)) boxStats.set(b, { total: 0, processed: 0 });
            const st = boxStats.get(b);
            st.total++;
            const statusStr = n(r.inventory_status || r.status).toLowerCase();
            if (statusStr && statusStr !== "pending") {
                st.processed++;
            }
        });

        const boxes = [];
        boxStats.forEach((st, b) => {
            if ((st.total > 0 && st.processed === st.total) || completedStatusSet.has(b)) {
                boxes.push(b);
            }
        });
        boxes.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

        if (boxSelect) {
            boxSelect.innerHTML = boxes.length > 0
                ? `<option value="">Select Completed Box (${boxes.length})</option>`
                : `<option value="">No Completed Boxes</option>`;
            boxes.forEach(b => boxSelect.add(new Option(`Box ${b}`, b)));
            boxSelect.disabled = boxes.length === 0;
        }
    } catch (e) {
        console.error("LOAD INVENTORY BOXES ERROR:", e);
        showInvStatus(`❌ Error loading inventory boxes: ${e.message}`, "bad");
    }
}

async function updateInvSelectionInfo() {
    const project = n($("invProjectSelect")?.value);
    const lot = n($("invLotSelect")?.value);
    const box = n($("invBoxSelect")?.value);
    const infoEl = $("invSelectionInfo");
    const resetBoxBtn = $("resetInvBoxBtn");

    const hasSelection = Boolean(project && lot && box);

    if (resetBoxBtn) resetBoxBtn.disabled = !hasSelection;

    if (!hasSelection) {
        if (infoEl) {
            infoEl.innerHTML = `<span>Select Project, Lot and Box above.</span>`;
            infoEl.className = "p-3.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-500 mb-4 flex items-center justify-between";
        }
        return;
    }

    if (infoEl) infoEl.innerHTML = `<span>⏳ Inspecting Box ${escapeHtml(box)}...</span>`;

    try {
        const { data, error } = await sb
            .from(getInvTableName())
            .select("id, inventory_status, status")
            .eq("project", project)
            .eq("lotno", lot)
            .eq("boxno", box);

        if (error) throw error;

        const total = data?.length || 0;
        const processable = (data || []).filter(r => {
            const st = n(r.inventory_status || r.status).toLowerCase();
            return st && st !== "pending";
        }).length;

        const itemWord = activeInvSource === "journal" ? "journals" : "books";
        if (infoEl) {
            infoEl.className = "p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs font-bold text-blue-900 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2";
            infoEl.innerHTML = `
                <div>
                    <span>Selected (${activeInvSource === 'journal' ? 'Journal' : 'Book'}): <strong>${escapeHtml(project)}</strong> / Lot <strong>${escapeHtml(lot)}</strong> / <code class="bg-blue-200 text-blue-900 px-2 py-0.5 rounded font-mono font-black">Box ${escapeHtml(box)}</code></span>
                    <div class="text-[11px] font-semibold text-blue-700 mt-0.5">Total ${itemWord}: ${total} • Processed: ${processable}</div>
                </div>
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                    Completed
                </span>
            `;
        }
    } catch (e) {
        if (infoEl) infoEl.innerHTML = `<span>Selected: Box ${escapeHtml(box)}</span>`;
    }
}

/* ---------------------------------------------------------
   EXECUTE: RESET INVENTORY BOX
   Sets inventory_status = "Pending", clears scan info,
   sets box_status = "Ongoing".
   --------------------------------------------------------- */
async function executeResetInventoryBox() {
    if (!adminOnly()) return;

    const project = n($("invProjectSelect")?.value);
    const lot = n($("invLotSelect")?.value);
    const box = n($("invBoxSelect")?.value);

    if (!project || !lot || !box) {
        alert("Please select Project, Lot and Box.");
        return;
    }

    const itemWord = activeInvSource === "journal" ? "journals" : "books";
    const confirmText =
        `RESET ${activeInvSource === 'journal' ? 'JOURNAL' : 'BOOK'} INVENTORY BOX?\n\n` +
        `${project} / Lot ${lot} / Box ${box}\n\n` +
        `This will reset all inventory scanning data for this box back to Pending.\n` +
        `Box status will become 'Ongoing'.\n\n` +
        `Continue?`;

    if (!confirm(confirmText)) return;

    const btn = $("resetInvBoxBtn");
    if (btn) btn.disabled = true;

    showInvStatus(`⏳ Resetting Box ${box}...`, "working");

    try {
        const now = new Date().toISOString();
        const targetTable = getInvTableName();

        if (activeInvSource === "journal") {
            const { error: jError } = await sb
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

            if (jError) throw jError;
        } else {
            const { error: bookError } = await sb
                .from("packing_list")
                .update({
                    inventory_status: "Pending",
                    inventory_user: null,
                    inventory_date: null,
                    current_location: null,
                    found_box: null,
                    issue_type: null,
                    issue_reason: null,
                    scanned_by: null,
                    scanned_at: null,
                    physical_title: null,
                    physical_author: null,
                    updated_at: now
                })
                .eq("project", project)
                .eq("lotno", lot)
                .eq("boxno", box);

            if (bookError) throw bookError;
        }

        // Count expected items in this box
        const { count: expectedCount } = await sb
            .from(targetTable)
            .select("id", { count: "exact", head: true })
            .eq("project", project)
            .eq("lotno", lot)
            .eq("boxno", box);

        const expected = expectedCount || 0;

        // Reset box_status row
        const { error: boxError } = await sb
            .from("box_status")
            .upsert(
                {
                    project: project,
                    lotno: lot,
                    boxno: box,
                    status: "Ongoing",
                    expected: expected,
                    scanned: 0,
                    remaining: expected,
                    updated_at: now
                },
                { onConflict: "project,lotno,boxno" }
            );

        if (boxError) throw boxError;

        showInvStatus(
            `✅ Box ${box} reset successfully. <strong>${expected}</strong> ${itemWord} returned to Pending. Box status is now 'Ongoing'.`,
            "ok"
        );

        alert(`✅ Box ${box} Reset Complete!\n\n${expected} ${itemWord} returned to Pending status.`);
        await loadInvBoxes();
    } catch (err) {
        console.error("RESET INVENTORY BOX ERROR:", err);
        showInvStatus(`❌ Reset failed: ${err.message || err}`, "bad");
        alert("❌ Error: " + (err.message || err));
    } finally {
        if (btn) btn.disabled = false;
    }
}

function showInvStatus(html, type = "") {
    const box = $("invStatusBox");
    if (!box) return;
    box.innerHTML = html;
    box.classList.remove("hidden");

    if (type === "ok") {
        box.className = "p-3.5 rounded-2xl text-xs font-bold transition bg-emerald-50 border border-emerald-300 text-emerald-800";
    } else if (type === "bad") {
        box.className = "p-3.5 rounded-2xl text-xs font-bold transition bg-rose-50 border border-rose-300 text-rose-800";
    } else {
        box.className = "p-3.5 rounded-2xl text-xs font-bold transition bg-blue-50 border border-blue-300 text-blue-800";
    }
}

/* =========================================================
   JOURNAL INVENTORY BOX NUMBER CHANGER (ADMIN ONLY)
   ========================================================= */
let jBoxChangeRowsCache = [];

function showJBoxChangeStatus(html, type = "") {
    const box = $("jBoxChangeStatusBox");
    if (!box) return;
    box.innerHTML = html;
    box.classList.remove("hidden");
    if (type === "ok") {
        box.className = "p-3.5 rounded-2xl text-xs font-bold transition bg-emerald-50 border border-emerald-300 text-emerald-800 mb-4";
    } else if (type === "bad") {
        box.className = "p-3.5 rounded-2xl text-xs font-bold transition bg-rose-50 border border-rose-300 text-rose-800 mb-4";
    } else {
        box.className = "p-3.5 rounded-2xl text-xs font-bold transition bg-blue-50 border border-blue-300 text-blue-800 mb-4";
    }
}

async function searchJournalForBoxChange() {
    if (!adminOnly()) return;
    const rawTerm = n($("jBoxChangeSearchInput")?.value);
    const resultsEl = $("jBoxChangeResults");
    if (!rawTerm) {
        showJBoxChangeStatus("Please enter an ISBN, Print ISSN, or Journal Title to search.", "bad");
        if (resultsEl) resultsEl.innerHTML = "";
        return;
    }

    const cleanTerm = rawTerm.replace(/,/g, "").trim();
    const compactTerm = cleanTerm.replace(/[-\s]/g, "");
    showJBoxChangeStatus(`⏳ Searching Journal Inventory for "${escapeHtml(cleanTerm)}"...`, "working");
    if (resultsEl) resultsEl.innerHTML = "";

    try {
        const orParts = [
            `isbn.ilike.%${cleanTerm}%`,
            `issn.ilike.%${cleanTerm}%`,
            `title.ilike.%${cleanTerm}%`
        ];
        if (compactTerm && compactTerm !== cleanTerm) {
            orParts.push(`isbn.ilike.%${compactTerm}%`);
        }

        const { data, error } = await sb
            .from("journal_packing_list")
            .select("id, project, lotno, boxno, isbn, issn, title, volume, issues, publication_year, inventory_status, status")
            .or(orParts.join(","))
            .limit(30);

        if (error) throw error;

        jBoxChangeRowsCache = data || [];
        if (!jBoxChangeRowsCache.length) {
            showJBoxChangeStatus(`No matching journals found for "${escapeHtml(cleanTerm)}".`, "bad");
            return;
        }

        showJBoxChangeStatus(`Found <strong>${jBoxChangeRowsCache.length}</strong> matching journal(s). Enter a new Box Number and click <strong>Change Box</strong>.`, "ok");
        renderJBoxChangeResults();
    } catch (err) {
        console.error("JOURNAL BOX CHANGER SEARCH ERROR:", err);
        showJBoxChangeStatus(`❌ Search failed: ${escapeHtml(err.message || err)}`, "bad");
    }
}

function renderJBoxChangeResults() {
    const resultsEl = $("jBoxChangeResults");
    if (!resultsEl) return;

    resultsEl.innerHTML = jBoxChangeRowsCache.map(r => {
        const st = n(r.inventory_status || r.status) || "Pending";
        const curBox = n(r.boxno) || "—";
        const metaParts = [
            r.issn ? `ISSN: ${escapeHtml(r.issn)}` : "",
            r.volume ? `Vol: ${escapeHtml(r.volume)}` : "",
            r.issues ? `Issue: ${escapeHtml(r.issues)}` : "",
            r.publication_year ? `Year: ${escapeHtml(r.publication_year)}` : ""
        ].filter(Boolean).join(" • ");

        return `
            <div class="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div class="min-w-0 space-y-1">
                    <div class="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                        <span class="font-mono font-black text-slate-900">${escapeHtml(r.isbn || "—")}</span>
                        <span class="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 font-mono font-black">Current Box: ${escapeHtml(curBox)}</span>
                        <span class="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700">${escapeHtml(r.project || "—")} / ${escapeHtml(r.lotno || "—")}</span>
                        <span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">${escapeHtml(st)}</span>
                    </div>
                    <div class="text-xs font-extrabold text-slate-900 truncate" title="${escapeHtml(r.title || "")}">${escapeHtml(r.title || "Untitled Journal")}</div>
                    ${metaParts ? `<div class="text-[11px] font-semibold text-emerald-700">${metaParts}</div>` : ""}
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    <input
                        type="text"
                        id="jBoxChangeNewInput_${escapeHtml(String(r.id))}"
                        value="${escapeHtml(n(r.boxno))}"
                        placeholder="New Box No."
                        class="w-28 h-10 px-3 bg-white border border-slate-300 rounded-xl text-xs font-black text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                    <button
                        type="button"
                        onclick="executeChangeJournalBox('${escapeHtml(String(r.id))}')"
                        class="h-10 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                    >
                        <span>📦</span>
                        <span>Change Box</span>
                    </button>
                </div>
            </div>
        `;
    }).join("");
}

async function executeChangeJournalBox(recordId) {
    if (!adminOnly()) return;
    const row = jBoxChangeRowsCache.find(r => String(r.id) === String(recordId));
    if (!row) return;

    const inputEl = $(`jBoxChangeNewInput_${recordId}`);
    const oldBox = n(row.boxno);
    const newBox = n(inputEl?.value);

    if (!newBox) {
        alert("Please enter a new Box Number.");
        inputEl?.focus();
        return;
    }
    if (newBox === oldBox) {
        showJBoxChangeStatus(`Box number is already <strong>Box ${escapeHtml(oldBox)}</strong>.`, "working");
        return;
    }

    const ok = confirm(
        `Move this journal to a new Box Number?\n\n` +
        `Title: ${row.title || "Untitled Journal"}\n` +
        `ISBN: ${row.isbn || "—"}\n` +
        `Project / Lot: ${row.project || "—"} / ${row.lotno || "—"}\n` +
        `Current Box: ${oldBox || "—"}\n` +
        `New Box: ${newBox}`
    );
    if (!ok) return;

    showJBoxChangeStatus(`⏳ Moving "${escapeHtml(row.title || row.isbn)}" from Box ${escapeHtml(oldBox || "—")} to Box ${escapeHtml(newBox)}...`, "working");

    try {
        const now = new Date().toISOString();
        const { error } = await sb
            .from("journal_packing_list")
            .update({ boxno: newBox, updated_at: now })
            .eq("id", row.id);
        if (error) throw error;

        row.boxno = newBox;
        renderJBoxChangeResults();
        showJBoxChangeStatus(
            `✅ Moved <strong>${escapeHtml(row.title || row.isbn)}</strong> (ISBN: <code>${escapeHtml(row.isbn || "—")}</code>) from <strong>Box ${escapeHtml(oldBox || "—")}</strong> to <strong>Box ${escapeHtml(newBox)}</strong>.`,
            "ok"
        );
    } catch (err) {
        console.error("CHANGE JOURNAL BOX ERROR:", err);
        showJBoxChangeStatus(`❌ Failed to change box number: ${escapeHtml(err.message || err)}`, "bad");
        alert("❌ Failed to change box number: " + (err.message || err));
    }
}

async function executeBulkChangeJournalBox() {
    if (!adminOnly()) return;

    const rawText = String($("jBoxChangeBulkIsbns")?.value || "");
    const newBox = n($("jBoxChangeBulkNewBox")?.value);
    const btn = $("jBoxChangeBulkBtn");

    const rawTokens = rawText
        .split(/[\r\n,;\t\s]+/)
        .map(s => s.trim())
        .filter(Boolean);
    const uniqueInputs = [...new Set(rawTokens)];

    if (!uniqueInputs.length) {
        showJBoxChangeStatus("Please paste or scan at least one ISBN.", "bad");
        $("jBoxChangeBulkIsbns")?.focus();
        return;
    }
    if (!newBox) {
        showJBoxChangeStatus("Please enter the Target New Box Number.", "bad");
        $("jBoxChangeBulkNewBox")?.focus();
        return;
    }

    const querySet = new Set();
    uniqueInputs.forEach(tok => {
        querySet.add(tok);
        const compact = tok.replace(/[-\s]/g, "");
        if (compact) querySet.add(compact);
    });
    const queryList = [...querySet];

    if (btn) btn.disabled = true;
    showJBoxChangeStatus(`⏳ Looking up ${uniqueInputs.length} ISBN(s) in Journal Inventory...`, "working");

    try {
        const matchedMap = new Map();
        const chunkSize = 100;
        for (let i = 0; i < queryList.length; i += chunkSize) {
            const chunk = queryList.slice(i, i + chunkSize);
            const { data, error } = await sb
                .from("journal_packing_list")
                .select("id, isbn, boxno, project, lotno, title")
                .in("isbn", chunk);
            if (error) throw error;
            (data || []).forEach(r => {
                if (r && r.id !== undefined && r.id !== null) {
                    matchedMap.set(String(r.id), r);
                }
            });
        }

        const matchedRows = [...matchedMap.values()];
        const matchedIsbnNorms = new Set(
            matchedRows.map(r => n(r.isbn).replace(/[-\s]/g, "").toLowerCase())
        );
        const notFound = uniqueInputs.filter(tok => !matchedIsbnNorms.has(tok.replace(/[-\s]/g, "").toLowerCase()));

        if (!matchedRows.length) {
            showJBoxChangeStatus(`❌ None of the ${uniqueInputs.length} ISBN(s) were found in Journal Inventory.`, "bad");
            return;
        }

        const ok = confirm(
            `Move ${matchedRows.length} matched journal record(s) to Box ${newBox}?\n\n` +
            `• ISBNs entered: ${uniqueInputs.length}\n` +
            `• Matched records: ${matchedRows.length}\n` +
            (notFound.length ? `• Not found (${notFound.length}): ${notFound.slice(0, 8).join(", ")}${notFound.length > 8 ? "..." : ""}\n` : "") +
            `• New Box Number: ${newBox}`
        );
        if (!ok) {
            showJBoxChangeStatus("Bulk box change cancelled.", "working");
            return;
        }

        showJBoxChangeStatus(`⏳ Updating ${matchedRows.length} journal record(s) to Box ${escapeHtml(newBox)}...`, "working");
        const now = new Date().toISOString();
        const ids = matchedRows.map(r => r.id);

        for (let i = 0; i < ids.length; i += chunkSize) {
            const idChunk = ids.slice(i, i + chunkSize);
            const { error } = await sb
                .from("journal_packing_list")
                .update({ boxno: newBox, updated_at: now })
                .in("id", idChunk);
            if (error) throw error;
        }

        if ($("jBoxChangeBulkIsbns")) $("jBoxChangeBulkIsbns").value = "";
        const notFoundNote = notFound.length
            ? `<br><span class="text-amber-700">⚠️ Not found (${notFound.length}): ${escapeHtml(notFound.slice(0, 15).join(", "))}${notFound.length > 15 ? "..." : ""}</span>`
            : "";
        showJBoxChangeStatus(
            `✅ Moved <strong>${matchedRows.length}</strong> journal record(s) to <strong>Box ${escapeHtml(newBox)}</strong>.${notFoundNote}`,
            "ok"
        );
    } catch (err) {
        console.error("BULK CHANGE JOURNAL BOX ERROR:", err);
        showJBoxChangeStatus(`❌ Bulk box change failed: ${escapeHtml(err.message || err)}`, "bad");
        alert("❌ Bulk box change failed: " + (err.message || err));
    } finally {
        if (btn) btn.disabled = false;
    }
}

/* =========================================================
   GLOBAL EXPOSURES (FOR HTML EVENT HANDLERS)
   ========================================================= */
window.setReboxResetSource = setReboxResetSource;
window.setInvResetSource = setInvResetSource;
window.getReboxTableName = getReboxTableName;
window.getInvTableName = getInvTableName;

window.loadReboxProjects = loadReboxProjects;
window.loadReboxLots = loadReboxLots;
window.loadReboxBoxes = loadReboxBoxes;
window.updateReboxSelectionInfo = updateReboxSelectionInfo;
window.executeResetSingleRebox = executeResetSingleRebox;
window.resetReboxSequenceCounter = resetReboxSequenceCounter;

window.loadInvProjects = loadInvProjects;
window.loadInvLots = loadInvLots;
window.loadInvBoxes = loadInvBoxes;
window.updateInvSelectionInfo = updateInvSelectionInfo;
window.executeResetInventoryBox = executeResetInventoryBox;

window.searchJournalForBoxChange = searchJournalForBoxChange;
window.executeChangeJournalBox = executeChangeJournalBox;
window.executeBulkChangeJournalBox = executeBulkChangeJournalBox;

window.refreshAllResetData = refreshAllResetData;
window.goDashboard = goDashboard;
window.logout = logout;