/* =========================================================
   ADMIN DASHBOARD ENHANCED LOGIC
   ========================================================= */

const INVENTORY_TERMINAL_STATUSES = new Set([
    "Processable","Ok For Scanning","Mismatch Processable","Reject Unscannable",
    "Hold Volume Incomplete","Missing Book",
    "Counterfeit - authenticity or provenance cannot be verified",
    "Duplicate - same title, volume and issue already sourced",
    "Damaged, incomplete or unscannable (e.g. missing pages, water or mold damage)",
    "Incorrect - not an approved title"
]);
const INVENTORY_COMPLETED_BOX_STATUSES = new Set(["Completed","Completed - Missing Book"]);

let allBooks=[];
let allJournalBooks=[];
let allBoxes=[];
let allReboxBooks=[];
let allJournalReboxBooks=[];
let currentReboxingReportRows=[];
let selectedBox=null;
let allUsers=[];
let allSearchLogs=[];
let staffActivityRoster=[];
let currentStaffFilter="all";
let onlinePresenceMap=new Map();

const $=id=>document.getElementById(id);
const n=v=>String(v??"").trim();
const escapeHtml=str=>String(str??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;");

function adminOnly(){
    const role=(localStorage.getItem("role")||"").trim().toLowerCase();
    if(role!=="admin"){
        alert("⛔ Admin access only.");
        window.location.href="dashboard.html";
        return false;
    }
    return true;
}

function switchDashboardTab(tabName){
    const tabInventory = $("tabContentInventory");
    const tabReboxing = $("tabContentReboxing");
    const tabJournals = $("tabContentJournals");
    const tabLotTracker = $("tabContentLotTracker");
    const tabBookSearch = $("tabContentBookSearch");
    const tabStaff = $("tabContentStaff");
    const tabUsers = $("tabContentUsers");
    const tabSettings = $("tabContentSettings");
    const btnInventory = $("tabBtnInventory");
    const btnReboxing = $("tabBtnReboxing");
    const btnJournals = $("tabBtnJournals");
    const btnLotTracker = $("tabBtnLotTracker");
    const btnBookSearch = $("tabBtnBookSearch");
    const btnStaff = $("tabBtnStaff");
    const btnUsers = $("tabBtnUsers");
    const btnSettings = $("tabBtnSettings");

    // Reset all tabs & buttons
    [tabInventory, tabReboxing, tabJournals, tabLotTracker, tabBookSearch, tabStaff, tabUsers, tabSettings].forEach(el => el?.classList.remove("active"));
    [btnInventory, btnReboxing, btnJournals, btnLotTracker, btnBookSearch, btnStaff, btnUsers, btnSettings].forEach(el => el?.classList.remove("active"));

    if(tabName === "reboxing"){
        tabReboxing?.classList.add("active");
        btnReboxing?.classList.add("active");
        localStorage.setItem("adminDashboardTab", "reboxing");
        filterReboxLotQuickTable();
    } else if(tabName === "journals"){
        tabJournals?.classList.add("active");
        btnJournals?.classList.add("active");
        localStorage.setItem("adminDashboardTab", "journals");
        if (typeof renderAdminJournalsTab === "function") renderAdminJournalsTab();
    } else if(tabName === "lotTracker"){
        tabLotTracker?.classList.add("active");
        btnLotTracker?.classList.add("active");
        localStorage.setItem("adminDashboardTab", "lotTracker");
        renderLotTracker();
    } else if(tabName === "bookSearch"){
        tabBookSearch?.classList.add("active");
        btnBookSearch?.classList.add("active");
        localStorage.setItem("adminDashboardTab", "bookSearch");
        setTimeout(() => $("adminBookSearchInput")?.focus(), 80);
        renderRecentBookSearches();
    } else if(tabName === "staff"){
        tabStaff?.classList.add("active");
        btnStaff?.classList.add("active");
        localStorage.setItem("adminDashboardTab", "staff");
        renderStaffRoster();
    } else if(tabName === "users"){
        tabUsers?.classList.add("active");
        btnUsers?.classList.add("active");
        localStorage.setItem("adminDashboardTab", "users");
        renderUserApprovalsAndAccounts();
    } else if(tabName === "settings"){
        tabSettings?.classList.add("active");
        btnSettings?.classList.add("active");
        localStorage.setItem("adminDashboardTab", "settings");
        syncSettingsTabUI();
    } else {
        tabInventory?.classList.add("active");
        btnInventory?.classList.add("active");
        localStorage.setItem("adminDashboardTab", "inventory");
    }
}

/* =========================================================
   ADMIN THEME (DARK / LIGHT MODE) & SETTINGS CONTROLLER
   ========================================================= */

function initAdminTheme() {
    try {
        const savedTheme = localStorage.getItem("wmsTheme") || localStorage.getItem("adminTheme");
        const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
        const activeTheme = savedTheme ? savedTheme : (prefersDark ? "dark" : "light");
        applyAdminTheme(activeTheme, false);
    } catch (e) {
        console.warn("Theme init warning:", e);
    }
}

function applyAdminTheme(theme, save = true) {
    const isDark = theme === "dark";
    if (isDark) {
        document.documentElement.classList.add("dark-theme");
        document.body.classList.add("dark-theme");
    } else {
        document.documentElement.classList.remove("dark-theme");
        document.body.classList.remove("dark-theme");
    }

    if (save) {
        try {
            localStorage.setItem("wmsTheme", isDark ? "dark" : "light");
            localStorage.setItem("adminTheme", isDark ? "dark" : "light");
        } catch (e) {}
    }

    // 1. Top Navigation Header Toggle Button
    const topBtn = $("themeToggleBtn");
    if (topBtn) {
        topBtn.innerHTML = isDark ? "☀️ Light Mode" : "🌙 Dark Mode";
        topBtn.title = isDark ? "Switch to Light Mode" : "Switch to Dark Mode";
    }

    // 2. Hover Sidebar Drawer Toggle Switch
    const sidebarToggle = $("sidebarThemeToggle");
    if (sidebarToggle) sidebarToggle.checked = isDark;
    const sidebarStatus = $("sidebarThemeStatus");
    if (sidebarStatus) sidebarStatus.textContent = isDark ? "On (Dark theme)" : "Off (Light theme)";
    const sidebarIcon = $("sidebarThemeIcon");
    if (sidebarIcon) sidebarIcon.textContent = isDark ? "☀️" : "🌙";

    // 3. Settings Tab Workstation Controls
    const settingsToggle = $("settingsThemeToggle");
    if (settingsToggle) settingsToggle.checked = isDark;
    const settingsBadge = $("settingsThemeBadge");
    if (settingsBadge) {
        settingsBadge.textContent = isDark ? "🌙 Dark Theme Active" : "☀️ Light Theme Active";
        settingsBadge.style.background = isDark ? "#1e3a5f" : "#f1f5f9";
        settingsBadge.style.color = isDark ? "#60a5fa" : "#475569";
        settingsBadge.style.borderColor = isDark ? "#2563eb" : "#cbd5e1";
    }

    const cardLight = $("themeCardLight");
    const cardDark = $("themeCardDark");
    if (cardLight && cardDark) {
        if (isDark) {
            cardDark.classList.add("selected-theme-card");
            cardLight.classList.remove("selected-theme-card");
        } else {
            cardLight.classList.add("selected-theme-card");
            cardDark.classList.remove("selected-theme-card");
        }
    }

    if (typeof currentAdminSearchedBook !== "undefined" && currentAdminSearchedBook) {
        renderAdminBookDetails(currentAdminSearchedBook);
    }
}

function toggleAdminTheme() {
    const isDark = document.body.classList.contains("dark-theme");
    applyAdminTheme(isDark ? "light" : "dark", true);
}

function setAdminThemeExplicit(mode) {
    applyAdminTheme(mode, true);
}

function syncSettingsTabUI() {
    const isDark = document.body.classList.contains("dark-theme");
    const settingsToggle = $("settingsThemeToggle");
    if (settingsToggle) settingsToggle.checked = isDark;

    const adminUser = localStorage.getItem("userName") || localStorage.getItem("username") || "Admin";
    const userLabel = $("settingsAdminUserLabel");
    if (userLabel) userLabel.textContent = adminUser;

    const autoExport = isAutoExportEnabled();
    const autoToggle = $("settingsAutoExportToggle");
    if (autoToggle) autoToggle.checked = autoExport;

    const landingSelect = $("settingsDefaultTabSelect");
    if (landingSelect) {
        const savedLanding = localStorage.getItem("adminDefaultLandingTab") || "inventory";
        landingSelect.value = savedLanding;
    }
}

function updateDefaultLandingTab(tab) {
    try {
        localStorage.setItem("adminDefaultLandingTab", tab);
    } catch (e) {}
}

function toggleAutoExportFromSettings(checked) {
    toggleAutoExportPreference(checked);
    const modalCheckbox = $("modalAutoExportCheckbox");
    if (modalCheckbox) modalCheckbox.checked = checked;
}

function toggleAdminSidebar(show){
    const sidebar = $("adminSidebarWrapper");
    if(!sidebar) return;
    if(typeof show === "boolean"){
        if(show) sidebar.classList.add("is-open");
        else sidebar.classList.remove("is-open");
    } else {
        sidebar.classList.toggle("is-open");
    }
}

async function fetchAllRows(table,columns,pageSize=1000){
    const rows=[];
    let from=0;
    while(true){
        const {data,error}=await sb.from(table).select(columns).range(from,from+pageSize-1);
        if(error)throw error;
        const batch=data||[];
        rows.push(...batch);
        if(batch.length<pageSize)break;
        from+=pageSize;
    }
    return rows;
}

async function safeFetchRows(table, columns, fallbackColumns = "*"){
    try{
        return await fetchAllRows(table, columns);
    }catch(err){
        console.warn(`Safe fetch warning for "${table}" with columns (${columns}):`, err?.message || err);
        try{
            return await fetchAllRows(table, fallbackColumns);
        }catch(fallbackErr){
            console.warn(`Fallback fetch failed for "${table}":`, fallbackErr?.message || fallbackErr);
            return [];
        }
    }
}

function boxKey(project,lot,box){return `${n(project)}|${n(lot)}|${n(box)}`;}

function getReboxQuantityPart(b) {
    if (!b) return 1;
    if (b.parts !== undefined && b.parts !== null && !isNaN(Number(b.parts))) {
        const v = parseInt(b.parts, 10);
        if (v > 0) return v;
    }
    if (b.quantity_part !== undefined && b.quantity_part !== null && !isNaN(Number(b.quantity_part))) {
        const v = parseInt(b.quantity_part, 10);
        if (v > 0) return v;
    }
    const remarks = String(b.remarks || "");
    const jsonMatch = remarks.match(/"parts"\s*:\s*"?(\d+)"?/i);
    if (jsonMatch && jsonMatch[1]) {
        const v = parseInt(jsonMatch[1], 10);
        if (v > 0) return v;
    }
    const match = remarks.match(/(?:Qty\/Part|Quantity\/Part|Quantitiy\/Part|Parts?|Qty|Volumes?)\s*:\s*(\d+)/i);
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

    // 1. Explicit issue type or issue reason recorded by operator / workstation
    if (Boolean(n(b.issue_type) || n(b.issue_reason))) {
        return true;
    }

    // 2. Explicit issue status
    const status = n(b.inventory_status || b.status);
    if (/reject|flagged|hold|missing|damage|discrepancy|counterfeit|duplicate|unscannable|incorrect/i.test(status)) {
        return true;
    }

    // 3. Items in default 'Pending' state before inventory has started are NOT issues!
    if (!status || status.toLowerCase() === "pending") {
        return false;
    }

    // 4. For processed items, check if any real issue remark remains
    const cleanRem = getEffectiveIssueRemarks(b.remarks);
    return Boolean(cleanRem);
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

function getItemProgressCategory(b, type) {
    if (!b) return "pending";
    const status = n(b.inventory_status || b.status);
    const hasBox = Boolean(n(b.boxno));

    // 1. Check for issues or exceptions first
    if (isBookIssue(b) || /reject|flagged|hold|missing|damage|discrepancy|counterfeit|duplicate|unscannable|incorrect/i.test(status)) {
        return "issue";
    }

    // 2. Check for pending:
    if (!status || status.toLowerCase() === "pending") {
        return "pending";
    }

    const isReboxModule = type === "book_rebox" || type === "journal_rebox" || b._module === "book_rebox" || b._module === "journal_rebox";
    if (isReboxModule && !hasBox) {
        return "pending";
    }

    return "processable";
}

function getItemModuleMeta(type) {
    const t = String(type || "").toLowerCase();
    if (t === "book_inv" || t === "book_inventory") {
        return {
            type: "book_inv",
            typeLabel: "Book Inventory",
            icon: "📚",
            badgeHtml: `<span class="lot-pill" style="background:#eff6ff;color:#1e40af;border-color:#bfdbfe;font-weight:800;font-size:11px;" title="Book Inventory Station">📚 Book Inv</span>`
        };
    }
    if (t === "journal_inv" || t === "journal_inventory") {
        return {
            type: "journal_inv",
            typeLabel: "Journal Inventory",
            icon: "📑",
            badgeHtml: `<span class="lot-pill" style="background:#f5f3ff;color:#6b21a8;border-color:#ddd6fe;font-weight:800;font-size:11px;" title="Journal Inventory Station">📑 Journal Inv</span>`
        };
    }
    if (t === "journal_rebox" || t === "journal") {
        return {
            type: "journal_rebox",
            typeLabel: "Journal Rebox",
            icon: "📰",
            badgeHtml: `<span class="lot-pill" style="background:#ecfdf5;color:#065f46;border-color:#a7f3d0;font-weight:800;font-size:11px;" title="Journal Reboxing Station">📰 Journal Rebox</span>`
        };
    }
    return {
        type: "book_rebox",
        typeLabel: "Book Rebox",
        icon: "📦",
        badgeHtml: `<span class="lot-pill" style="background:#eff6ff;color:#1e40af;border-color:#bfdbfe;font-weight:800;font-size:11px;" title="Book Reboxing Station">📦 Book Rebox</span>`
    };
}


function uniqueBoxKeys(){
    const set=new Set();
    allBooks.forEach(b=>{
        if(n(b.project)&&n(b.lotno)&&n(b.boxno))set.add(boxKey(b.project,b.lotno,b.boxno));
    });
    allBoxes.forEach(b=>{
        if(n(b.project)&&n(b.lotno)&&n(b.boxno))set.add(boxKey(b.project,b.lotno,b.boxno));
    });
    return [...set];
}

function booksFor(project,lot,box){
    return allBooks.filter(b=>n(b.project)===n(project)&&n(b.lotno)===n(lot)&&n(b.boxno)===n(box));
}
function statusFor(project,lot,box){
    return allBoxes.find(b=>n(b.project)===n(project)&&n(b.lotno)===n(lot)&&n(b.boxno)===n(box));
}
function inventoryDone(books,status){
    if(INVENTORY_COMPLETED_BOX_STATUSES.has(n(status?.status)))return true;
    return books.length>0 && books.every(b=>INVENTORY_TERMINAL_STATUSES.has(n(b.inventory_status)));
}
function workflow(project,lot,box){
    const books=booksFor(project,lot,box);
    const status=statusFor(project,lot,box);
    if(inventoryDone(books,status)) return "inventoryDone";
    if(books.some(b=>n(b.inventory_status)) || n(status?.status)==="Ongoing") return "ongoing";
    return "unassigned";
}

document.addEventListener("DOMContentLoaded",async()=>{
    if(!adminOnly())return;

    // Initialize Admin Theme (Dark / Light Mode)
    initAdminTheme();

    const userName = localStorage.getItem("userName")||localStorage.getItem("username")||"Admin";
    const userNameEl = $("userName");
    if(userNameEl) userNameEl.textContent=userName;
    const sidebarUserEl = $("sidebarUserName");
    if(sidebarUserEl) sidebarUserEl.textContent=userName;
    
    // Restore saved, URL-specified, or default landing tab
    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get("tab");
    const searchParam = urlParams.get("search") || urlParams.get("isbn");
    if(searchParam || tabParam === "bookSearch" || tabParam === "search"){
        switchDashboardTab("bookSearch");
        if(searchParam){
            setTimeout(() => {
                const input = $("adminBookSearchInput");
                if(input) input.value = searchParam;
                executeAdminBookSearch(searchParam);
            }, 600);
        }
    } else {
        const defaultLanding = localStorage.getItem("adminDefaultLandingTab");
        const savedTab = localStorage.getItem("adminDashboardTab") || defaultLanding || "inventory";
        switchDashboardTab(savedTab);
    }

    // Left Hover Drawer for Admin Functions (wider 45px edge threshold)
    document.addEventListener("mousemove",(e)=>{
        const modal = $("statusModal");
        if(modal && modal.style.display === "flex") return;
        
        const sidebar = $("adminSidebarWrapper");
        if(!sidebar) return;

        if(e.clientX <= 45){
            sidebar.classList.add("is-open");
        } else if(e.clientX > 360 && !sidebar.matches(":hover")){
            sidebar.classList.remove("is-open");
        }
    });

    document.addEventListener("keydown",(e)=>{
        if(e.key === "Escape"){
            toggleAdminSidebar(false);
        }
    });
    
    $("projectSelect")?.addEventListener("change", () => {
        loadLots();
    });
    $("lotSelect")?.addEventListener("change", () => {
        loadBoxes();
    });
    $("boxSelect")?.addEventListener("change", () => {
        if ($("boxSelect").value) {
            if ($("boxSearchInput")) $("boxSearchInput").value = $("boxSelect").value;
            viewSelectedBox();
        }
    });
    $("boxSearchInput")?.addEventListener("input", filterBoxDropdownBySearch);
    $("boxSearchInput")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            viewSelectedBox();
        }
    });

    // Rebox pipeline listeners
    $("reboxProjectSelect")?.addEventListener("change",()=>{
        loadReboxPipelineLots();
        updateReboxLotSummaryStrip();
    });
    $("reboxLotSelect")?.addEventListener("change",()=>{
        loadReboxPipelineBoxes();
        updateReboxLotSummaryStrip();
    });
    $("reboxSelect")?.addEventListener("change",()=>{
        if($("reboxSelect").value){
            if($("reboxSearchInput")) $("reboxSearchInput").value=$("reboxSelect").value;
            viewSelectedRebox();
        }
    });
    $("reboxSearchInput")?.addEventListener("input",filterReboxDropdownBySearch);
    $("reboxSearchInput")?.addEventListener("keydown",(e)=>{
        if(e.key==="Enter"){
            e.preventDefault();
            viewSelectedRebox();
        }
    });
    
    // Core dashboard data loads first
    await loadDashboard();

    // Realtime presence initializes safely after core data is ready
    try {
        initAdminPresenceListener();
    } catch(presenceErr) {
        console.warn("initAdminPresenceListener warning:", presenceErr);
    }

    // Realtime user approvals listener
    try {
        sb.channel("users_approvals_live")
          .on("postgres_changes", { event: "*", schema: "public", table: "users" }, () => {
              refreshUsersData();
          })
          .subscribe();
    } catch(usersSubErr) {
        console.warn("User realtime subscription warning:", usersSubErr);
    }
});

async function safeFetchAllUsers(){
    try{
        const {data,error}=await sb.from("users").select("id,username,fullname,role,active");
        if(error){
            console.warn("Unable to fetch users table:",error);
            return [];
        }
        return data||[];
    }catch(e){
        console.warn("safeFetchAllUsers exception:",e);
        return [];
    }
}

async function safeFetchRecentSearchLogs(){
    try{
        const {data,error}=await sb.from("search_logs").select("*").order("searched_at",{ascending:false}).limit(300);
        if(error)return [];
        return data||[];
    }catch(e){
        return [];
    }
}

const JOURNAL_INV_ADMIN_COLS = "id,project,lotno,boxno,order_num,isbn,issn,title,publisher,publication_year,volume,issues,parts,inventory_status,status,issue_type,issue_reason,remarks,inventory_user,inventory_date,front_cover_image,back_cover_image,title_page_image,spine_image,edition_notice_image,updated_at";
const JOURNAL_REBOX_ADMIN_COLS = "id,project,lotno,boxno,order_num,isbn,issn,title,publisher,publication_year,volume,issues,parts,quantity_part,status,issue_type,issue_reason,remarks,scanned_by,scanned_at,session_id,front_cover_image,back_cover_image,title_page_image,spine_image,edition_notice_image,created_at,updated_at";

async function loadDashboard(){
    try{
        const [books,journalBooks,boxes,reboxBooks,journalReboxBooks,users,logs]=await Promise.all([
            safeFetchRows("packing_list","id,isbn,title,project,lotno,boxno,inventory_status,status,issue_type,issue_reason,inventory_user,inventory_date,remarks,updated_at"),
            safeFetchRows("journal_packing_list", JOURNAL_INV_ADMIN_COLS, "*"),
            safeFetchRows("box_status","project,lotno,boxno,status,expected,scanned,remaining,updated_at"),
            safeFetchRows("rebox_packing_list","id,isbn,title,project,lotno,boxno,status,scanned_by,scanned_at,physical_title,physical_author,issue_type,issue_reason,remarks,created_at,updated_at,session_id"),
            safeFetchRows("journal_rebox_packing_list", JOURNAL_REBOX_ADMIN_COLS, "*"),
            safeFetchAllUsers(),
            safeFetchRecentSearchLogs()
        ]);

        allBooks=(books||[]).map(b => ({ ...b, _module: "book_inv", _type: "book" }));
        allJournalBooks=(journalBooks||[]).map(b => ({ ...b, _module: "journal_inv", _type: "journal" }));
        allBoxes=boxes||[];
        allReboxBooks=(reboxBooks||[]).map(b => ({ ...b, _module: "book_rebox", _type: "book" }));
        allJournalReboxBooks=(journalReboxBooks||[]).map(b => ({ ...b, _module: "journal_rebox", _type: "journal" }));
        allUsers=users||[];
        allSearchLogs=logs||[];

        try{ updateCards(); }catch(e){ console.error("updateCards error:", e); }
        try{ loadProjects(); }catch(e){ console.error("loadProjects error:", e); }
        try{ populateReportProjects(); }catch(e){ console.error("populateReportProjects error:", e); }
        try{ generateReports(); }catch(e){ console.error("generateReports error:", e); }
        try{ populateReboxingReportFilters(); }catch(e){ console.error("populateReboxingReportFilters error:", e); }
        try{ generateReboxingReport(); }catch(e){ console.error("generateReboxingReport error:", e); }
        try{ loadReboxPipelineProjects(); }catch(e){ console.error("loadReboxPipelineProjects error:", e); }
        try{ buildAndRenderStaffRoster(); }catch(e){ console.error("buildAndRenderStaffRoster error:", e); }
        try{ updatePendingApprovalsBadge(); }catch(e){ console.error("updatePendingApprovalsBadge error:", e); }
        try{ renderUserApprovalsAndAccounts(); }catch(e){ console.error("renderUserApprovalsAndAccounts error:", e); }
        try{ renderLotTracker(); }catch(e){ console.error("renderLotTracker error:", e); }
        try{ updateReboxLotSummaryStrip(); }catch(e){ console.error("updateReboxLotSummaryStrip error:", e); }
        try{ if (typeof renderAdminJournalsTab === "function") renderAdminJournalsTab(); }catch(e){ console.error("renderAdminJournalsTab error:", e); }
    }catch(error){
        console.error("ADMIN DASHBOARD LOAD ERROR:",error);
    }
}

function loadProjects(){
    const select=$("projectSelect");
    if(!select)return;
    const projects=[...new Set(allBooks.map(b=>n(b.project)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:"base"}));
    select.innerHTML='<option value="">All Projects</option>';
    projects.forEach(p=>select.add(new Option(p,p)));
    loadLots();
}

function loadLots(){
    const project=n($("projectSelect")?.value);
    const select=$("lotSelect");
    if(!select)return;
    select.innerHTML='<option value="">All Lots</option>';
    const lots=[...new Set(allBooks
        .filter(b=>!project||n(b.project)===project)
        .map(b=>n(b.lotno))
        .filter(Boolean))]
        .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:"base"}));
    lots.forEach(l=>select.add(new Option(l,l)));
    loadBoxes();
}

function loadBoxes(){
    const project=n($("projectSelect")?.value);
    const lot=n($("lotSelect")?.value);
    const select=$("boxSelect");
    if(!select)return;

    const matching=allBooks.filter(b=>{
        return (!project||n(b.project)===project)&&
               (!lot||n(b.lotno)===lot)&&
               Boolean(n(b.boxno));
    });

    const boxMap=new Map();
    matching.forEach(b=>{
        const bx=n(b.boxno);
        boxMap.set(bx,(boxMap.get(bx)||0)+1);
    });

    const sortedBoxes=[...boxMap.entries()].sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true,sensitivity:"base"}));
    
    select.innerHTML=`<option value="">Select Box (${sortedBoxes.length} available)</option>`;
    sortedBoxes.forEach(([boxno,count])=>{
        select.add(new Option(`${boxno} (${count} book${count===1?"":"s"})`,boxno));
    });
}

function filterBoxDropdownBySearch(){
    const searchVal=n($("boxSearchInput")?.value).toLowerCase();
    const select=$("boxSelect");
    if(!select||!searchVal)return;

    for(let i=0;i<select.options.length;i++){
        const opt=select.options[i];
        if(opt.value && opt.value.toLowerCase().includes(searchVal)){
            select.selectedIndex=i;
            break;
        }
    }
}

function updateCards(){
    const counts={total:0,inventoryDone:0,ongoing:0,unassigned:0};
    uniqueBoxKeys().forEach(key=>{
        const [project,lot,box]=key.split("|");
        counts.total++;
        const state=workflow(project,lot,box);
        if(counts[state]!==undefined) counts[state]++;
        else counts.inventoryDone++;
    });
    if($("totalBoxesCount")) $("totalBoxesCount").textContent=counts.total;
    if($("inventoryDoneCount")) $("inventoryDoneCount").textContent=counts.inventoryDone;
    if($("ongoingCount")) $("ongoingCount").textContent=counts.ongoing;
    if($("unassignedCount")) $("unassignedCount").textContent=counts.unassigned;

    // Reboxing Overview Totals
    const totalRebox = allReboxBooks.length;
    const reboxed = allReboxBooks.filter(b => Boolean(n(b.boxno))).length;
    const pending = allReboxBooks.filter(b => !n(b.boxno)).length;
    const issues = allReboxBooks.filter(isBookIssue).length;

    const reboxBoxes = new Set(allReboxBooks.map(b => n(b.boxno)).filter(Boolean));

    if($("totalReboxBooksCount")) $("totalReboxBooksCount").textContent = totalRebox.toLocaleString();
    if($("reboxedBooksCount")) $("reboxedBooksCount").textContent = reboxed.toLocaleString();
    if($("pendingReboxBooksCount")) $("pendingReboxBooksCount").textContent = pending.toLocaleString();
    if($("issuesReboxBooksCount")) $("issuesReboxBooksCount").textContent = issues.toLocaleString();
    if($("totalReboxBoxesCount")) $("totalReboxBoxesCount").textContent = reboxBoxes.size.toLocaleString();
}

function viewSelectedBox(explicitBox){
    const targetBox=n(explicitBox||$("boxSelect")?.value||$("boxSearchInput")?.value);
    if(!targetBox){
        alert("Please select or type a Box number.");
        return;
    }

    const boxBooks=allBooks.filter(b=>n(b.boxno).toLowerCase()===targetBox.toLowerCase());
    if(!boxBooks.length){
        alert(`Box "${targetBox}" was not found.`);
        return;
    }

    const boxno=n(boxBooks[0].boxno);
    const project=n(boxBooks[0].project);
    const lot=n(boxBooks[0].lotno);
    selectedBox={project,lot,box:boxno};
    renderBoxDetails(project,lot,boxno);
}

function renderBoxDetails(project,lot,box){
    const books=booksFor(project,lot,box);
    currentInventoryBoxBooks = books;
    lastActivePipelineBoxType = "inventory";
    const status=statusFor(project,lot,box);
    const expected=Number(status?.expected??books.length);
    const scanned=Number(status?.scanned??books.filter(b=>INVENTORY_TERMINAL_STATUSES.has(n(b.inventory_status))).length);
    const remaining=Math.max(expected-scanned,0);
    const percent=expected?Math.min(100,Math.round(scanned/expected*100)):0;
    const latest=books.slice().sort((a,b)=>new Date(b.inventory_date||b.updated_at||0)-new Date(a.inventory_date||a.updated_at||0))[0];

    $("boxEmptyState").style.display="none";
    $("boxDetails").style.display="block";
    $("boxTitle").textContent=`BOX ${box}`;
    $("boxStatusBadge").textContent=status?.status||workflow(project,lot,box);
    $("detailProject").textContent=project;
    $("detailLot").textContent=lot;
    $("detailBox").textContent=box;
    $("detailExpected").textContent=expected.toLocaleString();
    $("detailScanned").textContent=scanned.toLocaleString();
    $("detailRemaining").textContent=remaining.toLocaleString();
    $("detailPercent").textContent=`${percent}% (${scanned}/${expected})`;
    $("detailProgress").style.width=`${percent}%`;
    $("detailAssigned").textContent=latest?.inventory_user||"—";
    $("detailCompletedBy").textContent=latest?.inventory_user||"—";
    $("detailCompletedAt").textContent=latest?.inventory_date?new Date(latest.inventory_date).toLocaleString():"—";
    if($("detailBooksCount")) $("detailBooksCount").textContent=books.length.toLocaleString();

    if($("boxSearchInput")) $("boxSearchInput").value=box;
    if($("boxSelect") && $("boxSelect").querySelector(`option[value="${box}"]`)){
        $("boxSelect").value=box;
    }
    if($("projectSelect") && $("projectSelect").querySelector(`option[value="${project}"]`)){
        $("projectSelect").value=project;
    }
    if($("lotSelect") && $("lotSelect").querySelector(`option[value="${lot}"]`)){
        $("lotSelect").value=lot;
    }

    if($("inventoryBooksTableBody")){
        $("inventoryBooksTableBody").innerHTML=books.map((b,idx)=>{
            const statusStr=escapeHtml(b.inventory_status||"Pending");
            return `
                <tr>
                    <td style="color:#64748b;width:30px;">${idx+1}</td>
                    <td style="font-weight:700;white-space:nowrap;">${escapeHtml(b.isbn)}</td>
                    <td>
                        <div>${escapeHtml(b.title||"—")}</div>
                        ${b.inventory_user?`<small style="color:#64748b;display:block;">👤 ${escapeHtml(b.inventory_user)}</small>`:""}
                    </td>
                    <td>
                        <span class="status-badge" style="padding:2px 8px;font-size:11px;">${statusStr}</span>
                    </td>
                </tr>
            `;
        }).join("");
    }
}

/* =========================================================
   REBOXING PIPELINE & RB BOX STATUS
========================================================= */

function loadReboxPipelineProjects(){
    const select=$("reboxProjectSelect");
    if(!select)return;
    const projects=[...new Set(allReboxBooks.map(b=>n(b.project)).filter(Boolean))]
        .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:"base"}));
    select.innerHTML='<option value="">All Projects</option>';
    projects.forEach(p=>select.add(new Option(p,p)));
    loadReboxPipelineLots();
}

function loadReboxPipelineLots(){
    const project=n($("reboxProjectSelect")?.value);
    const select=$("reboxLotSelect");
    if(!select)return;
    select.innerHTML='<option value="">All Lots</option>';
    const lots=[...new Set(allReboxBooks
        .filter(b=>!project||n(b.project)===project)
        .map(b=>n(b.lotno))
        .filter(Boolean))]
        .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:"base"}));
    lots.forEach(l=>select.add(new Option(l,l)));
    loadReboxPipelineBoxes();
}

function loadReboxPipelineBoxes(){
    const project=n($("reboxProjectSelect")?.value);
    const lot=n($("reboxLotSelect")?.value);
    const select=$("reboxSelect");
    if(!select)return;

    const currentSelected = select.value;

    const matching=allReboxBooks.filter(b=>{
        return (!project||n(b.project)===project)&&
               (!lot||n(b.lotno)===lot)&&
               Boolean(n(b.boxno));
    });

    const boxMap=new Map();
    matching.forEach(b=>{
        const bx=n(b.boxno);
        boxMap.set(bx,(boxMap.get(bx)||0)+1);
    });

    // Sort descending: latest box number appears at the TOP of the dropdown
    const sortedBoxes=[...boxMap.entries()].sort((a,b)=>b[0].localeCompare(a[0],undefined,{numeric:true,sensitivity:"base"}));
    
    select.innerHTML=`<option value="">Select RB Box (${sortedBoxes.length} available)</option>`;
    sortedBoxes.forEach(([boxno,count])=>{
        select.add(new Option(`${boxno} (${count} book${count===1?"":"s"})`,boxno));
    });

    if (currentSelected && select.querySelector(`option[value="${currentSelected}"]`)) {
        select.value = currentSelected;
    }
}

async function syncReboxPipeline(triggerBtn){
    const syncBtns = document.querySelectorAll("#reboxHeaderSyncBtn, #reboxSyncBtn");
    syncBtns.forEach(b => {
        b.disabled = true;
        const icon = b.querySelector(".sync-icon");
        if (icon) icon.classList.add("rebox-spinning");
    });
    if (triggerBtn) {
        triggerBtn.disabled = true;
        const icon = triggerBtn.querySelector(".sync-icon");
        if (icon) icon.classList.add("rebox-spinning");
    }

    try {
        const [reboxBooks, journalReboxBooks] = await Promise.all([
            safeFetchRows("rebox_packing_list", "id,isbn,title,project,lotno,boxno,status,scanned_by,scanned_at,physical_title,physical_author,issue_type,issue_reason,remarks,created_at,updated_at,session_id"),
            safeFetchRows("journal_rebox_packing_list", JOURNAL_REBOX_ADMIN_COLS, "*")
        ]);

        if (reboxBooks) {
            allReboxBooks = reboxBooks.map(b => ({ ...b, _module: "book_rebox", _type: "book" }));
        }
        if (journalReboxBooks) {
            allJournalReboxBooks = journalReboxBooks.map(b => ({ ...b, _module: "journal_rebox", _type: "journal" }));
        }

        loadReboxPipelineProjects();
        loadReboxPipelineLots();
        loadReboxPipelineBoxes();
        updateReboxLotSummaryStrip();

        const activeBox = n($("reboxSelect")?.value || $("reboxSearchInput")?.value);
        if (activeBox) {
            viewSelectedRebox(activeBox);
        }

        if (triggerBtn) {
            const origHtml = triggerBtn.innerHTML;
            triggerBtn.innerHTML = `<span>✅</span> <span>Synced!</span>`;
            setTimeout(() => {
                triggerBtn.innerHTML = origHtml;
            }, 1800);
        }
    } catch (err) {
        console.error("Sync RB box pipeline error:", err);
        alert("Failed to sync RB boxes: " + err.message);
    } finally {
        syncBtns.forEach(b => {
            b.disabled = false;
            const icon = b.querySelector(".sync-icon");
            if (icon) icon.classList.remove("rebox-spinning");
        });
        if (triggerBtn) {
            triggerBtn.disabled = false;
            const icon = triggerBtn.querySelector(".sync-icon");
            if (icon) icon.classList.remove("rebox-spinning");
        }
    }
}
window.syncReboxPipeline = syncReboxPipeline;

function filterReboxDropdownBySearch(){
    const searchVal=n($("reboxSearchInput")?.value).toLowerCase();
    const select=$("reboxSelect");
    if(!select)return;
    if(!searchVal)return;

    for(let i=0;i<select.options.length;i++){
        const opt=select.options[i];
        if(opt.value && opt.value.toLowerCase().includes(searchVal)){
            select.selectedIndex=i;
            break;
        }
    }
}

