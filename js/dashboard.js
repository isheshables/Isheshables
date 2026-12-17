/* =========================================================
   SHEESHABLES OPERATIONS DASHBOARD JS
   ========================================================= */

const DASHBOARD_CONFIG = {
    pages: {
        tracking: "tracking.html",
        inventory: "inventory.html",
        reboxing: "reboxing.html",
        printStation: "print-station.html",
        dashboard: "dashboard.html"
    },
    pageSize: 1000,
    tables: {
        inventory: "packing_list",
        journal: "journal_packing_list",
        reboxing: "rebox_packing_list",
        journalRebox: "journal_rebox_packing_list"
    },
    trackingTable: "tracking"
};

function n(value) {
    return String(value ?? "").trim();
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

function currentUser() {
    const user =
        localStorage.getItem("userName") ||
        localStorage.getItem("username") ||
        "Staff User";
    return n(user) || "Staff User";
}

function sameUser(a, b) {
    return n(a).toLowerCase() === n(b).toLowerCase();
}

function updateUserDisplay() {
    const user = currentUser();
    const username = localStorage.getItem("username") || user;
    const role = localStorage.getItem("role") || "Staff";
    const avatar = localStorage.getItem("userAvatar") || localStorage.getItem("avatar_" + username) || "";

    // Text labels
    const textElements = {
        userName: user,
        sidebarUser: user,
        welcomeUser: user,
        profileFullname: user,
        profileUsername: "@" + username,
        profileRoleBadge: role,
        sidebarRole: role
    };

    Object.entries(textElements).forEach(([id, text]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    });

    // Avatar initials
    const initial = (user || "S").slice(0, 2).toUpperCase();
    const initialElements = ["profileAvatarInitial", "headerAvatarInitial", "sidebarAvatarInitial"];
    initialElements.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = initial;
    });

    // Avatar image previews
    const imgElements = [
        document.getElementById("profileAvatarImg"),
        document.getElementById("headerAvatarImg"),
        document.getElementById("sidebarAvatarImg")
    ];

    const removeBtn = document.getElementById("removeAvatarBtn");

    if (avatar) {
        imgElements.forEach(img => {
            if (img) {
                img.src = avatar;
                img.classList.remove("hidden");
            }
        });
        initialElements.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add("hidden");
        });
        if (removeBtn) removeBtn.classList.remove("hidden");
    } else {
        imgElements.forEach(img => {
            if (img) {
                img.src = "";
                img.classList.add("hidden");
            }
        });
        initialElements.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.remove("hidden");
        });
        if (removeBtn) removeBtn.classList.add("hidden");
    }

    // Reveal Admin Return controls if logged in as Admin
    const isAdmin = (role || "").toLowerCase() === "admin";
    const adminElements = [
        document.getElementById("sidebarAdminBtn"),
        document.getElementById("launchpadAdminBanner"),
        document.getElementById("headerNavAdminBtn"),
        document.getElementById("mobileNavAdminBtn")
    ];
    adminElements.forEach(el => {
        if (el) {
            if (isAdmin) {
                el.classList.remove("hidden");
                el.classList.add("flex");
            } else {
                el.classList.add("hidden");
                el.classList.remove("flex");
            }
        }
    });
}

function triggerAvatarUpload() {
    const input = document.getElementById("avatarFileInput");
    if (input) input.click();
}

function handleAvatarFileSelect(event) {
    const file = event?.target?.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
        alert("⚠️ Please select a valid image file (PNG, JPG, JPEG, WEBP).");
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        alert("⚠️ Selected image is too large. Please choose an image under 5MB.");
        return;
    }

    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            // Compress into 160x160 circular-ready square dataUrl
            const canvas = document.createElement("canvas");
            const ctx = canvas.getContext("2d");
            const size = 160;
            canvas.width = size;
            canvas.height = size;

            // Crop to center square
            const minDim = Math.min(img.width, img.height);
            const sx = (img.width - minDim) / 2;
            const sy = (img.height - minDim) / 2;

            ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

            const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.88);
            saveUserAvatar(compressedDataUrl);
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

async function saveUserAvatar(dataUrl) {
    const username = (localStorage.getItem("username") || currentUser()).toLowerCase();

    // 1. Save locally for instant rendering
    localStorage.setItem("userAvatar", dataUrl);
    localStorage.setItem("avatar_" + username, dataUrl);

    // 2. Cache in shared team avatars map
    try {
        const map = JSON.parse(localStorage.getItem("sheeshables_user_avatars") || "{}");
        map[username] = dataUrl;
        const myName = currentUser().toLowerCase();
        map[myName] = dataUrl;
        localStorage.setItem("sheeshables_user_avatars", JSON.stringify(map));
    } catch (e) {}

    // 3. Attempt update in Supabase users table
    try {
        if (typeof sb !== "undefined" && sb.from) {
            await sb.from("users").update({ avatar: dataUrl }).eq("username", username);
        }
    } catch (err) {
        console.warn("Avatar db sync note:", err?.message || err);
    }

    // 4. Update UI displays
    updateUserDisplay();

    // 5. Notify Team Chat & other components
    window.dispatchEvent(new CustomEvent("sheeshables_avatar_updated", { detail: { avatar: dataUrl } }));

    alert("🎉 Profile picture updated successfully! It will now appear in your Team Chat.");
}

async function removeAvatarPicture() {
    if (!confirm("Are you sure you want to remove your profile picture?")) return;

    const username = (localStorage.getItem("username") || currentUser()).toLowerCase();
    localStorage.removeItem("userAvatar");
    localStorage.removeItem("avatar_" + username);

    try {
        const map = JSON.parse(localStorage.getItem("sheeshables_user_avatars") || "{}");
        delete map[username];
        localStorage.setItem("sheeshables_user_avatars", JSON.stringify(map));
    } catch (e) {}

    try {
        if (typeof sb !== "undefined" && sb.from) {
            await sb.from("users").update({ avatar: null }).eq("username", username);
        }
    } catch (e) {}

    updateUserDisplay();
    window.dispatchEvent(new CustomEvent("sheeshables_avatar_updated", { detail: { avatar: null } }));
}

async function fetchAll(table, columns = "*", pageSize = DASHBOARD_CONFIG.pageSize) {
    const rows = [];
    let from = 0;

    while (true) {
        const { data, error } = await sb
            .from(table)
            .select(columns)
            .range(from, from + pageSize - 1);

        if (error) throw error;

        const batch = data || [];
        rows.push(...batch);

        if (batch.length < pageSize) break;
        from += pageSize;
    }
    return rows;
}

async function safeFetchAll(table, columns = "*") {
    try {
        return await fetchAll(table, columns);
    } catch (error) {
        if (columns !== "*") {
            try {
                return await fetchAll(table, "*");
            } catch (fallbackErr) {
                console.warn(`Dashboard: unable to load table "${table}" on fallback:`, fallbackErr);
                return [];
            }
        }
        console.warn(`Dashboard: unable to load table "${table}":`, error);
        return [];
    }
}

// Global pipeline state
let allInventoryBooks = [];
let allJournalBooks = [];
let allReboxingBooks = [];
let currentPipelineTab = "all"; // "all" | "inventory" | "reboxing"
let currentStatusFilter = "all";
let currentProjectFilter = "all";
let currentLotFilter = "all";
let currentSearchQuery = "";
let currentBooksPage = 1;
const BOOKS_PER_PAGE = 15;
let searchDebounceTimer = null;