function viewSelectedRebox(explicitBox){
    const targetBox=n(explicitBox||$("reboxSelect")?.value||$("reboxSearchInput")?.value);
    if(!targetBox){
        alert("Please select or type an RB Box number.");
        return;
    }

    const boxBooks=allReboxBooks.filter(b=>n(b.boxno).toLowerCase()===targetBox.toLowerCase());
    if(!boxBooks.length){
        alert(`RB Box "${targetBox}" was not found.`);
        return;
    }
    currentReboxBoxBooks = boxBooks;
    lastActivePipelineBoxType = "rebox";

    const boxno=n(boxBooks[0].boxno);
    const project=n(boxBooks[0].project);
    const lot=n(boxBooks[0].lotno);
    const total=boxBooks.length;
    const processable=boxBooks.filter(b=>n(b.status).toLowerCase()==="processable").length;
    const issues=boxBooks.filter(isBookIssue).length;

    const scannedBook=boxBooks.slice().sort((a,b)=>new Date(b.scanned_at||0)-new Date(a.scanned_at||0))[0];
    const scanner=scannedBook?.scanned_by||"—";
    const scannedAt=scannedBook?.scanned_at?new Date(scannedBook.scanned_at).toLocaleString():"—";

    const percent=total?Math.min(100,Math.round(processable/total*100)):0;

    let statusBadgeText="Packed";
    if(issues>0){
        statusBadgeText="Has Issues";
    }else if(processable===total&&total>0){
        statusBadgeText="Complete";
    }else{
        statusBadgeText="In Progress";
    }

    $("reboxEmptyState").style.display="none";
    $("reboxDetails").style.display="block";
    $("reboxTitle").textContent=`RB BOX ${boxno}`;
    $("reboxStatusBadge").textContent=statusBadgeText;
    $("reboxDetailProject").textContent=project;
    $("reboxDetailLot").textContent=lot;
    $("reboxDetailBox").textContent=boxno;
    $("reboxDetailTotal").textContent=total.toLocaleString();
    $("reboxDetailProcessable").textContent=processable.toLocaleString();
    $("reboxDetailIssues").textContent=issues.toLocaleString();
    if($("reboxDetailPercent")) $("reboxDetailPercent").textContent=`${percent}% (${processable}/${total})`;
    if($("reboxDetailProgress")) $("reboxDetailProgress").style.width=`${percent}%`;
    if($("reboxDetailScanner")) $("reboxDetailScanner").textContent=scanner;
    if($("reboxDetailScannedAt")) $("reboxDetailScannedAt").textContent=scannedAt;
    $("reboxDetailBooksCount").textContent=total.toLocaleString();

    if($("reboxSearchInput")) $("reboxSearchInput").value=boxno;
    if($("reboxSelect") && $("reboxSelect").querySelector(`option[value="${boxno}"]`)){
        $("reboxSelect").value=boxno;
    }

    if($("reboxBooksTableBody")){
        $("reboxBooksTableBody").innerHTML=boxBooks.map((b,idx)=>{
            const issueText=getBookIssueText(b);
            const hasIssue=Boolean(issueText);
            const issueBadge=hasIssue?`<div style="color:#dc2626;font-weight:700;font-size:11px;margin-top:2px;">🚩 ${escapeHtml(issueText)}</div>`:"";
            const qty=getReboxQuantityPart(b);
            const qtyBadge=qty>1?`<span style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;padding:1px 6px;border-radius:4px;font-weight:700;font-size:10.5px;margin-left:6px;display:inline-block;">📚 ${qty} Parts</span>`:"";
            const status=escapeHtml(b.status||"Processable");
            return `
                <tr>
                    <td style="color:#64748b;width:30px;">${idx+1}</td>
                    <td style="font-weight:700;white-space:nowrap;">${escapeHtml(b.isbn)}</td>
                    <td>
                        <div>${escapeHtml(b.title||"—")}${qtyBadge}</div>
                        ${b.physical_title?`<small style="color:#b45309;display:block;">Physical: ${escapeHtml(b.physical_title)}</small>`:""}
                    </td>
                    <td>
                        <span class="status-badge" style="padding:2px 8px;font-size:11px;">${status}</span>
                        ${issueBadge}
                    </td>
                </tr>
            `;
        }).join("");
    }
}

/* =========================================================
   BOX PIPELINE — EXTRACT ALL ISBN SHORTCUT CONTROLLER
========================================================= */

let currentInventoryBoxBooks = [];
let currentReboxBoxBooks = [];
let lastActivePipelineBoxType = "inventory";

function getActiveBoxBooks(type) {
    const activeType = type || lastActivePipelineBoxType || "inventory";
    if (activeType === "journal") {
        return {
            type: "journal",
            label: $("adminJournalBoxTitle")?.textContent || "Journal Box",
            books: currentAdminJournalBoxItems || []
        };
    } else if (activeType === "rebox") {
        return {
            type: "rebox",
            label: $("reboxTitle")?.textContent || "RB Box",
            books: currentReboxBoxBooks || []
        };
    } else {
        return {
            type: "inventory",
            label: $("boxTitle")?.textContent || "Carton Box",
            books: currentInventoryBoxBooks || []
        };
    }
}

function extractBoxIsbns(type) {
    const info = getActiveBoxBooks(type);
    lastActivePipelineBoxType = info.type;
    const isbns = info.books.map(b => String(b.isbn || b.print_issn || "").trim()).filter(Boolean);

    if (!isbns.length) {
        alert(`No books or ISBNs found in ${info.label}. Please select or view a box first.`);
        return;
    }

    const text = isbns.join("\n");
    if ($("extractIsbnModalTitle")) $("extractIsbnModalTitle").textContent = `Extract All ISBN — ${info.label}`;
    if ($("extractIsbnModalSubtitle")) $("extractIsbnModalSubtitle").textContent = `${info.books[0]?.project || ""} / Lot: ${info.books[0]?.lotno || ""} • ${isbns.length} total books`;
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

    // Auto-copy to clipboard right away for instant paste in Excel
    try {
        navigator.clipboard.writeText(text).then(() => {
            if ($("extractIsbnCopyFeedback")) $("extractIsbnCopyFeedback").style.display = "block";
            if ($("btnCopyText")) $("btnCopyText").textContent = "Copied to Clipboard! ✓";
            if ($("btnCopyIcon")) $("btnCopyIcon").textContent = "✅";
        }).catch(() => {});
    } catch (_) {}
}

async function copyBoxIsbnsDirectly(type) {
    const info = getActiveBoxBooks(type);
    const isbns = info.books.map(b => String(b.isbn || b.print_issn || "").trim()).filter(Boolean);

    if (!isbns.length) {
        alert(`No books or ISBNs found in ${info.label}. Please select or view a box first.`);
        return;
    }

    const text = isbns.join("\n");
    try {
        await navigator.clipboard.writeText(text);
        const iconId = type === "rebox" ? "copyRbIsbnIcon" : "copyInvIsbnIcon";
        const textId = type === "rebox" ? "copyRbIsbnText" : "copyInvIsbnText";
        if ($(iconId)) $(iconId).textContent = "✅";
        if ($(textId)) $(textId).textContent = `Copied (${isbns.length})!`;
        setTimeout(() => {
            if ($(iconId)) $(iconId).textContent = "📋";
            if ($(textId)) $(textId).textContent = "Copy";
        }, 2200);
    } catch (e) {
        extractBoxIsbns(type);
    }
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
        extractBoxIsbns(lastActivePipelineBoxType);
    } else if (e.key === "Escape") {
        closeExtractIsbnModal();
    }
});

window.extractBoxIsbns = extractBoxIsbns;
window.copyBoxIsbnsDirectly = copyBoxIsbnsDirectly;
window.copyExtractedIsbnTextarea = copyExtractedIsbnTextarea;
window.downloadExtractedIsbnTxt = downloadExtractedIsbnTxt;
window.downloadExtractedIsbnCsv = downloadExtractedIsbnCsv;
window.closeExtractIsbnModal = closeExtractIsbnModal;

/* =========================================================
   ENHANCED MODAL LIST CONTROLLER: PROGRESSIVE VIEW & AUTO-EXPORT
========================================================= */

let currentModalContext = {
    source: null,         // 'rebox' | 'reboxBoxes' | 'inventoryBoxes'
    type: null,           // 'total', 'reboxed', 'pending', 'issues', 'endorsed', 'boxes'
    title: "",
    subtitle: "",
    icon: "📚",
    allRows: [],          // full dataset (e.g. all 19,481 records)
    filteredRows: [],     // filtered subset matching search query
    renderedCount: 0,
    batchSize: 250,
    isRenderingAll: false
};

function isAutoExportEnabled() {
    return localStorage.getItem("adminAutoExportOnCardClick") === "true";
}

function toggleAutoExportPreference(checked) {
    localStorage.setItem("adminAutoExportOnCardClick", checked ? "true" : "false");
    const settingsToggle = $("settingsAutoExportToggle");
    if (settingsToggle) settingsToggle.checked = checked;
    const modalCheckbox = $("modalAutoExportCheckbox");
    if (modalCheckbox) modalCheckbox.checked = checked;
}

function inspectBoxFromModal(boxno) {
    closeStatusModal();
    switchDashboardTab("reboxing");
    viewSelectedRebox(boxno);
    $("reboxDetails")?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function inspectInventoryBoxFromModal(project, lot, box) {
    closeStatusModal();
    navigateToInventoryBox(project, lot, box);
    $("boxDetails")?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function closeStatusModal(event) {
    if (event && event.target !== $("statusModal")) return;
    if (currentModalContext) {
        currentModalContext.isRenderingAll = false;
    }
    const indicator = $("modalLoadingMoreIndicator");
    if (indicator) indicator.style.display = "none";
    const modal = $("statusModal");
    if (modal) modal.style.display = "none";
}

function openStatusList(type) {
    const titles = {
        total: { title: "All Boxes (Inventory)", icon: "📦", sub: "All cartons across registered projects and lots" },
        inventoryDone: { title: "Inventory Completed Boxes", icon: "✅", sub: "Boxes with all books scanned or completed" },
        ongoing: { title: "Ongoing Boxes", icon: "⏳", sub: "Boxes currently being scanned or in progress" },
        unassigned: { title: "Unassigned Boxes", icon: "👤", sub: "Boxes with no inventory scans yet" }
    };
    const meta = titles[type] || { title: "Box List", icon: "📦", sub: "Inventory Cartons" };

    if ($("modalTitle")) $("modalTitle").textContent = meta.title;
    if ($("modalHeaderIcon")) $("modalHeaderIcon").textContent = meta.icon;
    if ($("modalSubtitle")) $("modalSubtitle").textContent = meta.sub;

    const rows = uniqueBoxKeys().map(key => {
        const [project, lot, box] = key.split("|");
        return { project, lot, box, state: workflow(project, lot, box) };
    }).filter(r => type === "total" || r.state === type)
      .sort((a, b) => a.project.localeCompare(b.project, undefined, { numeric: true }) ||
                      a.lot.localeCompare(b.lot, undefined, { numeric: true }) ||
                      a.box.localeCompare(b.box, undefined, { numeric: true }));

    currentModalContext = {
        source: "inventoryBoxes",
        type: type,
        title: meta.title,
        subtitle: meta.sub,
        icon: meta.icon,
        allRows: rows,
        filteredRows: rows,
        renderedCount: 0,
        batchSize: 200,
        isRenderingAll: false
    };

    if ($("modalSearchInput")) $("modalSearchInput").value = "";
    if ($("modalSearchClearBtn")) $("modalSearchClearBtn").style.display = "none";
    if ($("modalFilterBadge")) $("modalFilterBadge").style.display = "none";

    const autoExportCb = $("modalAutoExportCheckbox");
    if (autoExportCb) autoExportCb.checked = isAutoExportEnabled();

    if (isAutoExportEnabled()) {
        setTimeout(() => {
            exportCurrentModalList();
        }, 150);
    }

    renderModalBatch(0, currentModalContext.batchSize, false);

    const bodyWrap = $("modalBodyWrap");
    if (bodyWrap) bodyWrap.scrollTop = 0;

    $("statusModal").style.display = "flex";
}

function openReboxStatusList(type) {
    const titles = {
        total: { title: "Total Books for Reboxing", icon: "📚", sub: "All books currently registered in rebox_packing_list" },
        reboxed: { title: "Reboxed Books (Assigned)", icon: "📦", sub: "Books currently assigned to an RB box" },
        pending: { title: "Pending / Unboxed Books", icon: "⏳", sub: "Books awaiting RB box scanning and assignment" },
        issues: { title: "Flagged Issues & Exceptions", icon: "🚩", sub: "Books with declared issue type, reason, or exception remarks" },
        boxes: { title: "Rebox (RB) Containers", icon: "🏷️", sub: "Physical RB boxes with packed books" }
    };
    const meta = titles[type] || { title: "Reboxing List", icon: "🔄", sub: "Reboxing Operations" };

    if ($("modalTitle")) $("modalTitle").textContent = meta.title;
    if ($("modalHeaderIcon")) $("modalHeaderIcon").textContent = meta.icon;
    if ($("modalSubtitle")) $("modalSubtitle").textContent = meta.sub;

    if (type === "boxes") {
        const boxMap = new Map();
        allReboxBooks.forEach(b => {
            const bx = n(b.boxno);
            if (bx) {
                const entry = boxMap.get(bx) || { project: b.project, lot: b.lotno, count: 0 };
                entry.count++;
                boxMap.set(bx, entry);
            }
        });
        const boxes = [...boxMap.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));

        currentModalContext = {
            source: "reboxBoxes",
            type: type,
            title: meta.title,
            subtitle: meta.sub,
            icon: meta.icon,
            allRows: boxes,
            filteredRows: boxes,
            renderedCount: 0,
            batchSize: 200,
            isRenderingAll: false
        };
    } else {
        let rows = [];
        if (type === "total") {
            rows = allReboxBooks;
        } else if (type === "reboxed") {
            rows = allReboxBooks.filter(b => Boolean(n(b.boxno)));
        } else if (type === "pending") {
            rows = allReboxBooks.filter(b => !n(b.boxno));
        } else if (type === "issues") {
            rows = allReboxBooks.filter(isBookIssue);
        }

        currentModalContext = {
            source: "rebox",
            type: type,
            title: meta.title,
            subtitle: meta.sub,
            icon: meta.icon,
            allRows: rows,
            filteredRows: rows,
            renderedCount: 0,
            batchSize: 250,
            isRenderingAll: false
        };
    }

    if ($("modalSearchInput")) $("modalSearchInput").value = "";
    if ($("modalSearchClearBtn")) $("modalSearchClearBtn").style.display = "none";
    if ($("modalFilterBadge")) $("modalFilterBadge").style.display = "none";

    const autoExportCb = $("modalAutoExportCheckbox");
    if (autoExportCb) autoExportCb.checked = isAutoExportEnabled();

    if (isAutoExportEnabled()) {
        setTimeout(() => {
            exportCurrentModalList();
        }, 150);
    }

    renderModalBatch(0, currentModalContext.batchSize, false);

    const bodyWrap = $("modalBodyWrap");
    if (bodyWrap) bodyWrap.scrollTop = 0;

    $("statusModal").style.display = "flex";
}

function createModalRowHtml(item, source, idx) {
    if (source === "rebox" || source === "lot_item") {
        const isJournal = item._type === "journal" || item._module === "journal_inv" || item._module === "journal_rebox" || Boolean(item.issn) || Boolean(item.volume);
        const issue = getBookIssueText(item);
        const qty = getReboxQuantityPart(item);
        const qtyBadge = (!isJournal && qty > 1)
            ? `<span style="background:#fef3c7;color:#92400e;border:1px solid #fde68a;padding:1px 6px;border-radius:4px;font-weight:700;font-size:10.5px;margin-left:6px;display:inline-block;">📚 ${qty} Parts</span>`
            : "";
        const meta = getItemModuleMeta(item._module || (isJournal ? "journal_rebox" : "book_rebox"));
        const typePill = meta.badgeHtml;
        const issnBadge = item.issn
            ? `<span style="background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;padding:1px 6px;border-radius:4px;font-weight:700;font-size:10.5px;">ISSN: ${escapeHtml(item.issn)}</span>`
            : "";
        let boxLabel = '<span style="color:#d97706;font-weight:700;font-size:11px;">Unboxed</span>';
        if (n(item.boxno)) {
            if (item._module === "book_inv") {
                boxLabel = `<button type="button" class="top-btn" onclick="inspectInventoryBoxFromModal('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','${escapeHtml(item.boxno)}')" style="border:1px solid #cbd5e1;padding:2px 8px;font-size:11px;font-weight:700;">📦 ${escapeHtml(item.boxno)}</button>`;
            } else {
                boxLabel = `<button type="button" class="top-btn" onclick="inspectBoxFromModal('${escapeHtml(item.boxno)}')" style="border:1px solid #cbd5e1;padding:2px 8px;font-size:11px;font-weight:700;">📦 ${escapeHtml(item.boxno)}</button>`;
            }
        }
        const statusVal = item.inventory_status || item.status || "Processable";
        const statusLabel = issue
            ? `<span style="color:#dc2626;font-weight:700;font-size:11px;">🚩 ${escapeHtml(issue)}</span>`
            : `<span class="status-badge" style="font-size:11px;padding:2px 8px;">${escapeHtml(statusVal)}</span>`;

        const journalMetaParts = [];
        if (item.volume) journalMetaParts.push(`Vol: ${escapeHtml(item.volume)}`);
        if (item.issues) journalMetaParts.push(`Issue: ${escapeHtml(item.issues)}`);
        if (item.parts && item.parts !== "0") journalMetaParts.push(`Part: ${escapeHtml(item.parts)}`);
        if (item.publication_year) journalMetaParts.push(`Year: ${escapeHtml(item.publication_year)}`);
        const journalMetaLine = journalMetaParts.length > 0
            ? `<div style="font-size:11.5px;color:#059669;font-weight:600;margin-top:2px;">📰 ${journalMetaParts.join(" • ")}</div>`
            : "";

        const issueReasonLine = item.issue_reason
            ? `<div style="font-size:11.5px;color:#b91c1c;font-weight:700;margin-top:3px;background:#fef2f2;border:1px solid #fecdd3;padding:2px 8px;border-radius:6px;display:inline-block;">⚠️ Discrepancy: ${escapeHtml(item.issue_reason)}</div>`
            : "";

        const operator = item.scanned_by || item.inventory_user || "";
        const operatorHtml = operator
            ? `<div style="font-size:11px;color:#64748b;margin-top:3px;">👤 ${escapeHtml(operator)}</div>`
            : "";

        return `
            <div class="box-row" style="align-items:flex-start;">
                <div style="flex:1;min-width:0;padding-right:10px;">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <span style="color:#94a3b8;font-size:11px;font-weight:700;min-width:28px;">#${(idx + 1).toLocaleString()}</span>
                        <strong style="font-family:monospace;font-size:13px;">${escapeHtml(item.isbn)}</strong>
                        ${typePill}
                        ${issnBadge}
                        <div>${boxLabel}</div>
                    </div>
                    <div style="font-size:13px;font-weight:600;margin-top:3px;word-break:break-word;">
                        ${escapeHtml(item.title || "—")}${qtyBadge}
                    </div>
                    ${journalMetaLine}
                    ${issueReasonLine}
                    ${item.physical_title ? `<div style="font-size:11px;color:#d97706;margin-top:2px;">Physical: ${escapeHtml(item.physical_title)}</div>` : ""}
                </div>
                <div style="text-align:right;flex-shrink:0;">
                    <div style="font-size:12px;color:#64748b;font-weight:600;">${escapeHtml(item.project)} / ${escapeHtml(item.lotno)}</div>
                    <div style="margin-top:4px;">${statusLabel}</div>
                    ${operatorHtml}
                </div>
            </div>
        `;
    } else if (source === "reboxBoxes") {
        const [boxno, info] = item;
        return `
            <div class="box-row" style="align-items:center;">
                <div style="display:flex;align-items:center;gap:10px;">
                    <span style="color:#94a3b8;font-size:11px;font-weight:700;">#${(idx + 1).toLocaleString()}</span>
                    <strong style="font-size:14px;">${escapeHtml(boxno)}</strong>
                </div>
                <span>${escapeHtml(info.project)} / ${escapeHtml(info.lot)}</span>
                <span><strong>${info.count.toLocaleString()}</strong> book${info.count === 1 ? "" : "s"}</span>
                <button type="button" class="top-btn" onclick="inspectBoxFromModal('${escapeHtml(boxno)}')" style="border:1px solid #cbd5e1;padding:4px 12px;font-size:12px;font-weight:700;">Inspect 🔍</button>
            </div>
        `;
    } else if (source === "inventoryBoxes") {
        return `
            <div class="box-row" style="align-items:center;">
                <div style="display:flex;align-items:center;gap:10px;">
                    <span style="color:#94a3b8;font-size:11px;font-weight:700;">#${(idx + 1).toLocaleString()}</span>
                    <strong style="font-size:14px;">${escapeHtml(item.box)}</strong>
                </div>
                <span>${escapeHtml(item.project)} / ${escapeHtml(item.lot)}</span>
                <span class="status-badge" style="font-size:11px;">${escapeHtml(item.state)}</span>
                <button type="button" class="top-btn" onclick="inspectInventoryBoxFromModal('${escapeHtml(item.project)}','${escapeHtml(item.lot)}','${escapeHtml(item.box)}')" style="border:1px solid #cbd5e1;padding:4px 12px;font-size:12px;font-weight:700;">Inspect 🔍</button>
            </div>
        `;
    }
    return "";
}

function renderModalBatch(fromIdx, count, append = false) {
    const listEl = $("modalContent");
    if (!listEl) return;

    const rows = currentModalContext.filteredRows;
    const slice = rows.slice(fromIdx, fromIdx + count);
    if (!slice.length && !append) {
        listEl.innerHTML = `<div class="empty-state"><div class="empty-icon">📭</div><h3>No records found</h3><p>Try clearing your filter or selecting another status.</p></div>`;
        currentModalContext.renderedCount = 0;
        updateModalSummary();
        return;
    }

    const html = slice.map((item, i) => createModalRowHtml(item, currentModalContext.source, fromIdx + i)).join("");
    if (append) {
        listEl.insertAdjacentHTML("beforeend", html);
    } else {
        listEl.innerHTML = html;
    }

    currentModalContext.renderedCount = fromIdx + slice.length;
    updateModalSummary();
}

function updateModalSummary() {
    const summaryEl = $("modalSummary");
    const loadAllBtn = $("modalLoadAllBtn");
    const loadAllCount = $("modalLoadAllCount");
    const footerActions = $("modalFooterActions");
    const filterBadge = $("modalFilterBadge");

    const total = currentModalContext.filteredRows.length;
    const allTotal = currentModalContext.allRows.length;
    const rendered = currentModalContext.renderedCount;

    if (filterBadge) {
        if (total !== allTotal) {
            filterBadge.style.display = "inline-block";
            filterBadge.textContent = `Filtered: ${total.toLocaleString()} of ${allTotal.toLocaleString()}`;
        } else {
            filterBadge.style.display = "none";
        }
    }

    if (!total) {
        if (summaryEl) summaryEl.textContent = "0 records found";
        if (loadAllBtn) loadAllBtn.style.display = "none";
        if (footerActions) footerActions.style.display = "none";
        return;
    }

    if (rendered < total) {
        if (summaryEl) {
            summaryEl.innerHTML = `Showing <b>${rendered.toLocaleString()}</b> of <b>${total.toLocaleString()}</b> records &nbsp;<span style="color:#64748b;font-weight:normal;">(scroll or click View All to load remaining)</span>`;
        }
        if (loadAllBtn) {
            loadAllBtn.style.display = "inline-flex";
            if (loadAllCount) loadAllCount.textContent = total.toLocaleString();
        }
        if (footerActions) footerActions.style.display = "block";
    } else {
        if (summaryEl) {
            summaryEl.innerHTML = `All <b>${total.toLocaleString()}</b> records loaded ✅`;
        }
        if (loadAllBtn) loadAllBtn.style.display = "none";
        if (footerActions) footerActions.style.display = "none";
    }
}

function loadMoreModalItems() {
    if (currentModalContext.renderedCount >= currentModalContext.filteredRows.length) return;
    const nextCount = Math.min(currentModalContext.batchSize, currentModalContext.filteredRows.length - currentModalContext.renderedCount);
    renderModalBatch(currentModalContext.renderedCount, nextCount, true);
}

function loadAllModalItems() {
    if (currentModalContext.isRenderingAll) return;
    const total = currentModalContext.filteredRows.length;
    if (currentModalContext.renderedCount >= total) return;

    currentModalContext.isRenderingAll = true;
    const indicator = $("modalLoadingMoreIndicator");
    if (indicator) {
        indicator.style.display = "block";
        indicator.textContent = `⏳ Rendering all records (${currentModalContext.renderedCount.toLocaleString()} / ${total.toLocaleString()})...`;
    }

    function step() {
        if (!currentModalContext.isRenderingAll || currentModalContext.renderedCount >= total) {
            currentModalContext.isRenderingAll = false;
            if (indicator) indicator.style.display = "none";
            updateModalSummary();
            return;
        }

        const chunkSize = 500;
        const count = Math.min(chunkSize, total - currentModalContext.renderedCount);
        renderModalBatch(currentModalContext.renderedCount, count, true);

        if (indicator) {
            indicator.textContent = `⏳ Rendering all records (${currentModalContext.renderedCount.toLocaleString()} / ${total.toLocaleString()})...`;
        }

        setTimeout(step, 6);
    }

    step();
}

function handleModalScroll(container) {
    if (!container || !currentModalContext.filteredRows.length) return;
    if (currentModalContext.isRenderingAll) return;
    if (currentModalContext.renderedCount >= currentModalContext.filteredRows.length) return;

    const threshold = 180;
    if (container.scrollTop + container.clientHeight >= container.scrollHeight - threshold) {
        loadMoreModalItems();
    }
}

function filterModalList() {
    const input = $("modalSearchInput");
    const clearBtn = $("modalSearchClearBtn");
    const query = n(input?.value).toLowerCase();

    if (clearBtn) clearBtn.style.display = query ? "block" : "none";

    const all = currentModalContext.allRows;
    if (!query) {
        currentModalContext.filteredRows = all;
    } else {
        if (currentModalContext.source === "rebox" || currentModalContext.source === "lot_item") {
            currentModalContext.filteredRows = all.filter(r => {
                const isbn = n(r.isbn).toLowerCase();
                const issn = n(r.issn).toLowerCase();
                const title = n(r.title).toLowerCase();
                const phys = n(r.physical_title).toLowerCase();
                const box = n(r.boxno).toLowerCase();
                const proj = n(r.project).toLowerCase();
                const lot = n(r.lotno).toLowerCase();
                const stat = n(r.inventory_status || r.status).toLowerCase();
                const user = n(r.scanned_by || r.inventory_user).toLowerCase();
                const issue = (n(r.issue_type) + " " + n(r.issue_reason) + " " + getEffectiveIssueRemarks(r.remarks)).toLowerCase();
                return isbn.includes(query) || issn.includes(query) || title.includes(query) || phys.includes(query) ||
                       box.includes(query) || proj.includes(query) || lot.includes(query) ||
                       stat.includes(query) || user.includes(query) || issue.includes(query);
            });
        } else if (currentModalContext.source === "reboxBoxes") {
            currentModalContext.filteredRows = all.filter(([boxno, info]) => {
                return boxno.toLowerCase().includes(query) ||
                       n(info.project).toLowerCase().includes(query) ||
                       n(info.lot).toLowerCase().includes(query);
            });
        } else if (currentModalContext.source === "inventoryBoxes") {
            currentModalContext.filteredRows = all.filter(r => {
                return n(r.box).toLowerCase().includes(query) ||
                       n(r.project).toLowerCase().includes(query) ||
                       n(r.lot).toLowerCase().includes(query) ||
                       n(r.state).toLowerCase().includes(query);
            });
        }
    }

    currentModalContext.renderedCount = 0;
    currentModalContext.isRenderingAll = false;
    const bodyWrap = $("modalBodyWrap");
    if (bodyWrap) bodyWrap.scrollTop = 0;
    renderModalBatch(0, currentModalContext.batchSize, false);
}

function clearModalSearch() {
    const input = $("modalSearchInput");
    if (input) input.value = "";
    filterModalList();
}

function exportCurrentModalList() {
    const rows = currentModalContext.filteredRows.length ? currentModalContext.filteredRows : currentModalContext.allRows;
    if (!rows.length) {
        alert("No records to export.");
        return;
    }

    if (currentModalContext.type === "journal_holds" || currentModalContext.itemType === "journal") {
        downloadJournalHoldRowsCsv(rows, `admin-journal-holds`);
        return;
    }

    if (currentModalContext.source === "rebox" || currentModalContext.source === "lot_item") {
        downloadReboxRowsCsv(rows, `lot-${currentModalContext.type || "records"}`);
    } else if (currentModalContext.source === "reboxBoxes") {
        downloadReboxBoxesCsv(rows);
    } else if (currentModalContext.source === "inventoryBoxes") {
        downloadInventoryBoxesCsv(rows, `inventory-boxes-${currentModalContext.type || "all"}`);
    }
}

function buildHoldReasonWithPhysical(r) {
    const parts = [];
    const oToSCols = [
        { label: "Front Cover", val: r.front_cover_image },
        { label: "Back Cover", val: r.back_cover_image },
        { label: "Title Page", val: r.title_page_image },
        { label: "Spine", val: r.spine_image },
        { label: "Edition Notice", val: r.edition_notice_image }
    ];
    oToSCols.forEach(col => {
        const s = n(col.val);
        if (!s || /^ok$/i.test(s)) return;
        const cleaned = s.replace(/^(?:hold|fail)\s*[:\-–]\s*/i, "").trim();
        if (!cleaned) return;
        cleaned.split(/\s*,\s*/).forEach(seg => {
            const trimmed = seg.trim();
            if (!trimmed) return;
            const reasonPart = /^hold\s*[-–]/i.test(trimmed) ? trimmed : `Hold - ${trimmed}`;
            const entry = `${col.label}: ${reasonPart}`;
            if (!parts.includes(entry)) parts.push(entry);
        });
    });
    if (parts.length > 0) return parts.join(" | ");
    const issueReason = n(r.issue_reason);
    if (issueReason && !/^Col\s+[O-S]\s*\(/i.test(issueReason)) {
        return issueReason;
    }
    return issueReason || n(r.hold_reasons || r.issue_type || r.inventory_status || r.status) || "Hold";
}

function getManualAuditRemarks(remarks) {
    if (!remarks) return "";
    let str = String(remarks).replace(/\[JOURNAL_META:[\s\S]*?\]/gi, "").trim();
    const segments = str.split(/\s*\|\s*/).map(s => s.trim()).filter(Boolean);
    const manualOnly = segments.filter(s => !/^Col\s+[O-S]\s*\(/i.test(s));
    return manualOnly.join(" | ");
}

function downloadJournalHoldRowsCsv(rows, prefix = "journal-holds") {
    if (!rows || !rows.length) {
        alert("No records to export.");
        return;
    }
    const headers = [
        "Station / Module",
        "Project",
        "Lot Number",
        "Box Number",
        "ISBN / Barcode",
        "Print ISSN",
        "Journal Title",
        "Publisher",
        "Publication Year",
        "Volume",
        "Issues",
        "Parts Count",
        "Front Cover Image (Client)",
        "Back Cover Image (Internal)",
        "Title Page Image (Client)",
        "Spine Image (Client)",
        "Edition Notice Image (Client)",
        "Hold Status",
        "Hold Reasons",
        "Operator",
        "Date Flagged",
        "Full Audit Remarks"
    ];
    const csvLines = [headers.join(",")];

    rows.forEach(r => {
        const modMeta = getItemModuleMeta(r._module || r._type);
        const holdStatus = r.inventory_status || r.status || "Hold";
        const holdReasonsWithPhysical = buildHoldReasonWithPhysical(r);
        const manualRemarks = getManualAuditRemarks(r.remarks);

        csvLines.push([
            modMeta.typeLabel || "Journal Receiving",
            r.project || "",
            r.lotno || "",
            r.boxno || "",
            r.isbn || "",
            r.issn || r.print_issn || "",
            r.title || "",
            r.publisher || "",
            r.publication_year || r.year || "",
            r.volume || "",
            r.issues || r.issue || "",
            r.parts !== undefined ? String(r.parts) : "1",
            n(r.front_cover_image),
            n(r.back_cover_image),
            n(r.title_page_image),
            n(r.spine_image),
            n(r.edition_notice_image),
            holdStatus,
            holdReasonsWithPhysical,
            r.inventory_user || r.scanned_by || "",
            r.inventory_date || r.scanned_at || r.updated_at || "",
            manualRemarks
        ].map(csvCell).join(","));
    });

    triggerCsvFileDownload(csvLines.join("\n"), `${prefix}-${rows.length}-items-${new Date().toISOString().slice(0, 10)}.csv`);
}

async function fetchJournalTableHolds(table, moduleKey, statusCol, fallbackPool) {
    const pageSize = 1000;
    const byKey = new Map();
    const addRows = (rows) => {
        (rows || []).forEach(r => {
            if (!r || r.lotno === "__JOURNAL_REBOX_SEQUENCE__") return;
            const k = r.id !== undefined && r.id !== null ? String(r.id) : `${r.project}|${r.lotno}|${r.isbn}|${r.boxno}`;
            byKey.set(k, Object.assign({}, r, { _module: moduleKey, _type: "journal" }));
        });
    };

    try {
        let from = 0;
        while (true) {
            const { data, error } = await sb
                .from(table)
                .select("*")
                .not(statusCol, "is", null)
                .neq(statusCol, "")
                .not(statusCol, "ilike", "pending")
                .not(statusCol, "ilike", "ok for scanning")
                .not(statusCol, "ilike", "processable")
                .range(from, from + pageSize - 1);
            if (error) throw error;
            const batch = data || [];
            addRows(batch);
            if (batch.length < pageSize) break;
            from += pageSize;
        }

        from = 0;
        while (true) {
            const { data, error } = await sb
                .from(table)
                .select("*")
                .not("issue_type", "is", null)
                .neq("issue_type", "")
                .range(from, from + pageSize - 1);
            if (error) {
                console.warn(`Could not query ${table} issue_type holds:`, error.message || error);
                break;
            }
            const batch = data || [];
            addRows(batch);
            if (batch.length < pageSize) break;
            from += pageSize;
        }

        return Array.from(byKey.values()).filter(r => classifyJournalRowStatus(r) === "hold");
    } catch (e) {
        console.warn(`Could not query ${table} holds:`, e?.message || e);
        return (Array.isArray(fallbackPool) ? fallbackPool : [])
            .filter(r => r && r.lotno !== "__JOURNAL_REBOX_SEQUENCE__" && classifyJournalRowStatus(r) === "hold")
            .map(r => Object.assign({}, r, { _module: moduleKey, _type: "journal" }));
    }
}

async function openAdminJournalHoldsReport() {
    try {
        const title = "Warehouse Journal Holds & Discrepancies Report";
        const icon = "🛑";
        
        if ($("modalTitle")) $("modalTitle").textContent = title;
        if ($("modalHeaderIcon")) $("modalHeaderIcon").textContent = icon;
        if ($("modalSubtitle")) $("modalSubtitle").textContent = "Fetching all hold records from database...";

        if ($("modalSearchInput")) $("modalSearchInput").value = "";
        if ($("modalSearchClearBtn")) $("modalSearchClearBtn").style.display = "none";
        if ($("modalFilterBadge")) $("modalFilterBadge").style.display = "none";

        $("statusModal").style.display = "flex";

        const [invHolds, reboxHolds] = await Promise.all([
            fetchJournalTableHolds("journal_packing_list", "journal_inv", "inventory_status", allJournalBooks),
            fetchJournalTableHolds("journal_rebox_packing_list", "journal_rebox", "status", allJournalReboxBooks)
        ]);

        const combined = [...invHolds, ...reboxHolds];

        // Sort newest first
        combined.sort((a, b) => {
            const ta = new Date(a.inventory_date || a.scanned_at || a.updated_at || 0).getTime();
            const tb = new Date(b.inventory_date || b.scanned_at || b.updated_at || 0).getTime();
            return tb - ta;
        });

        const sub = `${combined.length.toLocaleString()} total Journal Hold discrepancies found across warehouse`;
        if ($("modalSubtitle")) $("modalSubtitle").textContent = sub;

        currentModalContext = {
            source: "lot_item",
            type: "journal_holds",
            itemType: "journal",
            title: title,
            subtitle: sub,
            icon: icon,
            allRows: combined,
            filteredRows: combined,
            renderedCount: 0,
            batchSize: 250,
            isRenderingAll: false
        };

        renderModalBatch(0, currentModalContext.batchSize, false);

        const bodyWrap = $("modalBodyWrap");
        if (bodyWrap) bodyWrap.scrollTop = 0;

    } catch (err) {
        console.error("Error opening Admin Journal Holds report:", err);
        alert("Failed to load journal holds: " + (err.message || err));
    }
}
window.openAdminJournalHoldsReport = openAdminJournalHoldsReport;

function extractFullJournalExportRecord(r) {
    const rawReason = String(r.issue_reason || "") + " " + String(r.remarks || "");
    const pick = (c1, c2, regex) => {
        if (r[c1] !== undefined && r[c1] !== null && String(r[c1]).trim() !== "") return String(r[c1]).trim();
        if (c2 && r[c2] !== undefined && r[c2] !== null && String(r[c2]).trim() !== "") return String(r[c2]).trim();
        if (regex) {
            const m = rawReason.match(regex);
            if (m && m[1]) return m[1].trim();
        }
        return "";
    };
    return {
        order: n(r.order_num),
        issn: n(r.issn || r.print_issn),
        correctIssn: pick("correct_issn", "physical_issn", /(?:Corrected\s+Physical|Corrected|Physical)\s+(?:Print\s+)?ISSN:\s*([^|(\n\r]+)/i),
        title: n(r.title),
        correctTitle: pick("correct_title", "physical_title", /(?:Corrected\s+Physical|Corrected|Physical)\s+Title:\s*([^|(\n\r]+)/i),
        publisher: n(r.publisher),
        correctPublisher: pick("correct_publisher", "physical_publisher", /(?:Corrected\s+Physical|Corrected|Physical)\s+Publisher:\s*([^|(\n\r]+)/i),
        year: n(r.publication_year || r.year),
        correctYear: pick("correct_year", "physical_year", /(?:Corrected\s+Physical|Corrected|Physical)\s+Year:\s*([^|(\n\r]+)/i),
        volume: n(r.volume),
        correctVolume: pick("correct_volume", "physical_volume", /(?:Corrected\s+Physical|Corrected|Physical)\s+Volume:\s*([^|(\n\r]+)/i),
        issues: n(r.issues || r.issue),
        correctIssue: pick("correct_issue", "physical_issue", /(?:Corrected\s+Physical|Corrected|Physical)\s+Issue:\s*([^|(\n\r]+)/i),
        parts: n(r.parts),
        qtyPart: n(r.quantity_part),
        frontCoverImage: n(r.front_cover_image),
        backCoverImage: n(r.back_cover_image),
        titlePageImage: n(r.title_page_image),
        spineImage: n(r.spine_image),
        editionNoticeImage: n(r.edition_notice_image),
        holdReasons: buildHoldReasonWithPhysical(r),
        cleanRemarks: getManualAuditRemarks(r.remarks)
    };
}

function downloadReboxRowsCsv(rows, prefix = "records") {
    if (!rows || !rows.length) {
        alert("No records to export.");
        return;
    }
    const hasJournals = rows.some(r =>
        r._type === "journal" ||
        r._module === "journal_rebox" ||
        r._module === "journal_inv" ||
        Boolean(r.issn || r.publisher || r.volume || r.publication_year)
    );

    const headers = hasJournals
        ? [
            "Station","Project","Lot","Box","Order","ISBN","Print ISSN",
            "Journal Name / Title","Publisher","Publication Year","Volume",
            "Issues","Parts","Quantity Part",
            "Front Cover Image (Client)","Back Cover Image (Internal)",
            "Title Page Image (Client)","Spine Image (Client)","Edition Notice Image (Client)",
            "Status","Operator","Timestamp",
            "Hold / Issue Type","Issue Reason","Remarks","Session ID"
        ]
        : [
            "Station","Project","Lot","Box","ISBN","ISSN","Title","Physical Title",
            "Status","Operator","Timestamp","Issue Type","Issue Reason","Remarks"
        ];
    const csvLines = [headers.join(",")];

    rows.forEach(r => {
        const modMeta = getItemModuleMeta(r._module || r._type);
        if (hasJournals) {
            const j = extractFullJournalExportRecord(r);
            csvLines.push([
                modMeta.typeLabel,
                r.project, r.lotno, r.boxno, j.order, r.isbn, j.issn,
                j.title, j.publisher, j.year, j.volume,
                j.issues, j.parts, j.qtyPart,
                j.frontCoverImage, j.backCoverImage, j.titlePageImage, j.spineImage, j.editionNoticeImage,
                r.inventory_status || r.status || "",
                r.scanned_by || r.inventory_user || "",
                r.scanned_at || r.inventory_date || r.updated_at || "",
                j.holdReasons, r.issue_reason || "", j.cleanRemarks, r.session_id || ""
            ].map(csvCell).join(","));
        } else {
            csvLines.push([
                modMeta.typeLabel,
                r.project, r.lotno, r.boxno, r.isbn, r.issn || "", r.title, r.physical_title || "",
                r.inventory_status || r.status || "",
                r.scanned_by || r.inventory_user || "",
                r.scanned_at || r.inventory_date || r.updated_at || "",
                r.issue_type || "", r.issue_reason || "", String(r.remarks || "").replace(/\[JOURNAL_META:.*?\]/g, "").trim()
            ].map(csvCell).join(","));
        }
    });

    triggerCsvFileDownload(csvLines.join("\n"), `${prefix}-${rows.length}-items-${new Date().toISOString().slice(0, 10)}.csv`);
}

function downloadReboxBoxesCsv(boxes) {
    if (!boxes || !boxes.length) {
        alert("No boxes to export.");
        return;
    }
    const headers = ["RB Box", "Project", "Lot", "Books Count"];
    const csvLines = [headers.join(",")];
    boxes.forEach(([boxno, info]) => {
        csvLines.push([boxno, info.project, info.lot, info.count].map(csvCell).join(","));
    });
    triggerCsvFileDownload(csvLines.join("\n"), `rebox-containers-${boxes.length}-boxes-${new Date().toISOString().slice(0, 10)}.csv`);
}

function downloadInventoryBoxesCsv(boxes, prefix = "inventory-boxes") {
    if (!boxes || !boxes.length) {
        alert("No cartons to export.");
        return;
    }
    const headers = ["Box", "Project", "Lot", "Workflow Status"];
    const csvLines = [headers.join(",")];
    boxes.forEach(b => {
        csvLines.push([b.box, b.project, b.lot, b.state].map(csvCell).join(","));
    });
    triggerCsvFileDownload(csvLines.join("\n"), `${prefix}-${boxes.length}-boxes-${new Date().toISOString().slice(0, 10)}.csv`);
}

function triggerCsvFileDownload(csvContent, filename) {
    const blob = new Blob(["\ufeff" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function exportReboxCardDirectly(type) {
    let rows = [];

    if (type === "boxes") {
        const boxMap = new Map();
        allReboxBooks.forEach(b => {
            const bx = n(b.boxno);
            if (bx) {
                const entry = boxMap.get(bx) || { project: b.project, lot: b.lotno, count: 0 };
                entry.count++;
                boxMap.set(bx, entry);
            }
        });
        const boxes = [...boxMap.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
        downloadReboxBoxesCsv(boxes);
        return;
    }

    if (type === "total") {
        rows = allReboxBooks;
    } else if (type === "reboxed") {
        rows = allReboxBooks.filter(b => Boolean(n(b.boxno)));
    } else if (type === "pending") {
        rows = allReboxBooks.filter(b => !n(b.boxno));
    } else if (type === "issues") {
        rows = allReboxBooks.filter(isBookIssue);
    }

    if (!rows.length) {
        alert("No records to export for this category.");
        return;
    }

    downloadReboxRowsCsv(rows, `rebox-${type}`);
}

function exportInventoryCardDirectly(type) {
    const rows = uniqueBoxKeys().map(key => {
        const [project, lot, box] = key.split("|");
        return { project, lot, box, state: workflow(project, lot, box) };
    }).filter(r => type === "total" || r.state === type)
      .sort((a, b) => a.project.localeCompare(b.project, undefined, { numeric: true }) ||
                      a.lot.localeCompare(b.lot, undefined, { numeric: true }) ||
                      a.box.localeCompare(b.box, undefined, { numeric: true }));

    if (!rows.length) {
        alert("No inventory boxes to export for this status.");
        return;
    }

    downloadInventoryBoxesCsv(rows, `inventory-boxes-${type}`);
}

/* =========================================================
   ADMIN REPORTS & ISSUE MONITORING
========================================================= */

let currentReportRows=[];

function reportBooks(){
    const project=n($("reportProjectSelect")?.value);
    const lot=n($("reportLotSelect")?.value);
    return allBooks.filter(b=>
        (!project || n(b.project)===project) &&
        (!lot || n(b.lotno)===lot)
    );
}

function reportLabel(value, fallback="Unassigned"){
    const v=n(value);
    return v || fallback;
}

function buildReportCounts(rows, field, fallback){
    const map=new Map();
    rows.forEach(row=>{
        const key=reportLabel(row[field],fallback);
        map.set(key,(map.get(key)||0)+1);
    });
    return [...map.entries()]
        .sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],undefined,{numeric:true}));
}

function reportRowsHtml(items,total){
    if(!items.length)return '<tr><td colspan="3">No data found.</td></tr>';
    return items.map(([label,count])=>{
        const pct=total?((count/total)*100).toFixed(1):"0.0";
        return `<tr><td>${escapeHtml(label)}</td><td>${count}</td><td>${pct}%</td></tr>`;
    }).join("");
}

function populateReportProjects(){
    const select=$("reportProjectSelect");
    if(!select)return;
    const projects=[...new Set(allBooks.map(b=>n(b.project)).filter(Boolean))]
        .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    const current=n(select.value);
    select.innerHTML='<option value="">All Projects</option>';
    projects.forEach(p=>select.add(new Option(p,p)));
    if(projects.includes(current))select.value=current;
    loadReportLots();
}

function loadReportLots(){
    const project=n($("reportProjectSelect")?.value);
    const select=$("reportLotSelect");
    if(!select)return;
    const current=n(select.value);
    select.innerHTML='<option value="">All Lots</option>';
    const lots=[...new Set(allBooks
        .filter(b=>!project || n(b.project)===project)
        .map(b=>n(b.lotno)).filter(Boolean))]
        .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    lots.forEach(l=>select.add(new Option(l,l)));
    select.disabled=!project && !lots.length;
    if(lots.includes(current))select.value=current;
    else select.value="";
}

function generateReports(){
    const rows=reportBooks();
    currentReportRows=rows;
    const total=rows.length;

    const inventoryStatus=buildReportCounts(rows,"inventory_status","Not Started");
    const userInventory=buildReportCounts(rows,"inventory_user","Unassigned");

    if($("inventoryStatusReport")) $("inventoryStatusReport").innerHTML=reportRowsHtml(inventoryStatus,total);
    if($("userInventoryReport")) $("userInventoryReport").innerHTML=reportRowsHtml(userInventory,total);

    const project=n($("reportProjectSelect")?.value)||"All Projects";
    const lot=n($("reportLotSelect")?.value)||"All Lots";
    if($("reportSummary")) $("reportSummary").textContent=`Report: ${project} / ${lot} — ${total.toLocaleString()} books`;
}

function exportReportsCSV(){
    const rows=currentReportRows.length?currentReportRows:reportBooks();
    if(!rows.length){alert("No report data to export.");return;}

    const headers=["Project","Lot","Box","ISBN","Title","Inventory Status","Inventory User","Inventory Date"];
    const csv=[headers.join(","),...rows.map(r=>[
        r.project,r.lotno,r.boxno,r.isbn,r.title,r.inventory_status,r.inventory_user,r.inventory_date
    ].map(csvCell).join(","))].join("\n");

    const blob=new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8;"});
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=url;
    a.download=`admin-report-${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function csvCell(value){
    return `"${String(value??"").replace(/"/g,'""')}"`;
}

/* =========================================================
   REBOXING EXPORT REPORT & ISSUE EXCEPTION MONITORING
========================================================= */

function reboxReportRows(){
    const project=n($("reboxReportProjectSelect")?.value);
    const lot=n($("reboxReportLotSelect")?.value);
    const status=n($("reboxReportStatusSelect")?.value);

    return allReboxBooks.filter(row=>{
        const matchProject = (!project || n(row.project)===project);
        const matchLot = (!lot || n(row.lotno)===lot);
        
        let matchStatus = true;
        if (status === "HAS_ISSUES") {
            matchStatus = isBookIssue(row);
        } else if (status) {
            matchStatus = (n(row.status) === status);
        }

        return matchProject && matchLot && matchStatus;
    });
}

function populateReboxingReportFilters(){
    const projectSelect=$("reboxReportProjectSelect");
    const lotSelect=$("reboxReportLotSelect");
    const statusSelect=$("reboxReportStatusSelect");
    if(!projectSelect||!lotSelect||!statusSelect)return;

    const projects=[...new Set(allReboxBooks.map(r=>n(r.project)).filter(Boolean))]
        .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:"base"}));

    projectSelect.innerHTML='<option value="">All Projects</option>';
    projects.forEach(p=>projectSelect.add(new Option(p,p)));

    // Inject standard statuses + special Exception Filter option
    statusSelect.innerHTML=`
        <option value="">All Statuses</option>
        <option value="HAS_ISSUES">⚠️ All Pending / Flagged Issues</option>
        <option value="Processable">Processable</option>
        <option value="Pending">Pending</option>
        <option value="Flagged">Flagged</option>
        <option value="Rejected">Rejected</option>
    `;

    loadReboxingReportLots();

    projectSelect.onchange=()=>{
        loadReboxingReportLots();
        generateReboxingReport();
    };
    lotSelect.onchange=generateReboxingReport;
    statusSelect.onchange=generateReboxingReport;
}

function loadReboxingReportLots(){
    const project=n($("reboxReportProjectSelect")?.value);
    const select=$("reboxReportLotSelect");
    if(!select)return;

    select.innerHTML='<option value="">All Lots</option>';

    const lots=[...new Set(allReboxBooks
        .filter(r=>!project || n(r.project)===project)
        .map(r=>n(r.lotno))
        .filter(Boolean))]
        .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:"base"}));

    lots.forEach(l=>select.add(new Option(l,l)));
    select.disabled=lots.length===0;
}

function reboxReportCounts(rows, getter, fallback="Unassigned"){
    const map=new Map();
    rows.forEach(row=>{
        const value=n(getter(row)) || fallback;
        map.set(value,(map.get(value)||0)+1);
    });
    return [...map.entries()].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],undefined,{numeric:true,sensitivity:"base"}));
}

function reboxReportRowsHtml(items,total){
    if(!items.length)return '<tr><td colspan="3">No data found.</td></tr>';
    return items.map(([label,count])=>{
        const pct=total?((count/total)*100).toFixed(1):"0.0";
        return `<tr><td>${escapeHtml(label)}</td><td>${count.toLocaleString()}</td><td>${pct}%</td></tr>`;
    }).join("");
}

function generateReboxingReport(){
    const rows=reboxReportRows();
    currentReboxingReportRows=rows;
    const total=rows.length;

    const statusCounts=reboxReportCounts(rows,r=>r.status,"Not Scanned");
    const staffCounts=reboxReportCounts(rows,r=>r.scanned_by,"Unassigned");
    const issueCounts=reboxReportCounts(
        rows,
        r=>getBookIssueText(r),
        "No Issue"
    );

    if($("reboxStatusReport")) $("reboxStatusReport").innerHTML=reboxReportRowsHtml(statusCounts,total);
    if($("reboxStaffReport")) $("reboxStaffReport").innerHTML=reboxReportRowsHtml(staffCounts,total);
    if($("reboxIssueReport")) $("reboxIssueReport").innerHTML=reboxReportRowsHtml(issueCounts,total);

    const project=n($("reboxReportProjectSelect")?.value)||"All Projects";
    const lot=n($("reboxReportLotSelect")?.value)||"All Lots";
    const status=n($("reboxReportStatusSelect")?.value)||"All Statuses";
    const boxes=new Set(rows.map(r=>`${n(r.project)}|${n(r.lotno)}|${n(r.boxno)}`).filter(x=>!x.endsWith("|")));
    const issues=rows.filter(isBookIssue).length;
    const reboxed=rows.filter(r=>Boolean(n(r.boxno))).length;
    const pending=rows.filter(r=>!n(r.boxno)).length;

    if($("reboxFilterTotal")) $("reboxFilterTotal").textContent=total.toLocaleString();
    if($("reboxFilterBoxes")) $("reboxFilterBoxes").textContent=boxes.size.toLocaleString();
    if($("reboxFilterReboxed")) $("reboxFilterReboxed").textContent=reboxed.toLocaleString();
    if($("reboxFilterPending")) $("reboxFilterPending").textContent=pending.toLocaleString();
    if($("reboxFilterIssues")) $("reboxFilterIssues").textContent=issues.toLocaleString();

    if($("reboxReportSummary")) {
        $("reboxReportSummary").textContent=
            `Reboxing Report: ${project} / ${lot} / ${status} — ${total.toLocaleString()} books, ${boxes.size.toLocaleString()} assigned RB boxes, ${issues.toLocaleString()} with issues.`;
    }
}