function getUserField(row) {
    if (!row) return "";
    const candidates = [
        "scanned_by", "inventory_user", "endorsement_user", "user_name", "username", "userName",
        "created_by", "processed_by", "endorsed_by", "assigned_to", "operator", "staff", "user"
    ];

    for (const field of candidates) {
        if (row[field] !== undefined && row[field] !== null && n(row[field])) {
            return n(row[field]);
        }
    }
    return "";
}

const esc = str => String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

function countRowsForUser(rows, user) {
    if (!Array.isArray(rows)) return 0;
    return rows.filter(row => sameUser(getUserField(row), user)).length;
}

function updateDashboardClock() {
    const el = document.getElementById("liveShiftClock");
    if (!el) return;
    const now = new Date();
    const dateStr = now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    el.textContent = `${dateStr} • ${timeStr}`;
}

document.addEventListener("DOMContentLoaded", async () => {
    const username = localStorage.getItem("username");
    if (!username) {
        window.location.replace("index.html");
        return;
    }
    updateUserDisplay();
    updateDashboardClock();
    setInterval(updateDashboardClock, 1000);
    await loadSummary();
});

async function loadSummary() {
    setSummaryLoading();
    const refreshIcon = document.getElementById("refreshBtnIcon");
    if (refreshIcon) refreshIcon.classList.add("animate-spin");

    const user = currentUser();

    try {
        const [
            inventoryRows,
            journalRows,
            reboxingRows,
            journalReboxRows,
            trackingRows
        ] = await Promise.all([
            safeFetchAll(DASHBOARD_CONFIG.tables.inventory, "id, isbn, title, project, lotno, boxno, inventory_status, status, remarks, issue_type, issue_reason, inventory_user, scanned_by, inventory_date, scanned_at, updated_at, created_at"),
            safeFetchAll(DASHBOARD_CONFIG.tables.journal, "id, isbn, issn, title, project, lotno, boxno, inventory_status, status, remarks, issue_type, issue_reason, inventory_user, inventory_date, updated_at, created_at"),
            safeFetchAll(DASHBOARD_CONFIG.tables.reboxing, "id, isbn, barcode, title, project, lotno, boxno, status, remarks, issue_type, issue_reason, scanned_by, scanned_at, updated_at, created_at"),
            safeFetchAll(DASHBOARD_CONFIG.tables.journalRebox, "id, isbn, issn, title, project, lotno, boxno, status, remarks, issue_type, issue_reason, scanned_by, scanned_at, updated_at, created_at"),
            safeFetchAll(DASHBOARD_CONFIG.trackingTable, "id, user_name, scanned_by")
        ]);

        const inventoryCount = countRowsForUser(inventoryRows, user);
        const journalCount = countRowsForUser(journalRows, user);
        const reboxingCount = countRowsForUser(reboxingRows, user) + countRowsForUser(journalReboxRows, user);
        const trackingCount = countRowsForUser(trackingRows, user);

        // Personal activity metrics
        setText("trackingCount", formatNumber(trackingCount));
        setText("inventoryCount", formatNumber(inventoryCount));
        setText("journalCount", formatNumber(journalCount));
        setText("reboxingCount", formatNumber(reboxingCount));

        // System-wide warehouse totals
        setText("totalInventoryCount", formatNumber(inventoryRows.length));
        setText("totalJournalCount", formatNumber(journalRows.length));
        setText("totalReboxingCount", formatNumber(reboxingRows.length + (journalReboxRows ? journalReboxRows.length : 0)));
        setText("totalTrackingCount", formatNumber(trackingRows.length));

        // Combined personal shift count
        const myTotal = inventoryCount + journalCount + reboxingCount + trackingCount;
        setText("myTotalProcessed", formatNumber(myTotal));

        // Last synced time
        const now = new Date();
        setText("lastSyncTime", now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));

        // Normalize books for pipeline explorer
        allInventoryBooks = (inventoryRows || []).map(row => normalizeBook(row, "inventory"));
        allJournalBooks = (journalRows || []).map(row => normalizeBook(row, "journal"));
        allReboxingBooks = [
            ...(reboxingRows || []).map(row => normalizeBook(row, "reboxing")),
            ...(journalReboxRows || []).map(row => normalizeBook(row, "journal_rebox"))
        ];

        // Cache rows for dynamic leaderboard switches
        cachedDashboardRows = {
            inventoryRows: inventoryRows || [],
            journalRows: journalRows || [],
            reboxingRows: reboxingRows || [],
            journalReboxRows: journalReboxRows || []
        };

        // Render Staff Output Leaderboard (Top Scanners)
        computeAndRenderDashboardLeaderboard();

        // Populate and render pipeline views
        populateProjectFilter();
        updatePipelineKpisAndBar();
        applyBooksFilterAndRender();

    } catch (error) {
        console.error("Dashboard summary error:", error);
        setSummaryError();
        const tbody = document.getElementById("booksTableBody");
        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="8" class="text-center py-10 text-rose-500 font-semibold">
                        ⚠️ Unable to load warehouse pipeline data. Please refresh or check connection.
                    </td>
                </tr>
            `;
        }
    } finally {
        if (refreshIcon) refreshIcon.classList.remove("animate-spin");
    }
}

/* =========================================================
   PIPELINE DATA NORMALIZATION & STATS
   ========================================================= */

function normalizeBook(row, station) {
    const isInv = station === "inventory";
    const barcode = n(row.isbn || row.barcode) || "N/A";
    const title = n(row.physical_title || row.title) || "Untitled Book";
    const project = n(row.project) || "—";
    const lot = n(row.lotno || row.lot) || "—";
    const box = n(row.boxno || row.box) || "—";
    
    // Operator
    const operator = getUserField(row) || "—";

    const rawStatus = n(row.inventory_status || row.status);
    const isPending = !rawStatus || rawStatus.toLowerCase() === "pending";
    const issueType = n(row.issue_type);
    const effectiveRowRemarks = isPending ? "" : getEffectiveIssueRemarks(row.remarks);
    const issueReason = n(row.issue_reason || effectiveRowRemarks);

    // Determine category: "issues" | "processable" | "pending"
    let category = "pending";
    let statusLabel = "Pending";

    // Check Issues
    const hasIssue = (issueType && issueType.toLowerCase() !== "none" && issueType.toLowerCase() !== "no issue") ||
                    (issueReason && issueReason.toLowerCase() !== "none" && !isPending) ||
                    (!isPending && /reject|hold|missing|damage|discrepancy|counterfeit|duplicate|unscannable|incorrect/i.test(rawStatus));

    if (hasIssue) {
        category = "issues";
        statusLabel = rawStatus || issueType || "Flagged Issue";
    } else if (
        /processable|ok for scanning|reboxed|scanned|verified|completed|matched/i.test(rawStatus) ||
        (operator && operator !== "—" && rawStatus !== "Pending")
    ) {
        category = "processable";
        statusLabel = rawStatus && rawStatus !== "Pending" ? rawStatus : "Processable";
    } else {
        category = "pending";
        statusLabel = "Pending";
    }

    return {
        id: row.id || `${station}_${barcode}_${box}`,
        station: station === "journal" ? "Journal" : (station === "journal_rebox" ? "Journal Rebox" : (isInv ? "Inventory" : "Reboxing")),
        stationType: station, // "inventory" | "journal" | "reboxing" | "journal_rebox"
        barcode,
        title,
        project,
        lot,
        box,
        operator,
        category,
        statusLabel,
        rawStatus,
        issueType,
        issueReason,
        createdAt: row.created_at || row.inventory_date || row.scanned_at || ""
    };
}

function getActivePipelineBooks() {
    if (currentPipelineTab === "inventory") {
        return allInventoryBooks;
    } else if (currentPipelineTab === "journal") {
        return allJournalBooks;
    } else if (currentPipelineTab === "reboxing") {
        return allReboxingBooks;
    } else {
        return [...allInventoryBooks, ...allJournalBooks, ...allReboxingBooks];
    }
}

function calculatePipelineStats(books) {
    let total = books.length;
    let processable = 0;
    let pending = 0;
    let issues = 0;

    books.forEach(b => {
        if (b.category === "processable") processable++;
        else if (b.category === "issues") issues++;
        else pending++;
    });

    return { total, processable, pending, issues };
}

function updatePipelineKpisAndBar() {
    let books = getActivePipelineBooks();
    if (currentProjectFilter && currentProjectFilter !== "all") {
        books = books.filter(b => b.project === currentProjectFilter);
    }
    if (currentLotFilter && currentLotFilter !== "all") {
        books = books.filter(b => b.lot === currentLotFilter);
    }
    const stats = calculatePipelineStats(books);

    // Update labels based on active tab
    const totalLabel = document.getElementById("pipelineTotalLabel");
    const subTotal = document.getElementById("pipeSubTotal");
    if (totalLabel && subTotal) {
        const lotQualifier = currentLotFilter !== "all" ? ` (${currentLotFilter})` : "";
        if (currentPipelineTab === "inventory") {
            totalLabel.textContent = `Inventory Books${lotQualifier}`;
            subTotal.textContent = "In Inventory Receiving";
        } else if (currentPipelineTab === "reboxing") {
            totalLabel.textContent = `Reboxing Books${lotQualifier}`;
            subTotal.textContent = "In Reboxing Stations";
        } else {
            totalLabel.textContent = `Total Books${lotQualifier}`;
            subTotal.textContent = currentLotFilter !== "all" ? `Filtered to ${currentLotFilter}` : "Across all batches";
        }
    }

    // Counters
    setText("pipeCountTotal", formatNumber(stats.total));
    setText("pipeCountProcessable", formatNumber(stats.processable));
    setText("pipeCountPending", formatNumber(stats.pending));
    setText("pipeCountIssues", formatNumber(stats.issues));

    // Distribution percentages
    const total = stats.total;
    let pctProcessable = 0;
    let pctPending = 0;
    let pctIssues = 0;

    if (total > 0) {
        pctProcessable = ((stats.processable / total) * 100).toFixed(1);
        pctPending = ((stats.pending / total) * 100).toFixed(1);
        pctIssues = ((stats.issues / total) * 100).toFixed(1);
    }

    const barProcessable = document.getElementById("barProcessable");
    const barPending = document.getElementById("barPending");
    const barIssues = document.getElementById("barIssues");

    if (barProcessable) barProcessable.style.width = pctProcessable + "%";
    if (barPending) barPending.style.width = pctPending + "%";
    if (barIssues) barIssues.style.width = pctIssues + "%";

    const completedRatio = total > 0 ? ((stats.processable / total) * 100).toFixed(1) : 0;
    setText("pipelineProgressPercentText", `${completedRatio}% Processable & Verified`);

    setText("legProcessable", `${pctProcessable}% (${formatNumber(stats.processable)})`);
    setText("legPending", `${pctPending}% (${formatNumber(stats.pending)})`);
    setText("legIssues", `${pctIssues}% (${formatNumber(stats.issues)})`);
}

function populateProjectFilter() {
    const projSelect = document.getElementById("booksProjectFilter");
    if (!projSelect) return;

    const books = getActivePipelineBooks();
    const projects = [...new Set(books.map(b => b.project).filter(p => p && p !== "—"))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

    const previousVal = projSelect.value;
    projSelect.innerHTML = `<option value="all">All Projects (${projects.length})</option>`;
    projects.forEach(p => {
        const opt = document.createElement("option");
        opt.value = p;
        opt.textContent = `📁 ${p}`;
        projSelect.appendChild(opt);
    });

    if (projects.includes(previousVal)) {
        projSelect.value = previousVal;
        currentProjectFilter = previousVal;
    } else {
        projSelect.value = "all";
        currentProjectFilter = "all";
    }

    populateLotsFilter();
}

function populateLotsFilter() {
    const lotSelect = document.getElementById("booksLotFilter");
    if (!lotSelect) return;

    let books = getActivePipelineBooks();
    if (currentProjectFilter && currentProjectFilter !== "all") {
        books = books.filter(b => b.project === currentProjectFilter);
    }
    const lots = [...new Set(books.map(b => b.lot).filter(l => l && l !== "—"))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

    const previousVal = lotSelect.value;
    lotSelect.innerHTML = `<option value="all">All Lots (${lots.length})</option>`;
    lots.forEach(l => {
        const opt = document.createElement("option");
        opt.value = l;
        opt.textContent = `📦 ${l}`;
        lotSelect.appendChild(opt);
    });

    if (lots.includes(previousVal)) {
        lotSelect.value = previousVal;
        currentLotFilter = previousVal;
    } else {
        lotSelect.value = "all";
        currentLotFilter = "all";
    }
}

function switchPipelineTab(tab) {
    currentPipelineTab = tab;

    const btnAll = document.getElementById("pipelineTabBtnAll");
    const btnInv = document.getElementById("pipelineTabBtnInv");
    const btnRb = document.getElementById("pipelineTabBtnRb");

    const activeClasses = ["bg-white", "text-blue-600", "shadow-sm", "font-black"];
    const inactiveClasses = ["text-slate-600", "hover:text-slate-900", "font-bold"];

    [
        { el: btnAll, id: "all" },
        { el: btnInv, id: "inventory" },
        { el: btnRb, id: "reboxing" }
    ].forEach(item => {
        if (!item.el) return;
        if (item.id === tab) {
            item.el.classList.add(...activeClasses);
            item.el.classList.remove(...inactiveClasses);
        } else {
            item.el.classList.remove(...activeClasses);
            item.el.classList.add(...inactiveClasses);
        }
    });

    populateProjectFilter();
    updatePipelineKpisAndBar();
    currentBooksPage = 1;
    applyBooksFilterAndRender();
}

function onBooksSearchInput() {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
        const input = document.getElementById("booksSearchInput");
        currentSearchQuery = n(input?.value);
        currentBooksPage = 1;
        applyBooksFilterAndRender();
    }, 150);
}

function onBooksProjectFilterChange() {
    const projSelect = document.getElementById("booksProjectFilter");
    currentProjectFilter = projSelect ? projSelect.value : "all";
    populateLotsFilter();
    currentLotFilter = "all";
    const lotSelect = document.getElementById("booksLotFilter");
    if (lotSelect) lotSelect.value = "all";
    updatePipelineKpisAndBar();
    currentBooksPage = 1;
    applyBooksFilterAndRender();
}

function onBooksFilterChange() {
    const statusSelect = document.getElementById("booksStatusFilter");
    const projSelect = document.getElementById("booksProjectFilter");
    const lotSelect = document.getElementById("booksLotFilter");
    currentStatusFilter = statusSelect ? statusSelect.value : "all";
    currentProjectFilter = projSelect ? projSelect.value : "all";
    currentLotFilter = lotSelect ? lotSelect.value : "all";
    updatePipelineKpisAndBar();
    currentBooksPage = 1;
    applyBooksFilterAndRender();
}

function quickFilterStatus(status) {
    const statusSelect = document.getElementById("booksStatusFilter");
    if (!statusSelect) return;
    if (currentStatusFilter === status) {
        statusSelect.value = "all";
        currentStatusFilter = "all";
    } else {
        statusSelect.value = status;
        currentStatusFilter = status;
    }
    currentBooksPage = 1;
    applyBooksFilterAndRender();
    const table = document.getElementById("booksTableBody");
    if (table) {
        table.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
}

function changeBooksPage(delta) {
    currentBooksPage += delta;
    applyBooksFilterAndRender();
}

function applyBooksFilterAndRender() {
    const tbody = document.getElementById("booksTableBody");
    if (!tbody) return;

    let list = getActivePipelineBooks();

    // Filter Status
    if (currentStatusFilter && currentStatusFilter !== "all") {
        list = list.filter(b => b.category === currentStatusFilter);
    }

    // Filter Project
    if (currentProjectFilter && currentProjectFilter !== "all") {
        list = list.filter(b => b.project === currentProjectFilter);
    }

    // Filter Lot
    if (currentLotFilter && currentLotFilter !== "all") {
        list = list.filter(b => b.lot === currentLotFilter);
    }

    // Filter Search
    if (currentSearchQuery) {
        const q = currentSearchQuery.toLowerCase();
        list = list.filter(b =>
            b.title.toLowerCase().includes(q) ||
            b.barcode.toLowerCase().includes(q) ||
            b.box.toLowerCase().includes(q) ||
            b.lot.toLowerCase().includes(q) ||
            b.project.toLowerCase().includes(q) ||
            b.operator.toLowerCase().includes(q) ||
            b.statusLabel.toLowerCase().includes(q)
        );
    }

    // Counter
    setText("booksTableCounter", formatNumber(list.length));

    // Pagination
    const totalCount = list.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / BOOKS_PER_PAGE));
    if (currentBooksPage > totalPages) currentBooksPage = totalPages;
    if (currentBooksPage < 1) currentBooksPage = 1;

    const startIdx = (currentBooksPage - 1) * BOOKS_PER_PAGE;
    const endIdx = Math.min(startIdx + BOOKS_PER_PAGE, totalCount);
    const pageItems = list.slice(startIdx, endIdx);

    // Update pagination controls
    if (totalCount === 0) {
        setText("booksPaginationText", "No matching books found");
    } else {
        setText("booksPaginationText", `Showing ${startIdx + 1}–${endIdx} of ${formatNumber(totalCount)} book(s)`);
    }

    setText("booksPageNumPill", `Page ${currentBooksPage} of ${totalPages}`);

    const prevBtn = document.getElementById("booksPrevBtn");
    const nextBtn = document.getElementById("booksNextBtn");
    if (prevBtn) prevBtn.disabled = currentBooksPage <= 1;
    if (nextBtn) nextBtn.disabled = currentBooksPage >= totalPages;

    if (pageItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" class="text-center py-12 text-slate-400 font-semibold">
                    <div class="text-2xl mb-1.5">🔍</div>
                    <div class="text-slate-600 font-bold">No books found matching the selected criteria</div>
                    <div class="text-xs text-slate-400 mt-1">Try clearing your search query or selecting "All Statuses"</div>
                </td>
            </tr>
        `;
        return;
    }

    let rowsHtml = "";
    pageItems.forEach((book, idx) => {
        const rowNumber = startIdx + idx + 1;
        const stationBadge = book.stationType === "inventory"
            ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-50 text-blue-700 border border-blue-200">📦 Inventory</span>`
            : `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-50 text-purple-700 border border-purple-200">🔄 Reboxing</span>`;

        let statusBadge = "";
        if (book.category === "processable") {
            statusBadge = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>${esc(book.statusLabel)}</span>`;
        } else if (book.category === "issues") {
            const tip = book.issueReason || book.issueType || "Flagged issue";
            statusBadge = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200" title="${esc(tip)}"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>${esc(book.statusLabel)}</span>`;
        } else {
            statusBadge = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200"><span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>Pending</span>`;
        }

        rowsHtml += `
            <tr class="hover:bg-slate-50/80 transition border-b border-slate-100 last:border-b-0">
                <td class="py-3 px-3.5 text-center text-slate-400 font-mono text-[11px]">${rowNumber}</td>
                <td class="py-3 px-3.5">
                    <span class="font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded text-[11px] border border-slate-200/60 select-all">${esc(book.barcode)}</span>
                </td>
                <td class="py-3 px-3.5">
                    <div class="font-bold text-slate-900 truncate max-w-[180px] sm:max-w-[240px] md:max-w-[280px]" title="${esc(book.title)}">
                        ${esc(book.title)}
                    </div>
                </td>
                <td class="py-3 px-3.5 whitespace-nowrap">
                    ${stationBadge}
                </td>
                <td class="py-3 px-3.5 whitespace-nowrap">
                    <div class="font-bold text-slate-800">${esc(book.project)}</div>
                    <div class="text-[10px] text-slate-400 font-semibold">Lot: ${esc(book.lot)}</div>
                </td>
                <td class="py-3 px-3.5 whitespace-nowrap">
                    <span class="font-bold text-slate-800 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-md text-[11px]">
                        ${esc(book.box)}
                    </span>
                </td>
                <td class="py-3 px-3.5 whitespace-nowrap">
                    ${statusBadge}
                </td>
                <td class="py-3 px-3.5 whitespace-nowrap">
                    <span class="text-slate-600 font-semibold text-[11px]">${esc(book.operator)}</span>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = rowsHtml;
}

function setSummaryLoading() {
    [
        "trackingCount", "inventoryCount", "reboxingCount",
        "pipeCountTotal", "pipeCountProcessable", "pipeCountPending", "pipeCountIssues"
    ].forEach(id => setText(id, "..."));
}

function setSummaryError() {
    [
        "trackingCount", "inventoryCount", "reboxingCount",
        "pipeCountTotal", "pipeCountProcessable", "pipeCountPending", "pipeCountIssues"
    ].forEach(id => setText(id, "—"));
}

function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
}

function formatNumber(number) {
    return Number(number || 0).toLocaleString();
}

function openPage(page) {
    const url = DASHBOARD_CONFIG.pages[page];
    if (!url) {
        console.error("Dashboard page not configured:", page);
        return;
    }
    window.location.href = url;
}

function openInventory() { openPage("inventory"); }
function openTracking() { openPage("tracking"); }
function openReboxing() { openPage("reboxing"); }
function goToDashboard() { window.location.href = DASHBOARD_CONFIG.pages.dashboard; }

function refreshDashboard() {
    loadSummary();
}

function logout() {
    const keys = [
        "userName", "username", "role", "inventoryProject", "inventoryLot",
        "inventoryBox"
    ];
    keys.forEach(key => localStorage.removeItem(key));
    sessionStorage.removeItem("rebox_session_id");
    window.location.href = "index.html";
}

function toggleSidebar(forceOpen = null) {
    const el = document.getElementById("sidebarDrawer");
    const backdrop = document.getElementById("sidebarBackdrop");
    if (!el) return;
    let isOpen = false;
    if (forceOpen === true) {
        el.classList.add("translate-x-0");
        el.classList.remove("-translate-x-full");
        isOpen = true;
    } else if (forceOpen === false) {
        el.classList.remove("translate-x-0");
        el.classList.add("-translate-x-full");
        isOpen = false;
    } else {
        el.classList.toggle("translate-x-0");
        el.classList.toggle("-translate-x-full");
        isOpen = el.classList.contains("translate-x-0");
    }
    if (backdrop) {
        if (isOpen) {
            backdrop.classList.remove("hidden");
        } else {
            backdrop.classList.add("hidden");
        }
    }
}

/* =========================================================
   DASHBOARD STAFF OUTPUT LEADERBOARD (TOP SCANNERS)
   ========================================================= */

let dashboardLeaderboardTimeframe = "today"; // "today" | "all_time" | "custom"
let currentDashboardTimePreset = "today"; // "today" | "yesterday" | "first_shift" | "second_shift" | "week" | "all_time" | "custom"
let currentDashboardStation = "all"; // "all" | "book_inv" | "journal_inv" | "book_rebox" | "journal_rebox"
let dashboardLeaderboardSortOrder = "desc"; // "desc" (High -> Low, Fastest First) | "asc" (Low -> High, Slowest First)
let dashboardCustomStart = null;
let dashboardCustomEnd = null;

let cachedDashboardRows = {
    inventoryRows: [],
    journalRows: [],
    reboxingRows: [],
    journalReboxRows: []
};

function formatDateTimeLocal(date) {
    if (!date || isNaN(date.getTime())) return "";
    const pad = val => String(val).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatTimeDisplay(date) {
    if (!date) return "—";
    const d = typeof date === "string" ? new Date(date) : date;
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateTimeDisplay(date) {
    if (!date) return "—";
    const d = typeof date === "string" ? new Date(date) : date;
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function isDateToday(dateStr) {
    if (!dateStr) return false;
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return false;
        const now = new Date();
        return d.getFullYear() === now.getFullYear() &&
               d.getMonth() === now.getMonth() &&
               d.getDate() === now.getDate();
    } catch (e) {
        return false;
    }
}

function getDashboardActiveTimeWindow() {
    const now = new Date();
    let start = null;
    let end = null;
    let label = "";

    if (currentDashboardTimePreset === "today") {
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        label = `Today (${now.toLocaleDateString()})`;
    } else if (currentDashboardTimePreset === "yesterday") {
        const yest = new Date(now);
        yest.setDate(yest.getDate() - 1);
        start = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 0, 0, 0, 0);
        end = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 23, 59, 59, 999);
        label = `Yesterday (${yest.toLocaleDateString()})`;
    } else if (currentDashboardTimePreset === "shift_6am_3pm" || currentDashboardTimePreset === "6am_3pm") {
        // 6:00 AM to 3:00 PM (15:00)
        let baseDate = now;
        if (now.getHours() < 6) {
            baseDate = new Date(now);
            baseDate.setDate(baseDate.getDate() - 1);
        }
        start = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 6, 0, 0, 0);
        end = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 15, 0, 0, 0);
        const dayLabel = baseDate.toDateString() === now.toDateString() ? "" : " (Yesterday)";
        label = `6:00 AM - 3:00 PM${dayLabel}`;
    } else if (currentDashboardTimePreset === "shift_2pm_11pm" || currentDashboardTimePreset === "2pm_11pm") {
        // 2:00 PM (14:00) to 11:00 PM (23:00)
        let baseDate = now;
        if (now.getHours() < 14) {
            baseDate = new Date(now);
            baseDate.setDate(baseDate.getDate() - 1);
        }
        start = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 14, 0, 0, 0);
        end = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 23, 0, 0, 0);
        const dayLabel = baseDate.toDateString() === now.toDateString() ? "" : " (Yesterday)";
        label = `2:00 PM - 11:00 PM${dayLabel}`;
    } else if (currentDashboardTimePreset === "first_shift" || currentDashboardTimePreset === "morning_shift") {
        // 1st Shift: 6:00 AM to 6:00 PM (18:00)
        let baseDate = now;
        if (now.getHours() < 6) {
            baseDate = new Date(now);
            baseDate.setDate(baseDate.getDate() - 1);
        }
        start = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 6, 0, 0, 0);
        end = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 18, 0, 0, 0);
        const dayLabel = baseDate.toDateString() === now.toDateString() ? "" : " (Yesterday)";
        label = `1st Shift (6:00 AM - 6:00 PM)${dayLabel}`;
    } else if (currentDashboardTimePreset === "second_shift" || currentDashboardTimePreset === "night_shift") {
        // 2nd Shift: 6:00 PM (18:00) to 6:00 AM (06:00)
        if (now.getHours() >= 18) {
            start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0, 0, 0);
            const tmrw = new Date(now);
            tmrw.setDate(tmrw.getDate() + 1);
            end = new Date(tmrw.getFullYear(), tmrw.getMonth(), tmrw.getDate(), 6, 0, 0, 0);
        } else {
            const yest = new Date(now);
            yest.setDate(yest.getDate() - 1);
            start = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 18, 0, 0, 0);
            end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 6, 0, 0, 0);
        }
        label = `2nd Shift (6:00 PM - 6:00 AM)`;
    } else if (currentDashboardTimePreset === "week") {
        const weekAgo = new Date(now);
        weekAgo.setDate(weekAgo.getDate() - 7);
        start = new Date(weekAgo.getFullYear(), weekAgo.getMonth(), weekAgo.getDate(), 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        label = `Last 7 Days (${weekAgo.toLocaleDateString()} - ${now.toLocaleDateString()})`;
    } else if (currentDashboardTimePreset === "custom") {
        start = dashboardCustomStart;
        end = dashboardCustomEnd;
        label = `Custom Range: ${start ? formatDateTimeDisplay(start) : 'Start'} ➔ ${end ? formatDateTimeDisplay(end) : 'End'}`;
    } else { // "all_time"
        start = null;
        end = null;
        label = "All-Time Lifetime";
    }

    return { start, end, label, isAllTime: currentDashboardTimePreset === "all_time" };
}

function setDashboardTimeAdjustmentPreset(preset) {
    currentDashboardTimePreset = preset || "today";
    if (preset === "all_time") {
        dashboardLeaderboardTimeframe = "all_time";
    } else if (preset === "today") {
        dashboardLeaderboardTimeframe = "today";
    } else {
        dashboardLeaderboardTimeframe = "custom";
    }

    // Update preset buttons in panel
    document.querySelectorAll(".dash-time-preset-btn").forEach(btn => {
        btn.classList.toggle("active", btn.getAttribute("data-preset") === currentDashboardTimePreset);
    });

    // Update timeframe buttons in header
    const btnToday = document.getElementById("dashLeaderboardBtnToday");
    const btnAllTime = document.getElementById("dashLeaderboardBtnAllTime");
    if (btnToday) {
        if (currentDashboardTimePreset === "today") {
            btnToday.className = "px-3.5 py-1.5 rounded-xl text-xs font-black transition active:scale-95 bg-white text-amber-700 shadow-sm flex items-center gap-1.5";
        } else {
            btnToday.className = "px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition active:scale-95 flex items-center gap-1.5";
        }
    }
    if (btnAllTime) {
        if (currentDashboardTimePreset === "all_time") {
            btnAllTime.className = "px-3.5 py-1.5 rounded-xl text-xs font-black transition active:scale-95 bg-white text-amber-700 shadow-sm flex items-center gap-1.5";
        } else {
            btnAllTime.className = "px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition active:scale-95 flex items-center gap-1.5";
        }
    }

    const win = getDashboardActiveTimeWindow();
    const startInput = document.getElementById("dashTimeFilterStart");
    const endInput = document.getElementById("dashTimeFilterEnd");
    if (startInput && win.start) startInput.value = formatDateTimeLocal(win.start);
    if (endInput && win.end) endInput.value = formatDateTimeLocal(win.end);

    computeAndRenderDashboardLeaderboard();
}

function onDashCustomDateTimeInputChange() {
    document.querySelectorAll(".dash-time-preset-btn").forEach(btn => btn.classList.remove("active"));
}

function applyDashCustomTimeRange() {
    const startVal = document.getElementById("dashTimeFilterStart")?.value;
    const endVal = document.getElementById("dashTimeFilterEnd")?.value;

    if (!startVal && !endVal) {
        alert("Please specify a Starting Date & Time and an Ending Date & Time.");
        return;
    }

    dashboardCustomStart = startVal ? new Date(startVal) : null;
    dashboardCustomEnd = endVal ? new Date(endVal) : null;

    if (dashboardCustomStart && dashboardCustomEnd && dashboardCustomStart > dashboardCustomEnd) {
        alert("Starting Date & Time must be before Ending Date & Time.");
        return;
    }

    currentDashboardTimePreset = "custom";
    dashboardLeaderboardTimeframe = "custom";

    document.querySelectorAll(".dash-time-preset-btn").forEach(btn => btn.classList.remove("active"));
    const btnToday = document.getElementById("dashLeaderboardBtnToday");
    const btnAllTime = document.getElementById("dashLeaderboardBtnAllTime");
    if (btnToday) btnToday.className = "px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition active:scale-95 flex items-center gap-1.5";
    if (btnAllTime) btnAllTime.className = "px-3.5 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition active:scale-95 flex items-center gap-1.5";

    computeAndRenderDashboardLeaderboard();
}

function resetDashTimeAdjustment() {
    dashboardCustomStart = null;
    dashboardCustomEnd = null;
    setDashboardTimeAdjustmentPreset("today");
}

function switchDashboardLeaderboardStation(station) {
    currentDashboardStation = station || "all";
    const select = document.getElementById("dashLeaderboardStationSelect");
    if (select && select.value !== currentDashboardStation) {
        select.value = currentDashboardStation;
    }
    computeAndRenderDashboardLeaderboard();
}

function switchDashboardLeaderboardSort(order) {
    dashboardLeaderboardSortOrder = order === "asc" ? "asc" : "desc";
    const btnDesc = document.getElementById("dashLeaderboardBtnSortDesc");
    const btnAsc = document.getElementById("dashLeaderboardBtnSortAsc");
    if (btnDesc && btnAsc) {
        if (dashboardLeaderboardSortOrder === "desc") {
            btnDesc.className = "px-3 py-1.5 rounded-xl text-xs font-black transition active:scale-95 bg-white text-amber-700 shadow-sm flex items-center gap-1";
            btnAsc.className = "px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition active:scale-95 flex items-center gap-1";
        } else {
            btnDesc.className = "px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition active:scale-95 flex items-center gap-1";
            btnAsc.className = "px-3 py-1.5 rounded-xl text-xs font-black transition active:scale-95 bg-white text-amber-700 shadow-sm flex items-center gap-1";
        }
    }
    computeAndRenderDashboardLeaderboard();
}

function switchDashboardLeaderboardTimeframe(timeframe) {
    setDashboardTimeAdjustmentPreset(timeframe || "today");
}

function computeAndRenderDashboardLeaderboard() {
    const container = document.getElementById("dashboardLeaderboardContainer");
    if (!container) return;

    const timeWin = getDashboardActiveTimeWindow();
    const isDesc = dashboardLeaderboardSortOrder === "desc";
    const station = currentDashboardStation || "all";

    // Update active time window pill
    const winPill = document.getElementById("dashActiveTimeWindowPill");
    if (winPill) {
        winPill.textContent = `⏱️ ${timeWin.label}`;
    }

    const stationLabelMap = {
        all: "All Stations (Combined Output)",
        book_inv: "Book Inventory",
        journal_inv: "Journal Inventory",
        book_rebox: "Book Reboxing",
        journal_rebox: "Journal Reboxing"
    };

    const staffMap = new Map();

    const getOrCreateStaff = (rawName) => {
        const displayName = n(rawName) || "Unknown Staff";
        const key = displayName.toLowerCase();
        if (!staffMap.has(key)) {
            staffMap.set(key, {
                key: key,
                name: displayName,
                count: 0,
                bookInv: 0,
                journalInv: 0,
                bookRebox: 0,
                journalRebox: 0,
                firstScanTime: null,
                lastScanTime: null
            });
        }
        return staffMap.get(key);
    };

    const recordScan = (rawUser, dateStr, stationCategory) => {
        if (!rawUser) return;
        // Station filter
        if (station !== "all" && station !== stationCategory) return;

        // Date check
        let scanTime = null;
        if (dateStr) {
            const d = new Date(dateStr);
            if (!isNaN(d.getTime())) scanTime = d;
        }

        // Active time window filter
        if (!timeWin.isAllTime) {
            if (timeWin.start && (!scanTime || scanTime < timeWin.start)) return;
            if (timeWin.end && (!scanTime || scanTime > timeWin.end)) return;
        }

        const s = getOrCreateStaff(rawUser);
        s.count++;
        if (stationCategory === "book_inv") s.bookInv++;
        else if (stationCategory === "journal_inv") s.journalInv++;
        else if (stationCategory === "book_rebox") s.bookRebox++;
        else if (stationCategory === "journal_rebox") s.journalRebox++;

        if (scanTime) {
            if (!s.firstScanTime || scanTime < s.firstScanTime) s.firstScanTime = scanTime;
            if (!s.lastScanTime || scanTime > s.lastScanTime) s.lastScanTime = scanTime;
        }
    };

    // 1. Process Book Inventory
    (cachedDashboardRows.inventoryRows || []).forEach(r => {
        recordScan(getUserField(r), r.inventory_date || r.updated_at || r.created_at, "book_inv");
    });

    // 2. Process Journal Inventory
    (cachedDashboardRows.journalRows || []).forEach(r => {
        recordScan(getUserField(r), r.inventory_date || r.updated_at || r.created_at, "journal_inv");
    });

    // 3. Process Book Reboxing
    (cachedDashboardRows.reboxingRows || []).forEach(r => {
        recordScan(getUserField(r), r.scanned_at || r.updated_at || r.created_at, "book_rebox");
    });

    // 4. Process Journal Reboxing
    (cachedDashboardRows.journalReboxRows || []).forEach(r => {
        recordScan(getUserField(r), r.scanned_at || r.updated_at || r.created_at, "journal_rebox");
    });

    const activeList = Array.from(staffMap.values())
        .filter(s => s.count > 0)
        .sort((a, b) => {
            const diff = isDesc ? (b.count - a.count) : (a.count - b.count);
            if (diff !== 0) return diff;
            return a.name.localeCompare(b.name, undefined, { numeric: true });
        });

    const totalScans = activeList.reduce((sum, s) => sum + s.count, 0);

    // Update period summary banner
    const bannerEl = document.getElementById("dashTimeAdjustmentSummaryBanner");
    const bannerText = document.getElementById("dashTimeSummaryText");
    const bannerCounts = document.getElementById("dashTimeSummaryCounts");
    if (bannerEl && bannerText && bannerCounts) {
        bannerEl.style.display = "flex";
        bannerText.innerHTML = `Active Time Window: <strong>${esc(timeWin.label)}</strong> • Station: <strong>${esc(stationLabelMap[station] || "All Stations")}</strong>`;
        bannerCounts.innerHTML = `Total Output: <strong>${totalScans.toLocaleString()}</strong> scans across <strong>${activeList.length}</strong> active operators`;
    }

    if (activeList.length === 0) {
        container.innerHTML = `
            <div class="text-center py-10 bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl">
                <div class="text-3xl mb-2">🏆</div>
                <h4 class="font-bold text-slate-800 text-sm">No scans found for the selected time window &amp; station</h4>
                <p class="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                    Active Window: <strong>${esc(timeWin.label)}</strong> • Station: <strong>${esc(stationLabelMap[station] || "All Stations")}</strong>.
                </p>
                <button type="button" onclick="setDashboardTimeAdjustmentPreset('all_time')" class="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer">
                    ⭐ View All-Time (Lifetime) Scanners
                </button>
            </div>
        `;
        return;
    }

    const first = activeList[0] || null;
    const second = activeList[1] || null;
    const third = activeList[2] || null;
    const rest = activeList.slice(3);

    const maxOutput = activeList.length > 0 ? Math.max(...activeList.map(s => s.count)) : 0;
    const minOutput = activeList.length > 0 ? Math.min(...activeList.map(s => s.count)) : 0;

    const getSpeedBadge = (cnt) => {
        if (cnt === maxOutput) return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black">👑 Fastest</span>`;
        if (activeList.length > 1 && cnt === minOutput) return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[10px] font-black">🐢 Slowest</span>`;
        if (maxOutput > minOutput && (cnt - minOutput) / (maxOutput - minOutput) >= 0.5) return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 text-[10px] font-black">⚡ High Output</span>`;
        return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-black">⚖️ Steady</span>`;
    };

    const getTimeInfo = (s) => {
        if (!s || !s.firstScanTime || !s.lastScanTime) return "";
        const fStr = formatTimeDisplay(s.firstScanTime);
        const lStr = formatTimeDisplay(s.lastScanTime);
        let durationPace = "";
        if (s.count > 1) {
            const diffMs = s.lastScanTime.getTime() - s.firstScanTime.getTime();
            const totalMinutes = Math.max(1, Math.round(diffMs / 60000));
            const hours = Math.floor(totalMinutes / 60);
            const mins = totalMinutes % 60;
            const durStr = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
            const hoursFraction = Math.max(0.08, totalMinutes / 60);
            const pace = Math.round(s.count / hoursFraction);
            durationPace = `<span class="text-blue-700 font-extrabold">⏱️ ${durStr} (~${pace}/hr)</span>`;
        }
        return `
            <div class="mt-2 text-[10px] font-bold text-slate-600 bg-white/90 px-2.5 py-1 rounded-md border border-slate-200/90 flex items-center justify-between flex-wrap gap-1">
                <span>🟢 Start: <b class="text-emerald-700">${fStr}</b></span>
                <span>🛑 End: <b class="text-rose-700">${lStr}</b></span>
                ${durationPace}
            </div>
        `;
    };

    const cachedAvatars = (() => {
        try { return JSON.parse(localStorage.getItem("sheeshables_user_avatars") || "{}"); } catch(e){ return {}; }
    })();

    const getAvatarHtml = (s) => {
        if (!s) return "";
        const av = cachedAvatars[s.key] || "";
        if (av) {
            return `<img src="${esc(av)}" alt="${esc(s.name)}" class="w-full h-full object-cover rounded-full">`;
        }
        return esc(s.name.charAt(0).toUpperCase());
    };

    const goldTrophy = isDesc ? "🥇 #1 TOP SCANNER &amp; OUTPUT" : "🐢 #1 LOWEST OUTPUT (SLOWEST)";
    const silverTrophy = isDesc ? "🥈 2nd Place Runner-Up" : "⚠️ 2nd Lowest Output";
    const bronzeTrophy = isDesc ? "🥉 3rd Place" : "⚠️ 3rd Lowest Output";

    const topBannerIcon = isDesc ? "👑" : "🐢";
    const topBannerLabel = isDesc ? "Top Warehouse Scanner" : "Lowest Output Operator (Slowest)";
    const topBannerDesc = isDesc
        ? `<strong class="text-sm sm:text-base font-black text-amber-950">${esc(first.name)}</strong> is leading with <b>${first.count.toLocaleString()}</b> scans (${Math.round((first.count / totalScans) * 100)}% share).`
        : `<strong class="text-sm sm:text-base font-black text-rose-950">${esc(first.name)}</strong> has logged <b>${first.count.toLocaleString()}</b> scans (${Math.round((first.count / totalScans) * 100)}% share).`;
    const bannerBgClass = isDesc ? "bg-amber-50/80 border-amber-200/80" : "bg-rose-50/80 border-rose-200/80";

    const renderCardStationBreakdown = (s) => `
        <div class="flex flex-wrap justify-center gap-1 text-[10px] font-bold">
            <span class="bg-white px-2 py-0.5 rounded border border-slate-200 text-blue-700">📦 Books: ${s.bookInv}</span>
            <span class="bg-white px-2 py-0.5 rounded border border-slate-200 text-emerald-700">📰 Journals: ${s.journalInv}</span>
            <span class="bg-white px-2 py-0.5 rounded border border-slate-200 text-amber-700">🔄 Book RB: ${s.bookRebox}</span>
            <span class="bg-white px-2 py-0.5 rounded border border-slate-200 text-purple-700">📰 Journal RB: ${s.journalRebox}</span>
        </div>
    `;

    container.innerHTML = `
        <!-- Top Announcement Strip -->
        <div class="flex items-center justify-between ${bannerBgClass} border rounded-2xl p-4 mb-6 flex-wrap gap-3">
            <div class="flex items-center gap-3">
                <span class="text-2xl">${topBannerIcon}</span>
                <div>
                    <span class="text-[10px] font-black uppercase tracking-wider ${isDesc ? 'text-amber-700' : 'text-rose-700'} block">${topBannerLabel}</span>
                    <span class="text-xs ${isDesc ? 'text-amber-800' : 'text-rose-800'} font-semibold">${topBannerDesc}</span>
                </div>
            </div>
            <div class="text-xs text-slate-500 font-bold bg-white px-3.5 py-1.5 rounded-xl border border-slate-200 shadow-xs">
                Total Output: <strong class="text-slate-800">${totalScans.toLocaleString()}</strong> items (${esc(timeWin.label)})
            </div>
        </div>

        <!-- 3-Column Podium Display -->
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4 items-end mb-6">
            <!-- 2nd Place (Silver) -->
            ${second ? `
                <div class="bg-gradient-to-b from-slate-50 to-slate-100/70 border-2 border-slate-300 rounded-2xl p-5 text-center flex flex-col justify-between shadow-xs order-2 md:order-1 min-h-[260px]">
                    <div>
                        <span class="inline-flex items-center gap-1 px-3 py-0.5 rounded-full bg-slate-200 text-slate-800 text-[10px] font-black uppercase tracking-wider mb-2">
                            ${silverTrophy}
                        </span>
                        <div class="mb-2">${getSpeedBadge(second.count)}</div>
                        <div class="w-14 h-14 rounded-full bg-white text-slate-700 flex items-center justify-center text-lg font-black mx-auto mb-2.5 border-2 border-slate-300 shadow-xs overflow-hidden">
                            ${getAvatarHtml(second)}
                        </div>
                        <h4 class="font-black text-slate-900 text-sm leading-tight">${esc(second.name)}</h4>
                        <div class="text-2xl font-black text-slate-800 mt-2">${second.count.toLocaleString()}</div>
                        <span class="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Items Scanned</span>
                    </div>

                    <div class="mt-4 pt-3 border-t border-slate-200/80">
                        ${renderCardStationBreakdown(second)}
                        <div class="mt-2 text-[10px] text-slate-400 font-semibold">
                            ${Math.round((second.count / totalScans) * 100)}% of total output
                        </div>
                        ${getTimeInfo(second)}
                    </div>
                </div>
            ` : `
                <div class="bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-5 text-center flex items-center justify-center text-slate-400 text-xs font-semibold order-2 md:order-1 min-h-[220px]">
                    Awaiting 2nd operator scans
                </div>
            `}

            <!-- 1st Place (Gold Champion / Primary) -->
            <div class="bg-gradient-to-b from-amber-50 via-amber-100/60 to-yellow-100/70 border-2 border-amber-400 rounded-2xl p-6 text-center flex flex-col justify-between shadow-md order-1 md:order-2 md:-translate-y-2 min-h-[300px]">
                <div>
                    <span class="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-600 text-white text-[11px] font-black uppercase tracking-wider mb-2 shadow-xs">
                        ${goldTrophy}
                    </span>
                    <div class="mb-2">${getSpeedBadge(first.count)}</div>
                    <div class="w-18 h-18 rounded-full bg-white text-amber-800 flex items-center justify-center text-2xl font-black mx-auto mb-2.5 border-4 border-amber-400 ring-4 ring-amber-200 shadow-md overflow-hidden">
                        ${getAvatarHtml(first)}
                    </div>
                    <h4 class="font-black text-amber-950 text-base leading-tight">${esc(first.name)}</h4>
                    <div class="text-4xl font-black text-amber-900 mt-2 tracking-tight">${first.count.toLocaleString()}</div>
                    <span class="text-[10px] font-extrabold text-amber-700 uppercase tracking-wider block">Items Scanned (${esc(timeWin.label)})</span>
                </div>

                <div class="mt-4 pt-3 border-t border-amber-300/60">
                    ${renderCardStationBreakdown(first)}
                    <div class="mt-2.5">
                        <div class="flex justify-between text-[11px] font-black text-amber-900 mb-1">
                            <span>Warehouse Output Share</span>
                            <span>${Math.round((first.count / totalScans) * 100)}%</span>
                        </div>
                        <div class="w-full h-2 bg-amber-200/80 rounded-full overflow-hidden">
                            <div class="bg-amber-600 h-full rounded-full" style="width:${Math.max(5, Math.round((first.count / totalScans) * 100))}%;"></div>
                        </div>
                    </div>
                    ${getTimeInfo(first)}
                </div>
            </div>

            <!-- 3rd Place (Bronze) -->
            ${third ? `
                <div class="bg-gradient-to-b from-orange-50 to-orange-100/70 border-2 border-orange-300 rounded-2xl p-5 text-center flex flex-col justify-between shadow-xs order-3 min-h-[260px]">
                    <div>
                        <span class="inline-flex items-center gap-1 px-3 py-0.5 rounded-full bg-orange-200 text-orange-900 text-[10px] font-black uppercase tracking-wider mb-2">
                            ${bronzeTrophy}
                        </span>
                        <div class="mb-2">${getSpeedBadge(third.count)}</div>
                        <div class="w-14 h-14 rounded-full bg-white text-orange-800 flex items-center justify-center text-lg font-black mx-auto mb-2.5 border-2 border-orange-300 shadow-xs overflow-hidden">
                            ${getAvatarHtml(third)}
                        </div>
                        <h4 class="font-black text-slate-900 text-sm leading-tight">${esc(third.name)}</h4>
                        <div class="text-2xl font-black text-orange-950 mt-2">${third.count.toLocaleString()}</div>
                        <span class="text-[10px] font-bold text-orange-800 uppercase tracking-wider block">Items Scanned</span>
                    </div>

                    <div class="mt-4 pt-3 border-t border-orange-200/80">
                        ${renderCardStationBreakdown(third)}
                        <div class="mt-2 text-[10px] text-slate-400 font-semibold">
                            ${Math.round((third.count / totalScans) * 100)}% of total output
                        </div>
                        ${getTimeInfo(third)}
                    </div>
                </div>
            ` : `
                <div class="bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-5 text-center flex items-center justify-center text-slate-400 text-xs font-semibold order-3 min-h-[220px]">
                    Awaiting 3rd operator scans
                </div>
            `}
        </div>

        <!-- Remaining Ranked Staff Table (4th, 5th, etc.) -->
        ${rest.length > 0 ? `
            <div class="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
                <div class="flex justify-between items-center mb-3">
                    <div class="text-xs font-black uppercase tracking-wider text-slate-500">
                        Other Active Warehouse Operators (${rest.length})
                    </div>
                    <span class="text-[11px] font-bold text-slate-500">
                        ${isDesc ? 'Sorted High ➔ Low (Fastest First)' : 'Sorted Low ➔ High (Slowest First)'}
                    </span>
                </div>
                <div class="space-y-2">
                    ${rest.map((s, idx) => `
                        <div class="flex items-center justify-between bg-white border border-slate-200/70 rounded-xl p-3 shadow-2xs hover:border-slate-300 transition">
                            <div class="flex items-center gap-3">
                                <span class="w-6 text-center text-xs font-black text-slate-400">#${idx + 4}</span>
                                <div class="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-black text-slate-700 overflow-hidden border border-slate-200">
                                    ${getAvatarHtml(s)}
                                </div>
                                <div>
                                    <span class="font-bold text-slate-900 text-xs">${esc(s.name)}</span>
                                    <div class="mt-0.5">${getSpeedBadge(s.count)}</div>
                                </div>
                            </div>
                            <div class="flex items-center gap-4 text-right">
                                <div class="hidden sm:flex flex-col items-end text-[10px] text-slate-500">
                                    <div class="flex items-center gap-1 font-bold">
                                        <span>📦 ${s.bookInv}</span>
                                        <span>•</span>
                                        <span>📰 ${s.journalInv}</span>
                                        <span>•</span>
                                        <span>🔄 ${s.bookRebox}</span>
                                        <span>•</span>
                                        <span>📰 ${s.journalRebox}</span>
                                    </div>
                                    ${(s.firstScanTime && s.lastScanTime) ? `
                                        <div class="text-[9.5px] font-semibold text-slate-500 mt-0.5">
                                            🟢 Start: <b class="text-emerald-700">${formatTimeDisplay(s.firstScanTime)}</b> • 🛑 End: <b class="text-rose-700">${formatTimeDisplay(s.lastScanTime)}</b>
                                        </div>
                                    ` : ''}
                                </div>
                                <div>
                                    <strong class="text-slate-900 text-sm font-black">${s.count.toLocaleString()}</strong>
                                    <span class="text-[10px] text-slate-400 font-semibold block">scans</span>
                                </div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>
        ` : ''}
    `;
}

/* Expose to Window */
window.openInventory = openInventory;
window.openTracking = openTracking;
window.openReboxing = openReboxing;
window.goToDashboard = goToDashboard;
window.refreshDashboard = refreshDashboard;
window.logout = logout;
window.toggleSidebar = toggleSidebar;
window.triggerAvatarUpload = triggerAvatarUpload;
window.handleAvatarFileSelect = handleAvatarFileSelect;
window.removeAvatarPicture = removeAvatarPicture;
window.updateUserDisplay = updateUserDisplay;
window.switchPipelineTab = switchPipelineTab;
window.quickFilterStatus = quickFilterStatus;
window.onBooksSearchInput = onBooksSearchInput;
window.onBooksFilterChange = onBooksFilterChange;
window.onBooksProjectFilterChange = onBooksProjectFilterChange;
window.changeBooksPage = changeBooksPage;
window.switchDashboardLeaderboardTimeframe = switchDashboardLeaderboardTimeframe;
window.switchDashboardLeaderboardSort = switchDashboardLeaderboardSort;
window.switchDashboardLeaderboardStation = switchDashboardLeaderboardStation;
window.setDashboardTimeAdjustmentPreset = setDashboardTimeAdjustmentPreset;
window.onDashCustomDateTimeInputChange = onDashCustomDateTimeInputChange;
window.applyDashCustomTimeRange = applyDashCustomTimeRange;
window.resetDashTimeAdjustment = resetDashTimeAdjustment;
window.computeAndRenderDashboardLeaderboard = computeAndRenderDashboardLeaderboard;