function exportReboxingReportCSV(){
    const rows=currentReboxingReportRows.length?currentReboxingReportRows:reboxReportRows();
    if(!rows.length){
        alert("No Reboxing report data to export.");
        return;
    }

    const headers=[
        "Station","Project","Lot","RB Box","Order","ISBN","Print ISSN",
        "Title","Physical Author","Publisher","Publication Year","Volume",
        "Issues","Parts","Quantity Part",
        "Front Cover Image (Client)","Back Cover Image (Internal)",
        "Title Page Image (Client)","Spine Image (Client)","Edition Notice Image (Client)",
        "Status","Scanned By","Scanned At",
        "Hold / Issue Type","Issue Reason","Remarks","Created At","Updated At","Session ID"
    ];

    const csv=[headers.join(",")];

    rows.forEach(r=>{
        const modMeta = getItemModuleMeta(r._module || r._type);
        const j = extractFullJournalExportRecord(r);
        csv.push([
            modMeta.typeLabel, r.project, r.lotno, r.boxno, j.order, r.isbn, j.issn,
            j.title, r.physical_author, j.publisher, j.year, j.volume,
            j.issues, j.parts, j.qtyPart,
            j.frontCoverImage, j.backCoverImage, j.titlePageImage, j.spineImage, j.editionNoticeImage,
            r.status, r.scanned_by, r.scanned_at,
            j.holdReasons, r.issue_reason, j.cleanRemarks, r.created_at, r.updated_at, r.session_id
        ].map(csvCell).join(","));
    });

    const blob=new Blob(["\ufeff"+csv.join("\n")],{type:"text/csv;charset=utf-8;"});
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=url;

    const project=n($("reboxReportProjectSelect")?.value)||"all-projects";
    const lot=n($("reboxReportLotSelect")?.value)||"all-lots";
    const safe=value=>String(value).replace(/[^a-zA-Z0-9_-]+/g,"-").replace(/^-+|-+$/g,"").toLowerCase()||"all";

    a.download=`reboxing-issues-report-${safe(project)}-${safe(lot)}-${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

/* =========================================================
   STAFF ACTIVITY & LIVE PRESENCE ROSTER
========================================================= */

function initAdminPresenceListener() {
    if (typeof sb === "undefined" || !sb.channel) return;
    try {
        const myUser = localStorage.getItem("userName") || localStorage.getItem("username") || "Admin";
        
        // Remove existing presence channel if already registered to avoid duplicates
        if (typeof sb.removeChannel === "function") {
            const existing = (typeof sb.getChannels === "function") ? sb.getChannels() : [];
            const found = existing.find(c => c.topic === "realtime:sheeshables-presence" || c.topic === "sheeshables-presence");
            if (found) {
                try { sb.removeChannel(found); } catch(e){}
            }
        }

        const channel = sb.channel("sheeshables-presence", {
            config: { presence: { key: myUser.trim().toLowerCase() } }
        });
        
        channel
            .on("presence", { event: "sync" }, () => {
                try {
                    const state = channel.presenceState();
                    onlinePresenceMap.clear();
                    Object.keys(state).forEach(key => {
                        const presences = state[key];
                        if (presences && presences.length > 0) {
                            onlinePresenceMap.set(key.toLowerCase(), presences[0]);
                        }
                    });
                    renderStaffRoster();
                } catch(syncErr) {
                    console.warn("Presence sync error:", syncErr);
                }
            })
            .subscribe((status) => {
                if (status === "SUBSCRIBED") {
                    try {
                        channel.track({
                            user: myUser,
                            username: localStorage.getItem("username") || myUser,
                            role: "Admin",
                            page: "admin-dashboard.html",
                            online_at: new Date().toISOString()
                        });
                    } catch(trackErr) {
                        console.warn("Presence track error:", trackErr);
                    }
                }
            });
    } catch (err) {
        console.warn("Admin presence channel warning:", err);
    }
}

function timeAgo(dateStr) {
    if (!dateStr) return "Never";
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now - date;
    if (isNaN(diffMs) || diffMs < 0) return "Just now";
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days === 1) return "Yesterday";
    if (days < 7) return `${days}d ago`;
    return date.toLocaleDateString();
}

function isDateToday(dateStr) {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return false;
    const now = new Date();
    return d.getFullYear() === now.getFullYear() &&
           d.getMonth() === now.getMonth() &&
           d.getDate() === now.getDate();
}

function getStaffKey(name) {
    return n(name).toLowerCase();
}

/* =========================================================
   STAFF ACTIVITY, LIVE ROSTER & OUTPUT LEADERBOARD
   ========================================================= */

let currentLeaderboardTimeframe = "today"; // "today" | "all_time" | "custom"
let currentLeaderboardTimePreset = "today"; // "today" | "yesterday" | "morning_shift" | "afternoon_shift" | "night_shift" | "week" | "all_time" | "custom"
let currentLeaderboardStation = "all"; // "all" | "book_inv" | "journal_inv" | "book_rebox" | "journal_rebox"
let currentLeaderboardSortOrder = "desc"; // "desc" (High -> Low, Fastest First) | "asc" (Low -> High, Slowest First)
let currentRosterSort = "lifetime_desc"; // "lifetime_desc" | "lifetime_asc" | "today_desc" | "today_asc" | "online_first" | "name_asc"
let customStartDateTime = null; // Date object or null
let customEndDateTime = null; // Date object or null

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

function getActiveTimeWindow() {
    const now = new Date();
    let start = null;
    let end = null;
    let label = "";

    if (currentLeaderboardTimePreset === "today") {
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        label = `Today (${now.toLocaleDateString()})`;
    } else if (currentLeaderboardTimePreset === "yesterday") {
        const yest = new Date(now);
        yest.setDate(yest.getDate() - 1);
        start = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 0, 0, 0, 0);
        end = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 23, 59, 59, 999);
        label = `Yesterday (${yest.toLocaleDateString()})`;
    } else if (currentLeaderboardTimePreset === "shift_6am_3pm" || currentLeaderboardTimePreset === "6am_3pm") {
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
    } else if (currentLeaderboardTimePreset === "shift_2pm_11pm" || currentLeaderboardTimePreset === "2pm_11pm") {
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
    } else if (currentLeaderboardTimePreset === "first_shift" || currentLeaderboardTimePreset === "morning_shift") {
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
    } else if (currentLeaderboardTimePreset === "second_shift" || currentLeaderboardTimePreset === "night_shift" || currentLeaderboardTimePreset === "afternoon_shift") {
        // 2nd Shift: 6:00 PM (18:00) to 6:00 AM (06:00)
        // If current hour is >= 18 (evening), evaluate today 18:00 -> tomorrow 06:00.
        // If current hour is < 18 (e.g. morning/afternoon), evaluate the most recent completed shift: yesterday 18:00 -> today 06:00.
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
    } else if (currentLeaderboardTimePreset === "week") {
        const weekAgo = new Date(now);
        weekAgo.setDate(weekAgo.getDate() - 7);
        start = new Date(weekAgo.getFullYear(), weekAgo.getMonth(), weekAgo.getDate(), 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        label = `Last 7 Days (${weekAgo.toLocaleDateString()} - ${now.toLocaleDateString()})`;
    } else if (currentLeaderboardTimePreset === "custom") {
        start = customStartDateTime;
        end = customEndDateTime;
        label = `Custom Range: ${start ? formatDateTimeDisplay(start) : 'Start'} ➔ ${end ? formatDateTimeDisplay(end) : 'End'}`;
    } else { // "all_time"
        start = null;
        end = null;
        label = "All-Time Lifetime";
    }

    return { start, end, label, isAllTime: currentLeaderboardTimePreset === "all_time" };
}

function setTimeAdjustmentPreset(preset) {
    currentLeaderboardTimePreset = preset || "today";
    if (preset === "all_time") {
        currentLeaderboardTimeframe = "all_time";
    } else if (preset === "today") {
        currentLeaderboardTimeframe = "today";
    } else {
        currentLeaderboardTimeframe = "custom";
    }

    // Update preset buttons in panel
    document.querySelectorAll(".time-preset-btn").forEach(btn => {
        btn.classList.toggle("active", btn.getAttribute("data-preset") === currentLeaderboardTimePreset);
    });

    // Update timeframe buttons in header
    const btnToday = $("leaderboardBtnToday");
    const btnAllTime = $("leaderboardBtnAllTime");
    if (btnToday) btnToday.classList.toggle("active", currentLeaderboardTimePreset === "today");
    if (btnAllTime) btnAllTime.classList.toggle("active", currentLeaderboardTimePreset === "all_time");

    const win = getActiveTimeWindow();
    const startInput = $("timeFilterStart");
    const endInput = $("timeFilterEnd");
    if (startInput && win.start) startInput.value = formatDateTimeLocal(win.start);
    if (endInput && win.end) endInput.value = formatDateTimeLocal(win.end);

    renderStaffOutputLeaderboard();
    renderStaffRoster();
}

function onCustomDateTimeInputChange() {
    document.querySelectorAll(".time-preset-btn").forEach(btn => btn.classList.remove("active"));
}

function applyCustomTimeRange() {
    const startVal = $("timeFilterStart")?.value;
    const endVal = $("timeFilterEnd")?.value;

    if (!startVal && !endVal) {
        alert("Please specify a Starting Date & Time and an Ending Date & Time.");
        return;
    }

    customStartDateTime = startVal ? new Date(startVal) : null;
    customEndDateTime = endVal ? new Date(endVal) : null;

    if (customStartDateTime && customEndDateTime && customStartDateTime > customEndDateTime) {
        alert("Starting Date & Time must be before Ending Date & Time.");
        return;
    }

    currentLeaderboardTimePreset = "custom";
    currentLeaderboardTimeframe = "custom";

    document.querySelectorAll(".time-preset-btn").forEach(btn => btn.classList.remove("active"));
    const btnToday = $("leaderboardBtnToday");
    const btnAllTime = $("leaderboardBtnAllTime");
    if (btnToday) btnToday.classList.remove("active");
    if (btnAllTime) btnAllTime.classList.remove("active");

    renderStaffOutputLeaderboard();
    renderStaffRoster();
}

function resetTimeAdjustment() {
    customStartDateTime = null;
    customEndDateTime = null;
    setTimeAdjustmentPreset("today");
}

function getStaffPeriodMetrics(staff, station = currentLeaderboardStation) {
    if (!staff) {
        return {
            total: 0,
            bookInv: 0,
            journalInv: 0,
            bookRebox: 0,
            journalRebox: 0,
            firstScanTime: null,
            lastScanTime: null,
            firstScanStr: "—",
            lastScanStr: "—",
            firstScanFull: "—",
            lastScanFull: "—",
            durationFormatted: "—",
            scanPacePerHour: 0
        };
    }

    const { start, end, isAllTime } = getActiveTimeWindow();

    const events = (staff.scanEvents || []).filter(ev => {
        if (station !== "all" && ev.category !== station) return false;
        if (!isAllTime) {
            if (start && (!ev.time || ev.time < start)) return false;
            if (end && (!ev.time || ev.time > end)) return false;
        }
        return true;
    });

    let bookInv = 0, journalInv = 0, bookRebox = 0, journalRebox = 0;
    let firstScanTime = null;
    let lastScanTime = null;

    events.forEach(ev => {
        if (ev.category === "book_inv") bookInv++;
        else if (ev.category === "journal_inv") journalInv++;
        else if (ev.category === "book_rebox") bookRebox++;
        else if (ev.category === "journal_rebox") journalRebox++;

        if (ev.time) {
            if (!firstScanTime || ev.time < firstScanTime) firstScanTime = ev.time;
            if (!lastScanTime || ev.time > lastScanTime) lastScanTime = ev.time;
        }
    });

    const total = events.length;
    let durationFormatted = "—";
    let scanPacePerHour = 0;

    if (firstScanTime && lastScanTime && total > 1) {
        const diffMs = lastScanTime.getTime() - firstScanTime.getTime();
        const totalMinutes = Math.max(1, Math.round(diffMs / 60000));
        const hours = Math.floor(totalMinutes / 60);
        const mins = totalMinutes % 60;
        durationFormatted = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;

        const hoursFraction = Math.max(0.08, totalMinutes / 60);
        scanPacePerHour = Math.round(total / hoursFraction);
    } else if (total === 1) {
        durationFormatted = "1 scan";
        scanPacePerHour = 1;
    }

    return {
        total,
        bookInv,
        journalInv,
        bookRebox,
        journalRebox,
        firstScanTime,
        lastScanTime,
        firstScanStr: firstScanTime ? formatTimeDisplay(firstScanTime) : "—",
        lastScanStr: lastScanTime ? formatTimeDisplay(lastScanTime) : "—",
        firstScanFull: firstScanTime ? formatDateTimeDisplay(firstScanTime) : "—",
        lastScanFull: lastScanTime ? formatDateTimeDisplay(lastScanTime) : "—",
        durationFormatted,
        scanPacePerHour
    };
}

function getStaffOutput(staff, timeframe = currentLeaderboardTimeframe, station = currentLeaderboardStation) {
    if (!staff) return 0;
    const metrics = getStaffPeriodMetrics(staff, station);
    return metrics.total;
}

function switchLeaderboardTimeframe(timeframe) {
    if (timeframe === "all_time") {
        setTimeAdjustmentPreset("all_time");
    } else {
        setTimeAdjustmentPreset("today");
    }
}

function switchLeaderboardStation(station) {
    currentLeaderboardStation = station || "all";
    renderStaffOutputLeaderboard();
    renderStaffRoster();
}

function switchLeaderboardSortOrder(order) {
    currentLeaderboardSortOrder = order === "asc" ? "asc" : "desc";
    const btnDesc = $("leaderboardBtnSortDesc");
    const btnAsc = $("leaderboardBtnSortAsc");
    if (btnDesc) btnDesc.classList.toggle("active", currentLeaderboardSortOrder === "desc");
    if (btnAsc) btnAsc.classList.toggle("active", currentLeaderboardSortOrder === "asc");
    renderStaffOutputLeaderboard();
}

function changeStaffRosterSort(sortKey) {
    currentRosterSort = sortKey || "lifetime_desc";
    const sortSelect = $("staffSortSelect");
    if (sortSelect && sortSelect.value !== currentRosterSort) {
        sortSelect.value = currentRosterSort;
    }
    renderStaffRoster();
}

function toggleRosterSort(column) {
    if (column === "lifetime") {
        currentRosterSort = (currentRosterSort === "lifetime_desc") ? "lifetime_asc" : "lifetime_desc";
    } else if (column === "today") {
        currentRosterSort = (currentRosterSort === "today_desc") ? "today_asc" : "today_desc";
    }
    changeStaffRosterSort(currentRosterSort);
}

window.setTimeAdjustmentPreset = setTimeAdjustmentPreset;
window.onCustomDateTimeInputChange = onCustomDateTimeInputChange;
window.applyCustomTimeRange = applyCustomTimeRange;
window.resetTimeAdjustment = resetTimeAdjustment;
window.getStaffPeriodMetrics = getStaffPeriodMetrics;
window.switchLeaderboardTimeframe = switchLeaderboardTimeframe;
window.switchLeaderboardStation = switchLeaderboardStation;
window.switchLeaderboardSortOrder = switchLeaderboardSortOrder;
window.changeStaffRosterSort = changeStaffRosterSort;
window.toggleRosterSort = toggleRosterSort;

function buildAndRenderStaffRoster() {
    const staffMap = new Map();

    const getOrCreateStaff = (fullName, userName = "", role = "Staff", active = true) => {
        const displayName = n(fullName) || n(userName) || "Unknown Staff";
        const key = getStaffKey(displayName);
        if (!staffMap.has(key)) {
            staffMap.set(key, {
                key: key,
                name: displayName,
                username: n(userName) || displayName.toLowerCase().replace(/\s+/g, ""),
                role: n(role) || "Staff",
                active: active,
                scanEvents: [],
                // Granular per-station metrics
                bookInvToday: 0,
                bookInvAllTime: 0,
                journalInvToday: 0,
                journalInvAllTime: 0,
                bookReboxToday: 0,
                bookReboxAllTime: 0,
                journalReboxToday: 0,
                journalReboxAllTime: 0,
                // Backward compatibility aliases
                invScansToday: 0,
                reboxScansToday: 0,
                endorseScansToday: 0,
                totalScansToday: 0,
                totalAllTime: 0,
                lastTime: null,
                lastStation: "No activity recorded yet",
                lastAction: "Idle",
                isOnline: false,
                isWorking: false
            });
        }
        return staffMap.get(key);
    };

    // 1. Add registered users
    allUsers.forEach(u => {
        getOrCreateStaff(u.fullname, u.username, u.role, u.active !== false);
    });

    // Activity recorder helper
    const recordActivity = (user, timeStr, station, action, category = "book_inv") => {
        if (!user) return;
        const staff = getOrCreateStaff(user);
        staff.totalAllTime++;
        
        if (category === "book_inv") staff.bookInvAllTime++;
        else if (category === "journal_inv") staff.journalInvAllTime++;
        else if (category === "book_rebox") staff.bookReboxAllTime++;
        else if (category === "journal_rebox") staff.journalReboxAllTime++;

        const isToday = isDateToday(timeStr);
        if (isToday) {
            staff.totalScansToday++;
            if (category === "book_inv") staff.bookInvToday++;
            else if (category === "journal_inv") staff.journalInvToday++;
            else if (category === "book_rebox") staff.bookReboxToday++;
            else if (category === "journal_rebox") staff.journalReboxToday++;
        }

        // Keep aliases synced
        staff.invScansToday = staff.bookInvToday + staff.journalInvToday;
        staff.reboxScansToday = staff.bookReboxToday + staff.journalReboxToday;

        const timeDate = timeStr ? new Date(timeStr) : null;
        const validTime = (timeDate && !isNaN(timeDate.getTime())) ? timeDate : null;

        staff.scanEvents.push({
            time: validTime,
            timeStr: timeStr || "",
            category: category,
            station: station,
            action: action
        });

        if (validTime) {
            if (!staff.lastTime || validTime > new Date(staff.lastTime)) {
                staff.lastTime = timeStr;
                staff.lastStation = station;
                staff.lastAction = action;
            }
        }
    };

    // 2. Scan packing_list (Book Inventory Receiving)
    allBooks.forEach(b => {
        if (n(b.inventory_user)) {
            const time = b.inventory_date || b.updated_at;
            const station = `📦 Book Inv: ${n(b.project)} / Lot ${n(b.lotno)} / Box ${n(b.boxno)}`;
            const action = `Scanned Book ${n(b.inventory_status) || "Processable"} (${n(b.isbn)})`;
            recordActivity(b.inventory_user, time, station, action, "book_inv");
        }
    });

    // 3. Scan journal_packing_list (Journal Inventory Receiving)
    allJournalBooks.forEach(b => {
        if (n(b.inventory_user)) {
            const time = b.inventory_date || b.updated_at;
            const station = `📰 Journal Inv: ${n(b.project)} / Lot ${n(b.lotno)} / Box ${n(b.boxno)}`;
            const action = `Scanned Journal ${n(b.inventory_status) || "Ok For Scanning"} (${n(b.issn || b.isbn)})`;
            recordActivity(b.inventory_user, time, station, action, "journal_inv");
        }
    });

    // 4. Scan rebox_packing_list (Book Reboxing)
    allReboxBooks.forEach(b => {
        if (n(b.scanned_by)) {
            const time = b.scanned_at || b.updated_at || b.created_at;
            const station = `🔄 Book Rebox: ${n(b.project)} / Lot ${n(b.lotno)} / RB Box ${n(b.boxno)}`;
            const action = `Reboxed Book ${n(b.status) || "Processable"} (${n(b.isbn)})`;
            recordActivity(b.scanned_by, time, station, action, "book_rebox");
        }
    });

    // 5. Scan journal_rebox_packing_list (Journal Reboxing)
    allJournalReboxBooks.forEach(b => {
        if (n(b.scanned_by)) {
            const time = b.scanned_at || b.updated_at || b.created_at;
            const station = `📰 Journal Rebox: ${n(b.project)} / Lot ${n(b.lotno)} / RB Box ${n(b.boxno)}`;
            const action = `Reboxed Journal ${n(b.status) || "Ok For Scanning"} (${n(b.issn || b.isbn)})`;
            recordActivity(b.scanned_by, time, station, action, "journal_rebox");
        }
    });

    // 6. Scan search_logs
    allSearchLogs.forEach(l => {
        if (n(l.user_name)) {
            const time = l.searched_at;
            if (time) {
                const staff = getOrCreateStaff(l.user_name);
                const timeDate = new Date(time);
                if (!isNaN(timeDate.getTime())) {
                    if (!staff.lastTime || timeDate > new Date(staff.lastTime)) {
                        staff.lastTime = time;
                        staff.lastStation = "🔎 Item Tracking";
                        staff.lastAction = `Searched ISBN ${n(l.isbn)}`;
                    }
                }
            }
        }
    });

    // 7. Evaluate live online & working status
    const now = Date.now();
    staffMap.forEach(staff => {
        const inPresence = onlinePresenceMap.has(staff.key) || 
                           onlinePresenceMap.has(staff.username.toLowerCase());
        const recentScan = staff.lastTime && (now - new Date(staff.lastTime).getTime() <= 20 * 60 * 1000);
        
        staff.isOnline = Boolean(inPresence || recentScan);
        staff.isWorking = staff.isOnline || (staff.totalScansToday > 0);
        
        if (inPresence) {
            const pres = onlinePresenceMap.get(staff.key) || onlinePresenceMap.get(staff.username.toLowerCase());
            if (pres?.page && !recentScan) {
                staff.lastStation = `Active on ${pres.page}`;
                staff.lastAction = "Browsing application";
                if (!staff.lastTime || new Date(pres.online_at) > new Date(staff.lastTime)) {
                    staff.lastTime = pres.online_at;
                }
            }
        }
    });

    // Default roster sort: Rank by output descending (Today's output first, then All-time, then online)
    staffActivityRoster = Array.from(staffMap.values()).sort((a, b) => {
        const diffToday = b.totalScansToday - a.totalScansToday;
        if (diffToday !== 0) return diffToday;
        const diffAll = b.totalAllTime - a.totalAllTime;
        if (diffAll !== 0) return diffAll;
        if (a.isOnline !== b.isOnline) return b.isOnline ? 1 : -1;
        if (a.lastTime && b.lastTime) return new Date(b.lastTime) - new Date(a.lastTime);
        if (a.lastTime) return -1;
        if (b.lastTime) return 1;
        return a.name.localeCompare(b.name, undefined, { numeric: true });
    });

    renderStaffOutputLeaderboard();
    renderStaffRoster();
}

function renderStaffOutputLeaderboard() {
    const wrapEl = $("leaderboardPodiumWrap");
    if (!wrapEl) return;

    const timeWin = getActiveTimeWindow();
    const station = currentLeaderboardStation;
    const isDesc = currentLeaderboardSortOrder === "desc";

    // Update active time window pill
    const winPill = $("activeTimeWindowPill");
    if (winPill) {
        winPill.textContent = `⏱️ ${timeWin.label}`;
    }

    // Filter & rank staff by output in the selected time window & station
    const activeScanners = staffActivityRoster
        .map(s => {
            const metrics = getStaffPeriodMetrics(s, station);
            return {
                ...s,
                metrics,
                selectedOutput: metrics.total
            };
        })
        .filter(s => s.selectedOutput > 0)
        .sort((a, b) => {
            const diff = isDesc
                ? (b.selectedOutput - a.selectedOutput)
                : (a.selectedOutput - b.selectedOutput);
            if (diff !== 0) return diff;
            if (a.isOnline !== b.isOnline) return b.isOnline ? 1 : -1;
            return a.name.localeCompare(b.name, undefined, { numeric: true });
        });

    const totalOutputSum = activeScanners.reduce((sum, s) => sum + s.selectedOutput, 0);

    // Update period summary banner
    const bannerEl = $("timeAdjustmentSummaryBanner");
    const bannerText = $("timeSummaryText");
    const bannerCounts = $("timeSummaryCounts");
    if (bannerEl && bannerText && bannerCounts) {
        bannerEl.style.display = "flex";
        bannerText.innerHTML = `Active Time Window: <strong>${escapeHtml(timeWin.label)}</strong>`;
        bannerCounts.innerHTML = `Total Output: <strong>${totalOutputSum.toLocaleString()}</strong> scans across <strong>${activeScanners.length}</strong> active operators`;
    }

    const stationLabelMap = {
        all: "All Stations (Combined)",
        book_inv: "Book Inventory",
        journal_inv: "Journal Inventory",
        book_rebox: "Book Reboxing",
        journal_rebox: "Journal Reboxing"
    };
    const currentStationLabel = stationLabelMap[station] || "All Stations";

    if (activeScanners.length === 0) {
        wrapEl.innerHTML = `
            <div class="podium-empty-notice">
                <div style="font-size:38px;margin-bottom:8px;">🏆</div>
                <h3 style="margin:0;font-size:16px;color:#0f172a;">No scanning output recorded during this period</h3>
                <p style="margin:6px 0 14px;font-size:13px;color:#64748b;">
                    No operator output recorded between the selected start and end times under <strong>${escapeHtml(currentStationLabel)}</strong>.<br>
                    Adjust your Starting &amp; Ending time range above or click a shift preset to view operators.
                </p>
                <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                    <button type="button" class="view-button" onclick="setTimeAdjustmentPreset('today')" style="width:auto;display:inline-flex;align-items:center;gap:6px;padding:9px 18px;font-size:13px;">
                        <span>📅</span> View Today's Scans
                    </button>
                    <button type="button" class="view-button" onclick="setTimeAdjustmentPreset('all_time')" style="width:auto;display:inline-flex;align-items:center;gap:6px;padding:9px 18px;font-size:13px;">
                        <span>⭐</span> View All-Time Champions
                    </button>
                </div>
            </div>
        `;
        return;
    }

    const first = activeScanners[0] || null;
    const second = activeScanners[1] || null;
    const third = activeScanners[2] || null;

    const maxOutput = activeScanners.length > 0 ? Math.max(...activeScanners.map(s => s.selectedOutput)) : 0;
    const minOutput = activeScanners.length > 0 ? Math.min(...activeScanners.map(s => s.selectedOutput)) : 0;

    const getSpeedBadgeHtml = (output) => {
        if (output <= 0) {
            return `<span class="speed-badge average" style="opacity:0.6;">⚪ 0 Scans</span>`;
        }
        if (output === maxOutput) {
            return `<span class="speed-badge fastest" title="Fastest Operator in selected period">👑 Fastest in Window</span>`;
        }
        if (activeScanners.length > 1 && output === minOutput) {
            return `<span class="speed-badge slowest" title="Lowest output (Slowest)">🐢 Lowest Output (Slowest)</span>`;
        }
        if (maxOutput > minOutput && (output - minOutput) / (maxOutput - minOutput) >= 0.5) {
            return `<span class="speed-badge high" title="High scanning output">⚡ High Output</span>`;
        }
        return `<span class="speed-badge average" title="Steady output">⚖️ Steady</span>`;
    };

    const cachedAvatarMap = (() => {
        try { return JSON.parse(localStorage.getItem("sheeshables_user_avatars") || "{}"); } catch(e){ return {}; }
    })();

    const renderPodiumAvatar = (s, isGold = false) => {
        if (!s) return "";
        const userAvatar = cachedAvatarMap[s.username.toLowerCase()] || cachedAvatarMap[s.name.toLowerCase()] || "";
        if (userAvatar) {
            return `<img src="${escapeHtml(userAvatar)}" alt="${escapeHtml(s.name)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
        }
        return escapeHtml(s.name.charAt(0).toUpperCase());
    };

    const renderBreakdownChips = (s) => {
        if (!s) return "";
        const m = s.metrics || {};
        return `
            <div class="podium-breakdown-row">
                <span class="podium-chip" title="Book Inventory Scans">📦 Books: <b>${(m.bookInv || 0).toLocaleString()}</b></span>
                <span class="podium-chip" title="Journal Inventory Scans">📰 Journals: <b>${(m.journalInv || 0).toLocaleString()}</b></span>
                <span class="podium-chip" title="Book Reboxing Scans">🔄 Rebox: <b>${(m.bookRebox || 0).toLocaleString()}</b></span>
                <span class="podium-chip" title="Journal Reboxing Scans">📰 J-Rebox: <b>${(m.journalRebox || 0).toLocaleString()}</b></span>
            </div>
        `;
    };

    const renderTimeInfoBox = (s) => {
        if (!s || !s.metrics) return "";
        return `
            <div style="margin:8px 0 6px;padding:7px 10px;background:rgba(255,255,255,0.75);border-radius:8px;border:1px solid rgba(0,0,0,0.06);font-size:11px;">
                <div style="display:flex;justify-content:space-between;font-weight:700;color:#0f172a;margin-bottom:2px;">
                    <span title="First scan logged: ${s.metrics.firstScanFull}">🟢 Start: <b>${s.metrics.firstScanStr}</b></span>
                    <span title="Last scan logged: ${s.metrics.lastScanFull}">🛑 End: <b>${s.metrics.lastScanStr}</b></span>
                </div>
                <div style="display:flex;justify-content:space-between;color:#64748b;font-size:10.5px;">
                    <span>⏱️ Duration: <b>${s.metrics.durationFormatted}</b></span>
                    <span style="color:#0284c7;font-weight:800;">⚡ ${s.metrics.scanPacePerHour} items/hr</span>
                </div>
            </div>
        `;
    };

    const renderShareBar = (count) => {
        const share = totalOutputSum > 0 ? Math.round((count / totalOutputSum) * 100) : 0;
        return `
            <div style="margin-top:10px;">
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:#64748b;margin-bottom:3px;">
                    <span>Period Output Share</span>
                    <strong style="color:inherit;">${share}% (${count.toLocaleString()} / ${totalOutputSum.toLocaleString()})</strong>
                </div>
                <div class="podium-share-bar-wrap">
                    <div class="podium-share-bar-fill" style="width:${Math.max(4, share)}%;"></div>
                </div>
            </div>
        `;
    };

    const topBannerIcon = isDesc ? "👑" : "🐢";
    const topBannerTitle = isDesc 
        ? `Top Operator in Period: <strong>${escapeHtml(first.name)}</strong> is leading with <strong>${first.selectedOutput.toLocaleString()}</strong> items (${Math.round((first.selectedOutput / totalOutputSum) * 100)}% share). Started at <b>${first.metrics.firstScanStr}</b>, ended at <b>${first.metrics.lastScanStr}</b> (${first.metrics.durationFormatted}).`
        : `Lowest Output Operator in Period: <strong>${escapeHtml(first.name)}</strong> logged <strong>${first.selectedOutput.toLocaleString()}</strong> items (${Math.round((first.selectedOutput / totalOutputSum) * 100)}% share). Started at <b>${first.metrics.firstScanStr}</b>, ended at <b>${first.metrics.lastScanStr}</b>. Review for coaching or reassignment.`;
    const topBannerBg = isDesc ? "rgba(245,158,11,0.08)" : "rgba(239,68,68,0.08)";
    const topBannerBorder = isDesc ? "rgba(245,158,11,0.22)" : "rgba(239,68,68,0.22)";
    const topBannerColor = isDesc ? "#92400e" : "#b91c1c";

    const goldTrophyText = isDesc ? "🥇 #1 TOP SCANNER &amp; BEST OUTPUT" : "🐢 #1 LOWEST OUTPUT (SLOWEST)";
    const silverTrophyText = isDesc ? "🥈 2nd Place Runner-Up" : "⚠️ 2nd Lowest Output";
    const bronzeTrophyText = isDesc ? "🥉 3rd Place" : "⚠️ 3rd Lowest Output";

    wrapEl.innerHTML = `
        <!-- Summary Bar Strip -->
        <div style="display:flex;justify-content:space-between;align-items:center;background:${topBannerBg};border:1px solid ${topBannerBorder};border-radius:10px;padding:10px 16px;margin-bottom:16px;flex-wrap:wrap;gap:8px;">
            <div style="font-size:13px;color:${topBannerColor};display:flex;align-items:center;gap:8px;">
                <span style="font-size:18px;">${topBannerIcon}</span>
                <span>${topBannerTitle}</span>
            </div>
            <div style="font-size:12px;color:#64748b;font-weight:700;">
                Period Total: <b style="color:#0f172a;">${totalOutputSum.toLocaleString()}</b> scans (${escapeHtml(timeWin.label)})
            </div>
        </div>

        <div class="leaderboard-podium-grid">
            <!-- 2nd Place (Silver) -->
            ${second ? `
                <div class="podium-card silver">
                    <span class="podium-trophy-badge">${silverTrophyText}</span>
                    <div class="podium-avatar">${renderPodiumAvatar(second)}</div>
                    <div class="podium-name">${escapeHtml(second.name)}</div>
                    <div class="podium-username">@${escapeHtml(second.username)}</div>
                    <div style="margin:6px 0;">${getSpeedBadgeHtml(second.selectedOutput)}</div>
                    ${renderTimeInfoBox(second)}
                    <div class="podium-count-wrap" style="margin:8px 0 6px;">
                        <div class="podium-count">${second.selectedOutput.toLocaleString()}</div>
                        <span class="podium-count-unit">Items Scanned in Period</span>
                    </div>
                    ${renderBreakdownChips(second)}
                    ${renderShareBar(second.selectedOutput)}
                </div>
            ` : `
                <div class="podium-card silver" style="opacity:0.6;border-style:dashed;">
                    <span class="podium-trophy-badge" style="background:#cbd5e1;color:#64748b;">🥈 2nd Place</span>
                    <div style="padding:40px 10px;color:#94a3b8;font-size:13px;">Awaiting second operator scans in this period</div>
                </div>
            `}

            <!-- 1st Place (Gold / Primary) -->
            <div class="podium-card gold">
                <span class="podium-trophy-badge">${goldTrophyText}</span>
                <div class="podium-avatar">${renderPodiumAvatar(first, true)}</div>
                <div class="podium-name">${escapeHtml(first.name)}</div>
                <div class="podium-username">@${escapeHtml(first.username)}</div>
                <div style="margin:6px 0;">${getSpeedBadgeHtml(first.selectedOutput)}</div>
                ${renderTimeInfoBox(first)}
                <div class="podium-count-wrap" style="margin:8px 0 6px;">
                    <div class="podium-count">${first.selectedOutput.toLocaleString()}</div>
                    <span class="podium-count-unit" style="color:#78350f;font-weight:800;">Items Scanned in Period</span>
                </div>
                ${renderBreakdownChips(first)}
                ${renderShareBar(first.selectedOutput)}
            </div>

            <!-- 3rd Place (Bronze) -->
            ${third ? `
                <div class="podium-card bronze">
                    <span class="podium-trophy-badge">${bronzeTrophyText}</span>
                    <div class="podium-avatar">${renderPodiumAvatar(third)}</div>
                    <div class="podium-name">${escapeHtml(third.name)}</div>
                    <div class="podium-username">@${escapeHtml(third.username)}</div>
                    <div style="margin:6px 0;">${getSpeedBadgeHtml(third.selectedOutput)}</div>
                    ${renderTimeInfoBox(third)}
                    <div class="podium-count-wrap" style="margin:8px 0 6px;">
                        <div class="podium-count">${third.selectedOutput.toLocaleString()}</div>
                        <span class="podium-count-unit">Items Scanned in Period</span>
                    </div>
                    ${renderBreakdownChips(third)}
                    ${renderShareBar(third.selectedOutput)}
                </div>
            ` : `
                <div class="podium-card bronze" style="opacity:0.6;border-style:dashed;">
                    <span class="podium-trophy-badge" style="background:#fed7aa;color:#9a3412;">🥉 3rd Place</span>
                    <div style="padding:40px 10px;color:#94a3b8;font-size:13px;">Awaiting third operator scans in this period</div>
                </div>
            `}
        </div>

        <!-- Complete Operator Performance & Speed Comparison Table -->
        <div style="margin-top:28px;border-top:1px solid #e2e8f0;padding-top:20px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
                <div>
                    <h4 style="margin:0;font-size:15px;font-weight:900;color:#0f172a;display:flex;align-items:center;gap:8px;">
                        <span>📊</span> Complete Operator Speed &amp; Output Rankings (${activeScanners.length} Operators)
                    </h4>
                    <p style="margin:2px 0 0;font-size:12px;color:#64748b;">
                        Ranked ${isDesc ? 'from <strong>Highest to Lowest (Fastest First)</strong>' : 'from <strong>Lowest to Highest (Slowest First)</strong>'} across ${escapeHtml(currentStationLabel)} (${escapeHtml(timeWin.label)}).
                    </p>
                </div>
                <div style="display:flex;gap:6px;align-items:center;">
                    <button type="button" class="staff-filter-btn ${isDesc ? 'active' : ''}" onclick="switchLeaderboardSortOrder('desc')" style="padding:4px 10px;font-size:11px;">
                        ⬇️ High ➔ Low (Fastest)
                    </button>
                    <button type="button" class="staff-filter-btn ${!isDesc ? 'active' : ''}" onclick="switchLeaderboardSortOrder('asc')" style="padding:4px 10px;font-size:11px;">
                        ⬆️ Low ➔ High (Slowest)
                    </button>
                </div>
            </div>

            <div class="report-table-wrap" style="max-height:460px;border-radius:10px;">
                <table class="report-table" style="font-size:12.5px;">
                    <thead>
                        <tr>
                            <th style="width:60px;text-align:center;">Rank</th>
                            <th>Operator</th>
                            <th>Speed Rating</th>
                            <th>Starting Time (First Scan)</th>
                            <th>Ending Time (Last Scan)</th>
                            <th>Active Duration &amp; Pace</th>
                            <th style="text-align:right;">Output in Period</th>
                            <th style="width:140px;">Output Share %</th>
                            <th>Station Breakdown</th>
                            <th>Live Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${activeScanners.map((s, idx) => {
                            const share = totalOutputSum > 0 ? Math.round((s.selectedOutput / totalOutputSum) * 100) : 0;
                            const speedBadge = getSpeedBadgeHtml(s.selectedOutput);
                            const rankNum = idx + 1;
                            let rankDisplay = `#${rankNum}`;
                            if (isDesc) {
                                if (rankNum === 1) rankDisplay = `🥇 #1`;
                                else if (rankNum === 2) rankDisplay = `🥈 #2`;
                                else if (rankNum === 3) rankDisplay = `🥉 #3`;
                            } else {
                                if (rankNum === 1) rankDisplay = `🐢 #1`;
                            }
                            return `
                                <tr>
                                    <td style="text-align:center;font-weight:800;color:#64748b;">${rankDisplay}</td>
                                    <td>
                                        <div style="display:flex;align-items:center;gap:8px;">
                                            <div style="width:28px;height:28px;border-radius:50%;overflow:hidden;flex-shrink:0;border:1px solid #cbd5e1;background:#f1f5f9;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;">
                                                ${renderPodiumAvatar(s)}
                                            </div>
                                            <div>
                                                <strong style="color:#0f172a;">${escapeHtml(s.name)}</strong>
                                                <div style="font-size:10.5px;color:#64748b;">@${escapeHtml(s.username)}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td>${speedBadge}</td>
                                    <td>
                                        <span class="time-meta-badge" style="color:#15803d;border-color:#bbf7d0;background:#f0fdf4;" title="First scan logged: ${s.metrics.firstScanFull}">
                                            🟢 ${s.metrics.firstScanStr}
                                        </span>
                                    </td>
                                    <td>
                                        <span class="time-meta-badge" style="color:#b91c1c;border-color:#fecaca;background:#fef2f2;" title="Last scan logged: ${s.metrics.lastScanFull}">
                                            🛑 ${s.metrics.lastScanStr}
                                        </span>
                                    </td>
                                    <td>
                                        <div style="font-weight:700;color:#0f172a;font-size:12px;">${s.metrics.durationFormatted}</div>
                                        <div style="font-size:10.5px;color:#0284c7;font-weight:800;">⚡ ${s.metrics.scanPacePerHour} items/hr</div>
                                    </td>
                                    <td style="text-align:right;">
                                        <strong style="font-size:14px;color:#0f172a;">${s.selectedOutput.toLocaleString()}</strong>
                                        <span style="font-size:10.5px;color:#64748b;display:block;">items</span>
                                    </td>
                                    <td>
                                        <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;margin-bottom:2px;">
                                            <span>${share}%</span>
                                            <span style="color:#64748b;font-weight:normal;">${s.selectedOutput.toLocaleString()} / ${totalOutputSum.toLocaleString()}</span>
                                        </div>
                                        <div class="podium-share-bar-wrap" style="margin-top:0;height:6px;">
                                            <div class="podium-share-bar-fill" style="width:${Math.max(3, share)}%;"></div>
                                        </div>
                                    </td>
                                    <td>${renderBreakdownChips(s)}</td>
                                    <td>
                                        ${s.isOnline 
                                            ? `<span class="staff-badge online" style="font-size:10px;padding:2px 7px;"><span class="staff-pulse-dot" style="width:6px;height:6px;"></span> Online</span>` 
                                            : `<span class="staff-badge offline" style="font-size:10px;padding:2px 7px;">⚪ Offline</span>`
                                        }
                                    </td>
                                </tr>
                            `;
                        }).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderStaffRoster() {
    const listEl = $("staffRosterList");
    if (!listEl) return;

    const searchTerm = n($("staffSearchInput")?.value).toLowerCase();
    const timeWin = getActiveTimeWindow();
    
    let onlineCount = 0;
    let workedTodayCount = 0;
    let todayBooksCount = 0;

    staffActivityRoster.forEach(s => {
        if (s.isOnline) onlineCount++;
        if (s.totalScansToday > 0) workedTodayCount++;
        todayBooksCount += s.totalScansToday;
    });

    // Update summary counts
    if ($("statOnlineCount")) $("statOnlineCount").textContent = onlineCount.toLocaleString();
    if ($("statWorkedTodayCount")) $("statWorkedTodayCount").textContent = workedTodayCount.toLocaleString();
    if ($("statTodayBooksCount")) $("statTodayBooksCount").textContent = todayBooksCount.toLocaleString();
    if ($("statTotalStaffCount")) $("statTotalStaffCount").textContent = staffActivityRoster.length.toLocaleString();

    // Update header & tab badges
    if ($("headerOnlineCount")) $("headerOnlineCount").textContent = onlineCount;
    if ($("tabOnlineBadge")) $("tabOnlineBadge").textContent = onlineCount;
    if ($("countFilterAll")) $("countFilterAll").textContent = staffActivityRoster.length;
    if ($("countFilterOnline")) $("countFilterOnline").textContent = onlineCount;
    if ($("countFilterWorking")) $("countFilterWorking").textContent = workedTodayCount;
    if ($("countFilterOffline")) $("countFilterOffline").textContent = staffActivityRoster.filter(s => !s.isOnline && s.totalScansToday === 0).length;

    // Apply active filter button state
    document.querySelectorAll("#staffFilterButtons .staff-filter-btn").forEach(btn => {
        if (btn.getAttribute("data-filter") === currentStaffFilter) {
            btn.classList.add("active");
        } else {
            btn.classList.remove("active");
        }
    });

    // Sync sort dropdown if present
    const sortSelect = $("staffSortSelect");
    if (sortSelect && sortSelect.value !== currentRosterSort) {
        sortSelect.value = currentRosterSort;
    }

    let filtered = staffActivityRoster.filter(s => {
        if (currentStaffFilter === "online" && !s.isOnline) return false;
        if (currentStaffFilter === "working" && s.totalScansToday === 0) return false;
        if (currentStaffFilter === "offline" && (s.isOnline || s.totalScansToday > 0)) return false;
        if (searchTerm) {
            const matchName = s.name.toLowerCase().includes(searchTerm);
            const matchUser = s.username.toLowerCase().includes(searchTerm);
            const matchStation = s.lastStation.toLowerCase().includes(searchTerm);
            if (!matchName && !matchUser && !matchStation) return false;
        }
        return true;
    });

    // Attach period metrics to each filtered item
    filtered = filtered.map(s => {
        const metrics = getStaffPeriodMetrics(s, "all");
        return {
            ...s,
            metrics
        };
    });

    // Sort filtered roster by currentRosterSort
    filtered.sort((a, b) => {
        if (currentRosterSort === "lifetime_desc") {
            const diff = b.totalAllTime - a.totalAllTime;
            if (diff !== 0) return diff;
            const diffToday = b.totalScansToday - a.totalScansToday;
            if (diffToday !== 0) return diffToday;
            return a.name.localeCompare(b.name, undefined, { numeric: true });
        } else if (currentRosterSort === "lifetime_asc") {
            const diff = a.totalAllTime - b.totalAllTime;
            if (diff !== 0) return diff;
            const diffToday = a.totalScansToday - b.totalScansToday;
            if (diffToday !== 0) return diffToday;
            return a.name.localeCompare(b.name, undefined, { numeric: true });
        } else if (currentRosterSort === "today_desc") {
            const diff = b.metrics.total - a.metrics.total;
            if (diff !== 0) return diff;
            const diffAll = b.totalAllTime - a.totalAllTime;
            if (diffAll !== 0) return diffAll;
            return a.name.localeCompare(b.name, undefined, { numeric: true });
        } else if (currentRosterSort === "today_asc") {
            const diff = a.metrics.total - b.metrics.total;
            if (diff !== 0) return diff;
            const diffAll = a.totalAllTime - b.totalAllTime;
            if (diffAll !== 0) return diffAll;
            return a.name.localeCompare(b.name, undefined, { numeric: true });
        } else if (currentRosterSort === "online_first") {
            if (a.isOnline !== b.isOnline) return b.isOnline ? 1 : -1;
            const diff = b.totalAllTime - a.totalAllTime;
            if (diff !== 0) return diff;
            return a.name.localeCompare(b.name, undefined, { numeric: true });
        } else if (currentRosterSort === "name_asc") {
            return a.name.localeCompare(b.name, undefined, { numeric: true });
        }
        return b.totalAllTime - a.totalAllTime;
    });

    if (filtered.length === 0) {
        listEl.innerHTML = `
            <div style="text-align:center;padding:45px 20px;color:#64748b;">
                <div style="font-size:38px;margin-bottom:8px;">👥</div>
                <h3 style="margin:0;">No staff found</h3>
                <p style="margin:4px 0 0;font-size:13px;">No staff match the current filter or search criteria.</p>
            </div>
        `;
        return;
    }

    // Performance & Speed calculation across all registered staff
    const activeStaffAllTime = staffActivityRoster.filter(s => s.totalAllTime > 0);
    const maxLifetime = activeStaffAllTime.length > 0 ? Math.max(...activeStaffAllTime.map(s => s.totalAllTime)) : 0;
    const minLifetime = activeStaffAllTime.length > 0 ? Math.min(...activeStaffAllTime.map(s => s.totalAllTime)) : 0;

    const getRosterSpeedBadge = (s) => {
        if (!s || s.totalAllTime === 0) {
            return `<span class="speed-badge average" style="opacity:0.6;">⚪ 0 Scans</span>`;
        }
        if (s.totalAllTime === maxLifetime) {
            return `<span class="speed-badge fastest" title="Fastest all-time operator (#1 Output)">👑 Fastest (Top 1)</span>`;
        }
        if (activeStaffAllTime.length > 1 && s.totalAllTime === minLifetime) {
            return `<span class="speed-badge slowest" title="Slowest output operator">🐢 Slowest</span>`;
        }
        if (maxLifetime > minLifetime && (s.totalAllTime - minLifetime) / (maxLifetime - minLifetime) >= 0.5) {
            return `<span class="speed-badge high" title="High output operator">⚡ High Output</span>`;
        }
        return `<span class="speed-badge average" title="Steady output">⚖️ Steady</span>`;
    };

    const todaySortArrow = currentRosterSort === "today_desc" ? " ⬇️" : (currentRosterSort === "today_asc" ? " ⬆️" : " ↕️");
    const lifetimeSortArrow = currentRosterSort === "lifetime_desc" ? " ⬇️" : (currentRosterSort === "lifetime_asc" ? " ⬆️" : " ↕️");

    listEl.innerHTML = `
        <table class="staff-table">
            <thead>
                <tr>
                    <th style="width:75px;text-align:center;">Rank</th>
                    <th>Staff Member</th>
                    <th>Speed Rating</th>
                    <th>Live Status</th>
                    <th>Current Station / Work Activity</th>
                    <th class="sortable-th" onclick="toggleRosterSort('today')" title="Click to sort by Period/Today Scans">
                        <div style="display:flex;align-items:center;gap:4px;cursor:pointer;">
                            <span>Active Window Scans</span>
                            <span style="font-size:13px;color:#1976d2;">${todaySortArrow}</span>
                        </div>
                    </th>
                    <th>Station Output Breakdown (Window / Lifetime)</th>
                    <th class="sortable-th" onclick="toggleRosterSort('lifetime')" title="Click to sort Lifetime Output (High ➔ Low / Low ➔ High)">
                        <div style="display:flex;align-items:center;gap:4px;cursor:pointer;">
                            <span>All-Time Lifetime Output</span>
                            <span style="font-size:13px;color:#1976d2;">${lifetimeSortArrow}</span>
                        </div>
                    </th>
                    <th>Last Active</th>
                </tr>
            </thead>
            <tbody>
                ${filtered.map((s, idx) => {
                    const rankNum = idx + 1;
                    let rankBadge = "";
                    if (currentRosterSort === "lifetime_asc" || currentRosterSort === "today_asc") {
                        if (rankNum === 1 && (s.totalAllTime > 0 || s.metrics.total > 0)) {
                            rankBadge = `<span class="rank-badge rank-3" title="Lowest output (Slowest)">🐢 #1 Slowest</span>`;
                        } else {
                            rankBadge = `<span class="rank-badge rank-other">#${rankNum}</span>`;
                        }
                    } else {
                        if (s.metrics.total > 0 || s.totalAllTime > 0) {
                            if (rankNum === 1) {
                                rankBadge = `<span class="rank-badge rank-1" title="#1 Top Scanner">🥇 #1</span>`;
                            } else if (rankNum === 2) {
                                rankBadge = `<span class="rank-badge rank-2" title="2nd Place">🥈 #2</span>`;
                            } else if (rankNum === 3) {
                                rankBadge = `<span class="rank-badge rank-3" title="3rd Place">🥉 #3</span>`;
                            } else {
                                rankBadge = `<span class="rank-badge rank-other">#${rankNum}</span>`;
                            }
                        } else {
                            rankBadge = `<span class="rank-badge rank-other" style="opacity:0.6;">—</span>`;
                        }
                    }

                    let statusBadge = "";
                    if (s.isOnline && s.metrics.total > 0) {
                        statusBadge = `<span class="staff-badge online"><span class="staff-pulse-dot"></span> Working Now</span>`;
                    } else if (s.isOnline) {
                        statusBadge = `<span class="staff-badge online"><span class="staff-pulse-dot"></span> Online</span>`;
                    } else if (s.metrics.total > 0) {
                        statusBadge = `<span class="staff-badge working">🔨 Scanned in Window</span>`;
                    } else {
                        statusBadge = `<span class="staff-badge offline">⚪ Offline</span>`;
                    }

                    const roleBadge = s.role.toLowerCase() === "admin"
                        ? `<span class="staff-badge" style="font-size:10px;background:#ede9fe;color:#6d28d9;padding:2px 6px;border-radius:10px;font-weight:700;">Admin</span>`
                        : `<span class="staff-badge" style="font-size:10px;background:rgba(100,116,139,0.15);color:inherit;padding:2px 6px;border-radius:10px;font-weight:700;">Staff</span>`;

                    const lastTimeDisplay = s.lastTime 
                        ? `<span title="${new Date(s.lastTime).toLocaleString()}">${timeAgo(s.lastTime)}</span>`
                        : `<span style="color:#94a3b8;">Never</span>`;

                    const cachedAvatarMap = (() => {
                        try { return JSON.parse(localStorage.getItem("sheeshables_user_avatars") || "{}"); } catch(e){ return {}; }
                    })();
                    const userAvatar = cachedAvatarMap[s.username.toLowerCase()] || cachedAvatarMap[s.name.toLowerCase()] || "";
                    const avatarContent = userAvatar 
                        ? `<img src="${escapeHtml(userAvatar)}" alt="${escapeHtml(s.name)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`
                        : escapeHtml(s.name.charAt(0).toUpperCase());

                    return `
                        <tr class="${idx === 0 && (currentRosterSort === 'lifetime_desc' || currentRosterSort === 'today_desc') && s.metrics.total > 0 ? 'top-scanner-row' : ''}">
                            <td style="text-align:center;">${rankBadge}</td>
                            <td>
                                <div style="display:flex;align-items:center;gap:10px;">
                                    <div style="width:36px;height:36px;border-radius:50%;background:#e0f2fe;color:#0369a1;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:14px;flex-shrink:0;overflow:hidden;border:1px solid #bae6fd;">
                                        ${avatarContent}
                                    </div>
                                    <div>
                                        <div style="font-weight:700;display:flex;align-items:center;gap:6px;">
                                            <span>${escapeHtml(s.name)}</span>
                                            ${roleBadge}
                                            ${s.totalAllTime === maxLifetime && maxLifetime > 0 ? `<span style="font-size:11px;background:#fef3c7;color:#92400e;padding:1px 6px;border-radius:8px;font-weight:800;border:1px solid #fde68a;">⭐ Best Lifetime</span>` : ''}
                                        </div>
                                        <div style="font-size:11px;color:#64748b;">@${escapeHtml(s.username)}</div>
                                    </div>
                                </div>
                            </td>
                            <td>${getRosterSpeedBadge(s)}</td>
                            <td>${statusBadge}</td>
                            <td>
                                <div class="station-tag">${escapeHtml(s.lastStation)}</div>
                                <div style="font-size:11px;color:#64748b;margin-top:2px;">${escapeHtml(s.lastAction)}</div>
                            </td>
                            <td>
                                <strong style="font-size:16px;color:#0f172a;">${s.metrics.total.toLocaleString()}</strong>
                                <span style="font-size:11px;color:#64748b;display:block;">items in window</span>
                                <div style="margin-top:3px;display:flex;gap:4px;flex-wrap:wrap;">
                                    <span class="time-meta-badge" style="color:#15803d;font-size:10px;">🟢 Start: ${s.metrics.firstScanStr}</span>
                                    <span class="time-meta-badge" style="color:#b91c1c;font-size:10px;">🛑 End: ${s.metrics.lastScanStr}</span>
                                </div>
                                <div style="font-size:10px;color:#64748b;margin-top:2px;">
                                    ⏱️ ${s.metrics.durationFormatted} (${s.metrics.scanPacePerHour} /hr)
                                </div>
                            </td>
                            <td>
                                <div style="display:flex;flex-wrap:wrap;gap:4px;">
                                    <span class="breakdown-pill pill-book" title="Book Inventory">📦 Books: <b>${s.metrics.bookInv}</b> <span style="opacity:0.75;font-weight:normal;">(${s.bookInvAllTime})</span></span>
                                    <span class="breakdown-pill pill-journal" title="Journal Inventory">📰 Journals: <b>${s.metrics.journalInv}</b> <span style="opacity:0.75;font-weight:normal;">(${s.journalInvAllTime})</span></span>
                                    <span class="breakdown-pill pill-rebox" title="Book Reboxing">🔄 Rebox: <b>${s.metrics.bookRebox}</b> <span style="opacity:0.75;font-weight:normal;">(${s.bookReboxAllTime})</span></span>
                                    <span class="breakdown-pill pill-jrebox" title="Journal Reboxing">📰 J-Rebox: <b>${s.metrics.journalRebox}</b> <span style="opacity:0.75;font-weight:normal;">(${s.journalReboxAllTime})</span></span>
                                </div>
                            </td>
                            <td>
                                <b style="font-size:15px;color:#0f172a;">${s.totalAllTime.toLocaleString()}</b>
                                <span style="font-size:11px;color:#64748b;display:block;">lifetime scans</span>
                            </td>
                            <td>${lastTimeDisplay}</td>
                        </tr>
                    `;
                }).join("")}
            </tbody>
        </table>
    `;
}

function filterStaffRoster(filter){
    if (filter) currentStaffFilter = filter;
    renderStaffRoster();
}

/* =========================================================
   USER APPROVALS & STAFF ACCOUNTS MANAGEMENT
   ========================================================= */

let activeUsersSearchQuery = "";

function isUserPending(u){
    if(!u) return false;
    const role = (u.role || "").trim().toLowerCase();
    return u.active === false || role === "pending" || role === "";
}

function updatePendingApprovalsBadge(){
    const pendingList = allUsers.filter(isUserPending);
    const count = pendingList.length;

    const topBadge = $("pendingApprovalsBadge");
    if(topBadge){
        topBadge.textContent = count;
        topBadge.style.display = count > 0 ? "inline-block" : "none";
    }

    const sidebarBadge = $("sidebarPendingBadge");
    if(sidebarBadge){
        sidebarBadge.textContent = count;
        sidebarBadge.style.display = count > 0 ? "inline-block" : "none";
    }

    const countText = $("pendingCountText");
    if(countText) countText.textContent = count;

    const banner = $("pendingUsersAlertBanner");
    if(banner) banner.style.display = count > 0 ? "flex" : "none";
}

function renderUserApprovalsAndAccounts(){
    updatePendingApprovalsBadge();

    // Render Pending Registrations
    const pendingContainer = $("pendingUsersList");
    if(pendingContainer){
        const pendingList = allUsers.filter(isUserPending);
        if(pendingList.length === 0){
            pendingContainer.innerHTML = `
                <div style="grid-column:1/-1;text-align:center;padding:34px 20px;background:rgba(100,116,139,0.08);border:1px dashed #cbd5e1;border-radius:10px;color:#64748b;">
                    <div style="font-size:34px;margin-bottom:6px;">🎉</div>
                    <strong style="font-size:15px;display:block;">All Caught Up!</strong>
                    <span style="font-size:13px;">There are no new registration requests awaiting approval right now.</span>
                </div>
            `;
        } else {
            pendingContainer.innerHTML = pendingList.map(u => {
                const initials = (u.fullname || u.username || "U").slice(0, 2).toUpperCase();
                return `
                    <div class="pending-user-card" id="pendingCard_${u.id}">
                        <div style="display:flex;align-items:center;gap:12px;">
                            <div class="user-avatar-circle">${escapeHtml(initials)}</div>
                            <div style="flex:1;min-width:0;">
                                <strong style="display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                    ${escapeHtml(u.fullname || u.username)}
                                </strong>
                                <div style="font-size:12px;color:#64748b;">@${escapeHtml(u.username)}</div>
                            </div>
                            <span class="staff-badge today" style="font-size:11px;">⏳ Pending</span>
                        </div>

                        <div style="background:rgba(100,116,139,0.08);border:1px solid rgba(148,163,184,0.25);border-radius:8px;padding:10px;">
                            <label style="display:block;font-size:11px;font-weight:700;margin-bottom:5px;text-transform:uppercase;letter-spacing:0.5px;">
                                Assign Operational Role:
                            </label>
                            <select id="pendingRole_${u.id}" class="role-select-input" style="width:100%;">
                                <option value="Staff" selected>Staff (General)</option>
                                <option value="Inventory Encoder">Inventory Encoder</option>
                                <option value="Reboxing Staff">Reboxing Staff</option>
                                <option value="Supervisor">Supervisor</option>
                                <option value="Admin">Admin (Full Access)</option>
                            </select>
                        </div>

                        <div style="display:flex;gap:8px;margin-top:auto;">
                            <button type="button" class="btn-approve" style="flex:1;justify-content:center;" onclick="approveUser('${u.id}')">
                                <span>✅</span> Approve & Activate
                            </button>
                            <button type="button" class="btn-reject" onclick="rejectUser('${u.id}', '${escapeHtml(u.fullname || u.username)}')">
                                <span>✕</span> Reject
                            </button>
                        </div>
                    </div>
                `;
            }).join("");
        }
    }

    // Render Active Staff
    renderActiveUsersTable();
}

function filterActiveUsersList(){
    const input = $("usersSearchInput");
    activeUsersSearchQuery = (input?.value || "").trim().toLowerCase();
    renderActiveUsersTable();
}

function renderActiveUsersTable(){
    const container = $("activeUsersList");
    if(!container) return;

    // Filter out pending users
    let activeList = allUsers.filter(u => !isUserPending(u));

    const totalActiveCount = activeList.length;
    const countEl = $("activeUsersCount");
    if(countEl) countEl.textContent = totalActiveCount;

    if(activeUsersSearchQuery){
        activeList = activeList.filter(u => {
            const name = (u.fullname || "").toLowerCase();
            const uname = (u.username || "").toLowerCase();
            const role = (u.role || "").toLowerCase();
            return name.includes(activeUsersSearchQuery) || uname.includes(activeUsersSearchQuery) || role.includes(activeUsersSearchQuery);
        });
    }

    if(activeList.length === 0){
        container.innerHTML = `
            <div style="text-align:center;padding:36px 20px;color:#64748b;">
                <div style="font-size:32px;margin-bottom:6px;">👥</div>
                <strong style="font-size:14px;display:block;">No accounts match your search</strong>
                <span style="font-size:12px;">Try adjusting the search keyword.</span>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <table class="staff-table">
            <thead>
                <tr>
                    <th style="min-width:200px;">User / Staff</th>
                    <th style="min-width:130px;">Current Role</th>
                    <th style="min-width:110px;">Status</th>
                    <th style="min-width:260px;">Change Role</th>
                    <th style="min-width:160px;text-align:right;">Actions</th>
                </tr>
            </thead>
            <tbody>
                ${activeList.map(u => {
                    const initials = (u.fullname || u.username || "U").slice(0, 2).toUpperCase();
                    const currentRole = u.role || "Staff";
                    const isSuspended = u.active === false;
                    const statusBadge = isSuspended
                        ? `<span class="staff-badge offline" style="background:#fee2e2;color:#991b1b;border-color:#fca5a5;">🔴 Suspended</span>`
                        : `<span class="staff-badge online">🟢 Active</span>`;

                    return `
                        <tr>
                            <td>
                                <div style="display:flex;align-items:center;gap:10px;">
                                    <div class="user-avatar-circle" style="width:34px;height:34px;font-size:13px;">${escapeHtml(initials)}</div>
                                    <div>
                                        <strong style="display:block;font-size:14px;">${escapeHtml(u.fullname || u.username)}</strong>
                                        <div style="font-size:12px;color:#64748b;">@${escapeHtml(u.username)}</div>
                                    </div>
                                </div>
                            </td>
                            <td>
                                <span class="station-tag" style="font-weight:700;">
                                    ${escapeHtml(currentRole)}
                                </span>
                            </td>
                            <td>${statusBadge}</td>
                            <td>
                                <div style="display:flex;gap:6px;align-items:center;">
                                    <select id="activeRole_${u.id}" class="role-select-input" style="height:32px;font-size:12px;padding:0 6px;">
                                        <option value="Staff" ${currentRole === "Staff" ? "selected" : ""}>Staff</option>
                                        <option value="Inventory Encoder" ${currentRole === "Inventory Encoder" ? "selected" : ""}>Inventory Encoder</option>
                                        <option value="Reboxing Staff" ${currentRole === "Reboxing Staff" ? "selected" : ""}>Reboxing Staff</option>
                                        <option value="Supervisor" ${currentRole === "Supervisor" ? "selected" : ""}>Supervisor</option>
                                        <option value="Admin" ${currentRole === "Admin" ? "selected" : ""}>Admin</option>
                                    </select>
                                    <button type="button" class="btn-action-small" onclick="updateExistingUserRole('${u.id}')" style="background:#1976d2;color:#fff;border-color:#1976d2;">
                                        💾 Save
                                    </button>
                                </div>
                            </td>
                            <td style="text-align:right;">
                                <div style="display:inline-flex;gap:6px;justify-content:flex-end;">
                                    <button type="button" class="btn-action-small" onclick="adminResetUserPassword('${u.id}', '${escapeHtml(u.username)}')"
                                            style="background:#fef3c7;color:#b45309;border-color:#fde68a;"
                                            title="Reset password for this user">
                                        🔑 Pwd
                                    </button>
                                    <button type="button" class="btn-action-small" onclick="toggleUserActiveStatus('${u.id}', ${!isSuspended})"
                                            style="${isSuspended ? 'background:#16a34a;color:#ffffff;border-color:#15803d;' : 'background:rgba(100,116,139,0.18);color:inherit;border:1px solid rgba(148,163,184,0.3);'}"
                                            title="${isSuspended ? 'Reactivate access' : 'Suspend access'}">
                                        ${isSuspended ? '🔓 Reactivate' : '🔒 Suspend'}
                                    </button>
                                    <button type="button" class="btn-action-small" onclick="deleteUserAccount('${u.id}', '${escapeHtml(u.fullname || u.username)}')"
                                            style="background:#fef2f2;color:#dc2626;border-color:#fecaca;"
                                            title="Permanently delete user">
                                        🗑️
                                    </button>
                                </div>
                            </td>
                        </tr>
                    `;
                }).join("")}
            </tbody>
        </table>
    `;
}

async function approveUser(userId){
    const roleSelect = $("pendingRole_" + userId);
    const selectedRole = roleSelect ? roleSelect.value : "Staff";

    try {
        const { error } = await sb.from("users").update({
            role: selectedRole,
            active: true
        }).eq("id", userId);

        if(error) throw error;

        alert(`✅ User approved successfully with role "${selectedRole}"!`);
        await refreshUsersData();
    } catch(err) {
        console.error("approveUser error:", err);
        alert("❌ Failed to approve user: " + (err.message || err));
    }
}

async function rejectUser(userId, name){
    if(!confirm(`Are you sure you want to reject and remove registration for "${name}"?`)){
        return;
    }
    try {
        const { error } = await sb.from("users").delete().eq("id", userId);
        if(error) throw error;
        alert("Registration rejected and removed.");
        await refreshUsersData();
    } catch(err) {
        console.error("rejectUser error:", err);
        alert("❌ Failed to reject user: " + (err.message || err));
    }
}

async function updateExistingUserRole(userId){
    const roleSelect = $("activeRole_" + userId);
    if(!roleSelect) return;
    const newRole = roleSelect.value;
    try {
        const { error } = await sb.from("users").update({ role: newRole }).eq("id", userId);
        if(error) throw error;
        alert(`Role updated to "${newRole}".`);
        await refreshUsersData();
    } catch(err) {
        console.error("updateExistingUserRole error:", err);
        alert("❌ Failed to update role: " + (err.message || err));
    }
}

async function toggleUserActiveStatus(userId, currentActive){
    const nextState = !currentActive;
    const actionWord = nextState ? "activate" : "suspend";
    if(!confirm(`Are you sure you want to ${actionWord} this user account?`)){
        return;
    }
    try {
        const { error } = await sb.from("users").update({ active: nextState }).eq("id", userId);
        if(error) throw error;
        await refreshUsersData();
    } catch(err) {
        console.error("toggleUserActiveStatus error:", err);
        alert(`❌ Failed to ${actionWord} user: ` + (err.message || err));
    }
}

async function deleteUserAccount(userId, name){
    if(!confirm(`⚠️ Warning: Are you sure you want to permanently delete the account for "${name}"? This action cannot be undone.`)){
        return;
    }
    try {
        const { error } = await sb.from("users").delete().eq("id", userId);
        if(error) throw error;
        alert("User account deleted successfully.");
        await refreshUsersData();
    } catch(err) {
        console.error("deleteUserAccount error:", err);
        alert("❌ Failed to delete account: " + (err.message || err));
    }
}

async function adminResetUserPassword(userId, username) {
    const newPass = prompt(`🔑 Reset Password for @${username}:\n\nEnter new password (minimum 4 characters):`);
    if (newPass === null) return;
    const cleanPass = n(newPass);
    if (cleanPass.length < 4) {
        alert("⚠️ Password must be at least 4 characters long.");
        return;
    }
    try {
        const { error } = await sb.from("users").update({ password: cleanPass }).eq("id", userId);
        if (error) throw error;
        alert(`✅ Success! Password for @${username} has been reset to:\n\n${cleanPass}`);
    } catch (err) {
        console.error("adminResetUserPassword error:", err);
        alert("❌ Failed to reset password: " + (err.message || err));
    }
}

async function refreshUsersData(){
    allUsers = await safeFetchAllUsers();
    updatePendingApprovalsBadge();
    renderUserApprovalsAndAccounts();
}

function openTracking(){window.location.href="tracking.html";}
function goDashboard(){window.location.href="admin-dashboard.html";}

function logoutAdmin(){
    ["userName","username","role","inventoryType","inventoryProject","inventoryLot","inventoryBox"].forEach(k=>localStorage.removeItem(k));
    window.location.href="index.html";
}

window.loadDashboard=loadDashboard;
window.openStatusList=openStatusList;
window.openReboxStatusList=openReboxStatusList;
window.closeStatusModal=closeStatusModal;
window.viewSelectedBox=viewSelectedBox;
/* =========================================================
   REBOX (RB) BOX NUMBER SEQUENCE RESET
   ========================================================= */

function formatTargetReboxLabel(rawVal) {
    const digits = String(rawVal || "").replace(/\D/g, "");
    if (!digits) return "RB-0001";
    const num = Math.max(1, parseInt(digits, 10) || 1);
    return "RB-" + String(num).padStart(4, "0");
}

function updateResetReboxBtnLabel() {
    const btn = document.getElementById("confirmResetReboxBtn");
    const input = document.getElementById("resetTargetBoxInput");
    if (!btn || btn.disabled) return;
    const formatted = formatTargetReboxLabel(input?.value);
    btn.innerHTML = `<span>⚡ Confirm Set Next Box to ${escapeHtml(formatted)}</span>`;
}
window.updateResetReboxBtnLabel = updateResetReboxBtnLabel;

async function openResetReboxModal() {
    const modal = document.getElementById("resetReboxModal");
    if (!modal) return;
    const msg = document.getElementById("reboxResetStatusMsg");
    if (msg) msg.style.display = "none";
    const banner = document.getElementById("currentReboxSeqBanner");
    const input = document.getElementById("resetTargetBoxInput");
    const btn = document.getElementById("confirmResetReboxBtn");

    if (banner) {
        banner.style.background = "#f8fafc";
        banner.style.borderColor = "#cbd5e1";
        banner.style.color = "#334155";
        banner.innerHTML = "⏳ Loading current live sequence from database...";
    }
    if (btn) {
        btn.disabled = false;
    }
    modal.style.display = "flex";

    try {
        const { data: seqRow } = await sb
            .from("box_status")
            .select("boxno, updated_at")
            .eq("project", "__SYSTEM__")
            .eq("lotno", "__REBOX_SEQUENCE__")
            .maybeSingle();

        if (seqRow && seqRow.boxno) {
            const curNum = parseInt(String(seqRow.boxno).replace(/\D/g, "") || "0", 10);
            const curBox = "RB-" + String(curNum).padStart(4, "0");
            const nextBox = "RB-" + String(curNum + 1).padStart(4, "0");
            if (input) input.value = nextBox;
            if (banner) {
                banner.style.background = "#f0fdf4";
                banner.style.borderColor = "#86efac";
                banner.style.color = "#166534";
                banner.innerHTML = `📌 Current live sequence: Last assigned = <strong>${escapeHtml(curBox)}</strong> &rarr; Next auto box = <strong>${escapeHtml(nextBox)}</strong>`;
            }
        } else if (banner) {
            banner.innerHTML = "ℹ️ No managed sequence row found yet. Enter the desired next box number below.";
        }
    } catch (e) {
        if (banner) banner.innerHTML = "⚠️ Could not read live sequence. Verify before changing.";
    }

    updateResetReboxBtnLabel();
}

function closeResetReboxModal(event) {
    if (event && event.target !== document.getElementById("resetReboxModal")) return;
    const modal = document.getElementById("resetReboxModal");
    if (modal) modal.style.display = "none";
}

async function confirmExecuteReboxReset() {
    const btn = document.getElementById("confirmResetReboxBtn");
    const msg = document.getElementById("reboxResetStatusMsg");
    const selectedMode = document.querySelector('input[name="reboxResetMode"]:checked')?.value || "sequence_only";
    const unassign = selectedMode === "full_reset";

    const targetInputVal = n(document.getElementById("resetTargetBoxInput")?.value);
    const targetDigits = targetInputVal.replace(/\D/g, "");
    const targetNum = parseInt(targetDigits, 10);
    if (!targetDigits || isNaN(targetNum) || targetNum < 1) {
        alert("Please enter a valid positive RB box number (e.g. RB-0551).");
        return;
    }
    const prevNum = Math.max(0, targetNum - 1);
    const prevBoxNo = "RB-" + String(prevNum).padStart(4, "0");
    const nextBoxFormatted = "RB-" + String(targetNum).padStart(4, "0");

    // Safety guard: check current live sequence to prevent accidental backward resets (e.g. back to RB-0001)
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
            `⚠️ DANGER: BACKWARD SEQUENCE RESET DETECTED!\n\n` +
            `The current live sequence is at ${currentLiveBox} (next auto box: RB-${String(currentLiveNum + 1).padStart(4, "0")}).\n` +
            `Setting next box to ${nextBoxFormatted} can cause DUPLICATE box numbers on the warehouse floor!\n\n` +
            `Type RESET to confirm you really want to move the sequence backward:`
        );
        if (String(typed || "").trim().toUpperCase() !== "RESET") {
            return;
        }
    } else {
        const promptText = unassign
            ? `⚠️ WARNING: You selected to set the next carton to ${nextBoxFormatted} AND unassign all existing rebox containers.\n\nAre you absolutely sure you want to proceed?`
            : `Set the Rebox container sequence so that the NEXT box assigned in Reboxing will start at ${nextBoxFormatted}?`;

        if (!confirm(promptText)) return;
    }

    if (unassign) {
        const typedFull = prompt(`⚠️ CRITICAL: Type UNASSIGN ALL to confirm clearing all existing rebox box assignments:`);
        if (String(typedFull || "").trim().toUpperCase() !== "UNASSIGN ALL") {
            return;
        }
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span class="animate-spin">⏳</span> Setting sequence to ${nextBoxFormatted}...`;
    }

    try {
        const now = new Date().toISOString();

        // 1. Delete and insert sequence rows in box_status (cleanly updates unique constraint)
        try {
            await sb.from("box_status")
                .delete()
                .eq("project", "__SYSTEM__")
                .or("lotno.eq.__REBOX_SEQUENCE__,lotno.eq.__JOURNAL_REBOX_SEQUENCE__,lotno.like.__REBOX_SEQ__::%,lotno.like.__JOURNAL_REBOX_SEQ__::%");
        } catch (delErr) {}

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

        // 2. Also attempt Supabase RPCs if present
        try { await sb.rpc("set_rebox_boxno", { val: prevNum }); } catch (e) {}

        // 3. If unassign requested, reset boxno in rebox_packing_list
        let unassignedCount = 0;
        if (unassign) {
            const { data: updatedRows, error: unassignErr } = await sb
                .from("rebox_packing_list")
                .update({
                    boxno: null,
                    status: "Pending",
                    updated_at: now
                })
                .not("boxno", "is", null)
                .select("id");

            if (unassignErr) {
                console.error("Error clearing existing box assignments:", unassignErr);
                throw unassignErr;
            }
            unassignedCount = updatedRows?.length || 0;
        }

        // 4. Update UI feedback
        if (msg) {
            msg.style.display = "block";
            msg.style.background = "#f0fdf4";
            msg.style.color = "#166534";
            msg.style.border = "1px solid #bbf7d0";
            msg.innerHTML = `
                ✅ <strong>Success!</strong> Rebox box sequence is updated.<br>
                • The next carton assigned in Reboxing will be <b>${nextBoxFormatted}</b>.<br>
                ${unassign ? `• Unassigned <b>${unassignedCount}</b> book(s) back to Pending.` : "• Existing box records preserved."}
            `;
        }

        if (btn) {
            btn.innerHTML = `<span>✅ Sequence Set to ${nextBoxFormatted}</span>`;
        }

        // 5. Reload dashboard data so metrics refresh
        setTimeout(async () => {
            await loadDashboard();
        }, 1200);

    } catch (err) {
        console.error("Rebox reset error:", err);
        if (msg) {
            msg.style.display = "block";
            msg.style.background = "#fef2f2";
            msg.style.color = "#991b1b";
            msg.style.border = "1px solid #fecaca";
            msg.innerHTML = `❌ Failed to update RB box sequence: ${escapeHtml(err.message || err)}`;
        }
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<span>🔄 Try Again</span>`;
        }
    }
}

window.viewSelectedBox=viewSelectedBox;
window.filterBoxDropdownBySearch=filterBoxDropdownBySearch;
window.loadProjects=loadProjects;
window.loadLots=loadLots;
window.loadBoxes=loadBoxes;
window.viewSelectedRebox=viewSelectedRebox;
window.inspectBoxFromModal=inspectBoxFromModal;
window.inspectInventoryBoxFromModal=inspectInventoryBoxFromModal;
window.openStatusList=openStatusList;
window.closeStatusModal=closeStatusModal;
window.openReboxStatusList=openReboxStatusList;
window.exportCurrentModalList=exportCurrentModalList;
window.exportReboxCardDirectly=exportReboxCardDirectly;
window.exportInventoryCardDirectly=exportInventoryCardDirectly;
window.loadMoreModalItems=loadMoreModalItems;
window.loadAllModalItems=loadAllModalItems;
window.handleModalScroll=handleModalScroll;
window.filterModalList=filterModalList;
window.clearModalSearch=clearModalSearch;
window.toggleAutoExportPreference=toggleAutoExportPreference;
window.loadReboxPipelineLots=loadReboxPipelineLots;
window.loadReboxPipelineBoxes=loadReboxPipelineBoxes;
window.openTracking=openTracking;
window.goDashboard=goDashboard;
window.logoutAdmin=logoutAdmin;
window.generateReports=generateReports;
window.exportReportsCSV=exportReportsCSV;
window.generateReboxingReport=generateReboxingReport;
window.exportReboxingReportCSV=exportReboxingReportCSV;
window.switchDashboardTab=switchDashboardTab;
window.toggleAdminSidebar=toggleAdminSidebar;
window.buildAndRenderStaffRoster=buildAndRenderStaffRoster;
window.renderStaffRoster=renderStaffRoster;
window.filterStaffRoster=filterStaffRoster;
window.renderUserApprovalsAndAccounts=renderUserApprovalsAndAccounts;
window.updatePendingApprovalsBadge=updatePendingApprovalsBadge;
window.filterActiveUsersList=filterActiveUsersList;
window.approveUser=approveUser;
window.rejectUser=rejectUser;
window.updateExistingUserRole=updateExistingUserRole;
window.toggleUserActiveStatus=toggleUserActiveStatus;
window.deleteUserAccount=deleteUserAccount;
window.refreshUsersData=refreshUsersData;
window.openResetReboxModal=openResetReboxModal;
window.closeResetReboxModal=closeResetReboxModal;
window.confirmExecuteReboxReset=confirmExecuteReboxReset;

/* =========================================================
   GLOBAL BOOK SEARCH STATUS WORKSTATION (ADMIN)
   ========================================================= */

let currentAdminSearchedBook = null;
let currentAdminSearchMatches = [];

function cleanIsbnString(val) {
    return String(val ?? "").replace(/[-\s]/g, "").toUpperCase();
}

async function executeAdminBookSearch(providedTerm = null) {
    const input = $("adminBookSearchInput");
    const rawTerm = n(providedTerm !== null ? providedTerm : (input ? input.value : ""));
    const btn = $("adminBookSearchBtn");

    if (!rawTerm) {
        if (input) {
            input.focus();
            input.style.borderColor = "#f59e0b";
            setTimeout(() => { if (input) input.style.borderColor = "#cbd5e1"; }, 1200);
        }
        showAdminSearchBanner("warn", "⚠️ Please enter an ISBN, Barcode, or Book Title to search.");
        return;
    }

    const stationFilter = document.querySelector('input[name="adminBookSearchStation"]:checked')?.value || "all";
    const cleanQuery = cleanIsbnString(rawTerm);
    const lowerQuery = rawTerm.toLowerCase();

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span>⏳ Searching...</span>`;
    }
    showAdminSearchBanner("info", `⏳ Searching for "${escapeHtml(rawTerm)}" across ${stationFilter === 'all' ? 'all warehouse stations' : stationFilter}...`);

    try {
        // 1. Gather all candidates from in-memory records
        let candidateKeys = new Set();
        let invMatchesMap = new Map();
        let reboxMatchesMap = new Map();

        // Helper to match a row by ISBN, ISSN, Title, or Physical Title
        const matchesSearchQuery = (b) => {
            const bIsbn = n(b.isbn);
            const bClean = cleanIsbnString(bIsbn);
            const bIssn = n(b.issn);
            const bIssnClean = cleanIsbnString(bIssn);
            const bTitle = n(b.title).toLowerCase();
            const bPhys = n(b.physical_title || b.correct_title).toLowerCase();

            const isIsbnMatch = Boolean(cleanQuery && (
                bClean === cleanQuery || bIsbn === rawTerm ||
                (cleanQuery.length >= 6 && bClean.includes(cleanQuery)) ||
                (bIssnClean && (bIssnClean === cleanQuery || bIssn === rawTerm))
            ));
            const isTitleMatch = Boolean(lowerQuery.length >= 3 && (bTitle.includes(lowerQuery) || bPhys.includes(lowerQuery)));
            return isIsbnMatch || isTitleMatch;
        };

        // Check Inventory (packing_list + journal_packing_list)
        if (stationFilter === "all" || stationFilter === "inventory") {
            [...allBooks, ...allJournalBooks].forEach(b => {
                if (matchesSearchQuery(b)) {
                    const bClean = cleanIsbnString(b.isbn);
                    const bProject = n(b.project);
                    const key = `${bClean || n(b.isbn)}|${bProject.toLowerCase()}`;
                    candidateKeys.add(key);
                    if (!invMatchesMap.has(key)) invMatchesMap.set(key, b);
                }
            });
        }

        // Check Reboxing (rebox_packing_list + journal_rebox_packing_list)
        if (stationFilter === "all" || stationFilter === "reboxing") {
            [...allReboxBooks, ...allJournalReboxBooks].forEach(b => {
                if (matchesSearchQuery(b)) {
                    const bClean = cleanIsbnString(b.isbn);
                    const bProject = n(b.project);
                    const key = `${bClean || n(b.isbn)}|${bProject.toLowerCase()}`;
                    candidateKeys.add(key);
                    if (!reboxMatchesMap.has(key)) reboxMatchesMap.set(key, b);
                }
            });
        }

        // 2. Fallback: If no candidate found in memory, try live Supabase search across Books & Journals
        if (candidateKeys.size === 0 && cleanQuery.length >= 4) {
            try {
                const queries = [];
                if (stationFilter === "all" || stationFilter === "inventory") {
                    queries.push(
                        sb.from("packing_list").select("*").or(`isbn.eq.${rawTerm},isbn.eq.${cleanQuery},isbn.ilike.%${cleanQuery}%`).limit(20)
                            .then(({ data }) => ({ target: "inv", module: "book_inv", type: "book", data: data || [] }))
                            .catch(() => ({ target: "inv", data: [] })),
                        sb.from("journal_packing_list").select("*").or(`isbn.eq.${rawTerm},isbn.eq.${cleanQuery},isbn.ilike.%${cleanQuery}%,issn.eq.${rawTerm}`).limit(20)
                            .then(({ data }) => ({ target: "inv", module: "journal_inv", type: "journal", data: data || [] }))
                            .catch(() => ({ target: "inv", data: [] }))
                    );
                }
                if (stationFilter === "all" || stationFilter === "reboxing") {
                    queries.push(
                        sb.from("rebox_packing_list").select("*").or(`isbn.eq.${rawTerm},isbn.eq.${cleanQuery},isbn.ilike.%${cleanQuery}%`).limit(20)
                            .then(({ data }) => ({ target: "rebox", module: "book_rebox", type: "book", data: data || [] }))
                            .catch(() => ({ target: "rebox", data: [] })),
                        sb.from("journal_rebox_packing_list").select("*").or(`isbn.eq.${rawTerm},isbn.eq.${cleanQuery},isbn.ilike.%${cleanQuery}%,issn.eq.${rawTerm}`).limit(20)
                            .then(({ data }) => ({ target: "rebox", module: "journal_rebox", type: "journal", data: data || [] }))
                            .catch(() => ({ target: "rebox", data: [] }))
                    );
                }

                const results = await Promise.all(queries);
                results.forEach(res => {
                    res.data.forEach(rawRow => {
                        const b = { ...rawRow, _module: res.module, _type: res.type };
                        const key = `${cleanIsbnString(b.isbn) || n(b.isbn)}|${n(b.project).toLowerCase()}`;
                        candidateKeys.add(key);
                        if (res.target === "inv" && !invMatchesMap.has(key)) invMatchesMap.set(key, b);
                        if (res.target === "rebox" && !reboxMatchesMap.has(key)) reboxMatchesMap.set(key, b);
                    });
                });
            } catch (dbErr) {
                console.warn("Live fallback query note:", dbErr);
            }
        }

        // 3. Compile unified book records
        const compiledMatches = [];
        candidateKeys.forEach(key => {
            const invRow = invMatchesMap.get(key);
            const reboxRow = reboxMatchesMap.get(key);
            if (invRow || reboxRow) {
                compiledMatches.push(buildUnifiedBookRecord(invRow, reboxRow, rawTerm));
            }
        });

        currentAdminSearchMatches = compiledMatches;

        if (compiledMatches.length === 0) {
            // Not found
            showAdminSearchBanner("error", `❌ No records found matching "${escapeHtml(rawTerm)}". Please verify the ISBN or Title.`);
            if ($("adminBookEmptyState")) $("adminBookEmptyState").style.display = "block";
            if ($("adminBookDetailCard")) $("adminBookDetailCard").style.display = "none";
            if ($("adminMultipleMatchesCard")) $("adminMultipleMatchesCard").style.display = "none";
            return;
        }

        // Found match(es)
        saveRecentBookSearch(rawTerm, compiledMatches[0].title, compiledMatches[0].isbn);

        // Check for cross-project routing condition
        const distinctProjects = new Set(compiledMatches.map(m => n(m.project).toLowerCase()).filter(p => p && p !== "—"));
        let crossProjectRoutingNotice = null;
        if (distinctProjects.size > 1) {
            const receivedMatches = compiledMatches.filter(m => {
                const isInvRec = m.hasInv && m.invStatus && !["pending", "not in inbound", "not received", "awaiting scan"].includes(m.invStatus.toLowerCase());
                const isReboxRec = m.hasRebox && (Boolean(m.reboxBox) || (m.reboxStatus && !["pending", "not in rebox"].includes(m.reboxStatus.toLowerCase())));
                return isInvRec || isReboxRec;
            });
            const pendingMatches = compiledMatches.filter(m => !receivedMatches.includes(m));

            if (receivedMatches.length > 0 && pendingMatches.length > 0) {
                const recProjNames = [...new Set(receivedMatches.map(m => m.project))].join(', ');
                const pendProjNames = [...new Set(pendingMatches.map(m => m.project))].join(', ');
                crossProjectRoutingNotice = {
                    recNames: recProjNames,
                    pendNames: pendProjNames,
                    targetProject: pendingMatches[0].project,
                    targetBox: pendingMatches[0].currentBoxDisplay || pendingMatches[0].invBox || "—"
                };
            }
        }

        if (compiledMatches.length === 1) {
            showAdminSearchBanner("success", `✅ Found 1 record for "${escapeHtml(compiledMatches[0].title)}" (${compiledMatches[0].currentStationLabel}).`);
            if ($("adminBookEmptyState")) $("adminBookEmptyState").style.display = "none";
            if ($("adminMultipleMatchesCard")) $("adminMultipleMatchesCard").style.display = "none";
            renderAdminBookDetails(compiledMatches[0]);
        } else {
            if (crossProjectRoutingNotice) {
                showAdminSearchBanner("warn", `📢 <strong>Cross-Project Routing Alert:</strong> This ISBN is <strong>already received</strong> in <strong>${escapeHtml(crossProjectRoutingNotice.recNames)}</strong> and <strong>NOT received yet</strong> in <strong>${escapeHtml(crossProjectRoutingNotice.pendNames)}</strong>.<br>👉 <strong>Process this physical book for Project ${escapeHtml(crossProjectRoutingNotice.targetProject)}</strong> (${escapeHtml(crossProjectRoutingNotice.targetBox)})!`);
            } else {
                showAdminSearchBanner("success", `📋 Found ${compiledMatches.length} matching books. Select any record below to inspect.`);
            }
            if ($("adminBookEmptyState")) $("adminBookEmptyState").style.display = "none";
            renderMultipleMatchesTable(compiledMatches);
            renderAdminBookDetails(compiledMatches[0]);
        }

    } catch (err) {
        console.error("executeAdminBookSearch error:", err);
        showAdminSearchBanner("error", `❌ Search error: ${escapeHtml(err.message || err)}`);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<span>🔍 Search Status</span>`;
        }
    }
}

function extractSearchManifestMeta(invRow, reboxRow) {
    const primary = invRow || reboxRow || {};
    const secondary = reboxRow || invRow || {};

    const pickVal = (...keys) => {
        for (const row of [invRow, reboxRow]) {
            if (!row) continue;
            for (const k of keys) {
                const v = n(row[k]);
                if (v) return v;
            }
        }
        return "";
    };

    const parsedMeta = {};
    for (const row of [invRow, reboxRow]) {
        const rem = String(row?.remarks || "");
        if (!rem) continue;
        const jsonMatch = rem.match(/\[JOURNAL_META:(\{.*?\})\]/);
        if (jsonMatch) {
            try {
                const obj = JSON.parse(jsonMatch[1]);
                Object.keys(obj || {}).forEach(k => {
                    if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== "" && !parsedMeta[k]) {
                        parsedMeta[k] = String(obj[k]).trim();
                    }
                });
            } catch (e) {}
        }
        const regexFields = [
            ["order", /(?:Order|Order No\.?)\s*:\s*([^|\n,;]+)/i],
            ["issn", /(?:Print ISSN|ISSN)\s*:\s*([^|\n,;]+)/i],
            ["publisher", /(?:Publisher|Pub)\s*:\s*([^|\n,;]+)/i],
            ["year", /(?:Publication Year|Pub Year|Year)\s*:\s*(\d{4})/i],
            ["volume", /(?:Volume|Vol)\s*:\s*([^|\n,;]+)/i],
            ["issues", /(?:Issues?|Issue No\.?)\s*:\s*([^|\n,;]+)/i],
            ["parts", /(?:Parts?|Part)\s*:\s*([^|\n,;]+)/i]
        ];
        regexFields.forEach(([key, re]) => {
            if (!parsedMeta[key]) {
                const m = rem.match(re);
                if (m && m[1]) parsedMeta[key] = m[1].trim();
            }
        });
    }

    const invJournal = invRow ? extractFullJournalExportRecord(invRow) : {};
    const rebJournal = reboxRow ? extractFullJournalExportRecord(reboxRow) : {};

    const cleanRemInv = getEffectiveIssueRemarks(invRow?.remarks);
    const cleanRemReb = getEffectiveIssueRemarks(reboxRow?.remarks);
    const manifestRemarks = [cleanRemInv, cleanRemReb]
        .filter(Boolean)
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .join(" | ");

    return {
        orderNum: pickVal("order_num", "order", "order_number") || parsedMeta.order || "",
        barcode: pickVal("barcode"),
        issn: pickVal("issn", "print_issn", "printissn") || parsedMeta.issn || "",
        publisher: pickVal("publisher", "pub") || parsedMeta.publisher || "",
        publicationYear: pickVal("publication_year", "year", "pub_year") || parsedMeta.year || "",
        volume: pickVal("volume", "vol") || parsedMeta.volume || "",
        issues: pickVal("issues", "issue", "issue_no") || parsedMeta.issues || "",
        parts: pickVal("parts") || parsedMeta.parts || "",
        quantityPart: pickVal("quantity_part"),
        physicalTitle: pickVal("physical_title"),
        physicalAuthor: pickVal("physical_author"),
        frontCoverImage: pickVal("front_cover_image"),
        backCoverImage: pickVal("back_cover_image"),
        titlePageImage: pickVal("title_page_image"),
        spineImage: pickVal("spine_image"),
        editionNoticeImage: pickVal("edition_notice_image"),
        endorsementStatus: pickVal("endorsement_status"),
        holdReasons: rebJournal.holdReasons || invJournal.holdReasons || "",
        manifestRemarks: manifestRemarks || parsedMeta.remarks_ph || "",
        sourceTitle: n(primary.title || secondary.title)
    };
}

function buildUnifiedBookRecord(invRow, reboxRow, fallbackSearch) {
    const isbn = invRow?.isbn || reboxRow?.isbn || fallbackSearch;
    const title = reboxRow?.title || invRow?.title || "Untitled Book";
    const physicalTitle = reboxRow?.physical_title || invRow?.physical_title || "";
    const project = reboxRow?.project || invRow?.project || "—";
    const lotno = reboxRow?.lotno || invRow?.lotno || "—";

    // Stage 1 fields
    const invBox = n(invRow?.boxno);
    const invStatus = n(invRow?.inventory_status || invRow?.status || (invRow ? "Pending" : "Not In Inbound"));
    const invUser = n(invRow?.inventory_user || invRow?.scanned_by || "—");
    const invDate = invRow?.inventory_date || invRow?.scanned_at || invRow?.updated_at || "";
    const invDateStr = invDate ? new Date(invDate).toLocaleString() : "—";

    // Stage 2 fields
    const reboxBox = n(reboxRow?.boxno);
    const reboxStatus = n(reboxRow?.status || (reboxRow ? "Pending" : "Not In Rebox"));
    const reboxUser = n(reboxRow?.scanned_by || "—");
    const reboxDate = reboxRow?.scanned_at || reboxRow?.created_at || reboxRow?.updated_at || "";
    const reboxDateStr = reboxDate ? new Date(reboxDate).toLocaleString() : "—";

    // Issue flags
    const issueText = n(reboxRow?.issue_type) || n(reboxRow?.issue_reason) || getEffectiveIssueRemarks(reboxRow?.remarks) || n(invRow?.issue_type) || "";

    const manifest = extractSearchManifestMeta(invRow, reboxRow);

    const isJournal = (reboxRow?._type === "journal" || invRow?._type === "journal" ||
        reboxRow?._module === "journal_rebox" || invRow?._module === "journal_inv" ||
        Boolean(manifest.issn || manifest.orderNum || manifest.publisher || manifest.volume || manifest.issues));
    const itemTag = isJournal ? "📰 Journal" : "📚 Book";

    // Determine current station & active box
    let currentStationCode = "inventory";
    let currentStationLabel = isJournal ? "📰 Journal Inventory Station" : "📦 Inventory Receiving Station";
    let currentBoxDisplay = invBox ? `Box ${invBox}` : "Unassigned";
    let overallStatus = "Processable";

    if (reboxRow) {
        if (reboxBox) {
            currentStationCode = "rebox_boxed";
            currentStationLabel = `🔄 ${itemTag} Reboxed (${reboxBox})`;
            currentBoxDisplay = reboxBox.toUpperCase().startsWith("RB") ? reboxBox : `RB Box ${reboxBox}`;
            overallStatus = reboxStatus || "Processable";
        } else {
            currentStationCode = "rebox_pending";
            currentStationLabel = `🔄 ${itemTag} Reboxing (Pending Pool)`;
            currentBoxDisplay = "Unboxed (In Floor Sorting)";
            overallStatus = reboxStatus || "Pending";
        }
    } else if (invRow) {
        if (invStatus && invStatus !== "Pending") {
            currentStationCode = "inv_scanned";
            currentStationLabel = `${isJournal ? "📰 Journal" : "📦 Book"} Inventory Received (Box ${invBox || '—'})`;
            overallStatus = invStatus;
        } else {
            currentStationCode = "manifest";
            currentStationLabel = `📋 ${itemTag} Manifest (Awaiting Scan)`;
            overallStatus = "Pending";
        }
    }

    if (issueText) {
        overallStatus = "Has Issue";
    }

    const qtyPart = getReboxQuantityPart(reboxRow || invRow);

    return {
        isbn,
        title,
        physicalTitle: manifest.physicalTitle || physicalTitle,
        project,
        lotno,
        qtyPart,
        isJournal,
        manifest,
        currentStationCode,
        currentStationLabel,
        currentBoxDisplay,
        overallStatus,
        issueText,
        // Inventory
        hasInv: Boolean(invRow),
        invBox,
        invProject: n(invRow?.project || project),
        invLot: n(invRow?.lotno || lotno),
        invStatus,
        invUser,
        invDateStr,
        // Rebox
        hasRebox: Boolean(reboxRow),
        reboxBox,
        reboxStatus,
        reboxUser,
        reboxDateStr
    };
}

function renderAdminBookDetails(book) {
    currentAdminSearchedBook = book;
    const card = $("adminBookDetailCard");
    if (!card) return;

    card.style.display = "block";

    // Cross-project directive banner
    const crossProjBanner = $("adminBookCrossProjectBanner");
    if (crossProjBanner) {
        if (currentAdminSearchMatches && currentAdminSearchMatches.length > 1) {
            const matchingOthers = currentAdminSearchMatches.filter(m => n(m.project).toLowerCase() !== n(book.project).toLowerCase() && cleanIsbnString(m.isbn) === cleanIsbnString(book.isbn));
            if (matchingOthers.length > 0) {
                const isCurrentReceived = (book.hasInv && book.invStatus && !["pending", "not in inbound"].includes(book.invStatus.toLowerCase())) || (book.hasRebox && Boolean(book.reboxBox));
                const hasOtherReceived = matchingOthers.some(o => (o.hasInv && o.invStatus && !["pending", "not in inbound"].includes(o.invStatus.toLowerCase())) || (o.hasRebox && Boolean(o.reboxBox)));
                const hasOtherPending = matchingOthers.some(o => !((o.hasInv && o.invStatus && !["pending", "not in inbound"].includes(o.invStatus.toLowerCase())) || (o.hasRebox && Boolean(o.reboxBox))));

                if ((isCurrentReceived && hasOtherPending) || (!isCurrentReceived && hasOtherReceived)) {
                    const recProjs = [isCurrentReceived ? book.project : null, ...matchingOthers.filter(o => (o.hasInv && o.invStatus && !["pending"].includes(o.invStatus.toLowerCase())) || o.reboxBox).map(o => o.project)].filter(Boolean);
                    const pendProjs = [!isCurrentReceived ? book.project : null, ...matchingOthers.filter(o => !((o.hasInv && o.invStatus && !["pending"].includes(o.invStatus.toLowerCase())) || o.reboxBox)).map(o => o.project)].filter(Boolean);

                    crossProjBanner.innerHTML = `
                        <div style="display:flex;align-items:flex-start;gap:12px;">
                            <span style="font-size:24px;line-height:1;">📢</span>
                            <div>
                                <strong style="font-size:14px;color:#92400e;display:block;">Cross-Project Routing Directive:</strong>
                                <span>This ISBN exists in multiple projects: already received in <strong>${escapeHtml(recProjs.join(', '))}</strong> and NOT received yet in <strong>${escapeHtml(pendProjs.join(', '))}</strong>.</span>
                                <div style="margin-top:6px;font-weight:800;color:#1e3a8a;">
                                    👉 Physical book should be processed for: <u>${escapeHtml(pendProjs.join(', '))}</u>
                                </div>
                            </div>
                        </div>
                    `;
                    crossProjBanner.style.display = "block";
                } else {
                    crossProjBanner.style.display = "none";
                }
            } else {
                crossProjBanner.style.display = "none";
            }
        } else {
            crossProjBanner.style.display = "none";
        }
    }

    // Left Card Header: Manifest / Packing List Title & Badges
    if ($("adminBookManifestCardTitle")) {
        $("adminBookManifestCardTitle").innerHTML = book.isJournal
            ? `<span>📰</span> Journal Manifest / Packing List Information`
            : `<span>📋</span> Book Manifest / Packing List Information`;
    }

    if ($("adminBookStationBadge")) {
        $("adminBookStationBadge").textContent = book.currentStationLabel;
        const isDark = document.body.classList.contains("dark-theme");
        if (book.currentStationCode.includes("rebox")) {
            $("adminBookStationBadge").style.background = isDark ? "#451a03" : "#fef3c7";
            $("adminBookStationBadge").style.color = isDark ? "#fde68a" : "#92400e";
        } else {
            $("adminBookStationBadge").style.background = isDark ? "#1e3a5f" : "#e0f2fe";
            $("adminBookStationBadge").style.color = isDark ? "#93c5fd" : "#0369a1";
        }
    }

    if ($("adminBookOverallStatusBadge")) {
        $("adminBookOverallStatusBadge").textContent = book.overallStatus;
        const isDark = document.body.classList.contains("dark-theme");
        const lower = book.overallStatus.toLowerCase();
        if (lower.includes("issue") || lower.includes("reject") || lower.includes("mismatch") || lower.includes("missing") || lower.includes("hold")) {
            $("adminBookOverallStatusBadge").style.background = isDark ? "#450a0a" : "#fee2e2";
            $("adminBookOverallStatusBadge").style.color = isDark ? "#fca5a5" : "#b91c1c";
        } else if (lower.includes("endorsed") || lower.includes("completed")) {
            $("adminBookOverallStatusBadge").style.background = isDark ? "#1e3a5f" : "#dbeafe";
            $("adminBookOverallStatusBadge").style.color = isDark ? "#93c5fd" : "#1d4ed8";
        } else if (lower.includes("pending")) {
            $("adminBookOverallStatusBadge").style.background = isDark ? "#334155" : "#f1f5f9";
            $("adminBookOverallStatusBadge").style.color = isDark ? "#cbd5e1" : "#64748b";
        } else {
            $("adminBookOverallStatusBadge").style.background = isDark ? "#064e3b" : "#dcfce7";
            $("adminBookOverallStatusBadge").style.color = isDark ? "#6ee7b7" : "#15803d";
        }
    }

    // Populate ALL Manifest / Packing List Information Rows
    const manifestWrap = $("adminBookManifestDetails");
    if (manifestWrap) {
        const m = book.manifest || {};
        const rowStyle = "border-bottom:1px dashed rgba(148,163,184,0.22);gap:12px;align-items:flex-start;";
        const valStyle = "text-align:right;word-break:break-word;max-width:65%;";

        const makeRow = (label, valueHtml, extraValStyle = "") => `
            <div class="location-row" style="${rowStyle}">
                <span class="location-label" style="white-space:nowrap;">${escapeHtml(label)}</span>
                <strong class="location-value" style="${valStyle}${extraValStyle}">${valueHtml}</strong>
            </div>
        `;

        const isbnRowHtml = `
            <div class="location-row" style="${rowStyle}">
                <span class="location-label" style="white-space:nowrap;">ISBN / Barcode</span>
                <div style="display:flex;align-items:center;gap:6px;justify-content:flex-end;">
                    <strong id="adminBookDetailIsbn" style="font-family:monospace;font-size:14px;">${escapeHtml(book.isbn || "—")}</strong>
                    <button type="button" class="btn-copy-mini" onclick="copyAdminBookIsbn()" style="border:0;border-radius:4px;padding:2px 6px;font-size:11px;cursor:pointer;background:rgba(100,116,139,0.15);color:inherit;" title="Copy ISBN">📋</button>
                </div>
            </div>
        `;

        const rows = [];
        if (book.isJournal) {
            rows.push(isbnRowHtml);
            rows.push(makeRow("Journal Name / Title", escapeHtml(book.title || "—")));
            rows.push(makeRow("Print ISSN", escapeHtml(m.issn || "—"), "font-family:monospace;"));
            rows.push(makeRow("Order No.", escapeHtml(m.orderNum || "—")));
            rows.push(makeRow("Project", escapeHtml(book.project || "—")));
            rows.push(makeRow("Lot Number", escapeHtml(book.lotno || "—")));
            rows.push(makeRow("Manifest Box No.", escapeHtml(book.invBox || "—")));
            rows.push(makeRow("Current Carton", escapeHtml(book.currentBoxDisplay || "—"), "color:#1d4ed8;font-size:14px;"));
            rows.push(makeRow("Publisher", escapeHtml(m.publisher || "—")));
            rows.push(makeRow("Publication Year", escapeHtml(m.publicationYear || "—")));
            rows.push(makeRow("Volume", escapeHtml(m.volume || "—")));
            rows.push(makeRow("Issues", escapeHtml(m.issues || "—")));
            const partsDisplay = m.parts !== "" ? m.parts : (m.quantityPart || (book.qtyPart ? String(book.qtyPart) : "—"));
            rows.push(makeRow("Parts / Quantity", escapeHtml(partsDisplay)));
            rows.push(makeRow("Col O — Front Cover Image", escapeHtml(m.frontCoverImage || "—")));
            rows.push(makeRow("Col P — Back Cover Image", escapeHtml(m.backCoverImage || "—")));
            rows.push(makeRow("Col Q — Title Page Image", escapeHtml(m.titlePageImage || "—")));
            rows.push(makeRow("Col R — Spine Image", escapeHtml(m.spineImage || "—")));
            rows.push(makeRow("Col S — Edition Notice Image", escapeHtml(m.editionNoticeImage || "—")));
            rows.push(makeRow("Manifest Remarks", escapeHtml(m.manifestRemarks || "—")));
        } else {
            rows.push(isbnRowHtml);
            if (m.barcode && cleanIsbnString(m.barcode) !== cleanIsbnString(book.isbn)) {
                rows.push(makeRow("Barcode", escapeHtml(m.barcode), "font-family:monospace;"));
            }
            rows.push(makeRow("Book Title", escapeHtml(book.title || "—")));
            if (m.physicalTitle && m.physicalTitle.toLowerCase() !== n(book.title).toLowerCase()) {
                rows.push(makeRow("Physical Title", escapeHtml(m.physicalTitle), "color:#b45309;"));
            }
            if (m.physicalAuthor) {
                rows.push(makeRow("Physical Author", escapeHtml(m.physicalAuthor)));
            }
            rows.push(makeRow("Project", escapeHtml(book.project || "—")));
            rows.push(makeRow("Lot Number", escapeHtml(book.lotno || "—")));
            rows.push(makeRow("Manifest Box No.", escapeHtml(book.invBox || "—")));
            rows.push(makeRow("Current Carton", escapeHtml(book.currentBoxDisplay || "—"), "color:#1d4ed8;font-size:14px;"));
            const partsDisplay = m.parts && m.parts !== "0" ? m.parts : (book.qtyPart > 1 ? `${book.qtyPart} Parts` : "1 Part");
            rows.push(makeRow("Quantity / Parts", escapeHtml(partsDisplay)));
            if (m.endorsementStatus) {
                rows.push(makeRow("Endorsement Status", escapeHtml(m.endorsementStatus)));
            }
            rows.push(makeRow("Manifest Remarks", escapeHtml(m.manifestRemarks || "—")));
        }

        manifestWrap.innerHTML = rows.join("");
        const lastRow = manifestWrap.lastElementChild;
        if (lastRow) lastRow.style.borderBottom = "none";
    }

    // Jump Buttons
    const btnJumpInv = $("btnAdminJumpInventoryBox");
    const btnJumpReb = $("btnAdminJumpReboxBox");

    if (btnJumpInv) {
        btnJumpInv.style.display = book.invBox ? "inline-flex" : "none";
        btnJumpInv.innerHTML = `<span>📦 View Box ${escapeHtml(book.invBox)} in Inventory</span>`;
    }
    if (btnJumpReb) {
        btnJumpReb.style.display = book.reboxBox ? "inline-flex" : "none";
        btnJumpReb.innerHTML = `<span>🏷️ View ${escapeHtml(book.reboxBox)} in Reboxing</span>`;
    }

    // Stage 1 Breakdown
    const invTableLabel = book.isJournal ? "journal_packing_list" : "packing_list";
    const reboxTableLabel = book.isJournal ? "journal_rebox_packing_list" : "rebox_packing_list";

    if ($("adminDetailInvStationLabel")) {
        $("adminDetailInvStationLabel").innerHTML = book.isJournal
            ? `<span>📰</span> Journal Inventory Station (${invTableLabel})`
            : `<span>📦</span> Inventory Receiving Station (${invTableLabel})`;
    }
    if ($("adminDetailReboxStationLabel")) {
        $("adminDetailReboxStationLabel").innerHTML = book.isJournal
            ? `<span>🔄</span> Journal Reboxing Station (${reboxTableLabel})`
            : `<span>🔄</span> Reboxing Station (${reboxTableLabel})`;
    }

    if ($("adminDetailInvStatusBadge")) $("adminDetailInvStatusBadge").textContent = book.hasInv ? book.invStatus : `Not in ${invTableLabel}`;
    if ($("adminDetailInvBox")) $("adminDetailInvBox").textContent = book.invBox || "—";
    if ($("adminDetailInvStatus")) $("adminDetailInvStatus").textContent = book.invStatus || "—";
    if ($("adminDetailInvUser")) $("adminDetailInvUser").textContent = book.invUser || "—";
    if ($("adminDetailInvDate")) $("adminDetailInvDate").textContent = book.invDateStr;

    // Stage 2 Breakdown
    if ($("adminDetailReboxStatusBadge")) $("adminDetailReboxStatusBadge").textContent = book.hasRebox ? book.reboxStatus : `Not in ${reboxTableLabel}`;
    if ($("adminDetailReboxBox")) $("adminDetailReboxBox").textContent = book.reboxBox || (book.hasRebox ? "Unassigned (Pending)" : "—");
    if ($("adminDetailReboxQtyPart")) {
        $("adminDetailReboxQtyPart").innerHTML = book.qtyPart > 1
            ? `<span style="background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:6px;font-weight:900;">📚 ${book.qtyPart} Parts</span>`
            : (book.hasRebox ? "1 Part" : "—");
    }
    if ($("adminDetailReboxStatus")) $("adminDetailReboxStatus").textContent = book.reboxStatus || "—";
    if ($("adminDetailReboxUser")) $("adminDetailReboxUser").textContent = book.reboxUser || "—";
    if ($("adminDetailReboxDate")) $("adminDetailReboxDate").textContent = book.reboxDateStr;

    // Issue Banner
    const issueBanner = $("adminDetailIssueBanner");
    const issueText = $("adminDetailIssueText");
    if (issueBanner && issueText) {
        if (book.issueText) {
            issueText.textContent = book.issueText;
            issueBanner.style.display = "block";
        } else {
            issueBanner.style.display = "none";
        }
    }

    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderMultipleMatchesTable(matches) {
    const card = $("adminMultipleMatchesCard");
    const tbody = $("adminMultipleMatchesTableBody");
    const countEl = $("adminMultipleMatchesCount");
    if (!card || !tbody) return;

    card.style.display = "block";
    if (countEl) countEl.textContent = matches.length.toLocaleString();

    tbody.innerHTML = matches.map((m, idx) => {
        const isSelected = currentAdminSearchedBook && currentAdminSearchedBook.isbn === m.isbn && n(currentAdminSearchedBook.project).toLowerCase() === n(m.project).toLowerCase();
        const rowClass = isSelected ? "selected-match-row" : "";
        const boxLabel = m.reboxBox ? `🏷️ ${escapeHtml(m.reboxBox)}` : (m.invBox ? `📦 ${escapeHtml(m.invBox)}` : "—");
        const userLabel = m.reboxUser !== "—" ? m.reboxUser : (m.invUser !== "—" ? m.invUser : "—");
        const isRec = (m.hasInv && m.invStatus && !["pending", "not in inbound"].includes(m.invStatus.toLowerCase())) || (m.hasRebox && Boolean(m.reboxBox));
        const recBadge = isRec 
            ? `<span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9px;font-weight:800;background:#dcfce7;color:#166534;margin-left:4px;">RECEIVED</span>` 
            : `<span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:9px;font-weight:800;background:#fef3c7;color:#92400e;margin-left:4px;">PENDING</span>`;

        return `
            <tr class="${rowClass}" style="cursor:pointer;" onclick="selectMatchFromTable(${idx})">
                <td style="color:#64748b;font-weight:700;">${idx + 1}</td>
                <td style="font-weight:800;font-family:monospace;">${escapeHtml(m.isbn)}</td>
                <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(m.title)}">
                    <strong>${escapeHtml(m.title)}</strong>
                </td>
                <td><span class="status-badge" style="font-size:10px;padding:2px 8px;">${escapeHtml(m.currentStationLabel)}</span></td>
                <td><strong>${escapeHtml(m.project)}</strong> / ${escapeHtml(m.lotno)} ${recBadge}</td>
                <td class="match-box-cell" style="font-weight:700;">${boxLabel}</td>
                <td><span style="font-weight:700;">${escapeHtml(m.overallStatus)}</span></td>
                <td style="color:#64748b;">${escapeHtml(userLabel)}</td>
                <td style="text-align:right;">
                    <button type="button" class="btn-action-small" onclick="event.stopPropagation();selectMatchFromTable(${idx});" style="background:#1976d2;color:#fff;border-color:#1976d2;">
                        Inspect 🔍
                    </button>
                </td>
            </tr>
        `;
    }).join("");
}

function selectMatchFromTable(idx) {
    if (currentAdminSearchMatches[idx]) {
        renderAdminBookDetails(currentAdminSearchMatches[idx]);
        renderMultipleMatchesTable(currentAdminSearchMatches);
    }
}

function showAdminSearchBanner(type, message) {
    const banner = $("adminBookSearchBanner");
    if (!banner) return;
    banner.style.display = "block";

    const isDark = document.body.classList.contains("dark-theme");
    if (type === "success") {
        banner.style.background = isDark ? "#064e3b" : "#f0fdf4";
        banner.style.color = isDark ? "#6ee7b7" : "#166534";
        banner.style.border = isDark ? "1px solid #047857" : "1px solid #bbf7d0";
    } else if (type === "error") {
        banner.style.background = isDark ? "#450a0a" : "#fef2f2";
        banner.style.color = isDark ? "#fca5a5" : "#991b1b";
        banner.style.border = isDark ? "1px solid #7f1d1d" : "1px solid #fecaca";
    } else if (type === "warn") {
        banner.style.background = isDark ? "#451a03" : "#fffbeb";
        banner.style.color = isDark ? "#fde68a" : "#92400e";
        banner.style.border = isDark ? "1px solid #92400e" : "1px solid #fde68a";
    } else {
        banner.style.background = isDark ? "#1e3a5f" : "#eff6ff";
        banner.style.color = isDark ? "#93c5fd" : "#1e40af";
        banner.style.border = isDark ? "1px solid #2563eb" : "1px solid #bfdbfe";
    }
    banner.innerHTML = message;
}

function clearAdminBookSearch() {
    const input = $("adminBookSearchInput");
    if (input) {
        input.value = "";
        input.focus();
    }
    const banner = $("adminBookSearchBanner");
    if (banner) banner.style.display = "none";
    if ($("adminBookCrossProjectBanner")) $("adminBookCrossProjectBanner").style.display = "none";

    if ($("adminBookEmptyState")) $("adminBookEmptyState").style.display = "block";
    if ($("adminBookDetailCard")) $("adminBookDetailCard").style.display = "none";
    if ($("adminMultipleMatchesCard")) $("adminMultipleMatchesCard").style.display = "none";
    currentAdminSearchedBook = null;
    currentAdminSearchMatches = [];
}

function copyAdminBookIsbn() {
    if (!currentAdminSearchedBook?.isbn) return;
    navigator.clipboard?.writeText(currentAdminSearchedBook.isbn);
    alert(`📋 Copied ISBN: ${currentAdminSearchedBook.isbn}`);
}

function jumpToInventoryBoxFromSearch() {
    if (!currentAdminSearchedBook?.invBox) return;
    navigateToInventoryBox(
        currentAdminSearchedBook.invProject,
        currentAdminSearchedBook.invLot,
        currentAdminSearchedBook.invBox
    );
}

function jumpToReboxBoxFromSearch() {
    if (!currentAdminSearchedBook?.reboxBox) return;
    navigateToReboxBox(currentAdminSearchedBook.reboxBox);
}

function navigateToInventoryBox(project, lot, box) {
    switchDashboardTab("inventory");
    const projSel = $("projectSelect");
    const lotSel = $("lotSelect");
    const boxSel = $("boxSelect");
    if (projSel && project) {
        projSel.value = project;
        loadLots();
        if (lotSel && lot) {
            lotSel.value = lot;
            loadBoxes();
            if (boxSel && box) {
                boxSel.value = box;
                $("viewBoxButton").disabled = false;
                viewSelectedBox();
            }
        }
    }
    $("boxDetails")?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function navigateToReboxBox(boxno) {
    switchDashboardTab("reboxing");
    viewSelectedRebox(boxno);
    $("reboxDetails")?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderRecentBookSearches() {
    const container = $("adminRecentSearchesContainer");
    if (!container) return;
    let list = [];
    try {
        list = JSON.parse(localStorage.getItem("adminRecentBookSearches") || "[]");
    } catch (e) {
        list = [];
    }

    if (!list.length) {
        container.innerHTML = `<span style="font-size:11px;color:#94a3b8;font-style:italic;">No recent searches</span>`;
        return;
    }

    container.innerHTML = list.slice(0, 6).map(item => {
        const display = escapeHtml(item.isbn || item.term);
        return `
            <button type="button" class="recent-chip" onclick="quickSearchTerm('${escapeHtml(item.isbn || item.term)}')" title="${escapeHtml(item.title || item.term)}">
                <span>🔍</span> <span>${display}</span>
            </button>
        `;
    }).join("");
}

function saveRecentBookSearch(term, title, isbn) {
    try {
        let list = JSON.parse(localStorage.getItem("adminRecentBookSearches") || "[]");
        list = list.filter(item => item.term !== term && item.isbn !== isbn);
        list.unshift({ term, title, isbn, time: Date.now() });
        localStorage.setItem("adminRecentBookSearches", JSON.stringify(list.slice(0, 10)));
        renderRecentBookSearches();
    } catch (e) {}
}

function quickSearchTerm(term) {
    const input = $("adminBookSearchInput");
    if (input) input.value = term;
    executeAdminBookSearch(term);
}

window.executeAdminBookSearch = executeAdminBookSearch;
window.clearAdminBookSearch = clearAdminBookSearch;
window.copyAdminBookIsbn = copyAdminBookIsbn;
window.jumpToInventoryBoxFromSearch = jumpToInventoryBoxFromSearch;
window.jumpToReboxBoxFromSearch = jumpToReboxBoxFromSearch;
window.navigateToInventoryBox = navigateToInventoryBox;
window.navigateToReboxBox = navigateToReboxBox;
window.selectMatchFromTable = selectMatchFromTable;
window.quickSearchTerm = quickSearchTerm;
window.renderRecentBookSearches = renderRecentBookSearches;
window.initAdminTheme = initAdminTheme;
window.applyAdminTheme = applyAdminTheme;
window.toggleAdminTheme = toggleAdminTheme;
window.setAdminThemeExplicit = setAdminThemeExplicit;
window.syncSettingsTabUI = syncSettingsTabUI;
window.updateDefaultLandingTab = updateDefaultLandingTab;
window.toggleAutoExportFromSettings = toggleAutoExportFromSettings;
window.adminResetUserPassword = adminResetUserPassword;

/* =========================================================
   PER-LOT STATUS & PROGRESS TRACKER (ADMIN)
   Instant visibility of Pending, Processable, and Issues per lot
   ========================================================= */

function getReboxBookCategory(b) {
    return getItemProgressCategory(b, "book_rebox");
}

let cachedLotsSummary = [];

function computeLotsSummary() {
    const map = new Map();
    const completedBoxStatusKeys = new Set(
        (Array.isArray(allBoxes) ? allBoxes : [])
            .filter(b => n(b.status).toLowerCase() === "completed" && n(b.boxno))
            .map(b => `${(n(b.project) || "General").trim()}|${(n(b.lotno) || "Unassigned").trim()}|${n(b.boxno)}`)
    );

    const processItem = (b, type) => {
        const project = (n(b.project) || "General").trim();
        const lot = (n(b.lotno) || "Unassigned").trim();
        const key = `${type}|${project}|${lot}`;
        const meta = getItemModuleMeta(type);

        if (!map.has(key)) {
            map.set(key, {
                type: meta.type,
                typeLabel: meta.typeLabel,
                project,
                lotno: lot,
                total: 0,
                processable: 0,
                pending: 0,
                issue: 0,
                boxes: new Set(),
                boxStats: new Map()
            });
        }

        const entry = map.get(key);
        entry.total++;

        const cat = getItemProgressCategory(b, type);
        if (cat === "issue") entry.issue++;
        else if (cat === "pending") entry.pending++;
        else entry.processable++;

        const bno = n(b.boxno);
        if (bno) {
            entry.boxes.add(bno);
            if (!entry.boxStats.has(bno)) entry.boxStats.set(bno, { total: 0, pending: 0 });
            const bs = entry.boxStats.get(bno);
            bs.total++;
            if (cat === "pending") bs.pending++;
        }
    };

    (allBooks || []).forEach(b => processItem(b, "book_inv"));
    (allJournalBooks || []).forEach(b => processItem(b, "journal_inv"));
    (allReboxBooks || []).forEach(b => processItem(b, "book_rebox"));
    (allJournalReboxBooks || []).forEach(b => processItem(b, "journal_rebox"));

    const list = [...map.values()].map(item => {
        const percentProcessable = item.total ? Math.round((item.processable / item.total) * 100) : 0;
        const percentPending = item.total ? Math.round((item.pending / item.total) * 100) : 0;
        const percentIssue = item.total ? Math.round((item.issue / item.total) * 100) : 0;

        let statusText = "Pending";
        let statusClass = "bg-amber-100 text-amber-800 border-amber-300";
        if (item.total > 0 && item.processable === item.total && item.issue === 0) {
            statusText = "Completed (100%)";
            statusClass = "bg-emerald-100 text-emerald-800 border-emerald-300";
        } else if (item.issue > 0) {
            statusText = `${item.issue} Flagged Issue${item.issue === 1 ? "" : "s"}`;
            statusClass = "bg-rose-100 text-rose-800 border-rose-300";
        } else if (item.processable > 0 && item.pending > 0) {
            statusText = "In Progress";
            statusClass = "bg-blue-100 text-blue-800 border-blue-300";
        }

        let boxesCount = item.boxes.size;
        if (item.type === "book_inv" || item.type === "journal_inv") {
            let completedCount = 0;
            item.boxStats.forEach((bs, bno) => {
                if ((bs.total > 0 && bs.pending === 0) || completedBoxStatusKeys.has(`${item.project}|${item.lotno}|${bno}`)) {
                    completedCount++;
                }
            });
            boxesCount = completedCount;
        }

        return {
            ...item,
            boxesCount,
            percentProcessable,
            percentPending,
            percentIssue,
            statusText,
            statusClass
        };
    });

    // Natural sort: project first, then numeric lot, then station type
    list.sort((a, b) => {
        const projCmp = a.project.localeCompare(b.project);
        if (projCmp !== 0) return projCmp;
        const lotCmp = a.lotno.localeCompare(b.lotno, undefined, { numeric: true, sensitivity: "base" });
        if (lotCmp !== 0) return lotCmp;
        return a.typeLabel.localeCompare(b.typeLabel);
    });

    cachedLotsSummary = list;
    return list;
}

function renderLotTracker() {
    const list = computeLotsSummary();

    // 1. Populate project filter dropdown
    const projFilter = $("lotTrackerProjectFilter");
    if (projFilter) {
        const currentVal = projFilter.value;
        const projects = [...new Set(list.map(l => l.project))].sort();
        projFilter.innerHTML = `<option value="">All Projects (${projects.length})</option>`;
        projects.forEach(p => {
            projFilter.add(new Option(p, p));
        });
        if (currentVal && projects.includes(currentVal)) {
            projFilter.value = currentVal;
        }
    }

    // 2. Update Top KPI Summary Cards (combines all 4 stations)
    const totalLots = list.length;
    const totalBooks = list.reduce((sum, l) => sum + l.total, 0);
    const totalProcessable = list.reduce((sum, l) => sum + l.processable, 0);
    const totalPending = list.reduce((sum, l) => sum + l.pending, 0);
    const totalIssues = list.reduce((sum, l) => sum + l.issue, 0);
    const totalBoxes = list.reduce((sum, l) => sum + l.boxesCount, 0);

    const pctProc = totalBooks ? Math.round((totalProcessable / totalBooks) * 100) : 0;
    const pctPend = totalBooks ? Math.round((totalPending / totalBooks) * 100) : 0;
    const pctIss = totalBooks ? Math.round((totalIssues / totalBooks) * 100) : 0;

    if ($("lotStatTotalLots")) $("lotStatTotalLots").textContent = totalLots.toLocaleString();
    if ($("lotStatTotalBooks")) $("lotStatTotalBooks").textContent = totalBooks.toLocaleString();
    if ($("lotStatProcessable")) $("lotStatProcessable").textContent = totalProcessable.toLocaleString();
    if ($("lotStatPending")) $("lotStatPending").textContent = totalPending.toLocaleString();
    if ($("lotStatIssues")) $("lotStatIssues").textContent = totalIssues.toLocaleString();
    if ($("lotStatBoxes")) $("lotStatBoxes").textContent = totalBoxes.toLocaleString();

    if ($("lotStatProcessableSub")) $("lotStatProcessableSub").textContent = `${pctProc}% of total items`;
    if ($("lotStatPendingSub")) $("lotStatPendingSub").textContent = `${pctPend}% awaiting completion`;
    if ($("lotStatIssuesSub")) $("lotStatIssuesSub").textContent = `${pctIss}% exception flags`;

    // 3. Render table in full Lot Tracker Tab
    onLotTrackerFilterChange();

    // 4. Render quick table in Reboxing Operations Tab
    filterReboxLotQuickTable();
}

function onLotTrackerFilterChange() {
    const list = cachedLotsSummary.length ? cachedLotsSummary : computeLotsSummary();
    const searchTerm = (n($("lotTrackerSearchInput")?.value) || "").toLowerCase();
    const projectFilter = n($("lotTrackerProjectFilter")?.value);
    const statusFilter = n($("lotTrackerStatusFilter")?.value) || "all";
    const typeFilter = n($("lotTrackerTypeFilter")?.value) || "all";

    const filtered = list.filter(item => {
        if (typeFilter !== "all") {
            if (typeFilter === "book" && item.type !== "book_rebox" && item.type !== "book") return false;
            if (typeFilter === "journal" && item.type !== "journal_rebox" && item.type !== "journal") return false;
            if (typeFilter !== "book" && typeFilter !== "journal" && item.type !== typeFilter) return false;
        }
        if (projectFilter && item.project !== projectFilter) return false;
        if (searchTerm) {
            const matchesLot = item.lotno.toLowerCase().includes(searchTerm);
            const matchesProj = item.project.toLowerCase().includes(searchTerm);
            const matchesType = item.typeLabel.toLowerCase().includes(searchTerm);
            if (!matchesLot && !matchesProj && !matchesType) return false;
        }
        if (statusFilter === "has_pending" && item.pending === 0) return false;
        if (statusFilter === "has_issues" && item.issue === 0) return false;
        if (statusFilter === "completed" && (item.processable !== item.total || item.issue > 0)) return false;
        return true;
    });

    if ($("lotTrackerRowCount")) $("lotTrackerRowCount").textContent = filtered.length.toLocaleString();

    const tbody = $("lotTrackerTableBody");
    if (!tbody) return;

    if (!filtered.length) {
        tbody.innerHTML = `
            <tr>
                <td colspan="12" style="text-align:center;padding:35px;color:#94a3b8;">
                    <div style="font-size:24px;margin-bottom:6px;">🔍</div>
                    <div style="font-weight:700;">No lots match the selected filter criteria.</div>
                    <div style="font-size:12px;margin-top:4px;">Try selecting "All Projects" or clearing your search.</div>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = filtered.map((item, idx) => {
        const meta = getItemModuleMeta(item.type);
        const typeBadge = meta.badgeHtml;
        const unitName = item.type.includes("journal") ? "Journals" : "Books";

        const issueBadge = item.issue > 0
            ? `<button type="button" class="lot-pill lot-pill-issue" onclick="openLotBooksModal('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','issue','${item.type}')" title="Click to inspect ${item.issue} issue item(s)">⚠️ ${item.issue.toLocaleString()} (${item.percentIssue}%)</button>`
            : `<span style="color:#94a3b8;font-size:12px;font-weight:600;">0 (0%)</span>`;

        const processableBadge = item.processable > 0
            ? `<button type="button" class="lot-pill lot-pill-processable" onclick="openLotBooksModal('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','processable','${item.type}')" title="Click to view ${item.processable} processable item(s)">🟢 ${item.processable.toLocaleString()} (${item.percentProcessable}%)</button>`
            : `<span style="color:#94a3b8;font-size:12px;font-weight:600;">0 (0%)</span>`;

        const pendingBadge = item.pending > 0
            ? `<button type="button" class="lot-pill lot-pill-pending" onclick="openLotBooksModal('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','pending','${item.type}')" title="Click to view ${item.pending} pending item(s)">⏳ ${item.pending.toLocaleString()} (${item.percentPending}%)</button>`
            : `<span style="color:#94a3b8;font-size:12px;font-weight:600;">0 (0%)</span>`;

        const boxesBadge = item.boxesCount > 0
            ? `<button type="button" class="lot-pill lot-pill-boxes" onclick="inspectLotInPipeline('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','${item.type}')" title="Click to view boxes in station">📦 ${item.boxesCount.toLocaleString()}</button>`
            : `<span style="color:#94a3b8;font-size:12px;">0</span>`;

        return `
            <tr>
                <td style="color:#94a3b8;font-weight:700;font-size:11px;">#${idx + 1}</td>
                <td>${typeBadge}</td>
                <td>
                    <span style="font-weight:700;color:#1e40af;background:#eff6ff;border:1px solid #bfdbfe;padding:2px 8px;border-radius:6px;font-size:11.5px;">
                        ${escapeHtml(item.project)}
                    </span>
                </td>
                <td>
                    <strong style="font-size:13.5px;color:#0f172a;cursor:pointer;" onclick="openLotBooksModal('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','all','${item.type}')" title="Click to view all items in this lot">
                        ${escapeHtml(item.lotno)}
                    </strong>
                </td>
                <td style="font-weight:800;font-size:13px;">${item.total.toLocaleString()}</td>
                <td>${processableBadge}</td>
                <td>${pendingBadge}</td>
                <td>${issueBadge}</td>
                <td>${boxesBadge}</td>
                <td>
                    <div class="lot-progress-bar" title="Processable: ${item.percentProcessable}% | Pending: ${item.percentPending}% | Issues: ${item.percentIssue}%">
                        <div class="lot-progress-fill-processable" style="width:${item.percentProcessable}%;"></div>
                        <div class="lot-progress-fill-pending" style="width:${item.percentPending}%;"></div>
                        <div class="lot-progress-fill-issue" style="width:${item.percentIssue}%;"></div>
                    </div>
                </td>
                <td>
                    <span style="font-size:11px;font-weight:700;padding:3px 8px;border-radius:12px;border:1px solid;" class="${item.statusClass}">
                        ${escapeHtml(item.statusText)}
                    </span>
                </td>
                <td style="text-align:right;white-space:nowrap;">
                    <button type="button" class="top-btn" onclick="inspectLotInPipeline('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','${item.type}')" style="border:1px solid #cbd5e1;padding:4px 9px;font-size:11.5px;font-weight:700;" title="Open station for this lot">
                        🔍 Inspect
                    </button>
                    <button type="button" class="top-btn" onclick="openLotBooksModal('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','all','${item.type}')" style="border:1px solid #cbd5e1;padding:4px 9px;font-size:11.5px;font-weight:700;" title="View all ${unitName.toLowerCase()}">
                        📋 ${unitName}
                    </button>
                    <button type="button" class="quick-export-badge" onclick="exportSingleLotBooksCSV('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','${item.type}')" title="Export this lot to CSV">
                        ⬇️
                    </button>
                </td>
            </tr>
        `;
    }).join("");
}

function filterLotTrackerByStatus(status) {
    const sel = $("lotTrackerStatusFilter");
    if (sel) {
        sel.value = status;
        onLotTrackerFilterChange();
    }
}

function filterReboxLotQuickTable() {
    const list = cachedLotsSummary.length ? cachedLotsSummary : computeLotsSummary();
    const query = (n($("reboxLotQuickFilterInput")?.value) || "").toLowerCase();
    const tbody = $("reboxQuickLotTableBody");
    if (!tbody) return;

    // In Reboxing Operations tab quick table, filter to rebox items only
    const filtered = list.filter(item => {
        if (item.type !== "book_rebox" && item.type !== "journal_rebox" && item.type !== "book" && item.type !== "journal") return false;
        if (!query) return true;
        return item.lotno.toLowerCase().includes(query) || item.project.toLowerCase().includes(query);
    });

    if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:25px;color:#94a3b8;">No matching rebox lots found.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(item => {
        const issueBadge = item.issue > 0
            ? `<button type="button" class="lot-pill lot-pill-issue" onclick="openLotBooksModal('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','issue','${item.type}')">⚠️ ${item.issue.toLocaleString()}</button>`
            : `<span style="color:#94a3b8;font-size:11.5px;">0</span>`;

        const processableBadge = item.processable > 0
            ? `<button type="button" class="lot-pill lot-pill-processable" onclick="openLotBooksModal('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','processable','${item.type}')">🟢 ${item.processable.toLocaleString()}</button>`
            : `<span style="color:#94a3b8;font-size:11.5px;">0</span>`;

        const pendingBadge = item.pending > 0
            ? `<button type="button" class="lot-pill lot-pill-pending" onclick="openLotBooksModal('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','pending','${item.type}')">⏳ ${item.pending.toLocaleString()}</button>`
            : `<span style="color:#94a3b8;font-size:11.5px;">0</span>`;

        return `
            <tr>
                <td style="font-weight:700;font-size:11.5px;color:#1e40af;">${escapeHtml(item.project)}</td>
                <td><strong style="cursor:pointer;" onclick="inspectLotInPipeline('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','${item.type}')">${escapeHtml(item.lotno)}</strong></td>
                <td style="font-weight:700;">${item.total.toLocaleString()}</td>
                <td>${processableBadge}</td>
                <td>${pendingBadge}</td>
                <td>${issueBadge}</td>
                <td>📦 ${item.boxesCount.toLocaleString()}</td>
                <td>
                    <div class="lot-progress-bar" style="min-width:80px;">
                        <div class="lot-progress-fill-processable" style="width:${item.percentProcessable}%;"></div>
                        <div class="lot-progress-fill-pending" style="width:${item.percentPending}%;"></div>
                        <div class="lot-progress-fill-issue" style="width:${item.percentIssue}%;"></div>
                    </div>
                </td>
                <td><span style="font-size:10.5px;font-weight:700;padding:2px 7px;border-radius:10px;border:1px solid;" class="${item.statusClass}">${escapeHtml(item.statusText)}</span></td>
                <td style="text-align:right;">
                    <button type="button" class="top-btn" onclick="inspectLotInPipeline('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','${item.type}')" style="border:1px solid #cbd5e1;padding:3px 8px;font-size:11px;font-weight:700;">Inspect 🔍</button>
                    <button type="button" class="quick-export-badge" onclick="exportSingleLotBooksCSV('${escapeHtml(item.project)}','${escapeHtml(item.lotno)}','${item.type}')" title="Export CSV">⬇️</button>
                </td>
            </tr>
        `;
    }).join("");
}

function updateReboxLotSummaryStrip() {
    const strip = $("reboxLotSummaryStrip");
    if (!strip) return;

    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);

    if (!lot) {
        strip.style.display = "none";
        return;
    }

    const books = allReboxBooks.filter(b => {
        const matchesProj = !project || n(b.project) === project;
        const matchesLot = n(b.lotno) === lot;
        return matchesProj && matchesLot;
    });

    if (!books.length) {
        strip.style.display = "none";
        return;
    }

    const total = books.length;
    let processable = 0;
    let pending = 0;
    let issue = 0;
    const boxes = new Set();

    books.forEach(b => {
        if (n(b.boxno)) boxes.add(n(b.boxno));
        const cat = getItemProgressCategory(b, "book_rebox");
        if (cat === "issue") issue++;
        else if (cat === "pending") pending++;
        else processable++;
    });

    const percentProc = total ? Math.round((processable / total) * 100) : 0;

    strip.style.display = "block";
    if ($("stripLotTitle")) $("stripLotTitle").textContent = `${lot} (${project || "All Projects"}) — ${total.toLocaleString()} Books`;
    if ($("stripLotBadge")) $("stripLotBadge").textContent = issue > 0 ? `⚠️ ${issue} Issues` : `${percentProc}% Processable`;

    if ($("stripProcessable")) {
        $("stripProcessable").innerHTML = `🟢 ${processable.toLocaleString()} Processable`;
        $("stripProcessable").style.display = "inline-flex";
    }
    if ($("stripPending")) {
        $("stripPending").innerHTML = `⏳ ${pending.toLocaleString()} Pending`;
        $("stripPending").style.display = "inline-flex";
    }
    if ($("stripIssue")) {
        $("stripIssue").innerHTML = `⚠️ ${issue.toLocaleString()} Issues`;
        $("stripIssue").style.display = "inline-flex";
    }
    if ($("stripBoxes")) {
        $("stripBoxes").innerHTML = `🏷️ ${boxes.size.toLocaleString()} RB Boxes`;
        $("stripBoxes").style.display = "inline-flex";
    }
    if ($("stripLotPercentText")) {
        $("stripLotPercentText").textContent = `Distribution: ${percentProc}% Processable (${processable}/${total})`;
    }
}

function openSelectedLotCategory(category) {
    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);
    openLotBooksModal(project, lot, category, "book_rebox");
}

function openLotBooksModal(project, lot, category = "all", itemType = "all") {
    let sourcePool = [];
    if (itemType === "book_inv") {
        sourcePool = allBooks;
    } else if (itemType === "journal_inv") {
        sourcePool = allJournalBooks;
    } else if (itemType === "journal_rebox" || itemType === "journal") {
        sourcePool = allJournalReboxBooks;
    } else if (itemType === "book_rebox" || itemType === "book") {
        sourcePool = allReboxBooks;
    } else {
        sourcePool = [...allBooks, ...allJournalBooks, ...allReboxBooks, ...allJournalReboxBooks];
    }

    let rows = sourcePool.filter(b => {
        const matchesProj = !project || n(b.project).toLowerCase() === n(project).toLowerCase();
        const matchesLot = !lot || n(b.lotno).toLowerCase() === n(lot).toLowerCase();
        return matchesProj && matchesLot;
    });

    const isJournal = itemType === "journal_inv" || itemType === "journal_rebox" || itemType === "journal" || (rows.length > 0 && rows.every(r => (r._type === "journal" || r._module?.includes("journal"))));
    const unitName = isJournal ? "Journals" : "Books";
    let catTitle = `All ${unitName}`;
    let catIcon = isJournal ? "📰" : "📚";
    if (category === "processable") {
        rows = rows.filter(b => getItemProgressCategory(b, b._module || itemType) === "processable");
        catTitle = `Processable ${unitName}`;
        catIcon = "🟢";
    } else if (category === "pending") {
        rows = rows.filter(b => getItemProgressCategory(b, b._module || itemType) === "pending");
        catTitle = `Pending / Unboxed ${unitName}`;
        catIcon = "⏳";
    } else if (category === "issue") {
        rows = rows.filter(b => getItemProgressCategory(b, b._module || itemType) === "issue");
        catTitle = "Flagged Issues & Exceptions";
        catIcon = "⚠️";
    }

    const typeMeta = getItemModuleMeta(itemType);
    const stationLabel = (itemType && itemType !== "all") ? ` [${typeMeta.typeLabel}]` : "";
    const title = `${lot || "All Lots"} (${project || "All Projects"})${stationLabel} - ${catTitle}`;
    const sub = `${rows.length.toLocaleString()} ${unitName.toLowerCase()} in ${lot || "lot"}`;

    if ($("modalTitle")) $("modalTitle").textContent = title;
    if ($("modalHeaderIcon")) $("modalHeaderIcon").textContent = catIcon;
    if ($("modalSubtitle")) $("modalSubtitle").textContent = sub;

    currentModalContext = {
        source: "lot_item",
        type: category,
        itemType: itemType,
        title: title,
        subtitle: sub,
        icon: catIcon,
        allRows: rows,
        filteredRows: rows,
        renderedCount: 0,
        batchSize: 250,
        isRenderingAll: false
    };

    if ($("modalSearchInput")) $("modalSearchInput").value = "";
    if ($("modalSearchClearBtn")) $("modalSearchClearBtn").style.display = "none";
    if ($("modalFilterBadge")) $("modalFilterBadge").style.display = "none";

    renderModalBatch(0, currentModalContext.batchSize, false);

    const bodyWrap = $("modalBodyWrap");
    if (bodyWrap) bodyWrap.scrollTop = 0;

    $("statusModal").style.display = "flex";
}

function inspectLotInPipeline(project, lot, itemType = "book_rebox") {
    if (itemType === "book_inv") {
        window.location.href = `inventory.html?project=${encodeURIComponent(project)}&lot=${encodeURIComponent(lot)}`;
        return;
    }
    if (itemType === "journal_inv") {
        window.location.href = `journal-inventory.html?project=${encodeURIComponent(project)}&lot=${encodeURIComponent(lot)}`;
        return;
    }
    if (itemType === "journal_rebox" || itemType === "journal") {
        window.location.href = `journal-reboxing.html?project=${encodeURIComponent(project)}&lot=${encodeURIComponent(lot)}`;
        return;
    }

    // Default book_rebox
    if ($("reboxProjectSelect") && project) {
        $("reboxProjectSelect").value = project;
        loadReboxPipelineLots();
    }
    if ($("reboxLotSelect") && lot) {
        $("reboxLotSelect").value = lot;
        loadReboxPipelineBoxes();
    }
    updateReboxLotSummaryStrip();
    switchDashboardTab("reboxing");

    setTimeout(() => {
        $("reboxProjectSelect")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
}

function exportLotSummaryCSV() {
    const list = cachedLotsSummary.length ? cachedLotsSummary : computeLotsSummary();
    if (!list.length) {
        alert("No lot summary data available to export.");
        return;
    }

    const headers = [
        "Station / Module",
        "Project",
        "Lot Number",
        "Total Items",
        "Processable Items",
        "Processable Percent",
        "Pending Items",
        "Pending Percent",
        "Flagged Issues",
        "Issues Percent",
        "Assigned Boxes",
        "Status"
    ];

    const rows = list.map(l => [
        `"${(l.typeLabel || l.type || "").replace(/"/g, '""')}"`,
        `"${(l.project || "").replace(/"/g, '""')}"`,
        `"${(l.lotno || "").replace(/"/g, '""')}"`,
        l.total,
        l.processable,
        `${l.percentProcessable}%`,
        l.pending,
        `${l.percentPending}%`,
        l.issue,
        `${l.percentIssue}%`,
        l.boxesCount,
        `"${l.statusText}"`
    ]);

    const csvContent = [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n");
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadCsvBlob(csvContent, `wms_lot_status_summary_${dateStr}.csv`);
}

function exportSingleLotBooksCSV(project, lot, itemType = "all") {
    let sourcePool = [];
    if (itemType === "book_inv") sourcePool = allBooks;
    else if (itemType === "journal_inv") sourcePool = allJournalBooks;
    else if (itemType === "journal_rebox" || itemType === "journal") sourcePool = allJournalReboxBooks;
    else if (itemType === "book_rebox" || itemType === "book") sourcePool = allReboxBooks;
    else sourcePool = [...allBooks, ...allJournalBooks, ...allReboxBooks, ...allJournalReboxBooks];

    const items = sourcePool.filter(b => {
        const matchesProj = !project || n(b.project).toLowerCase() === n(project).toLowerCase();
        const matchesLot = !lot || n(b.lotno).toLowerCase() === n(lot).toLowerCase();
        return matchesProj && matchesLot;
    });

    if (!items.length) {
        alert(`No items found for ${lot} (${project}).`);
        return;
    }

    const isJournal = itemType.includes("journal") || items.every(r => r._type === "journal" || r._module?.includes("journal"));

    let headers, rows;
    if (isJournal) {
        headers = [
            "Module",
            "Order",
            "ISBN / Barcode",
            "Print ISSN",
            "Journal Name",
            "Volume",
            "Issues",
            "Parts",
            "Quantity Part",
            "Year",
            "Publisher",
            "Project",
            "Lot Number",
            "Box Number",
            "Front Cover Image (Client)",
            "Back Cover Image (Internal)",
            "Title Page Image (Client)",
            "Spine Image (Client)",
            "Edition Notice Image (Client)",
            "Category",
            "Status",
            "Hold Reasons",
            "Issue Reason",
            "Remarks",
            "Operator",
            "Timestamp",
            "Session ID"
        ];
        rows = items.map(b => {
            const cat = getItemProgressCategory(b, b._module || itemType);
            const modLabel = getItemModuleMeta(b._module || itemType).typeLabel;
            const j = extractFullJournalExportRecord(b);

            return [
                `"${modLabel}"`,
                `"${j.order.replace(/"/g, '""')}"`,
                `"${(b.isbn || "").replace(/"/g, '""')}"`,
                `"${j.issn.replace(/"/g, '""')}"`,
                `"${j.title.replace(/"/g, '""')}"`,
                `"${j.volume.replace(/"/g, '""')}"`,
                `"${j.issues.replace(/"/g, '""')}"`,
                `"${j.parts.replace(/"/g, '""')}"`,
                `"${j.qtyPart.replace(/"/g, '""')}"`,
                `"${j.year.replace(/"/g, '""')}"`,
                `"${j.publisher.replace(/"/g, '""')}"`,
                `"${(b.project || "").replace(/"/g, '""')}"`,
                `"${(b.lotno || "").replace(/"/g, '""')}"`,
                `"${(b.boxno || "").replace(/"/g, '""')}"`,
                `"${j.frontCoverImage.replace(/"/g, '""')}"`,
                `"${j.backCoverImage.replace(/"/g, '""')}"`,
                `"${j.titlePageImage.replace(/"/g, '""')}"`,
                `"${j.spineImage.replace(/"/g, '""')}"`,
                `"${j.editionNoticeImage.replace(/"/g, '""')}"`,
                `"${cat}"`,
                `"${(b.inventory_status || b.status || "").replace(/"/g, '""')}"`,
                `"${j.holdReasons.replace(/"/g, '""')}"`,
                `"${(b.issue_reason || "").replace(/"/g, '""')}"`,
                `"${j.cleanRemarks.replace(/"/g, '""')}"`,
                `"${(b.scanned_by || b.inventory_user || "").replace(/"/g, '""')}"`,
                `"${b.scanned_at || b.inventory_date || b.updated_at ? new Date(b.scanned_at || b.inventory_date || b.updated_at).toLocaleString() : ""}"`,
                `"${(b.session_id || "").replace(/"/g, '""')}"`
            ];
        });
    } else {
        headers = [
            "Module",
            "ISBN",
            "Title",
            "Physical Title",
            "Project",
            "Lot Number",
            "Box Number",
            "Category",
            "Status",
            "Issue Type",
            "Issue Reason",
            "Remarks",
            "Operator",
            "Timestamp"
        ];
        rows = items.map(b => {
            const cat = getItemProgressCategory(b, b._module || itemType);
            const modLabel = getItemModuleMeta(b._module || itemType).typeLabel;
            return [
                `"${modLabel}"`,
                `"${(b.isbn || "").replace(/"/g, '""')}"`,
                `"${(b.title || "").replace(/"/g, '""')}"`,
                `"${(b.physical_title || "").replace(/"/g, '""')}"`,
                `"${(b.project || "").replace(/"/g, '""')}"`,
                `"${(b.lotno || "").replace(/"/g, '""')}"`,
                `"${(b.boxno || "").replace(/"/g, '""')}"`,
                `"${cat}"`,
                `"${(b.inventory_status || b.status || "").replace(/"/g, '""')}"`,
                `"${(b.issue_type || "").replace(/"/g, '""')}"`,
                `"${(b.issue_reason || "").replace(/"/g, '""')}"`,
                `"${(b.remarks || "").replace(/"/g, '""')}"`,
                `"${(b.scanned_by || b.inventory_user || "").replace(/"/g, '""')}"`,
                `"${b.scanned_at || b.inventory_date || b.updated_at ? new Date(b.scanned_at || b.inventory_date || b.updated_at).toLocaleString() : ""}"`
            ];
        });
    }

    const csvContent = [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n");
    const dateStr = new Date().toISOString().slice(0, 10);
    const safeLot = (lot || "lot").replace(/[^a-zA-Z0-9_-]/g, "_");
    downloadCsvBlob(csvContent, `wms_${isJournal ? 'journals' : 'books'}_${safeLot}_${dateStr}.csv`);
}

function exportSelectedLotBooksCSV() {
    const project = n($("reboxProjectSelect")?.value);
    const lot = n($("reboxLotSelect")?.value);
    if (!lot) {
        alert("Please select a Lot from the dropdown first.");
        return;
    }
    exportSingleLotBooksCSV(project, lot);
}

function downloadCsvBlob(content, filename) {
    const blob = new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// Global exports for lot tracker
window.getReboxBookCategory = getReboxBookCategory;
window.computeLotsSummary = computeLotsSummary;
window.renderLotTracker = renderLotTracker;
window.onLotTrackerFilterChange = onLotTrackerFilterChange;
window.filterLotTrackerByStatus = filterLotTrackerByStatus;
window.filterReboxLotQuickTable = filterReboxLotQuickTable;
window.updateReboxLotSummaryStrip = updateReboxLotSummaryStrip;
window.openSelectedLotCategory = openSelectedLotCategory;
window.openLotBooksModal = openLotBooksModal;
window.inspectLotInPipeline = inspectLotInPipeline;
window.exportLotSummaryCSV = exportLotSummaryCSV;
window.exportSingleLotBooksCSV = exportSingleLotBooksCSV;
window.exportSelectedLotBooksCSV = exportSelectedLotBooksCSV;

// Core window exports for UI handlers
function logoutAdmin() {
    try {
        localStorage.removeItem("userName");
        localStorage.removeItem("username");
        localStorage.removeItem("role");
    } catch(e) {}
    window.location.replace("index.html");
}
window.logoutAdmin = logoutAdmin;
window.switchDashboardTab = switchDashboardTab;
window.toggleAdminSidebar = toggleAdminSidebar;
window.filterStaffRoster = filterStaffRoster;
window.setTimeAdjustmentPreset = setTimeAdjustmentPreset;
window.onCustomDateTimeInputChange = onCustomDateTimeInputChange;
window.applyCustomTimeRange = applyCustomTimeRange;
window.resetTimeAdjustment = resetTimeAdjustment;
window.getStaffPeriodMetrics = getStaffPeriodMetrics;
window.switchLeaderboardTimeframe = switchLeaderboardTimeframe;
window.switchLeaderboardStation = switchLeaderboardStation;
window.switchLeaderboardSortOrder = switchLeaderboardSortOrder;
window.changeStaffRosterSort = changeStaffRosterSort;
window.toggleRosterSort = toggleRosterSort;
window.renderStaffOutputLeaderboard = renderStaffOutputLeaderboard;
window.renderStaffRoster = renderStaffRoster;
window.loadDashboard = loadDashboard;
window.toggleAdminTheme = toggleAdminTheme;
window.openStatusList = openStatusList;
window.openReboxStatusList = openReboxStatusList;
window.closeStatusModal = closeStatusModal;

/* =========================================================
   ADMIN JOURNALS TAB (JOURNAL INVENTORY & JOURNAL REBOXING)
   ========================================================= */
let adminJournalSource = "journal_inv"; // 'journal_inv' | 'journal_rebox' | 'all'
let currentAdminJournalBoxItems = [];

function getAdminJournalPool() {
    const inv = Array.isArray(allJournalBooks) ? allJournalBooks : [];
    const reb = Array.isArray(allJournalReboxBooks) ? allJournalReboxBooks : [];
    if (adminJournalSource === "journal_rebox") return reb;
    if (adminJournalSource === "all") return [...inv, ...reb];
    return inv;
}

function classifyJournalRowStatus(row) {
    const st = n(row.inventory_status || row.status);
    const low = st.toLowerCase();
    if (!st || low === "pending") return "pending";
    if (low === "ok for scanning" || low === "processable") return "ok";
    return "hold";
}

function setAdminJournalSource(src) {
    adminJournalSource = (src === "journal_rebox" || src === "all") ? src : "journal_inv";
    const btns = [
        { id: "jSourceBtnInv", key: "journal_inv" },
        { id: "jSourceBtnRebox", key: "journal_rebox" },
        { id: "jSourceBtnAll", key: "all" }
    ];
    btns.forEach(b => {
        const el = $(b.id);
        if (!el) return;
        if (b.key === adminJournalSource) {
            el.style.background = "#059669";
            el.style.color = "#fff";
        } else {
            el.style.background = "transparent";
            el.style.color = "#475569";
        }
    });
    renderAdminJournalsTab();
}

function renderAdminJournalsTab() {
    const pool = getAdminJournalPool();
    let okCount = 0;
    let pendingCount = 0;
    let holdCount = 0;
    const boxSet = new Set();
    const lotSet = new Set();

    pool.forEach(r => {
        const cat = classifyJournalRowStatus(r);
        if (cat === "ok") okCount++;
        else if (cat === "hold") holdCount++;
        else pendingCount++;
        if (n(r.boxno)) boxSet.add(`${n(r.project)}||${n(r.lotno)}||${n(r.boxno)}`);
        if (n(r.lotno)) lotSet.add(`${n(r.project)}||${n(r.lotno)}`);
    });

    const total = pool.length;
    const okPct = total > 0 ? Math.round(((okCount + holdCount) / total) * 100) : 0;

    if ($("adminJournalTotalCount")) $("adminJournalTotalCount").textContent = total.toLocaleString();
    if ($("adminJournalTotalBoxesHint")) $("adminJournalTotalBoxesHint").textContent = `${boxSet.size.toLocaleString()} boxes across ${lotSet.size.toLocaleString()} lot(s)`;
    if ($("adminJournalOkCount")) $("adminJournalOkCount").textContent = okCount.toLocaleString();
    if ($("adminJournalOkPctHint")) $("adminJournalOkPctHint").textContent = `${okPct}% processed overall`;
    if ($("adminJournalPendingCount")) $("adminJournalPendingCount").textContent = pendingCount.toLocaleString();
    if ($("adminJournalPendingHint")) $("adminJournalPendingHint").textContent = pendingCount === 0 && total > 0 ? "All items processed!" : "Remaining to scan";
    if ($("adminJournalHoldsCount")) $("adminJournalHoldsCount").textContent = holdCount.toLocaleString();

    populateAdminJournalProjects();
    renderAdminJournalLotsTable();
}

function populateAdminJournalProjects() {
    const sel = $("adminJournalProjectSelect");
    if (!sel) return;
    const prev = sel.value;
    const pool = getAdminJournalPool();
    const projects = [...new Set(pool.map(r => n(r.project)).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

    sel.innerHTML = `<option value="">All Journal Projects (${projects.length})</option>`;
    projects.forEach(p => sel.add(new Option(p, p)));
    if (projects.includes(prev)) sel.value = prev;
    populateAdminJournalLots();
}

function onAdminJournalProjectChange() {
    populateAdminJournalLots();
}

function populateAdminJournalLots() {
    const sel = $("adminJournalLotSelect");
    if (!sel) return;
    const prev = sel.value;
    const proj = n($("adminJournalProjectSelect")?.value);
    const pool = getAdminJournalPool().filter(r => !proj || n(r.project) === proj);
    const lots = [...new Set(pool.map(r => n(r.lotno)).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

    sel.innerHTML = `<option value="">All Lots (${lots.length})</option>`;
    lots.forEach(l => sel.add(new Option(l, l)));
    if (lots.includes(prev)) sel.value = prev;
    populateAdminJournalBoxes();
}

function onAdminJournalLotChange() {
    populateAdminJournalBoxes();
}

function getClosedJournalBoxKeysSet() {
    const closedSet = new Set();
    (Array.isArray(allBoxes) ? allBoxes : []).forEach(b => {
        const st = n(b.status).toLowerCase();
        if (st === "completed" || st === "completed - missing book" || st === "endorsed" || st === "closed") {
            closedSet.add(`${n(b.project)}||${n(b.lotno)}||${n(b.boxno)}`);
        }
    });
    return closedSet;
}

function updateJournalLotSummaryStrip() {
    const strip = $("journalLotSummaryStrip");
    if (!strip) return;
    const proj = n($("adminJournalProjectSelect")?.value);
    const lot = n($("adminJournalLotSelect")?.value);
    if (!proj && !lot) {
        strip.style.display = "none";
        return;
    }

    const pool = getAdminJournalPool().filter(r =>
        (!proj || n(r.project) === proj) &&
        (!lot || n(r.lotno) === lot)
    );
    if (!pool.length) {
        strip.style.display = "none";
        return;
    }

    const closedBoxSet = getClosedJournalBoxKeysSet();
    let ok = 0, pending = 0, holds = 0;
    const boxStats = new Map();
    pool.forEach(r => {
        const cat = classifyJournalRowStatus(r);
        if (cat === "ok") ok++;
        else if (cat === "hold") holds++;
        else pending++;
        const bx = n(r.boxno);
        if (bx) {
            const k = `${n(r.project)}||${n(r.lotno)}||${bx}`;
            if (!boxStats.has(k)) boxStats.set(k, { total: 0, pending: 0 });
            const bs = boxStats.get(k);
            bs.total++;
            if (cat === "pending") bs.pending++;
        }
    });

    let finishedBoxes = 0;
    boxStats.forEach((bs) => {
        if (bs.total > 0 && bs.pending === 0) finishedBoxes++;
    });

    const total = pool.length;
    const done = ok + holds;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;

    strip.style.display = "block";
    if ($("jStripLotTitle")) $("jStripLotTitle").textContent = lot ? `${lot}${proj ? " — " + proj : ""}` : proj;
    if ($("jStripLotBadge")) $("jStripLotBadge").textContent = `${finishedBoxes} / ${boxStats.size} Boxes Done`;
    if ($("jStripOk")) $("jStripOk").textContent = `✅ ${ok.toLocaleString()} OK`;
    if ($("jStripPending")) $("jStripPending").textContent = `⏳ ${pending.toLocaleString()} Pending`;
    if ($("jStripHolds")) $("jStripHolds").textContent = `🛑 ${holds.toLocaleString()} Holds`;
    if ($("jStripBoxes")) $("jStripBoxes").textContent = `📦 ${finishedBoxes.toLocaleString()} Finished Boxes`;
    if ($("jStripPercentText")) $("jStripPercentText").textContent = `Completion: ${pct}% (${done.toLocaleString()} / ${total.toLocaleString()})`;
}

function exportSelectedJournalLotCSV() {
    const proj = n($("adminJournalProjectSelect")?.value);
    const lot = n($("adminJournalLotSelect")?.value);
    exportAdminJournalsCSV("all", proj, lot);
}

function populateAdminJournalBoxes() {
    const sel = $("adminJournalBoxSelect");
    if (!sel) return;
    const prev = sel.value;
    const proj = n($("adminJournalProjectSelect")?.value);
    const lot = n($("adminJournalLotSelect")?.value);
    const q = n($("adminJournalBoxSearchInput")?.value).toLowerCase();
    const closedBoxSet = getClosedJournalBoxKeysSet();

    updateJournalLotSummaryStrip();

    const pool = getAdminJournalPool().filter(r => {
        if (proj && n(r.project) !== proj) return false;
        if (lot && n(r.lotno) !== lot) return false;
        const bx = n(r.boxno);
        if (!bx) return false;
        if (q && !bx.toLowerCase().includes(q)) return false;
        return true;
    });

    const boxMap = new Map();
    pool.forEach(r => {
        const key = `${n(r.project)}||${n(r.lotno)}||${n(r.boxno)}`;
        if (!boxMap.has(key)) {
            boxMap.set(key, {
                project: n(r.project),
                lotno: n(r.lotno),
                boxno: n(r.boxno),
                count: 0,
                ok: 0,
                holds: 0,
                pending: 0,
                latestTs: 0
            });
        }
        const entry = boxMap.get(key);
        entry.count++;
        const cat = classifyJournalRowStatus(r);
        if (cat === "ok") entry.ok++;
        else if (cat === "hold") entry.holds++;
        else entry.pending++;

        const tsRaw = r.inventory_date || r.scanned_at || r.updated_at;
        if (tsRaw) {
            const ms = new Date(tsRaw).getTime();
            if (!isNaN(ms) && ms > entry.latestTs) entry.latestTs = ms;
        }
    });

    // ONLY TRULY FINISHED / COMPLETED BOXES (100% scanned: count > 0 AND 0 pending items)
    const finishedBoxes = Array.from(boxMap.values()).filter(b => b.count > 0 && b.pending === 0);

    // Sort: latest finished box at the TOP (latest completion timestamp DESC, tie-break boxno DESC)
    finishedBoxes.sort((a, b) => {
        if (b.latestTs !== a.latestTs) return b.latestTs - a.latestTs;
        return b.boxno.localeCompare(a.boxno, undefined, { numeric: true, sensitivity: "base" });
    });

    sel.innerHTML = `<option value="">Select Finished Box (${finishedBoxes.length} finished)</option>`;
    finishedBoxes.forEach(b => {
        const val = `${b.project}||${b.lotno}||${b.boxno}`;
        const holdTag = b.holds > 0 ? ` • ${b.holds} Hold` : "";
        const label = `✅ Box ${b.boxno} — ${b.lotno} (${b.count} journal${b.count === 1 ? "" : "s"}${holdTag})`;
        sel.add(new Option(label, val));
    });

    if (prev && Array.from(sel.options).some(o => o.value === prev)) {
        sel.value = prev;
    }
}

function viewSelectedAdminJournalBox() {
    const val = n($("adminJournalBoxSelect")?.value);
    const emptyEl = $("adminJournalBoxEmptyState");
    const detailsEl = $("adminJournalBoxDetails");
    if (!val) {
        if (emptyEl) emptyEl.style.display = "block";
        if (detailsEl) detailsEl.style.display = "none";
        currentAdminJournalBoxItems = [];
        return;
    }

    const [proj, lot, boxno] = val.split("||");
    const items = getAdminJournalPool().filter(
        r => n(r.project) === proj && n(r.lotno) === lot && n(r.boxno) === boxno
    );
    currentAdminJournalBoxItems = items;
    lastActivePipelineBoxType = "journal";

    if (emptyEl) emptyEl.style.display = "none";
    if (detailsEl) detailsEl.style.display = "block";

    const total = items.length;
    let okCount = 0;
    let holds = 0;
    items.forEach(r => {
        const c = classifyJournalRowStatus(r);
        if (c === "ok") okCount++;
        else if (c === "hold") holds++;
    });
    const done = okCount + holds;
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

    const latestRec = items.slice().sort((a, b) =>
        new Date(b.inventory_date || b.scanned_at || b.updated_at || 0) -
        new Date(a.inventory_date || a.scanned_at || a.updated_at || 0)
    )[0];
    const operatorName = n(latestRec?.inventory_user || latestRec?.scanned_by) || "—";
    const tsVal = latestRec?.inventory_date || latestRec?.scanned_at || latestRec?.updated_at;
    const completedAt = tsVal ? new Date(tsVal).toLocaleString() : "—";

    if ($("adminJournalBoxTitle")) $("adminJournalBoxTitle").textContent = `JOURNAL BOX ${boxno}`;
    if ($("adminJournalDetailProject")) $("adminJournalDetailProject").textContent = proj || "—";
    if ($("adminJournalDetailLot")) $("adminJournalDetailLot").textContent = lot || "—";
    if ($("adminJournalDetailBox")) $("adminJournalDetailBox").textContent = boxno || "—";
    if ($("adminJournalDetailExpected")) $("adminJournalDetailExpected").textContent = total.toLocaleString();
    if ($("adminJournalDetailScanned")) $("adminJournalDetailScanned").textContent = okCount.toLocaleString();
    if ($("adminJournalDetailRemaining")) $("adminJournalDetailRemaining").textContent = holds.toLocaleString();
    if ($("adminJournalDetailPercent")) $("adminJournalDetailPercent").textContent = `${pct}% (${done}/${total})`;
    if ($("adminJournalDetailProgress")) $("adminJournalDetailProgress").style.width = `${pct}%`;
    if ($("adminJournalDetailScanner")) $("adminJournalDetailScanner").textContent = operatorName;
    if ($("adminJournalDetailScannedAt")) $("adminJournalDetailScannedAt").textContent = completedAt;
    if ($("adminJournalDetailCount")) $("adminJournalDetailCount").textContent = total.toLocaleString();

    const badge = $("adminJournalBoxStatusBadge");
    if (badge) {
        if (done < total) {
            badge.textContent = `⏳ Ongoing (${done}/${total})`;
            badge.style.background = "#e0f2fe";
            badge.style.color = "#0369a1";
        } else if (holds > 0) {
            badge.textContent = `Completed (${holds} Hold${holds === 1 ? "" : "s"})`;
            badge.style.background = "#fef3c7";
            badge.style.color = "#92400e";
        } else {
            badge.textContent = "✅ Completed";
            badge.style.background = "#d1fae5";
            badge.style.color = "#065f46";
        }
    }

    const tbody = $("adminJournalBoxTableBody");
    if (tbody) {
        tbody.innerHTML = items.map((r, idx) => {
            const st = n(r.inventory_status || r.status) || "Pending";
            const cat = classifyJournalRowStatus(r);
            const pillStyle = cat === "ok"
                ? "background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;"
                : (cat === "hold"
                    ? "background:#fef2f2;color:#991b1b;border:1px solid #fecaca;"
                    : "background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;");
            return `
                <tr>
                    <td>${idx + 1}</td>
                    <td style="font-family:monospace;font-weight:700;">${escapeHtml(r.isbn || "—")}</td>
                    <td style="font-family:monospace;">${escapeHtml(r.issn || "—")}</td>
                    <td>${escapeHtml(r.title || "—")}</td>
                    <td><span style="padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;${pillStyle}">${escapeHtml(st)}</span></td>
                </tr>
            `;
        }).join("");
    }
}

async function syncJournalPipeline(triggerBtn) {
    const syncBtns = document.querySelectorAll("#journalHeaderSyncBtn, #journalInlineSyncBtn");
    syncBtns.forEach(b => {
        b.disabled = true;
        const ic = b.querySelector(".sync-icon");
        if (ic) ic.classList.add("rebox-spinning");
    });
    if (triggerBtn) {
        triggerBtn.disabled = true;
        const ic = triggerBtn.querySelector(".sync-icon");
        if (ic) ic.classList.add("rebox-spinning");
    }

    try {
        const [journalBooks, journalReboxBooks, boxes] = await Promise.all([
            safeFetchRows("journal_packing_list", JOURNAL_INV_ADMIN_COLS, "*"),
            safeFetchRows("journal_rebox_packing_list", JOURNAL_REBOX_ADMIN_COLS, "*"),
            safeFetchRows("box_status", "project,lotno,boxno,status,expected,scanned,remaining,updated_at")
        ]);

        if (journalBooks) allJournalBooks = journalBooks.map(b => ({ ...b, _module: "journal_inv", _type: "journal" }));
        if (journalReboxBooks) allJournalReboxBooks = journalReboxBooks.map(b => ({ ...b, _module: "journal_rebox", _type: "journal" }));
        if (boxes) allBoxes = boxes;

        renderAdminJournalsTab();
        if (n($("adminJournalBoxSelect")?.value)) {
            viewSelectedAdminJournalBox();
        }

        if (triggerBtn) {
            const origHtml = triggerBtn.innerHTML;
            triggerBtn.innerHTML = `<span>✅</span> <span>Synced!</span>`;
            setTimeout(() => { triggerBtn.innerHTML = origHtml; }, 1800);
        }
    } catch (err) {
        console.error("Sync journal pipeline error:", err);
        alert("Failed to sync finished journal boxes: " + (err.message || err));
    } finally {
        syncBtns.forEach(b => {
            b.disabled = false;
            const ic = b.querySelector(".sync-icon");
            if (ic) ic.classList.remove("rebox-spinning");
        });
        if (triggerBtn) {
            triggerBtn.disabled = false;
            const ic = triggerBtn.querySelector(".sync-icon");
            if (ic) ic.classList.remove("rebox-spinning");
        }
    }
}

function renderAdminJournalLotsTable() {
    const tbody = $("adminJournalLotTableBody");
    if (!tbody) return;
    const pool = getAdminJournalPool();
    if (!pool.length) {
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:28px;color:#64748b;font-weight:700;">No journal records found for the selected view.</td></tr>`;
        return;
    }

    const map = new Map();
    pool.forEach(r => {
        const station = r._module === "journal_rebox" ? "Journal Rebox" : "Journal Inventory";
        const key = `${station}||${n(r.project)}||${n(r.lotno)}`;
        if (!map.has(key)) {
            map.set(key, { station, project: n(r.project), lotno: n(r.lotno), boxes: new Set(), total: 0, ok: 0, pending: 0, holds: 0 });
        }
        const g = map.get(key);
        g.total++;
        if (n(r.boxno)) g.boxes.add(n(r.boxno));
        const cat = classifyJournalRowStatus(r);
        if (cat === "ok") g.ok++;
        else if (cat === "hold") g.holds++;
        else g.pending++;
    });

    const groups = Array.from(map.values()).sort((a, b) =>
        a.project.localeCompare(b.project) || a.lotno.localeCompare(b.lotno, undefined, { numeric: true })
    );

    tbody.innerHTML = groups.map(g => {
        const done = g.ok + g.holds;
        const pct = g.total > 0 ? Math.round((done / g.total) * 100) : 0;
        const safeProj = g.project.replace(/'/g, "\\'");
        const safeLot = g.lotno.replace(/'/g, "\\'");
        return `
            <tr>
                <td><span class="lot-pill" style="background:#ecfdf5;color:#065f46;border-color:#a7f3d0;">${escapeHtml(g.station)}</span></td>
                <td style="font-weight:700;">${escapeHtml(g.project || "—")}</td>
                <td style="font-family:monospace;font-weight:700;">${escapeHtml(g.lotno || "—")}</td>
                <td>${g.boxes.size.toLocaleString()}</td>
                <td style="font-weight:800;">${g.total.toLocaleString()}</td>
                <td style="color:#059669;font-weight:800;">${g.ok.toLocaleString()}</td>
                <td style="color:#d97706;font-weight:800;">${g.pending.toLocaleString()}</td>
                <td style="color:#dc2626;font-weight:800;">${g.holds.toLocaleString()}</td>
                <td>
                    <div style="display:flex;align-items:center;gap:8px;">
                        <div class="lot-progress-bar">
                            <div class="lot-progress-fill-processable" style="width:${g.total ? (g.ok / g.total) * 100 : 0}%"></div>
                            <div class="lot-progress-fill-issue" style="width:${g.total ? (g.holds / g.total) * 100 : 0}%"></div>
                            <div class="lot-progress-fill-pending" style="width:${g.total ? (g.pending / g.total) * 100 : 0}%"></div>
                        </div>
                        <strong style="font-size:12px;">${pct}%</strong>
                    </div>
                </td>
                <td style="text-align:right;">
                    <button type="button" onclick="exportAdminJournalsCSV('all','${safeProj}','${safeLot}')" class="quick-export-badge">⬇️ CSV</button>
                </td>
            </tr>
        `;
    }).join("");
}

function extractAdminJournalBoxIsbns() {
    if (!currentAdminJournalBoxItems.length) {
        alert("Please select a Journal Box first.");
        return;
    }
    const isbns = currentAdminJournalBoxItems.map(r => n(r.isbn)).filter(Boolean);
    const modal = $("extractIsbnModal");
    const ta = $("extractedIsbnTextarea");
    const countEl = $("extractIsbnCount");
    const subEl = $("extractIsbnModalSubtitle");
    const fb = $("extractIsbnCopyFeedback");
    if (ta) ta.value = isbns.join("\n");
    if (countEl) countEl.textContent = isbns.length.toLocaleString();
    if (subEl) subEl.textContent = `Journal Box ${n($("adminJournalDetailBox")?.textContent)} (${n($("adminJournalDetailLot")?.textContent)})`;
    if (fb) fb.style.display = "none";
    if (modal) modal.style.display = "flex";
}

async function copyAdminJournalBoxIsbns() {
    if (!currentAdminJournalBoxItems.length) {
        alert("Please select a Journal Box first.");
        return;
    }
    const text = currentAdminJournalBoxItems.map(r => n(r.isbn)).filter(Boolean).join("\n");
    try {
        await navigator.clipboard.writeText(text);
        if ($("copyJournalIsbnIcon")) $("copyJournalIsbnIcon").textContent = "✅";
        if ($("copyJournalIsbnText")) $("copyJournalIsbnText").textContent = "Copied!";
        setTimeout(() => {
            if ($("copyJournalIsbnIcon")) $("copyJournalIsbnIcon").textContent = "📋";
            if ($("copyJournalIsbnText")) $("copyJournalIsbnText").textContent = "Copy";
        }, 2000);
    } catch (e) {
        extractAdminJournalBoxIsbns();
    }
}

async function refreshAdminJournals() {
    const icon = $("adminJournalSyncIcon");
    if (icon) icon.classList.add("rebox-spinning");
    try {
        const [journalBooks, journalReboxBooks] = await Promise.all([
            safeFetchRows("journal_packing_list", JOURNAL_INV_ADMIN_COLS, "*"),
            safeFetchRows("journal_rebox_packing_list", JOURNAL_REBOX_ADMIN_COLS, "*")
        ]);
        allJournalBooks = (journalBooks || []).map(b => ({ ...b, _module: "journal_inv", _type: "journal" }));
        allJournalReboxBooks = (journalReboxBooks || []).map(b => ({ ...b, _module: "journal_rebox", _type: "journal" }));
        renderAdminJournalsTab();
    } catch (e) {
        console.error("Failed syncing journals:", e);
    } finally {
        if (icon) icon.classList.remove("rebox-spinning");
    }
}

function exportAdminJournalsCSV(filterMode = "all", projFilter = "", lotFilter = "") {
    let rows = getAdminJournalPool();
    if (projFilter) rows = rows.filter(r => n(r.project) === projFilter);
    if (lotFilter) rows = rows.filter(r => n(r.lotno) === lotFilter);
    if (filterMode === "ok") rows = rows.filter(r => classifyJournalRowStatus(r) === "ok");
    else if (filterMode === "pending") rows = rows.filter(r => classifyJournalRowStatus(r) === "pending");
    else if (filterMode === "holds") rows = rows.filter(r => classifyJournalRowStatus(r) === "hold");

    if (!rows.length) {
        alert("No journal records to export for this selection.");
        return;
    }

    const headers = [
        "Station", "Project", "Lot No.", "Box No.", "Order", "ISBN",
        "Print ISSN", "Title", "Publisher", "Publication Year",
        "Volume", "Issues", "Parts", "Quantity Part",
        "Front Cover Image (Client)", "Back Cover Image (Internal)",
        "Title Page Image (Client)", "Spine Image (Client)", "Edition Notice Image (Client)",
        "Status", "Hold / Issue Type", "Issue Reason", "Remarks",
        "Operator", "Updated At", "Session ID"
    ];
    const lines = [headers.join(",")];
    rows.forEach(r => {
        const j = extractFullJournalExportRecord(r);
        const vals = [
            r._module === "journal_rebox" ? "Journal Rebox" : "Journal Inventory",
            n(r.project), n(r.lotno), n(r.boxno), j.order, n(r.isbn),
            j.issn, j.title, j.publisher, j.year,
            j.volume, j.issues, j.parts, j.qtyPart,
            j.frontCoverImage, j.backCoverImage, j.titlePageImage, j.spineImage, j.editionNoticeImage,
            n(r.inventory_status || r.status) || "Pending",
            j.holdReasons, n(r.issue_reason), j.cleanRemarks,
            n(r.inventory_user || r.scanned_by),
            n(r.inventory_date || r.scanned_at || r.updated_at),
            n(r.session_id)
        ];
        lines.push(vals.map(v => `"${String(v).replace(/"/g, '""')}"`).join(","));
    });

    const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `journals_${adminJournalSource}_${filterMode}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

window.setAdminJournalSource = setAdminJournalSource;
window.renderAdminJournalsTab = renderAdminJournalsTab;
window.onAdminJournalProjectChange = onAdminJournalProjectChange;
window.onAdminJournalLotChange = onAdminJournalLotChange;
window.populateAdminJournalBoxes = populateAdminJournalBoxes;
window.viewSelectedAdminJournalBox = viewSelectedAdminJournalBox;
window.extractAdminJournalBoxIsbns = extractAdminJournalBoxIsbns;
window.copyAdminJournalBoxIsbns = copyAdminJournalBoxIsbns;
window.refreshAdminJournals = refreshAdminJournals;
window.syncJournalPipeline = syncJournalPipeline;
window.exportSelectedJournalLotCSV = exportSelectedJournalLotCSV;
window.exportAdminJournalsCSV = exportAdminJournalsCSV;

/* =========================================================
   ADMIN JOURNAL QA REPORT & EXPORT (WHO QA'D & WHEN TIME QA)
   ========================================================= */
let adminJournalQaRows = [];
let adminJournalQaFiltered = [];

const ADMIN_QA_YN_COLS = [
    { col: "O", key: "front_cover_image" },
    { col: "P", key: "back_cover_image" },
    { col: "Q", key: "title_page_image" },
    { col: "R", key: "spine_image" },
    { col: "S", key: "edition_notice_image" },
    { col: "T", key: "box_a_image" },
    { col: "U", key: "box_b_image" }
];

function parseAdminQaCheck(val) {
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

function normAdminQaYN(val) {
    return parseAdminQaCheck(val).dbValue;
}

function calcAdminQaStatus(row) {
    const states = ADMIN_QA_YN_COLS.map(c => parseAdminQaCheck(row[c.key]).state);
    if (states.some(s => s === "")) return "For QA";
    if (states.some(s => s === "FAIL")) return "QA FAILED";
    return "QA PASSED";
}

function formatQaDateParts(isoStr) {
    if (!isoStr) return { date: "", time: "", full: "" };
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return { date: String(isoStr), time: "", full: String(isoStr) };
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const dateStr = `${yyyy}-${mm}-${dd}`;
    const timeStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
    return { date: dateStr, time: timeStr, full: `${dateStr} ${timeStr}` };
}

function openAdminJournalQaReport() {
    const modal = $("adminJournalQaModal");
    if (modal) modal.style.display = "flex";
    loadAdminJournalQaData();
}

function closeAdminJournalQaReport() {
    const modal = $("adminJournalQaModal");
    if (modal) modal.style.display = "none";
}

async function loadAdminJournalQaData() {
    const tbody = $("adminQaReportTableBody");
    const strip = $("adminQaSummaryStrip");
    if (strip) strip.textContent = "⏳ Loading Journal QA records from journal_qa_list...";
    if (tbody) tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:24px;color:#64748b;font-weight:700;">⏳ Loading Journal QA records...</td></tr>`;

    try {
        const CHUNK = 1000;
        let offset = 0;
        let rows = [];
        while (true) {
            const { data, error } = await sb
                .from("journal_qa_list")
                .select("*")
                .order("id", { ascending: true })
                .range(offset, offset + CHUNK - 1);
            if (error) throw error;
            const batch = data || [];
            rows = rows.concat(batch);
            if (batch.length < CHUNK) break;
            offset += CHUNK;
        }

        adminJournalQaRows = rows.map(r => ({ ...r, _computed_qa_status: calcAdminQaStatus(r) }));

        // Populate Project, Lot, and QA Operator dropdowns
        const projSel = $("adminQaProjectFilter");
        const prevProj = projSel ? projSel.value : "";
        const projects = [...new Set(adminJournalQaRows.map(r => n(r.project)).filter(Boolean))].sort();
        if (projSel) {
            projSel.innerHTML = `<option value="">All Projects (${projects.length})</option>` +
                projects.map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join("");
            if (projects.includes(prevProj)) projSel.value = prevProj;
        }

        const lotSel = $("adminQaLotFilter");
        const prevLot = lotSel ? lotSel.value : "";
        const lots = [...new Set(adminJournalQaRows.map(r => n(r.lotno)).filter(Boolean))].sort();
        if (lotSel) {
            lotSel.innerHTML = `<option value="">All Lots (${lots.length})</option>` +
                lots.map(l => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join("");
            if (lots.includes(prevLot)) lotSel.value = prevLot;
        }

        const opSel = $("adminQaOperatorFilter");
        const prevOp = opSel ? opSel.value : "";
        const ops = [...new Set(adminJournalQaRows.map(r => n(r.qa_by)).filter(Boolean))].sort();
        if (opSel) {
            opSel.innerHTML = `<option value="">All QA Operators (${ops.length})</option>` +
                ops.map(o => `<option value="${escapeHtml(o)}">👤 ${escapeHtml(o)}</option>`).join("");
            if (ops.includes(prevOp)) opSel.value = prevOp;
        }

        renderAdminQaReportTable();
    } catch (err) {
        console.error("ADMIN QA REPORT ERROR:", err);
        const msg = String(err?.message || err);
        if (strip) strip.innerHTML = `<span style="color:#dc2626;">❌ Error: ${escapeHtml(msg)}</span>`;
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:24px;color:#dc2626;font-weight:700;">Could not load <code>journal_qa_list</code>: ${escapeHtml(msg)}</td></tr>`;
        }
    }
}

function renderAdminQaReportTable() {
    const projF = n($("adminQaProjectFilter")?.value);
    const lotF = n($("adminQaLotFilter")?.value);
    const statusF = n($("adminQaStatusFilter")?.value);
    const opF = n($("adminQaOperatorFilter")?.value);
    const q = n($("adminQaSearchInput")?.value).toLowerCase();

    adminJournalQaFiltered = adminJournalQaRows.filter(r => {
        if (projF && n(r.project) !== projF) return false;
        if (lotF && n(r.lotno) !== lotF) return false;
        if (statusF && r._computed_qa_status !== statusF) return false;
        if (opF && n(r.qa_by) !== opF) return false;
        if (q) {
            const hay = [r.project, r.lotno, r.boxno, r.isbn, r.issn, r.title, r.publisher, r.qa_by, r.qa_remarks, r._computed_qa_status].join(" ").toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    let cntForQa = 0, cntPass = 0, cntFail = 0;
    const opCounts = new Map();
    adminJournalQaFiltered.forEach(r => {
        if (r._computed_qa_status === "QA PASSED") cntPass++;
        else if (r._computed_qa_status === "QA FAILED") cntFail++;
        else cntForQa++;
        const who = n(r.qa_by);
        if (who) opCounts.set(who, (opCounts.get(who) || 0) + 1);
    });

    const strip = $("adminQaSummaryStrip");
    if (strip) {
        strip.innerHTML = `
            <span>Total: <strong>${adminJournalQaFiltered.length.toLocaleString()}</strong></span>
            <span style="color:#d97706;">⏳ For QA: <strong>${cntForQa.toLocaleString()}</strong></span>
            <span style="color:#059669;">✅ Passed: <strong>${cntPass.toLocaleString()}</strong></span>
            <span style="color:#dc2626;">❌ Failed: <strong>${cntFail.toLocaleString()}</strong></span>
        `;
    }

    const opWrap = $("adminQaOperatorSummary");
    if (opWrap) {
        if (opCounts.size === 0) {
            opWrap.innerHTML = "";
        } else {
            opWrap.innerHTML = Array.from(opCounts.entries())
                .sort((a, b) => b[1] - a[1])
                .slice(0, 6)
                .map(([who, c]) => `<span class="modal-filter-pill" style="background:#f3e8ff;color:#6b21a8;">👤 ${escapeHtml(who)}: ${c}</span>`)
                .join("");
        }
    }

    const tbody = $("adminQaReportTableBody");
    if (!tbody) return;
    if (!adminJournalQaFiltered.length) {
        tbody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:24px;color:#64748b;font-weight:700;">No Journal QA records match the selected filters.</td></tr>`;
        return;
    }

    const previewSlice = adminJournalQaFiltered.slice(0, 500);
    tbody.innerHTML = previewSlice.map((r, idx) => {
        const st = r._computed_qa_status;
        const stStyle = st === "QA PASSED"
            ? "background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;"
            : (st === "QA FAILED"
                ? "background:#fef2f2;color:#991b1b;border:1px solid #fecaca;"
                : "background:#fffbeb;color:#92400e;border:1px solid #fde68a;");
        const ynSummary = ADMIN_QA_YN_COLS.map(c => {
            const p = parseAdminQaCheck(r[c.key]);
            if (p.state === "OK") return `<span style="color:#059669;font-weight:800;">${c.col}:OK</span>`;
            if (p.state === "FAIL") {
                const tip = p.note ? `Fail: ${p.note}` : "Fail";
                return `<span style="color:#dc2626;font-weight:900;cursor:help;" title="${escapeHtml(tip)}">${c.col}:Fail</span>`;
            }
            return `<span style="color:#94a3b8;">${c.col}:-</span>`;
        }).join(" ");
        const dt = formatQaDateParts(r.qa_at);

        return `
            <tr>
                <td>${idx + 1}</td>
                <td><span style="padding:2px 8px;border-radius:10px;font-size:11px;font-weight:800;white-space:nowrap;${stStyle}">${escapeHtml(st)}</span></td>
                <td style="font-weight:700;white-space:nowrap;">${escapeHtml(n(r.project) || "—")}</td>
                <td style="font-family:monospace;white-space:nowrap;">${escapeHtml(r.lotno)} / Box ${escapeHtml(r.boxno)}</td>
                <td style="font-family:monospace;font-weight:700;white-space:nowrap;">${escapeHtml(r.isbn)}</td>
                <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(r.title)}">${escapeHtml(r.title)}</td>
                <td style="font-family:monospace;font-size:10.5px;white-space:nowrap;">${ynSummary}</td>
                <td style="font-weight:800;color:#5b21b6;white-space:nowrap;">${escapeHtml(n(r.qa_by) || "—")}</td>
                <td style="font-family:monospace;font-size:11px;white-space:nowrap;">${escapeHtml(dt.full || "—")}</td>
                <td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(n(r.qa_remarks))}">${escapeHtml(n(r.qa_remarks) || "—")}</td>
                <td style="text-align:right;white-space:nowrap;">
                    ${st !== "For QA"
                        ? `<button type="button" onclick="adminResetJournalQaRow(${r.id})" style="background:#fff1f2;color:#be123c;border:1px solid #fecdd3;border-radius:7px;padding:3px 9px;font-size:11px;font-weight:800;cursor:pointer;" title="Reset QA back to For QA (clear O–U)">🔄 Reset</button>`
                        : `<span style="color:#94a3b8;font-size:11px;font-weight:600;">—</span>`}
                </td>
            </tr>
        `;
    }).join("") + (adminJournalQaFiltered.length > 500
        ? `<tr><td colspan="11" style="text-align:center;padding:10px;color:#475569;font-weight:700;background:#f8fafc;">Showing first 500 of ${adminJournalQaFiltered.length.toLocaleString()} rows in preview — Export Excel/CSV downloads ALL ${adminJournalQaFiltered.length.toLocaleString()} rows.</td></tr>`
        : "");
}

function exportAdminJournalQaReport(format = "xlsx") {
    const rows = adminJournalQaFiltered.length > 0 ? adminJournalQaFiltered : adminJournalQaRows;
    if (!rows.length) {
        alert("No Journal QA records available to export.");
        return;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `journal_qa_report_${stamp}.${format === "xlsx" ? "xlsx" : "csv"}`;

    const exportData = rows.map(r => {
        const dt = formatQaDateParts(r.qa_at);
        return {
            "Project": n(r.project),
            "Lot No.": n(r.lotno),
            "Box No.": n(r.boxno),
            "ISBN": n(r.isbn),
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
            "Front Cover Image (Client)": normAdminQaYN(r.front_cover_image),
            "Back Cover Image (Internal)": normAdminQaYN(r.back_cover_image),
            "Title Page Image (Client)": normAdminQaYN(r.title_page_image),
            "Spine Image (Client)": normAdminQaYN(r.spine_image),
            "Edition Notice Image (Client)": normAdminQaYN(r.edition_notice_image),
            "Box A Image (Internal)": normAdminQaYN(r.box_a_image),
            "Box B Image (Internal)": normAdminQaYN(r.box_b_image),
            "QA STATUS": calcAdminQaStatus(r),
            "QA By": n(r.qa_by),
            "QA Date": dt.date,
            "QA Time": dt.time,
            "QA Date & Time": dt.full,
            "QA Remarks": n(r.qa_remarks)
        };
    });

    if (format === "xlsx" && typeof XLSX !== "undefined") {
        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Journal QA Report");
        XLSX.writeFile(wb, fileName);
    } else {
        const headers = Object.keys(exportData[0]);
        const csvLines = [
            headers.map(h => `"${h.replace(/"/g, '""')}"`).join(","),
            ...exportData.map(row => headers.map(h => `"${String(row[h] ?? "").replace(/"/g, '""')}"`).join(","))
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

async function adminResetJournalQaRow(id) {
    const rec = adminJournalQaRows.find(r => r.id === id);
    if (!rec) return;
    if (!confirm(`🔄 Reset QA for ISBN ${rec.isbn} (${rec.title}) back to 'For QA'?\n\nColumns O–U, QA By, QA Time, and QA Remarks will be cleared.`)) {
        return;
    }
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
        const { error } = await sb.from("journal_qa_list").update(resetPayload).eq("id", id);
        if (error) throw error;
        Object.assign(rec, resetPayload, { _computed_qa_status: "For QA" });
        renderAdminQaReportTable();
    } catch (err) {
        alert("Failed to reset QA row: " + (err.message || err));
    }
}

window.openAdminJournalQaReport = openAdminJournalQaReport;
window.closeAdminJournalQaReport = closeAdminJournalQaReport;
window.loadAdminJournalQaData = loadAdminJournalQaData;
window.renderAdminQaReportTable = renderAdminQaReportTable;
window.exportAdminJournalQaReport = exportAdminJournalQaReport;
window.adminResetJournalQaRow = adminResetJournalQaRow;

/* =========================================================
   JOURNAL INVENTORY BOX NUMBER CHANGER (ADMIN DASHBOARD)
   ========================================================= */
let jBoxChangeRowsCache = [];

function showJBoxChangeStatus(html, type = "") {
    const box = $("jBoxChangeStatusBox");
    if (!box) return;
    box.innerHTML = html;
    box.style.display = "block";
    if (type === "ok") {
        box.style.background = "#ecfdf5";
        box.style.border = "1px solid #6ee7b7";
        box.style.color = "#065f46";
    } else if (type === "bad") {
        box.style.background = "#fff1f2";
        box.style.border = "1px solid #fda4af";
        box.style.color = "#9f1239";
    } else {
        box.style.background = "#eff6ff";
        box.style.border = "1px solid #93c5fd";
        box.style.color = "#1e40af";
    }
}

async function searchJournalForBoxChange() {
    const rawTerm = n($("jBoxChangeSearchInput")?.value);
    const resultsEl = $("jBoxChangeResults");
    if (!rawTerm) {
        showJBoxChangeStatus("Please enter an ISBN, Print ISSN, or Journal Title.", "bad");
        if (resultsEl) resultsEl.innerHTML = "";
        return;
    }

    const cleanTerm = rawTerm.replace(/,/g, "").trim();
    const compactTerm = cleanTerm.replace(/[-\s]/g, "");
    showJBoxChangeStatus(`⏳ Searching "${escapeHtml(cleanTerm)}"...`, "working");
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
            .select("id, project, lotno, boxno, isbn, issn, title, inventory_status, status")
            .or(orParts.join(","))
            .limit(20);

        if (error) throw error;

        jBoxChangeRowsCache = data || [];
        if (!jBoxChangeRowsCache.length) {
            showJBoxChangeStatus(`No matching journals found for "${escapeHtml(cleanTerm)}".`, "bad");
            return;
        }

        showJBoxChangeStatus(`Found <strong>${jBoxChangeRowsCache.length}</strong> journal(s). Enter a new Box No. and click <strong>Move</strong>.`, "ok");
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
        const curBox = n(r.boxno) || "—";
        return `
            <div style="padding:9px 10px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;font-size:11px;font-weight:800;margin-bottom:3px;">
                    <span style="font-family:monospace;color:#0f172a;">${escapeHtml(r.isbn || "—")}</span>
                    <span style="padding:1px 6px;border-radius:5px;background:#dbeafe;color:#1e40af;font-family:monospace;">Box ${escapeHtml(curBox)}</span>
                    <span style="color:#64748b;font-weight:700;">${escapeHtml(r.lotno || "—")}</span>
                </div>
                <div style="font-size:11.5px;font-weight:700;color:#1e293b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:6px;" title="${escapeHtml(r.title || "")}">${escapeHtml(r.title || "Untitled Journal")}</div>
                <div style="display:flex;gap:6px;">
                    <input
                        type="text"
                        id="jBoxChangeNewInput_${escapeHtml(String(r.id))}"
                        value="${escapeHtml(n(r.boxno))}"
                        placeholder="New Box"
                        style="flex:1;min-width:0;height:32px;padding:0 8px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:11.5px;font-weight:800;font-family:monospace;background:#fff;color:#0f172a;"
                    >
                    <button
                        type="button"
                        onclick="executeChangeJournalBox('${escapeHtml(String(r.id))}')"
                        style="height:32px;padding:0 10px;border:none;border-radius:8px;background:#4f46e5;color:#fff;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap;"
                    >📦 Move</button>
                </div>
            </div>
        `;
    }).join("");
}

async function executeChangeJournalBox(recordId) {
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
        showJBoxChangeStatus(`Already in <strong>Box ${escapeHtml(oldBox)}</strong>.`, "working");
        return;
    }

    const ok = confirm(
        `Move this journal to Box ${newBox}?\n\n` +
        `Title: ${row.title || "Untitled Journal"}\n` +
        `ISBN: ${row.isbn || "—"}\n` +
        `Current Box: ${oldBox || "—"} → New Box: ${newBox}`
    );
    if (!ok) return;

    showJBoxChangeStatus(`⏳ Moving to Box ${escapeHtml(newBox)}...`, "working");
    try {
        const now = new Date().toISOString();
        const { error } = await sb
            .from("journal_packing_list")
            .update({ boxno: newBox, updated_at: now })
            .eq("id", row.id);
        if (error) throw error;

        row.boxno = newBox;
        const memRow = (allJournalBooks || []).find(b => String(b.id) === String(row.id));
        if (memRow) memRow.boxno = newBox;

        renderJBoxChangeResults();
        renderAdminJournalsTab();
        showJBoxChangeStatus(`✅ Moved <strong>${escapeHtml(row.isbn || row.title)}</strong> from Box ${escapeHtml(oldBox || "—")} to <strong>Box ${escapeHtml(newBox)}</strong>.`, "ok");
    } catch (err) {
        console.error("CHANGE JOURNAL BOX ERROR:", err);
        showJBoxChangeStatus(`❌ Failed: ${escapeHtml(err.message || err)}`, "bad");
    }
}

async function executeBulkChangeJournalBox() {
    const rawText = String($("jBoxChangeBulkIsbns")?.value || "");
    const newBox = n($("jBoxChangeBulkNewBox")?.value);
    const btn = $("jBoxChangeBulkBtn");

    const uniqueInputs = [...new Set(rawText.split(/[\r\n,;\t\s]+/).map(s => s.trim()).filter(Boolean))];
    if (!uniqueInputs.length) {
        showJBoxChangeStatus("Please paste at least one ISBN.", "bad");
        $("jBoxChangeBulkIsbns")?.focus();
        return;
    }
    if (!newBox) {
        showJBoxChangeStatus("Please enter the New Box Number.", "bad");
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
    showJBoxChangeStatus(`⏳ Looking up ${uniqueInputs.length} ISBN(s)...`, "working");

    try {
        const matchedMap = new Map();
        const chunkSize = 100;
        for (let i = 0; i < queryList.length; i += chunkSize) {
            const chunk = queryList.slice(i, i + chunkSize);
            const { data, error } = await sb
                .from("journal_packing_list")
                .select("id, isbn, boxno")
                .in("isbn", chunk);
            if (error) throw error;
            (data || []).forEach(r => {
                if (r && r.id !== undefined && r.id !== null) matchedMap.set(String(r.id), r);
            });
        }

        const matchedRows = [...matchedMap.values()];
        const matchedNorms = new Set(matchedRows.map(r => n(r.isbn).replace(/[-\s]/g, "").toLowerCase()));
        const notFound = uniqueInputs.filter(tok => !matchedNorms.has(tok.replace(/[-\s]/g, "").toLowerCase()));

        if (!matchedRows.length) {
            showJBoxChangeStatus(`❌ None of the ${uniqueInputs.length} ISBN(s) were found.`, "bad");
            return;
        }

        const ok = confirm(
            `Move ${matchedRows.length} matched journal(s) to Box ${newBox}?\n\n` +
            `• ISBNs entered: ${uniqueInputs.length}\n` +
            `• Matched: ${matchedRows.length}\n` +
            (notFound.length ? `• Not found (${notFound.length}): ${notFound.slice(0, 8).join(", ")}${notFound.length > 8 ? "..." : ""}\n` : "") +
            `• New Box Number: ${newBox}`
        );
        if (!ok) {
            showJBoxChangeStatus("Bulk move cancelled.", "working");
            return;
        }

        showJBoxChangeStatus(`⏳ Moving ${matchedRows.length} journal(s) to Box ${escapeHtml(newBox)}...`, "working");
        const now = new Date().toISOString();
        const ids = matchedRows.map(r => r.id);
        for (let i = 0; i < ids.length; i += chunkSize) {
            const { error } = await sb
                .from("journal_packing_list")
                .update({ boxno: newBox, updated_at: now })
                .in("id", ids.slice(i, i + chunkSize));
            if (error) throw error;
        }

        const idSet = new Set(ids.map(String));
        (allJournalBooks || []).forEach(b => {
            if (idSet.has(String(b.id))) b.boxno = newBox;
        });
        renderAdminJournalsTab();

        if ($("jBoxChangeBulkIsbns")) $("jBoxChangeBulkIsbns").value = "";
        const notFoundNote = notFound.length
            ? `<br><span style="color:#b45309;">⚠️ Not found (${notFound.length}): ${escapeHtml(notFound.slice(0, 10).join(", "))}${notFound.length > 10 ? "..." : ""}</span>`
            : "";
        showJBoxChangeStatus(`✅ Moved <strong>${matchedRows.length}</strong> journal(s) to <strong>Box ${escapeHtml(newBox)}</strong>.${notFoundNote}`, "ok");
    } catch (err) {
        console.error("BULK CHANGE JOURNAL BOX ERROR:", err);
        showJBoxChangeStatus(`❌ Bulk move failed: ${escapeHtml(err.message || err)}`, "bad");
    } finally {
        if (btn) btn.disabled = false;
    }
}

window.searchJournalForBoxChange = searchJournalForBoxChange;
window.executeChangeJournalBox = executeChangeJournalBox;
window.executeBulkChangeJournalBox = executeBulkChangeJournalBox;