/* =========================================================
   SHEESHABLES WMS — UNIVERSAL PACKING LIST UPLOADER (JS)
   File: js/upload-admin.js
   Supports: Excel (.xlsx, .xls) and CSV (.csv) manifests
   Target Tables: packing_list (Inventory) | rebox_packing_list (Reboxing)
   ========================================================= */

const $ = id => document.getElementById(id);
const n = val => String(val ?? "").trim();

const OTHERS_BLANK_TOKENS = new Set([
    "", "#n/a", "n/a", "na", "nan", "null", "undefined",
    "#ref!", "#value!", "#name?", "#div/0!", "-", "—", "none"
]);
function cleanOthersVal(val) {
    const s = String(val ?? "").trim();
    return OTHERS_BLANK_TOKENS.has(s.toLowerCase()) ? "" : s;
}

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

/* State */
let currentMode = "inventory"; // "inventory" | "reboxing"
let selectedFile = null;
let parsedRows = [];
let lastExtractedDuplicates = []; // Extracted duplicate records kept for export
let duplicateSet = new Set();
let currentFilter = "all";
let previewLimit = 500;
let isUploading = false;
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
    } catch (e) {}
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

function goToDashboard() {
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
   INITIALIZATION & URL QUERY CHECK
   ========================================================= */
document.addEventListener("DOMContentLoaded", () => {
    if (!adminOnly()) return;

    const userEl = $("userName");
    if (userEl) userEl.textContent = userName();

    // Check URL param ?mode=reboxing or ?mode=inventory or ?mode=journal or ?mode=others_book/others_journal
    const params = new URLSearchParams(window.location.search);
    const initialMode = (params.get("mode") || params.get("type") || "").toLowerCase();
    if (initialMode === "reboxing" || initialMode === "rebox") {
        switchUploadMode("reboxing");
    } else if (initialMode === "journal_rebox") {
        switchUploadMode("journal_rebox");
    } else if (initialMode === "journal" || initialMode === "journals") {
        switchUploadMode("journal");
    } else if (initialMode === "journal_qa" || initialMode === "qa") {
        switchUploadMode("journal_qa");
    } else if (initialMode === "others_book") {
        switchUploadMode("others_book");
    } else if (initialMode === "others_journal" || initialMode === "others") {
        switchUploadMode("others_journal");
    } else {
        switchUploadMode("inventory");
    }

    setupDragAndDrop();
});

/* =========================================================
   MODE SWITCHING (INVENTORY vs JOURNAL vs REBOXING vs OTHERS)
   ========================================================= */
function switchUploadMode(mode) {
    if (mode === "journal_qa") {
        currentMode = "journal_qa";
    } else if (mode === "others_book") {
        currentMode = "others_book";
    } else if (mode === "others_journal") {
        currentMode = "others_journal";
    } else if (mode === "journal_rebox") {
        currentMode = "journal_rebox";
    } else if (mode === "journal") {
        currentMode = "journal";
    } else if (mode === "reboxing") {
        currentMode = "reboxing";
    } else {
        currentMode = "inventory";
    }

    const tabInv = $("modeTabInventory");
    const tabJour = $("modeTabJournal");
    const tabReb = $("modeTabReboxing");
    const tabJourReb = $("modeTabJournalRebox");
    const tabOthersBook = $("modeTabOthersBook");
    const tabOthersJournal = $("modeTabOthersJournal");
    const tabJournalQa = $("modeTabJournalQa");

    const bannerIcon = $("bannerModeIcon");
    const bannerTitle = $("bannerModeTitle");
    const bannerDesc = $("bannerModeDesc");
    const templateBtnText = $("downloadTemplateBtnText");
    const uploadBtnText = $("uploadBtnText");
    const thBoxHeader = $("thBoxHeader");

    const defaultClass = "p-4 rounded-2xl text-left border-2 transition flex items-start gap-3.5 bg-white border-slate-200 hover:bg-slate-50";
    const defaultIconClass = "w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center text-xl shrink-0";

    if (tabInv) {
        tabInv.className = currentMode === "inventory" ? "p-4 rounded-2xl text-left border-2 transition flex items-start gap-3.5 bg-blue-50/80 border-blue-500 shadow-sm" : defaultClass;
        const iconDiv = tabInv.querySelector("div");
        if (iconDiv) iconDiv.className = currentMode === "inventory" ? "w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center text-xl shrink-0 shadow-md" : defaultIconClass;
    }
    if (tabJour) {
        tabJour.className = currentMode === "journal" ? "p-4 rounded-2xl text-left border-2 transition flex items-start gap-3.5 bg-emerald-50/80 border-emerald-500 shadow-sm" : defaultClass;
        const iconDiv = tabJour.querySelector("div");
        if (iconDiv) iconDiv.className = currentMode === "journal" ? "w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center text-xl shrink-0 shadow-md" : defaultIconClass;
    }
    if (tabReb) {
        tabReb.className = currentMode === "reboxing" ? "p-4 rounded-2xl text-left border-2 transition flex items-start gap-3.5 bg-amber-50/80 border-amber-500 shadow-sm" : defaultClass;
        const iconDiv = tabReb.querySelector("div");
        if (iconDiv) iconDiv.className = currentMode === "reboxing" ? "w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center text-xl shrink-0 shadow-md" : defaultIconClass;
    }
    if (tabJourReb) {
        tabJourReb.className = currentMode === "journal_rebox" ? "p-4 rounded-2xl text-left border-2 transition flex items-start gap-3.5 bg-emerald-50/80 border-emerald-500 shadow-sm" : defaultClass;
        const iconDiv = tabJourReb.querySelector("div");
        if (iconDiv) iconDiv.className = currentMode === "journal_rebox" ? "w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center text-xl shrink-0 shadow-md" : defaultIconClass;
    }
    if (tabOthersBook) {
        tabOthersBook.className = currentMode === "others_book" ? "p-4 rounded-2xl text-left border-2 transition flex items-start gap-3.5 bg-indigo-50/80 border-indigo-500 shadow-sm" : defaultClass;
        const iconDiv = tabOthersBook.querySelector("div");
        if (iconDiv) iconDiv.className = currentMode === "others_book" ? "w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center text-xl shrink-0 shadow-md" : defaultIconClass;
    }
    if (tabOthersJournal) {
        tabOthersJournal.className = currentMode === "others_journal" ? "p-4 rounded-2xl text-left border-2 transition flex items-start gap-3.5 bg-teal-50/80 border-teal-500 shadow-sm" : defaultClass;
        const iconDiv = tabOthersJournal.querySelector("div");
        if (iconDiv) iconDiv.className = currentMode === "others_journal" ? "w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center text-xl shrink-0 shadow-md" : defaultIconClass;
    }
    if (tabJournalQa) {
        tabJournalQa.className = currentMode === "journal_qa" ? "p-4 rounded-2xl text-left border-2 transition flex items-start gap-3.5 bg-purple-50/80 border-purple-500 shadow-sm" : defaultClass;
        const iconDiv = tabJournalQa.querySelector("div");
        if (iconDiv) iconDiv.className = currentMode === "journal_qa" ? "w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center text-xl shrink-0 shadow-md" : defaultIconClass;
    }

    if (currentMode === "journal_qa") {
        if (bannerIcon) bannerIcon.textContent = "✅";
        if (bannerTitle) bannerTitle.textContent = "Journal QA Manifest Mode (Strict A–N Required, Blank O–U)";
        if (bannerDesc) {
            bannerDesc.innerHTML = `Uploaded journals will be stored in <code class="bg-white px-1.5 py-0.5 rounded font-mono font-bold text-purple-800">journal_qa_list</code>. All 14 columns <strong>A–N</strong> (<em>Lot No., Box No., ISBN, Counts, Order, Print ISSN, Journal name, Publisher, Publication Year, Volume, Issues, Parts, Inventory Status PH (Dropdown), S3 Path Image</em>) are <strong>matched by header name in any column order</strong> and MUST have a value. Columns <strong>O–U</strong> start blank as <strong>For QA</strong>.`;
        }
        if (templateBtnText) templateBtnText.textContent = "Download Journal QA Template";
        if (uploadBtnText) uploadBtnText.textContent = "Upload to Journal QA (journal_qa_list)";
        if (thBoxHeader) thBoxHeader.textContent = "Box No.";
        const btnSql = $("btnJournalSqlModal");
        if (btnSql) btnSql.classList.remove("hidden");

    } else if (currentMode === "others_book" || currentMode === "others_journal") {
        const isBook = currentMode === "others_book";
        if (bannerIcon) bannerIcon.textContent = isBook ? "📚" : "📰";
        if (bannerTitle) bannerTitle.textContent = isBook
            ? "Others Book Checking Manifest Mode (Physical Checking)"
            : "Others Journal Checking Manifest Mode (Physical Checking)";
        if (bannerDesc) {
            bannerDesc.innerHTML = `Uploaded records will be stored in <code class="bg-white px-1.5 py-0.5 rounded font-mono font-bold text-indigo-800">others_checking_list</code> with <strong>item_type = '${isBook ? "book" : "journal"}'</strong>. Expected columns: <strong>Lot No., ISBN, Order, Print ISSN, Title, Publisher, Publication Year, Volume, Issues, Parts, Project</strong>. Automatically cleans <code>#N/A</code>/<code>NaN</code> to blank so operators fill them during checking, and <strong>preserves all duplicate ISBN copies</strong>.`;
        }
        if (templateBtnText) templateBtnText.textContent = isBook ? "Download Others Book Template" : "Download Others Journal Template";
        if (uploadBtnText) uploadBtnText.textContent = isBook
            ? "Upload to Others Book Checking (others_checking_list)"
            : "Upload to Others Journal Checking (others_checking_list)";
        if (thBoxHeader) thBoxHeader.textContent = "Order / ISSN";
        const btnSql = $("btnJournalSqlModal");
        if (btnSql) btnSql.classList.remove("hidden");

    } else if (currentMode === "journal_rebox") {
        if (bannerIcon) bannerIcon.textContent = "📰";
        if (bannerTitle) bannerTitle.textContent = "Journal Reboxing Packing List Mode (Stage 2 - Journals)";
        if (bannerDesc) {
            bannerDesc.innerHTML = `Uploaded journals will be stored in dedicated table <code class="bg-white px-1.5 py-0.5 rounded font-mono font-bold text-emerald-800">journal_rebox_packing_list</code>. Required columns: <strong>ISBN, JOURNAL NAME (or TITLE), PROJECT, LOT NO</strong> (Also captures: <strong>Print ISSN, Publisher, Year, Volume, Issues, Parts</strong>). Carton number will start as <strong>NULL</strong> (assigned on the warehouse floor).`;
        }
        if (templateBtnText) templateBtnText.textContent = "Download Journal Rebox Template";
        if (uploadBtnText) uploadBtnText.textContent = "Upload to Journal Reboxing (journal_rebox_packing_list)";
        if (thBoxHeader) thBoxHeader.textContent = "Initial Box";
        const btnSql = $("btnJournalSqlModal");
        if (btnSql) btnSql.classList.add("hidden");

    } else if (currentMode === "journal") {
        if (bannerIcon) bannerIcon.textContent = "📰";
        if (bannerTitle) bannerTitle.textContent = "Journal Packing List Mode (Stage 1 - Journals)";
        if (bannerDesc) {
            bannerDesc.innerHTML = `Uploaded journals will be stored in dedicated table <code class="bg-white px-1.5 py-0.5 rounded font-mono font-bold text-emerald-800">journal_packing_list</code> (completely separate from Book Inventory). Required columns: <strong>ISBN, JOURNAL NAME, PROJECT, LOT NO, BOX NO</strong> (Also captures: <strong>Print ISSN, Publisher, Year, Volume, Issues, Parts, Inventory Remarks PH</strong>).`;
        }
        if (templateBtnText) templateBtnText.textContent = "Download Journal Template";
        if (uploadBtnText) uploadBtnText.textContent = "Upload to Journal Inventory (journal_packing_list)";
        if (thBoxHeader) thBoxHeader.textContent = "Box No.";
        const btnSql = $("btnJournalSqlModal");
        if (btnSql) btnSql.classList.remove("hidden");

    } else if (currentMode === "inventory") {
        // Tab UI
        if (bannerIcon) bannerIcon.textContent = "📦";
        if (bannerTitle) bannerTitle.textContent = "Book Packing List Mode (Stage 1 - Books)";
        if (bannerDesc) {
            bannerDesc.innerHTML = `Uploaded books will be stored in <code class="bg-white px-1.5 py-0.5 rounded font-mono font-bold text-blue-800">packing_list</code>. Required columns: <strong>ISBN, TITLE, PROJECT, LOTNO, BOXNO</strong> (Optional: <strong>QUANTITY/PART</strong> for multi-volume/part sets).`;
        }
        if (templateBtnText) templateBtnText.textContent = "Download Excel Template";
        if (uploadBtnText) uploadBtnText.textContent = "Upload to Inventory (packing_list)";
        if (thBoxHeader) thBoxHeader.textContent = "Box No.";
        const btnSql = $("btnJournalSqlModal");
        if (btnSql) btnSql.classList.add("hidden");

    } else {
        // Reboxing Mode
        if (bannerIcon) bannerIcon.textContent = "🔄";
        if (bannerTitle) bannerTitle.textContent = "Reboxing Packing List Mode (Stage 2)";
        if (bannerDesc) {
            bannerDesc.innerHTML = `Uploaded books will be stored in <code class="bg-white px-1.5 py-0.5 rounded font-mono font-bold text-amber-800">rebox_packing_list</code>. Required columns: <strong>ISBN, TITLE, PROJECT, LOTNO</strong> (Optional: <strong>QUANTITY/PART</strong> for multi-volume/part sets). Carton number will start as <strong>NULL</strong> (assigned on the warehouse floor).`;
        }
        if (templateBtnText) templateBtnText.textContent = "Download Excel Template";
        if (uploadBtnText) uploadBtnText.textContent = "Upload to Reboxing (rebox_packing_list)";
        if (thBoxHeader) thBoxHeader.textContent = "Initial Box";
        const btnSql = $("btnJournalSqlModal");
        if (btnSql) btnSql.classList.add("hidden");
    }

    // If file already chosen, re-preview with updated mode requirements
    if (selectedFile) {
        previewCSV();
    }
}

/* =========================================================
   DRAG & DROP HANDLERS
   ========================================================= */
function setupDragAndDrop() {
    const zone = $("dropZone");
    if (!zone) return;

    ["dragenter", "dragover"].forEach(name => {
        zone.addEventListener(name, e => {
            e.preventDefault();
            e.stopPropagation();
            zone.classList.add("border-blue-500", "bg-blue-50/50");
        }, false);
    });

    ["dragleave", "drop"].forEach(name => {
        zone.addEventListener(name, e => {
            e.preventDefault();
            e.stopPropagation();
            zone.classList.remove("border-blue-500", "bg-blue-50/50");
        }, false);
    });

    zone.addEventListener("drop", e => {
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files && files.length > 0) {
            handleFile(files[0]);
        }
    });
}

function handleFileSelected(event) {
    const files = event.target.files;
    if (files && files.length > 0) {
        handleFile(files[0]);
    }
}

function handleFile(file) {
    if (!file) return;

    const lower = file.name.toLowerCase();
    const isExcel = lower.endsWith(".xlsx") || lower.endsWith(".xls");
    const isCsv = lower.endsWith(".csv");

    if (!isExcel && !isCsv) {
        alert("Please select a valid Excel (.xlsx, .xls) or CSV (.csv) file.");
        return;
    }

    selectedFile = file;

    const infoPill = $("selectedFileInfo");
    const nameEl = $("selectedFileName");
    const sizeEl = $("selectedFileSize");
    const iconEl = $("selectedFileIcon");
    const previewBtn = $("previewBtn");

    if (infoPill) infoPill.classList.remove("hidden");
    if (nameEl) nameEl.textContent = file.name;
    if (sizeEl) sizeEl.textContent = `(${(file.size / 1024).toFixed(1)} KB)`;
    if (iconEl) iconEl.textContent = isExcel ? "📊" : "📄";
    if (previewBtn) previewBtn.disabled = false;

    hideStatusAlert();
    previewCSV();
}

function clearSelectedFile() {
    selectedFile = null;
    parsedRows = [];
    previewLimit = 500;
    duplicateSet.clear();

    const input = $("csvFileInput");
    if (input) input.value = "";

    const infoPill = $("selectedFileInfo");
    if (infoPill) infoPill.classList.add("hidden");

    const previewBtn = $("previewBtn");
    if (previewBtn) {
        previewBtn.disabled = true;
        previewBtn.innerHTML = `<span>📋</span> <span>Preview File</span>`;
    }

    const uploadBtn = $("uploadBtn");
    if (uploadBtn) uploadBtn.disabled = true;

    const previewCard = $("previewCard");
    if (previewCard) previewCard.classList.add("hidden");

    const duplicateNoticeBar = $("duplicateNoticeBar");
    if (duplicateNoticeBar) duplicateNoticeBar.classList.add("hidden");

    const exportBtn = $("exportDuplicatesBtn");
    if (exportBtn) exportBtn.disabled = lastExtractedDuplicates.length === 0;

    const removeBtn = $("removeDuplicatesBtn");
    if (removeBtn) removeBtn.disabled = true;

    const progressBox = $("progressBox");
    if (progressBox) progressBox.classList.add("hidden");

    hideStatusAlert();
}

/* =========================================================
   UNIVERSAL PARSER (EXCEL & CSV)
   ========================================================= */
function parseCSV(text) {
    const rows = [];
    let row = [];
    let value = "";
    let insideQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        const next = text[i + 1];

        if (char === '"') {
            if (insideQuotes && next === '"') {
                value += '"';
                i++;
            } else {
                insideQuotes = !insideQuotes;
            }
            continue;
        }

        if (char === "," && !insideQuotes) {
            row.push(value.trim());
            value = "";
            continue;
        }

        if ((char === "\n" || char === "\r") && !insideQuotes) {
            if (char === "\r" && next === "\n") i++;
            row.push(value.trim());
            value = "";
            if (row.some(x => x !== "")) rows.push(row);
            row = [];
            continue;
        }

        value += char;
    }

    if (value !== "" || row.length) {
        row.push(value.trim());
        if (row.some(x => x !== "")) rows.push(row);
    }

    return rows;
}

async function parseRowsFromFile(file) {
    const lower = file.name.toLowerCase();

    // 1. Excel Spreadsheet (.xlsx, .xls)
    if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
        if (typeof XLSX === "undefined") {
            throw new Error("SheetJS engine not loaded. Please verify your internet connection.");
        }

        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array" });
        if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
            throw new Error("The Excel workbook contains no sheets.");
        }

        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const rawJson = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: "" });

        // Filter out empty rows and ensure all cells are strings
        return rawJson
            .filter(r => Array.isArray(r) && r.some(c => String(c ?? "").trim() !== ""))
            .map(r => r.map(c => String(c ?? "").trim()));
    }

    // 2. CSV (.csv)
    const text = await file.text();
    return parseCSV(text);
}

function headerIndex(headers, names) {
    if (!Array.isArray(headers) || !Array.isArray(names)) return -1;
    // 1. Exact match in priority order of 'names'
    for (const name of names) {
        const cleanName = String(name || "").toLowerCase().trim();
        const idx = headers.indexOf(cleanName);
        if (idx !== -1) return idx;
    }
    // 2. Normalized alphanumeric match in priority order
    for (const name of names) {
        const normName = String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!normName) continue;
        const idx = headers.findIndex(h => h.replace(/[^a-z0-9]/g, "") === normName);
        if (idx !== -1) return idx;
    }
    // 3. Substring / contains match in priority order (minimum 3 chars)
    for (const name of names) {
        const cleanName = String(name || "").toLowerCase().trim();
        if (cleanName.length >= 3) {
            const idx = headers.findIndex(h => h.includes(cleanName));
            if (idx !== -1) return idx;
        }
    }
    return -1;
}

/* =========================================================
   PREVIEW & VALIDATION (WITH DUPLICATE EXTRACTION & EXCLUSION)
   ========================================================= */
async function previewCSV() {
    if (!selectedFile) {
        alert("Please select an Excel (.xlsx, .xls) or CSV (.csv) file first.");
        return;
    }

    const previewBtn = $("previewBtn");
    if (previewBtn) {
        previewBtn.disabled = true;
        previewBtn.innerHTML = `<span>⏳ Reading file...</span>`;
    }

    try {
        const rawRows = await parseRowsFromFile(selectedFile);

        if (!rawRows || rawRows.length < 2) {
            showStatusAlert("❌ The file contains no data rows.", "bad");
            alert("The file has no data rows.");
            return;
        }

        // Normalize headers
        const headers = rawRows[0].map(h =>
            String(h || "").trim().replace(/^\uFEFF/, "").toLowerCase()
        );

        const isQaMode = currentMode === "journal_qa";
        const isOthersMode = currentMode === "others_book" || currentMode === "others_journal";
        const isJournalMode = currentMode === "journal" || currentMode === "journal_rebox" || currentMode === "others_journal" || isQaMode;
        const titleAliases = isJournalMode
            ? ["journal name", "journal_name", "journal", "title", "book_title", "name", "book name"]
            : ["title", "book_title", "book title", "book name", "name", "journal name", "journal_name", "journal"];

        const isbnIndex = headerIndex(headers, ["isbn", "barcode", "upc", "item_isbn"]);
        const titleIndex = headerIndex(headers, titleAliases);
        const projectIndex = headerIndex(headers, ["project", "project_name", "project name", "proj"]);
        const lotIndex = headerIndex(headers, ["lot no.", "lot no", "lotno", "lot_no", "lot", "lot_number", "lot #", "lotnumber"]);
        const boxIndex = headerIndex(headers, ["box no.", "box no", "boxno", "box_no", "box", "carton", "box_number", "box #", "boxnumber"]);
        const orderIndex = headerIndex(headers, ["order", "order no", "order no.", "order #", "order_number", "order_num"]);
        const qtyPartAliases = isJournalMode
            ? [
                "quantity/part", "quantitiy/part", "quantity / part", "quantitiy / part",
                "quantity_part", "quantitiy_part", "quantity", "quantitiy", "qty/part", "qty / part",
                "qty", "part", "parts"
            ]
            : [
                "quantity/part", "quantitiy/part", "quantity / part", "quantitiy / part",
                "quantity/part of books", "quantity / part of books", "quantitiy / part of books",
                "quantity_part", "quantitiy_part", "quantity", "quantitiy",
                "qty/part", "qty / part", "qty", "copies", "count",
                "parts", "part", "volume", "volumes"
            ];
        const qtyPartIndex = headerIndex(headers, qtyPartAliases);
        const issnIndex = headerIndex(headers, ["print issn", "issn", "print_issn", "e-issn"]);
        const pubIndex = headerIndex(headers, ["publisher", "pub"]);
        const yearIndex = headerIndex(headers, ["publication year", "pub year", "publication_year", "year"]);
        const volIndex = headerIndex(headers, ["volume", "vol"]);
        const issueIndex = headerIndex(headers, ["issues", "issue", "issue no", "issue_no"]);
        const partsIndex = headerIndex(headers, ["parts", "part"]);
        const statusIndex = headerIndex(headers, ["inventory status  ph (dropdown)", "inventory status ph (dropdown)", "inventory status ph", "inventory status", "status"]);
        const remarksIndex = headerIndex(headers, ["inventory remarks ph", "inventory remarks", "remarks", "remark"]);
        const countsIndex = headerIndex(headers, ["counts", "count", "qty", "quantity"]);
        const s3PathIndex = headerIndex(headers, ["s3 path image", "s3_path_image", "s3 path", "image path"]);

        // Validate required headers per mode
        if (isQaMode) {
            const qaReqChecks = [
                [projectIndex, "Project"],
                [lotIndex, "Lot No."],
                [boxIndex, "Box No."],
                [isbnIndex, "ISBN"],
                [countsIndex, "Counts"],
                [orderIndex, "Order"],
                [issnIndex, "Print ISSN"],
                [titleIndex, "Journal name"],
                [pubIndex, "Publisher"],
                [yearIndex, "Publication Year"],
                [volIndex, "Volume"],
                [issueIndex, "Issues"],
                [partsIndex, "Parts"],
                [statusIndex, "Inventory Status PH (Dropdown)"],
                [s3PathIndex, "S3 Path Image"]
            ];
            const missingQa = qaReqChecks.filter(([idx]) => idx === -1).map(([, name]) => name);
            if (missingQa.length > 0) {
                showStatusAlert(
                    `❌ <strong>Header Error for Journal QA:</strong> Missing required column(s) A–N: <code>${missingQa.join(", ")}</code>.<br>All 14 columns A–N are required (matched by header name regardless of column position).`,
                    "bad"
                );
                alert(`Header Error for Journal QA!\n\nMissing required columns (A–N): ${missingQa.join(", ")}`);
                return;
            }
        } else if (isOthersMode) {
            if ([isbnIndex, lotIndex].some(i => i === -1)) {
                const missing = [];
                if (isbnIndex === -1) missing.push("ISBN");
                if (lotIndex === -1) missing.push("LOT NO.");

                const modeLabel = currentMode === "others_book" ? "Others Book Checking" : "Others Journal Checking";
                showStatusAlert(
                    `❌ <strong>Header Error for ${modeLabel}:</strong> Missing columns: <code>${missing.join(", ")}</code>.<br>Expected: <strong>Lot No., ISBN, Order, Print ISSN, Title, Publisher, Publication Year, Volume, Issues, Parts, Project</strong>.`,
                    "bad"
                );
                alert(`Header Error for ${modeLabel}!\n\nMissing required columns: ${missing.join(", ")}`);
                return;
            }
        } else if (currentMode === "inventory" || currentMode === "journal") {
            if ([isbnIndex, titleIndex, projectIndex, lotIndex, boxIndex].some(i => i === -1)) {
                const missing = [];
                if (isbnIndex === -1) missing.push("ISBN");
                if (titleIndex === -1) missing.push(currentMode === "journal" ? "JOURNAL NAME" : "TITLE");
                if (projectIndex === -1) missing.push("PROJECT");
                if (lotIndex === -1) missing.push("LOT NO");
                if (boxIndex === -1) missing.push("BOX NO");

                showStatusAlert(
                    `❌ <strong>Header Error for ${currentMode === "journal" ? "Journal" : "Inventory"}:</strong> Missing columns: <code>${missing.join(", ")}</code>.<br>Required: <strong>ISBN, ${currentMode === "journal" ? "JOURNAL NAME" : "TITLE"}, PROJECT, LOT NO, BOX NO</strong>.`,
                    "bad"
                );
                alert(`Header Error for ${currentMode === "journal" ? "Journal" : "Inventory"} Mode!\n\nMissing required columns: ${missing.join(", ")}\n\nPlease ensure your spreadsheet includes: ISBN, ${currentMode === "journal" ? "JOURNAL NAME" : "TITLE"}, PROJECT, LOT NO, BOX NO`);
                return;
            }
        } else {
            // Reboxing / Journal Rebox mode: box is optional
            if ([isbnIndex, titleIndex, projectIndex, lotIndex].some(i => i === -1)) {
                const missing = [];
                if (isbnIndex === -1) missing.push("ISBN");
                if (titleIndex === -1) missing.push(currentMode === "journal_rebox" ? "JOURNAL NAME (or TITLE)" : "TITLE");
                if (projectIndex === -1) missing.push("PROJECT");
                if (lotIndex === -1) missing.push("LOTNO");

                const modeLabel = currentMode === "journal_rebox" ? "Journal Rebox" : "Reboxing";
                showStatusAlert(
                    `❌ <strong>Header Error for ${modeLabel}:</strong> Missing columns: <code>${missing.join(", ")}</code>.<br>Required: <strong>ISBN, ${currentMode === "journal_rebox" ? "JOURNAL NAME / TITLE" : "TITLE"}, PROJECT, LOTNO</strong>.`,
                    "bad"
                );
                alert(`Header Error for ${modeLabel} Mode!\n\nMissing required columns: ${missing.join(", ")}\n\nPlease ensure your spreadsheet includes: ISBN, TITLE, PROJECT, LOTNO`);
                return;
            }
        }

        // Pass 1: Parse and validate row formats + detect in-file duplicates
        const seenInFile = new Map(); // cleanIsbn -> firstRowNumber
        duplicateSet.clear();

        parsedRows = rawRows.slice(1).map((row, idx) => {
            const sourceRow = idx + 2;
            const rawCell = (colIdx) => colIdx !== -1 ? (isOthersMode ? cleanOthersVal(row[colIdx]) : n(row[colIdx])) : "";
            let isbn = rawCell(isbnIndex);
            if (isQaMode && /^\d+\.0+$/.test(isbn)) isbn = isbn.replace(/\.0+$/, "");
            const title = rawCell(titleIndex);
            const project = rawCell(projectIndex) || (isOthersMode ? "Others" : "");
            const lotno = rawCell(lotIndex);
            const boxno = rawCell(boxIndex);
            const countsVal = rawCell(countsIndex);
            const s3PathVal = rawCell(s3PathIndex);

            let quantity_part = 1;
            if (qtyPartIndex !== -1) {
                const rawQty = n(row[qtyPartIndex]);
                let parsedQty = parseInt(rawQty, 10);
                if (isNaN(parsedQty)) {
                    const numMatch = rawQty.match(/\d+/);
                    if (numMatch) {
                        parsedQty = parseInt(numMatch[0], 10);
                    }
                }
                if (!isNaN(parsedQty) && parsedQty > 0) {
                    quantity_part = parsedQty;
                }
            }

            // Extract journal / others details if present
            const orderVal = rawCell(orderIndex);
            const issn = rawCell(issnIndex);
            const pub = rawCell(pubIndex);
            const year = rawCell(yearIndex);
            const vol = rawCell(volIndex);
            const issue = rawCell(issueIndex);
            const parts = rawCell(partsIndex);
            const initialStatus = rawCell(statusIndex);
            const extraRemarks = rawCell(remarksIndex);

            let formattedRemarks = "";
            let journalMeta = null;
            if (!isOthersMode && (currentMode === "journal" || currentMode === "journal_rebox" || issn || vol || issue || pub || year || orderVal)) {
                journalMeta = {
                    order: orderVal,
                    issn: issn,
                    publisher: pub,
                    year: year,
                    volume: vol,
                    issues: issue,
                    parts: parts,
                    remarks_ph: extraRemarks
                };
                const journalParts = [];
                if (orderVal) journalParts.push(`Order: ${orderVal}`);
                if (issn) journalParts.push(`ISSN: ${issn}`);
                if (pub) journalParts.push(`Pub: ${pub}`);
                if (year) journalParts.push(`Year: ${year}`);
                if (vol) journalParts.push(`Vol: ${vol}`);
                if (issue) journalParts.push(`Issue: ${issue}`);
                if (parts !== "" && parts !== "0") journalParts.push(`Parts: ${parts}`);
                if (extraRemarks) journalParts.push(extraRemarks);

                formattedRemarks = `[JOURNAL_META:${JSON.stringify(journalMeta)}]` + (journalParts.length > 0 ? " " + journalParts.join(" | ") : "");
            } else {
                formattedRemarks = extraRemarks;
            }

            let invalidReason = "";
            if (isQaMode) {
                const missingQaFields = [];
                if (!project) missingQaFields.push("Project");
                if (!lotno) missingQaFields.push("Lot No.");
                if (!boxno) missingQaFields.push("Box No.");
                if (!isbn) missingQaFields.push("ISBN");
                if (!countsVal) missingQaFields.push("Counts");
                if (!orderVal) missingQaFields.push("Order");
                if (!issn) missingQaFields.push("Print ISSN");
                if (!title) missingQaFields.push("Journal name");
                if (!pub) missingQaFields.push("Publisher");
                if (!year) missingQaFields.push("Publication Year");
                if (!vol) missingQaFields.push("Volume");
                if (!issue) missingQaFields.push("Issues");
                if (!parts) missingQaFields.push("Parts");
                if (!initialStatus) missingQaFields.push("Inventory Status PH");
                if (!s3PathVal) missingQaFields.push("S3 Path Image");
                if (missingQaFields.length > 0) {
                    invalidReason = `Missing A–N: ${missingQaFields.join(", ")}`;
                }
            } else {
                if (!isbn) invalidReason = "Missing ISBN";
                else if (!isOthersMode && !title) invalidReason = "Missing Title";
                else if (!project) invalidReason = "Missing Project";
                else if (!lotno) invalidReason = "Missing Lot No.";
                else if ((currentMode === "inventory" || currentMode === "journal") && !boxno) invalidReason = "Missing Box No.";
            }

            const cleanIsbn = isbn.replace(/[\s-]/g, "").toUpperCase();
            let isDuplicate = false;
            let duplicateType = "";
            let duplicateReason = "";

            // Duplicate rule: Others Checking preserves all rows.
            // Standard modes AND Journal QA auto-cancel/skip duplicate ISBN within the SAME project.
            const projectKey = project.toLowerCase().trim();
            const projectComboKey = `${projectKey}|${cleanIsbn}`;

            if (!isOthersMode && !invalidReason && cleanIsbn && projectKey) {
                if (seenInFile.has(projectComboKey)) {
                    isDuplicate = true;
                    duplicateType = "file";
                    const firstRow = seenInFile.get(projectComboKey);
                    duplicateReason = `Duplicate in file for Project "${project}" (Original kept on Row ${firstRow})`;
                    duplicateSet.add(projectComboKey);
                } else {
                    seenInFile.set(projectComboKey, sourceRow);
                }
            }

            const hasBlankRequired = isOthersMode && (!orderVal || !title || (currentMode === "others_journal" && !issn));

            return {
                sourceRow,
                isbn,
                cleanIsbn,
                title,
                project,
                lotno,
                quantity_part,
                boxno: (currentMode === "reboxing" || currentMode === "journal_rebox") ? null : boxno,
                rawBoxno: boxno,
                order: orderVal,
                issn,
                publisher: pub,
                year,
                volume: vol,
                issues: issue,
                parts,
                counts: countsVal,
                s3PathImage: s3PathVal,
                journalMeta,
                initialStatus: initialStatus || null,
                extraRemarks: extraRemarks || null,
                remarks: formattedRemarks || null,
                hasBlankRequired,
                isInvalid: Boolean(invalidReason),
                isDuplicate,
                duplicateType,
                reason: invalidReason || duplicateReason || (hasBlankRequired ? "Blank Order/ISSN/Title (Fill during checking)" : "Ready")
            };
        }).filter(r => r.isbn || r.title);

        // Pass 1.5: For Others Book / Journal Checking, consolidate duplicate (project, isbn) rows by summing quantity!
        let othersMergedDupCount = 0;
        if (isOthersMode) {
            const groupedMap = new Map();
            const consolidated = [];
            parsedRows.forEach(r => {
                if (r.isInvalid || !r.cleanIsbn) {
                    r.quantity = r.quantity || 1;
                    consolidated.push(r);
                    return;
                }
                const gKey = `${(r.project || "others").toLowerCase().trim()}|${r.cleanIsbn}`;
                const rowQty = Math.max(1, parseInt(r.quantity_part || r.counts || "1", 10) || 1);
                if (groupedMap.has(gKey)) {
                    const existing = groupedMap.get(gKey);
                    existing.quantity = (existing.quantity || 1) + rowQty;
                    // Enrich blank fields from duplicate row if available
                    if (!existing.order && r.order) existing.order = r.order;
                    if (!existing.issn && r.issn) existing.issn = r.issn;
                    if (!existing.title && r.title) existing.title = r.title;
                    if (!existing.publisher && r.publisher) existing.publisher = r.publisher;
                    if (!existing.year && r.year) existing.year = r.year;
                    if (!existing.volume && r.volume) existing.volume = r.volume;
                    if (!existing.issues && r.issues) existing.issues = r.issues;
                    if (!existing.parts && r.parts) existing.parts = r.parts;
                    if (!existing.rawBoxno && r.rawBoxno) existing.rawBoxno = r.rawBoxno;
                    existing.reason = `Consolidated Qty: ${existing.quantity} (merged duplicate ISBNs)`;
                    othersMergedDupCount++;
                } else {
                    r.quantity = rowQty;
                    groupedMap.set(gKey, r);
                    consolidated.push(r);
                }
            });
            parsedRows = consolidated;
        }

        // Pass 2: Check target database table for existing duplicates in the SAME project (enabled for Journal QA too; Others Checking merges quantity on upload)
        const targetTable = isQaMode
            ? "journal_qa_list"
            : (isOthersMode
                ? "others_checking_list"
                : (currentMode === "journal_rebox"
                    ? "journal_rebox_packing_list"
                    : (currentMode === "journal"
                        ? "journal_packing_list"
                        : (currentMode === "inventory" ? "packing_list" : "rebox_packing_list"))));
        const candidateUniqueIsbns = isOthersMode ? [] : Array.from(new Set(
            parsedRows
                .filter(r => !r.isInvalid && !r.isDuplicate && r.isbn)
                .map(r => r.isbn)
        ));

        if (candidateUniqueIsbns.length > 0 && typeof sb !== "undefined" && sb.from) {
            if (previewBtn) {
                previewBtn.innerHTML = `<span>⏳ Checking database for existing records...</span>`;
            }

            const dbFoundSet = new Set();
            const DB_CHUNK_SIZE = 200;

            for (let i = 0; i < candidateUniqueIsbns.length; i += DB_CHUNK_SIZE) {
                const chunk = candidateUniqueIsbns.slice(i, i + DB_CHUNK_SIZE);
                try {
                    const { data: dbRecords, error: dbErr } = await sb
                        .from(targetTable)
                        .select("project, isbn")
                        .in("isbn", chunk);

                    if (!dbErr && Array.isArray(dbRecords)) {
                        dbRecords.forEach(item => {
                            if (item.isbn && item.project) {
                                const p = String(item.project).toLowerCase().trim();
                                const k = String(item.isbn).replace(/[\s-]/g, "").toUpperCase();
                                dbFoundSet.add(`${p}|${k}`);
                            }
                        });
                    }
                } catch (checkErr) {
                    console.warn("DB duplicate lookup warning:", checkErr);
                }
            }

            if (dbFoundSet.size > 0) {
                parsedRows.forEach(r => {
                    const rKey = `${r.project.toLowerCase().trim()}|${r.cleanIsbn}`;
                    if (!r.isInvalid && !r.isDuplicate && dbFoundSet.has(rKey)) {
                        r.isDuplicate = true;
                        r.duplicateType = "database";
                        r.reason = `Already exists in project "${r.project}" in ${targetTable} (Database)`;
                        duplicateSet.add(rKey);
                    }
                });
            }
        }

        // Cache extracted duplicates for download
        lastExtractedDuplicates = parsedRows.filter(r => r.isDuplicate);

        renderPreviewTable();

        const previewCard = $("previewCard");
        if (previewCard) previewCard.classList.remove("hidden");

        const cleanValidCount = parsedRows.filter(r => !r.isInvalid && !r.isDuplicate).length;
        const duplicateCount = parsedRows.filter(r => r.isDuplicate).length;

        const uploadBtn = $("uploadBtn");
        const uploadBtnText = $("uploadBtnText");
        if (uploadBtn) uploadBtn.disabled = cleanValidCount === 0;
        if (uploadBtnText) {
            uploadBtnText.textContent = cleanValidCount > 0
                ? `Upload ${cleanValidCount.toLocaleString()} Unique Records`
                : `Upload to Database`;
        }

        const isExcel = selectedFile.name.toLowerCase().endsWith(".xlsx") || selectedFile.name.toLowerCase().endsWith(".xls");
        const formatLabel = isExcel ? "Excel spreadsheet" : "CSV file";

        // Summarize distinct projects in ready rows so user can verify every project (e.g. Jaguar + Mustang) is detected
        const projectCounts = new Map();
        parsedRows.filter(r => !r.isInvalid && !r.isDuplicate).forEach(r => {
            const p = r.project || "(Blank)";
            projectCounts.set(p, (projectCounts.get(p) || 0) + 1);
        });
        const projectsSummaryHtml = projectCounts.size > 0
            ? `<br>📁 <strong>Projects Ready to Upload:</strong> ${Array.from(projectCounts.entries()).map(([p, c]) => `<span class="inline-block bg-white border border-slate-200 px-1.5 py-0.5 rounded font-mono text-[11px] mr-1">${escapeHtml(p)} (${c.toLocaleString()})</span>`).join("")}`
            : "";

        if (cleanValidCount > 0) {
            if (duplicateCount > 0) {
                showStatusAlert(
                    `✅ <strong>${formatLabel} Parsed:</strong> <strong>${cleanValidCount.toLocaleString()}</strong> unique record(s) ready to upload to <code>${targetTable}</code>.${projectsSummaryHtml}<br>` +
                    `⚠️ <strong>${duplicateCount.toLocaleString()} duplicate ISBN(s)</strong> detected and excluded (will NOT be uploaded). You can download their details using <em>Export Duplicates</em>.`,
                    "ok"
                );
            } else {
                showStatusAlert(
                    `✅ <strong>${formatLabel} Parsed:</strong> <strong>${cleanValidCount.toLocaleString()}</strong> valid record(s) ready to upload to <code>${targetTable}</code>.${projectsSummaryHtml}`,
                    "ok"
                );
            }
        } else if (duplicateCount > 0) {
            showStatusAlert(
                `⚠️ <strong>All ${duplicateCount.toLocaleString()} records in this file are duplicates!</strong> None will be uploaded. You can export their details below.`,
                "bad"
            );
        } else {
            showStatusAlert("⚠️ No valid rows found in this file. Please inspect the errors below.", "bad");
        }

    } catch (err) {
        console.error("PREVIEW ERROR:", err);
        showStatusAlert(`❌ Failed to read file: ${err.message}`, "bad");
        alert("Error reading file: " + err.message);
    } finally {
        if (previewBtn) {
            previewBtn.disabled = false;
            previewBtn.innerHTML = `<span>📋</span> <span>Preview File</span>`;
        }
    }
}

/* =========================================================
   RENDER PREVIEW TABLE
   ========================================================= */
function renderPreviewTable() {
    const totalCount = parsedRows.length;
    const validCount = parsedRows.filter(r => !r.isInvalid && !r.isDuplicate).length;
    const duplicateCount = parsedRows.filter(r => r.isDuplicate).length;
    const invalidCount = parsedRows.filter(r => r.isInvalid).length;

    // Update KPI metrics
    if ($("statTotalRows")) $("statTotalRows").textContent = totalCount.toLocaleString();
    if ($("statValidRows")) $("statValidRows").textContent = validCount.toLocaleString();
    if ($("statDuplicateRows")) $("statDuplicateRows").textContent = duplicateCount.toLocaleString();
    if ($("statInvalidRows")) $("statInvalidRows").textContent = invalidCount.toLocaleString();

    // Update tab counters
    if ($("countTotalRows")) $("countTotalRows").textContent = totalCount;
    if ($("countValidRows")) $("countValidRows").textContent = validCount;
    if ($("countDuplicateRows")) $("countDuplicateRows").textContent = duplicateCount;
    if ($("countInvalidRows")) $("countInvalidRows").textContent = invalidCount;

    // Update Duplicate action buttons & badge
    const exportBtn = $("exportDuplicatesBtn");
    const badgeEl = $("countDuplicateBadge");
    const removeBtn = $("removeDuplicatesBtn");
    const totalExportable = duplicateCount > 0 ? duplicateCount : lastExtractedDuplicates.length;

    if (badgeEl) badgeEl.textContent = totalExportable;
    if (exportBtn) exportBtn.disabled = totalExportable === 0;
    if (removeBtn) removeBtn.disabled = duplicateCount === 0;

    // Update Duplicate Notice Banner
    const noticeBar = $("duplicateNoticeBar");
    const noticeCount = $("duplicateNoticeCount");
    if (noticeBar) {
        if (duplicateCount > 0) {
            noticeBar.classList.remove("hidden");
            if (noticeCount) noticeCount.textContent = duplicateCount.toLocaleString();
        } else {
            noticeBar.classList.add("hidden");
        }
    }

    // Filter rows
    let displayRows = parsedRows;
    if (currentFilter === "valid") {
        displayRows = parsedRows.filter(r => !r.isInvalid && !r.isDuplicate);
    } else if (currentFilter === "duplicate") {
        displayRows = parsedRows.filter(r => r.isDuplicate);
    } else if (currentFilter === "invalid") {
        displayRows = parsedRows.filter(r => r.isInvalid);
    }

    const tbody = $("previewTableBody");
    if (!tbody) return;

    if (displayRows.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" class="py-8 text-center text-slate-400 font-semibold">
                    No rows match filter "${currentFilter}".
                </td>
            </tr>
        `;
        return;
    }

    // Determine slice range based on previewLimit
    const totalDisplay = displayRows.length;
    const limit = previewLimit === "all" ? totalDisplay : Math.min(Number(previewLimit) || 500, totalDisplay);
    const slice = displayRows.slice(0, limit);

    // Update Showing info text & button states
    const showingInfo = $("previewShowingInfo");
    if (showingInfo) {
        if (totalDisplay === 0) {
            showingInfo.textContent = "Showing 0 records";
        } else if (limit >= totalDisplay) {
            showingInfo.textContent = `Showing all ${totalDisplay.toLocaleString()} records`;
        } else {
            showingInfo.textContent = `Showing 1–${limit.toLocaleString()} of ${totalDisplay.toLocaleString()} records`;
        }
    }

    const btnLoadMore = $("btnLoadMoreRows");
    const btnShowAll = $("btnShowAllRows");
    const btnShowAllCount = $("btnShowAllCount");
    if (btnShowAllCount) btnShowAllCount.textContent = totalDisplay.toLocaleString();

    if (btnLoadMore) {
        btnLoadMore.style.display = (limit < totalDisplay) ? "inline-flex" : "none";
    }
    if (btnShowAll) {
        btnShowAll.style.display = (limit < totalDisplay) ? "inline-flex" : "none";
    }

    tbody.innerHTML = slice.map(row => {
        let rowBg = "hover:bg-slate-50";
        let badge = "";

        if (row.isInvalid) {
            rowBg = "bg-rose-50/70 text-rose-950";
            badge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700 border border-rose-200">✕ ${escapeHtml(row.reason)}</span>`;
        } else if (row.isDuplicate) {
            rowBg = "bg-amber-50/80 text-amber-950";
            const cat = row.duplicateType === "database" ? "Database" : "In File";
            badge = `
                <div class="inline-flex flex-col items-end">
                    <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300" title="${escapeHtml(row.reason)}">
                        ⚠️ Skipped (${cat})
                    </span>
                    <span class="text-[9.5px] font-bold text-amber-700 mt-0.5 max-w-[210px] truncate" title="${escapeHtml(row.reason)}">${escapeHtml(row.reason)}</span>
                </div>
            `;
        } else if (row.hasBlankRequired) {
            rowBg = "bg-yellow-50/70";
            badge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300" title="Blank Order / Print ISSN / Title will be filled during checking">⚠️ Fill During Check</span>`;
        } else {
            badge = `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">✓ Ready</span>`;
        }

        const isOthersUpload = currentMode === "others_book" || currentMode === "others_journal";
        const boxDisplay = isOthersUpload
            ? `<div class="text-[11px] font-mono"><span class="font-bold text-slate-700">${escapeHtml(row.order || "⚠️ Blank")}</span> <span class="text-slate-400">/</span> <span class="text-indigo-700 font-bold">${escapeHtml(row.issn || "—")}</span></div>`
            : ((currentMode === "reboxing" || currentMode === "journal_rebox")
                ? `<span class="text-slate-400 italic font-mono text-[11px]">NULL (Unassigned)</span>`
                : `<span class="font-mono font-bold text-slate-800">${escapeHtml(row.boxno || '—')}</span>`);

        const qtyDisplay = (row.quantity_part && row.quantity_part > 1)
            ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black bg-amber-100 text-amber-800 border border-amber-300 font-mono">📚 ${row.quantity_part}</span>`
            : `<span class="font-mono text-slate-600 font-bold text-xs">${row.quantity_part || 1}</span>`;

        return `
            <tr class="${rowBg} transition">
                <td class="py-2.5 px-3.5 font-mono text-slate-400 text-[11px]">${row.sourceRow}</td>
                <td class="py-2.5 px-3.5 font-mono font-black text-slate-900">${escapeHtml(row.isbn)}</td>
                <td class="py-2.5 px-3.5 text-slate-700 truncate max-w-[220px]" title="${escapeHtml(row.title)}">${escapeHtml(row.title || 'Untitled')}</td>
                <td class="py-2.5 px-3.5 text-slate-700 font-semibold">${escapeHtml(row.project || '—')}</td>
                <td class="py-2.5 px-3.5 text-slate-700 font-semibold">${escapeHtml(row.lotno || '—')}</td>
                <td class="py-2.5 px-3.5 text-center">${qtyDisplay}</td>
                <td class="py-2.5 px-3.5">${boxDisplay}</td>
                <td class="py-2.5 px-3.5 text-right pr-4">
                    <div class="inline-flex items-center gap-2">
                        ${badge}
                        <button type="button" onclick="removeSingleRow(${row.sourceRow})" class="text-slate-300 hover:text-rose-600 transition font-black text-xs px-1" title="Remove this record from preview">✕</button>
                    </div>
                </td>
            </tr>
        `;
    }).join("");
}

function loadMorePreviewRows() {
    if (previewLimit === "all") return;
    previewLimit = (Number(previewLimit) || 500) + 500;
    renderPreviewTable();
}

function showAllPreviewRows() {
    previewLimit = "all";
    renderPreviewTable();
}

function filterPreviewTable(filter) {
    currentFilter = filter;

    const btnAll = $("filterAllBtn");
    const btnValid = $("filterValidBtn");
    const btnDuplicate = $("filterDuplicateBtn");
    const btnInvalid = $("filterInvalidBtn");

    [btnAll, btnValid, btnDuplicate, btnInvalid].forEach(b => {
        if (b) b.className = "px-3 py-1.5 rounded-lg text-slate-600 hover:bg-white/60";
    });

    if (filter === "valid" && btnValid) {
        btnValid.className = "px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 font-black shadow-xs";
    } else if (filter === "duplicate" && btnDuplicate) {
        btnDuplicate.className = "px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 font-black shadow-xs";
    } else if (filter === "invalid" && btnInvalid) {
        btnInvalid.className = "px-3 py-1.5 rounded-lg bg-rose-50 text-rose-800 font-black shadow-xs";
    } else if (btnAll) {
        btnAll.className = "px-3 py-1.5 rounded-lg bg-white text-slate-900 font-black shadow-xs";
    }

    renderPreviewTable();
}

/* =========================================================
   REMOVE DUPLICATES & ROWS FROM PREVIEW
   ========================================================= */
function removeDuplicatesFromPreview() {
    const duplicates = parsedRows.filter(r => r.isDuplicate);
    if (duplicates.length === 0) {
        alert("There are no duplicate records to remove.");
        return;
    }

    if (!confirm(`Are you sure you want to remove all ${duplicates.length} duplicate record(s) from the preview table?\n\nThey have been extracted and can be downloaded anytime using "Export Duplicates".`)) {
        return;
    }

    // Preserve in lastExtractedDuplicates for downloading
    lastExtractedDuplicates = [...duplicates];

    // Filter out duplicates
    parsedRows = parsedRows.filter(r => !r.isDuplicate);

    renderPreviewTable();

    const cleanValidCount = parsedRows.filter(r => !r.isInvalid && !r.isDuplicate).length;
    const uploadBtn = $("uploadBtn");
    const uploadBtnText = $("uploadBtnText");
    if (uploadBtn) uploadBtn.disabled = cleanValidCount === 0;
    if (uploadBtnText) {
        uploadBtnText.textContent = cleanValidCount > 0
            ? `Upload ${cleanValidCount.toLocaleString()} Unique Records`
            : `Upload to Database`;
    }

    showStatusAlert(
        `🧹 <strong>Removed Duplicates:</strong> Successfully removed ${duplicates.length} duplicate records from the table.<br>` +
        `Remaining: <strong>${cleanValidCount}</strong> clean unique record(s) ready to upload. <button type="button" onclick="downloadDuplicatesReport('xlsx')" class="ml-2 font-black text-blue-700 underline">Download Extracted Duplicates (.xlsx)</button>`,
        "ok"
    );
}

function removeSingleRow(sourceRow) {
    const idx = parsedRows.findIndex(r => r.sourceRow === sourceRow);
    if (idx === -1) return;

    const removed = parsedRows.splice(idx, 1)[0];
    if (removed && removed.isDuplicate) {
        if (!lastExtractedDuplicates.some(r => r.sourceRow === sourceRow)) {
            lastExtractedDuplicates.push(removed);
        }
    }

    renderPreviewTable();

    const cleanValidCount = parsedRows.filter(r => !r.isInvalid && !r.isDuplicate).length;
    const uploadBtn = $("uploadBtn");
    const uploadBtnText = $("uploadBtnText");
    if (uploadBtn) uploadBtn.disabled = cleanValidCount === 0;
    if (uploadBtnText) {
        uploadBtnText.textContent = cleanValidCount > 0
            ? `Upload ${cleanValidCount.toLocaleString()} Unique Records`
            : `Upload to Database`;
    }
}

/* =========================================================
   EXTRACTED DUPLICATES EXPORT (EXCEL & CSV)
   ========================================================= */
function downloadDuplicatesReport(format = "xlsx") {
    const activeDuplicates = parsedRows.filter(r => r.isDuplicate);
    const reportRows = activeDuplicates.length > 0 ? activeDuplicates : lastExtractedDuplicates;

    if (!reportRows || reportRows.length === 0) {
        alert("No duplicate records found to export.");
        return;
    }

    const nowStr = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `extracted_duplicates_${currentMode}_${nowStr}.${format === "xlsx" ? "xlsx" : "csv"}`;

    const exportData = reportRows.map(r => ({
        "Source Row": r.sourceRow,
        "ISBN": r.isbn,
        "Title": r.title || "Untitled",
        "Project": r.project || "",
        "Lot No": r.lotno || "",
        "Box No": r.rawBoxno || r.boxno || "",
        "Qty/Part": r.quantity_part || 1,
        "Duplicate Category": r.duplicateType === "database" ? "Already in Database" : "Duplicate in File",
        "Duplicate Details": r.reason,
        "Status": "Skipped / Excluded from Upload",
        "Extracted At": new Date().toLocaleString()
    }));

    if (format === "xlsx" && typeof XLSX !== "undefined") {
        const ws = XLSX.utils.json_to_sheet(exportData);
        ws["!cols"] = [
            { wch: 12 }, // Source Row
            { wch: 20 }, // ISBN
            { wch: 38 }, // Title
            { wch: 16 }, // Project
            { wch: 14 }, // Lot No
            { wch: 14 }, // Box No
            { wch: 12 }, // Qty/Part
            { wch: 24 }, // Duplicate Category
            { wch: 42 }, // Duplicate Details
            { wch: 30 }, // Status
            { wch: 22 }  // Extracted At
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Extracted Duplicates");
        XLSX.writeFile(wb, fileName);
    } else {
        const headers = ["Source Row", "ISBN", "Title", "Project", "Lot No", "Box No", "Qty/Part", "Duplicate Category", "Duplicate Details", "Status", "Extracted At"];
        const csvRows = [headers.join(",")];
        exportData.forEach(item => {
            const row = headers.map(h => `"${String(item[h] ?? "").replace(/"/g, '""')}"`);
            csvRows.push(row.join(","));
        });
        downloadFile(csvRows.join("\r\n"), fileName);
    }
}

/* =========================================================
   EXECUTE CHUNKED UPLOAD (UPLOADS ONLY CLEAN UNIQUE RECORDS)
   ========================================================= */
async function executeUpload() {
    if (!adminOnly()) return;

    const cleanRows = parsedRows.filter(r => !r.isInvalid && !r.isDuplicate);
    const duplicateRows = parsedRows.filter(r => r.isDuplicate);
    const invalidRows = parsedRows.filter(r => r.isInvalid);

    if (!cleanRows.length) {
        alert("There are no unique, valid records to upload.\n\nAll records in this file are either duplicates or invalid.");
        return;
    }

    const isQaMode = currentMode === "journal_qa";
    const isOthersMode = currentMode === "others_book" || currentMode === "others_journal";
    const targetTable = isQaMode
        ? "journal_qa_list"
        : (isOthersMode
            ? "others_checking_list"
            : (currentMode === "journal_rebox"
                ? "journal_rebox_packing_list"
                : (currentMode === "journal"
                    ? "journal_packing_list"
                    : (currentMode === "inventory" ? "packing_list" : "rebox_packing_list"))));
    const modeLabel = isQaMode
        ? "Journal QA Manifest (journal_qa_list — A–N required, O–U blank For QA)"
        : (currentMode === "others_book"
            ? "Others Book Checking (others_checking_list — item_type: book)"
            : (currentMode === "others_journal"
                ? "Others Journal Checking (others_checking_list — item_type: journal)"
                : (currentMode === "journal_rebox"
                    ? "Journal Reboxing Packing List (Stage 2 - Dedicated table: journal_rebox_packing_list)"
                    : (currentMode === "journal"
                        ? "Journal Packing List (Stage 1 - Dedicated table: journal_packing_list)"
                        : (currentMode === "inventory" ? "Inventory Packing List (Stage 1 - Books: packing_list)" : "Reboxing Packing List (Stage 2 - Reboxing: rebox_packing_list)")))));

    let confirmMsg =
        `🚀 CONFIRM UPLOAD TO DATABASE\n\n` +
        `Mode: ${modeLabel}\n` +
        `Target Table: ${targetTable}\n` +
        `Unique Records to Upload: ${cleanRows.length.toLocaleString()}\n`;

    if (duplicateRows.length > 0) {
        confirmMsg += `Duplicates to Exclude & Skip: ${duplicateRows.length.toLocaleString()} (will NOT be uploaded)\n`;
    }
    if (invalidRows.length > 0) {
        confirmMsg += `Format Errors to Skip: ${invalidRows.length.toLocaleString()}\n`;
    }
    if (currentMode === "reboxing" || currentMode === "journal_rebox") {
        confirmMsg += `Note: All records will be initialized with BOXNO = NULL.\n`;
    }
    confirmMsg += `\nProceed with uploading the ${cleanRows.length.toLocaleString()} unique records?`;

    if (!confirm(confirmMsg)) return;

    isUploading = true;
    const beforeUnloadGuard = (e) => {
        if (isUploading) {
            e.preventDefault();
            e.returnValue = "Upload is still in progress. Leaving now will stop the remaining rows from being saved.";
            return e.returnValue;
        }
    };
    window.addEventListener("beforeunload", beforeUnloadGuard);

    const uploadBtn = $("uploadBtn");
    const previewBtn = $("previewBtn");
    if (uploadBtn) uploadBtn.disabled = true;
    if (previewBtn) previewBtn.disabled = true;

    const progressBox = $("progressBox");
    const progressText = $("progressText");
    const progressPercent = $("progressPercent");
    const progressBar = $("progressBar");

    if (progressBox) progressBox.classList.remove("hidden");
    showStatusAlert("⏳ Starting upload to Supabase... Please keep this tab open until 100% complete.", "working");

    try {
        const BATCH_SIZE = (currentMode === "journal" || currentMode === "journal_rebox" || isOthersMode || isQaMode) ? 250 : 500;
        const total = cleanRows.length;
        const now = new Date().toISOString();

        let hasDbQtyPartCol = false;
        if (currentMode === "reboxing") {
            try {
                const { error: testColErr } = await sb.from("rebox_packing_list").select("quantity_part").limit(1);
                hasDbQtyPartCol = !testColErr;
            } catch (e) {
                hasDbQtyPartCol = false;
            }
        } else if (currentMode === "inventory") {
            try {
                const { error: testColErr } = await sb.from("packing_list").select("quantity_part").limit(1);
                hasDbQtyPartCol = !testColErr;
            } catch (e) {
                hasDbQtyPartCol = false;
            }
        }

        let hasJournalNativeCols = true;
        if (currentMode === "journal_rebox") {
            try {
                const { error: testColErr } = await sb.from("journal_rebox_packing_list").select("issn, order_num").limit(1);
                if (testColErr) {
                    hasJournalNativeCols = false;
                }
            } catch (e) {
                hasJournalNativeCols = false;
            }
        } else if (currentMode === "journal") {
            try {
                const { error: testColErr } = await sb.from("journal_packing_list").select("issn, order_num").limit(1);
                if (testColErr) {
                    hasJournalNativeCols = false;
                }
            } catch (e) {
                hasJournalNativeCols = false;
            }
        }

        for (let i = 0; i < total; i += BATCH_SIZE) {
            const chunk = cleanRows.slice(i, i + BATCH_SIZE);
            const currentCount = Math.min(i + BATCH_SIZE, total);
            const percent = Math.round((currentCount / total) * 100);

            if (progressText) progressText.textContent = `Uploading ${currentCount.toLocaleString()} / ${total.toLocaleString()} unique records to ${targetTable}...`;
            if (progressPercent) progressPercent.textContent = `${percent}%`;
            if (progressBar) progressBar.style.width = `${percent}%`;

            let batchPayload = [];
            if (isQaMode) {
                batchPayload = chunk.map(r => ({
                    project: r.project,
                    lotno: r.lotno,
                    boxno: r.boxno,
                    isbn: r.isbn,
                    counts: r.counts,
                    order_num: r.order,
                    issn: r.issn,
                    title: r.title,
                    publisher: r.publisher,
                    publication_year: r.year,
                    volume: r.volume,
                    issues: r.issues,
                    parts: r.parts,
                    inventory_status_ph: r.initialStatus,
                    s3_path_image: r.s3PathImage,
                    front_cover_image: null,
                    back_cover_image: null,
                    title_page_image: null,
                    spine_image: null,
                    edition_notice_image: null,
                    box_a_image: null,
                    box_b_image: null,
                    qa_status: "For QA",
                    created_at: now,
                    updated_at: now
                }));
            } else if (isOthersMode) {
                // Check if others_checking_list has the native `quantity` column
                let hasOthersQtyCol = true;
                try {
                    const { error: qErr } = await sb.from("others_checking_list").select("quantity").limit(1);
                    if (qErr) hasOthersQtyCol = false;
                } catch (e) { hasOthersQtyCol = false; }

                const itemTypeVal = currentMode === "others_book" ? "book" : "journal";

                // Look up existing (item_type, project, isbn) rows in DB so duplicate uploads ADD quantity instead of creating duplicate rows
                const existingMap = new Map();
                const uniqueIsbns = Array.from(new Set(chunk.map(r => r.isbn).filter(Boolean)));
                if (uniqueIsbns.length > 0) {
                    try {
                        const selCols = hasOthersQtyCol ? "id, project, isbn, quantity, remarks" : "id, project, isbn, remarks";
                        const { data: exRows } = await sb
                            .from("others_checking_list")
                            .select(selCols)
                            .eq("item_type", itemTypeVal)
                            .in("isbn", uniqueIsbns);
                        (exRows || []).forEach(ex => {
                            const k = `${String(ex.project || "Others").toLowerCase().trim()}|${String(ex.isbn || "").replace(/[\s-]/g, "").toUpperCase()}`;
                            if (!existingMap.has(k)) existingMap.set(k, ex);
                        });
                    } catch (e) {
                        console.warn("Others existing qty lookup warning:", e);
                    }
                }

                const toInsert = [];
                for (const r of chunk) {
                    const addQty = Math.max(1, parseInt(r.quantity || 1, 10) || 1);
                    const k = `${String(r.project || "Others").toLowerCase().trim()}|${String(r.isbn || "").replace(/[\s-]/g, "").toUpperCase()}`;
                    const ex = existingMap.get(k);
                    if (ex) {
                        let prevQty = 1;
                        if (hasOthersQtyCol && ex.quantity) {
                            prevQty = Math.max(1, parseInt(ex.quantity, 10) || 1);
                        } else if (ex.remarks) {
                            const m = String(ex.remarks).match(/\[QTY:(\d+)\]/);
                            if (m) prevQty = Math.max(1, parseInt(m[1], 10) || 1);
                        }
                        const newQty = prevQty + addQty;
                        const upd = { updated_at: now };
                        if (hasOthersQtyCol) {
                            upd.quantity = newQty;
                        } else {
                            const cleanRem = String(ex.remarks || "").replace(/\[QTY:\d+\]/g, "").trim();
                            upd.remarks = `[QTY:${newQty}]${cleanRem ? " " + cleanRem : ""}`;
                        }
                        await sb.from("others_checking_list").update(upd).eq("id", ex.id);
                        ex.quantity = newQty;
                    } else {
                        const rowObj = {
                            item_type: itemTypeVal,
                            lotno: r.lotno,
                            isbn: r.isbn,
                            order_num: r.order || null,
                            issn: r.issn || null,
                            title: r.title || null,
                            publisher: r.publisher || null,
                            publication_year: r.year || null,
                            volume: r.volume || null,
                            issues: r.issues || null,
                            parts: r.parts || null,
                            project: r.project || "Others",
                            boxno: r.rawBoxno || null,
                            orig_order_num: r.order || null,
                            orig_issn: r.issn || null,
                            orig_title: r.title || null,
                            status: "Pending",
                            created_at: now,
                            updated_at: now
                        };
                        if (hasOthersQtyCol) {
                            rowObj.quantity = addQty;
                        } else if (addQty > 1) {
                            rowObj.remarks = `[QTY:${addQty}]`;
                        }
                        toInsert.push(rowObj);
                    }
                }
                batchPayload = toInsert;
            } else if (currentMode === "journal_rebox") {
                batchPayload = chunk.map(r => {
                    const rowData = {
                        lotno: r.lotno,
                        boxno: null,
                        isbn: r.isbn,
                        title: r.title,
                        project: r.project,
                        status: "Pending",
                        created_at: now,
                        updated_at: now
                    };
                    if (hasJournalNativeCols) {
                        rowData.order_num = r.order || null;
                        rowData.issn = r.issn || null;
                        rowData.publisher = r.publisher || null;
                        rowData.publication_year = r.year || null;
                        rowData.volume = r.volume || null;
                        rowData.issues = r.issues || null;
                        rowData.parts = r.parts || "0";
                        rowData.quantity_part = r.quantity_part || 1;
                        rowData.remarks = r.extraRemarks || null;
                    } else if (r.remarks) {
                        rowData.remarks = r.remarks;
                    }
                    return rowData;
                });
            } else if (currentMode === "journal") {
                batchPayload = chunk.map(r => {
                    const item = {
                        lotno: r.lotno,
                        boxno: r.boxno,
                        isbn: r.isbn,
                        title: r.title,
                        project: r.project,
                        status: r.initialStatus || "Pending",
                        inventory_status: r.initialStatus || "Pending",
                        remarks: hasJournalNativeCols ? (r.extraRemarks || null) : (r.remarks || null),
                        created_at: now,
                        updated_at: now
                    };
                    if (hasJournalNativeCols) {
                        item.order_num = r.order || null;
                        item.issn = r.issn || null;
                        item.publisher = r.publisher || null;
                        item.publication_year = r.year || null;
                        item.volume = r.volume || null;
                        item.issues = r.issues || null;
                        item.parts = r.parts || "0";
                    }
                    return item;
                });
            } else if (currentMode === "inventory") {
                batchPayload = chunk.map(r => {
                    const rowData = {
                        isbn: r.isbn,
                        title: r.title,
                        project: r.project,
                        lotno: r.lotno,
                        boxno: r.boxno,
                        status: r.initialStatus || "Pending",
                        inventory_status: r.initialStatus || "Pending",
                        endorsement_status: null,
                        scanned_by: null,
                        scanned_at: null,
                        created_at: now,
                        updated_at: now
                    };

                    let finalRemarks = r.remarks || "";
                    if (hasDbQtyPartCol) {
                        rowData.quantity_part = r.quantity_part || 1;
                    }
                    if (r.quantity_part && r.quantity_part > 1) {
                        const qtyTag = `[Qty/Part: ${r.quantity_part}]`;
                        if (!finalRemarks.includes(qtyTag)) {
                            finalRemarks = finalRemarks ? `${finalRemarks} ${qtyTag}` : qtyTag;
                        }
                    }
                    rowData.remarks = finalRemarks || null;
                    return rowData;
                });
            } else {
                batchPayload = chunk.map(r => {
                    const rowData = {
                        isbn: r.isbn,
                        title: r.title,
                        project: r.project,
                        lotno: r.lotno,
                        boxno: null,
                        status: "Pending",
                        scanned_by: null,
                        scanned_at: null,
                        created_at: now,
                        updated_at: now
                    };

                    let finalRemarks = r.remarks || "";
                    if (hasDbQtyPartCol) {
                        rowData.quantity_part = r.quantity_part || 1;
                    }
                    if (r.quantity_part && r.quantity_part > 1) {
                        const qtyTag = `[Qty/Part: ${r.quantity_part}]`;
                        if (!finalRemarks.includes(qtyTag)) {
                            finalRemarks = finalRemarks ? `${finalRemarks} ${qtyTag}` : qtyTag;
                        }
                    }
                    rowData.remarks = finalRemarks || null;
                    return rowData;
                });
            }

            if (batchPayload.length === 0) {
                uploadedTotal += chunk.length;
                continue;
            }

            // Insert batch with automatic retry (up to 3 attempts) to prevent mid-upload drops on large files
            let lastBatchErr = null;
            for (let attempt = 1; attempt <= 3; attempt++) {
                const { error: insErr } = await sb
                    .from(targetTable)
                    .insert(batchPayload);
                if (!insErr) {
                    lastBatchErr = null;
                    break;
                }
                lastBatchErr = insErr;
                const msgLower = String(insErr.message || "").toLowerCase();
                // Do not retry schema/missing-table errors
                if (msgLower.includes("does not exist") || msgLower.includes("42p01") || msgLower.includes("schema cache")) {
                    break;
                }
                if (attempt < 3) {
                    if (progressText) progressText.textContent = `Transient error on batch ${Math.floor(i / BATCH_SIZE) + 1} — retrying (${attempt}/3)...`;
                    await new Promise(res => setTimeout(res, attempt * 1200));
                }
            }
            if (lastBatchErr) throw lastBatchErr;
        }

        if (duplicateRows.length > 0) {
            lastExtractedDuplicates = [...duplicateRows];
        }

        playScanBeep(true);

        let successHtml =
            `🎉 <strong>Upload Complete!</strong> Successfully inserted <strong>${total.toLocaleString()}</strong> records into <code>${targetTable}</code>.<br>` +
            `${isQaMode ? `• Records are now queued in <a href="journal-qa.html" class="underline font-black text-purple-700">Journal QA Station (For QA) →</a>` : (isOthersMode ? `• Records are now ready in <a href="others-checking.html?type=${currentMode === 'others_book' ? 'book' : 'journal'}" class="underline font-black text-indigo-700">Others ${currentMode === 'others_book' ? 'Book' : 'Journal'} Checking Station →</a>` : (currentMode === 'journal' ? '• Journals are now available in Journal Inventory Receiving.' : (currentMode === 'inventory' ? '• Books are now available in Book Inventory Receiving.' : '• Items are now available in the Reboxing station pending pool.')))}`;

        if ((currentMode === "inventory" || currentMode === "reboxing") && !hasDbQtyPartCol) {
            const tblName = currentMode === "inventory" ? "packing_list" : "rebox_packing_list";
            successHtml += `
                <div class="mt-2.5 p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 text-[11px] font-medium leading-relaxed">
                    💡 <strong>Tip for Administrator:</strong> To enable dedicated native column storage for Quantity/Part in your Supabase database, run this query in Supabase SQL Editor:<br>
                    <code class="bg-white px-2 py-0.5 rounded font-mono font-bold text-indigo-700 select-all block mt-1">ALTER TABLE ${tblName} ADD COLUMN IF NOT EXISTS quantity_part INTEGER DEFAULT 1;</code>
                    <span class="text-slate-500 text-[10.5px] mt-0.5 block">(Until then, parts are automatically recorded in remarks so multi-part book notifications work right away!)</span>
                </div>
            `;
        }

        if (duplicateRows.length > 0) {
            successHtml += `
                <div class="mt-3 p-3 bg-amber-100/80 border border-amber-300 rounded-2xl text-amber-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
                    <div>
                        <div class="font-black text-xs">⚠️ ${duplicateRows.length.toLocaleString()} duplicate record(s) excluded & extracted.</div>
                        <div class="text-[11px] font-medium text-amber-800">These duplicates were not inserted into the database. You can download the extracted report below:</div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <button type="button" onclick="downloadDuplicatesReport('xlsx')" class="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-xl text-xs font-black shadow-xs transition active:scale-95">
                            📥 Download Duplicates (.xlsx)
                        </button>
                        <button type="button" onclick="downloadDuplicatesReport('csv')" class="px-3 py-1.5 bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold transition">
                            📄 CSV
                        </button>
                    </div>
                </div>
            `;
        }

        showStatusAlert(successHtml, "ok");
        alert(
            `✅ Upload Successful!\n\n${total.toLocaleString()} unique records added to ${targetTable}.\n` +
            (duplicateRows.length > 0 ? `\n⚠️ ${duplicateRows.length.toLocaleString()} duplicate records were excluded from upload and extracted.` : "")
        );

        clearSelectedFile();

    } catch (err) {
        console.error("UPLOAD ERROR:", err);
        playScanBeep(false);
        const errStr = String(err.message || err);
        if ((currentMode === "journal" || isOthersMode || isQaMode) && (errStr.includes("journal_packing_list") || errStr.includes("others_checking_list") || errStr.includes("journal_qa_list") || errStr.includes("42P01") || errStr.includes("PGRST205") || errStr.includes("does not exist") || errStr.includes("schema cache"))) {
            const missingTbl = isQaMode ? "journal_qa_list" : (isOthersMode ? "others_checking_list" : "journal_packing_list");
            const missingTableMsg = `
                ❌ <strong>Dedicated Table <code>${missingTbl}</code> Not Found in Supabase!</strong><br>
                The new table has not been created yet in your database.<br>
                <div class="mt-2.5 flex items-center gap-2">
                    <button type="button" onclick="openJournalSqlModal()" class="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-bold hover:bg-slate-800">
                        ⚡ View &amp; Copy SQL Setup Script
                    </button>
                    <a href="https://supabase.com/dashboard" target="_blank" rel="noopener" class="text-blue-600 font-bold text-xs underline">
                        Open Supabase SQL Editor ↗
                    </a>
                </div>
            `;
            showStatusAlert(missingTableMsg, "bad");
            alert(`Table '${missingTbl}' does not exist yet in Supabase.\n\nPlease click the SQL Setup Script button to copy and run the schema in your Supabase SQL Editor.`);
            if (typeof openJournalSqlModal === "function") {
                openJournalSqlModal();
            }
        } else {
            showStatusAlert(`❌ Upload failed: ${err.message || err}`, "bad");
            alert("Upload failed: " + (err.message || err));
        }
    } finally {
        isUploading = false;
        window.removeEventListener("beforeunload", beforeUnloadGuard);
        if (uploadBtn) uploadBtn.disabled = false;
        if (previewBtn) previewBtn.disabled = false;
    }
}

/* =========================================================
   TEMPLATE DOWNLOADS (EXCEL .xlsx & CSV .csv)
   ========================================================= */
function downloadActiveTemplate(format = "xlsx") {
    let headers = [];
    let sampleRows = [];
    let fileName = "";

    if (currentMode === "journal_qa") {
        headers = [
            "Project", "Lot No.", "Box No.", "ISBN", "Counts", "Order", "Print ISSN",
            "Journal name", "Publisher", "Publication Year", "Volume", "Issues", "Parts",
            "Inventory Status  PH (Dropdown)", "S3 Path Image",
            "Front Cover Image (Client)", "Back Cover Image (Internal)", "Title Page Image (Client)",
            "Spine Image (Client)", "Edition Notice Image (Client)", "Box A Image (Internal)",
            "Box B Image (Internal)", "QA STATUS"
        ];
        sampleRows = [
            ["Jaguar Phase 09 - Journals", "Lot-160J", "192", "4679377686", "1", "Jag Journals Order 2", "0010-3616", "Communications in Mathematical Physics", "Springer Nature Journals", "2017", "355", "3", "1", "Ok For Scanning", "innoscanjagjx1-s3/Phase-09/Lot-160J/2026-12-03/4679377686", "", "", "", "", "", "", "", ""],
            ["Jaguar Phase 09 - Journals", "Lot-160J", "192", "8932564150", "1", "Jag Journals Order 2", "0022-3239", "Journal of Optimization Theory and Applications", "Springer Nature Journals", "2018", "179", "3", "1", "Ok For Scanning", "innoscanjagjx1-s3/Phase-09/Lot-160J/2026-12-03/8932564150", "", "", "", "", "", "", "", ""]
        ];
        fileName = format === "xlsx" ? "journal_qa_template.xlsx" : "journal_qa_template.csv";
    } else if (currentMode === "others_book" || currentMode === "others_journal") {
        headers = [
            "Lot No.", "ISBN", "Order", "Print ISSN", "Title",
            "Publisher", "Publication Year", "Volume", "Issues", "Parts", "Project"
        ];
        sampleRows = currentMode === "others_book"
            ? [
                ["Lot-160", "9780140449136", "Jaguar order 1", "", "The Odyssey", "", "", "", "", "", "Others"],
                ["Lot-160", "5665656588", "", "", "", "", "", "", "", "", "Others"]
            ]
            : [
                ["Lot-160J", "3146598843", "Jaguar order 1", "0001-6489", "Acta Oto-Laryngologica", "", "", "", "", "", "Others"],
                ["Lot-160", "5665656588", "Others", "", "", "", "", "", "", "", "Others"]
            ];
        fileName = currentMode === "others_book"
            ? (format === "xlsx" ? "others_book_checking_template.xlsx" : "others_book_checking_template.csv")
            : (format === "xlsx" ? "others_journal_checking_template.xlsx" : "others_journal_checking_template.csv");
    } else if (currentMode === "journal_rebox") {
        headers = [
            "Lot No.", "Order", "ISBN", "Print ISSN",
            "Journal name", "Publisher", "Publication Year", "Volume",
            "Issues", "Parts", "Project"
        ];
        sampleRows = [
            ["Lot-156J", "", "3614807238", "0001-9054", "Aequationes Mathematicae", "Springer Nature Journals", "2017", "91", "1", "0", "Jaguar Journals"],
            ["Lot-156J", "", "7864404465", "0001-9054", "Aequationes Mathematicae", "Springer Nature Journals", "2017", "91", "2", "0", "Jaguar Journals"],
            ["Lot-156J", "", "7542254515", "0002-5232", "Algebra and Logic", "Springer Nature Journals", "2017", "55", "6", "0", "Jaguar Journals"]
        ];
        fileName = format === "xlsx" ? "journal_rebox_packing_list_template.xlsx" : "journal_rebox_packing_list_template.csv";
    } else if (currentMode === "journal") {
        headers = [
            "Lot No.", "Order", "BOX NO.", "ISBN", "Print ISSN",
            "Journal name", "Publisher", "Publication Year", "Volume",
            "Issues", "Parts", "Project", "Inventory Status  PH (Dropdown)", "Inventory Remarks PH"
        ];
        sampleRows = [
            ["Lot-156J", "", "34", "3614807238", "0001-9054", "Aequationes Mathematicae", "Springer Nature Journals", "2017", "91", "1", "0", "Jaguar Journals", "", ""],
            ["Lot-156J", "", "76", "7864404465", "0001-9054", "Aequationes Mathematicae", "Springer Nature Journals", "2017", "91", "2", "0", "Jaguar Journals", "", ""],
            ["Lot-156J", "", "105", "7542254515", "0002-5232", "Algebra and Logic", "Springer Nature Journals", "2017", "55", "6", "0", "Jaguar Journals", "", ""]
        ];
        fileName = format === "xlsx" ? "journal_packing_list_template.xlsx" : "journal_packing_list_template.csv";
    } else if (currentMode === "inventory") {
        headers = ["ISBN", "TITLE", "PROJECT", "LOTNO", "BOXNO", "QUANTITY/PART"];
        sampleRows = [
            ["9780140449136", "The Odyssey", "Apollo", "LOT-101", "BOX-001", 1],
            ["9780199535569", "Pride and Prejudice (Set of 2)", "Apollo", "LOT-101", "BOX-001", 2],
            ["9780061120084", "To Kill a Mockingbird", "Apollo", "LOT-101", "BOX-002", 1]
        ];
        fileName = format === "xlsx" ? "inventory_packing_list_template.xlsx" : "inventory_packing_list_template.csv";
    } else {
        headers = ["ISBN", "TITLE", "PROJECT", "LOTNO", "QUANTITY/PART"];
        sampleRows = [
            ["9780786842438", "NFL Monday Night Football Club #3", "Mustang", "Lot-151", 1],
            ["9780803659506", "Mcgoon's Cardiac Surgery: An Interprofessional Approach", "Mustang", "Lot-151", 3],
            ["9783540154280", "Schüttgutmechanik", "Jaguar", "Lot-151", 2]
        ];
        fileName = format === "xlsx" ? "reboxing_packing_list_template.xlsx" : "reboxing_packing_list_template.csv";
    }

    if (format === "xlsx" && typeof XLSX !== "undefined") {
        const aoa = [headers, ...sampleRows];
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Manifest");
        XLSX.writeFile(wb, fileName);
    } else {
        if (format === "xlsx") {
            fileName = fileName.replace(/\.xlsx$/i, ".csv");
        }
        const csvContent = [
            headers.map(h => `"${String(h ?? "").replace(/"/g, '""')}"`).join(","),
            ...sampleRows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
        ].join("\r\n");
        downloadFile(csvContent, fileName);
    }
}

function downloadFile(content, fileName) {
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

/* =========================================================
   STATUS ALERT HELPER
   ========================================================= */
function showStatusAlert(html, type = "ok") {
    const box = $("statusAlertBox");
    if (!box) return;
    box.innerHTML = html;
    box.classList.remove("hidden");

    if (type === "ok") {
        box.className = "mt-4 p-4 rounded-2xl text-xs font-bold transition bg-emerald-50 border border-emerald-300 text-emerald-900";
    } else if (type === "bad") {
        box.className = "mt-4 p-4 rounded-2xl text-xs font-bold transition bg-rose-50 border border-rose-300 text-rose-900";
    } else {
        box.className = "mt-4 p-4 rounded-2xl text-xs font-bold transition bg-blue-50 border border-blue-300 text-blue-900";
    }
}

function hideStatusAlert() {
    const box = $("statusAlertBox");
    if (box) box.classList.add("hidden");
}

/* =========================================================
   JOURNAL SQL MODAL HELPERS
   ========================================================= */
const OTHERS_CHECKING_SQL_SNIPPET = `CREATE TABLE IF NOT EXISTS public.others_checking_list (
    id BIGSERIAL PRIMARY KEY,
    item_type TEXT NOT NULL DEFAULT 'journal',
    lotno TEXT NOT NULL,
    isbn TEXT NOT NULL,
    order_num TEXT,
    issn TEXT,
    title TEXT,
    publisher TEXT,
    publication_year TEXT,
    volume TEXT,
    issues TEXT,
    parts TEXT,
    project TEXT NOT NULL DEFAULT 'Others',
    boxno TEXT,
    orig_order_num TEXT,
    orig_issn TEXT,
    orig_title TEXT,
    corrected_order_num TEXT,
    corrected_issn TEXT,
    corrected_title TEXT,
    order_mismatch BOOLEAN DEFAULT FALSE,
    issn_mismatch BOOLEAN DEFAULT FALSE,
    title_mismatch BOOLEAN DEFAULT FALSE,
    was_blank_filled BOOLEAN DEFAULT FALSE,
    status TEXT DEFAULT 'Pending',
    remarks TEXT,
    checked_by TEXT,
    checked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_others_chk_type_proj_lot ON public.others_checking_list (item_type, project, lotno);
CREATE INDEX IF NOT EXISTS idx_others_chk_type_isbn ON public.others_checking_list (item_type, isbn);
CREATE INDEX IF NOT EXISTS idx_others_chk_issn ON public.others_checking_list (issn);
CREATE INDEX IF NOT EXISTS idx_others_chk_status ON public.others_checking_list (status);

ALTER TABLE public.others_checking_list ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'others_checking_list'
          AND policyname = 'Allow public full access on others_checking_list'
    ) THEN
        CREATE POLICY "Allow public full access on others_checking_list"
        ON public.others_checking_list FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';`;

const JOURNAL_QA_SQL_SNIPPET = `CREATE TABLE IF NOT EXISTS public.journal_qa_list (
    id BIGSERIAL PRIMARY KEY,
    project TEXT,
    lotno TEXT NOT NULL,
    boxno TEXT NOT NULL,
    isbn TEXT NOT NULL,
    counts TEXT NOT NULL,
    order_num TEXT NOT NULL,
    issn TEXT NOT NULL,
    title TEXT NOT NULL,
    publisher TEXT NOT NULL,
    publication_year TEXT NOT NULL,
    volume TEXT NOT NULL,
    issues TEXT NOT NULL,
    parts TEXT NOT NULL,
    inventory_status_ph TEXT NOT NULL,
    s3_path_image TEXT NOT NULL,
    front_cover_image TEXT,
    back_cover_image TEXT,
    title_page_image TEXT,
    spine_image TEXT,
    edition_notice_image TEXT,
    box_a_image TEXT,
    box_b_image TEXT,
    qa_status TEXT NOT NULL DEFAULT 'For QA',
    qa_remarks TEXT,
    qa_by TEXT,
    qa_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_journal_qa_lot_box ON public.journal_qa_list (lotno, boxno);
CREATE INDEX IF NOT EXISTS idx_journal_qa_isbn ON public.journal_qa_list (isbn);
CREATE INDEX IF NOT EXISTS idx_journal_qa_status ON public.journal_qa_list (qa_status);
CREATE INDEX IF NOT EXISTS idx_journal_qa_by ON public.journal_qa_list (qa_by);

ALTER TABLE public.journal_qa_list ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'journal_qa_list'
          AND policyname = 'Allow public full access on journal_qa_list'
    ) THEN
        CREATE POLICY "Allow public full access on journal_qa_list"
        ON public.journal_qa_list FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';`;

let defaultJournalSqlCache = null;

function openJournalSqlModal() {
    const m = $("journalSqlModal");
    const ta = $("journalSqlScriptText");
    if (ta) {
        if (defaultJournalSqlCache === null) defaultJournalSqlCache = ta.value;
        if (currentMode === "journal_qa") {
            ta.value = JOURNAL_QA_SQL_SNIPPET;
        } else if (currentMode === "others_book" || currentMode === "others_journal") {
            ta.value = OTHERS_CHECKING_SQL_SNIPPET;
        } else {
            ta.value = defaultJournalSqlCache;
        }
    }
    if (m) m.classList.remove("hidden");
}

function closeJournalSqlModal() {
    const m = $("journalSqlModal");
    if (m) m.classList.add("hidden");
}

async function copyJournalSqlScript() {
    const textarea = $("journalSqlScriptText");
    if (!textarea) return;
    try {
        await navigator.clipboard.writeText(textarea.value);
        const btnText = $("copySqlText");
        const btnIcon = $("copySqlIcon");
        if (btnText) btnText.textContent = "Copied to Clipboard!";
        if (btnIcon) btnIcon.textContent = "✅";
        setTimeout(() => {
            if (btnText) btnText.textContent = "Copy SQL to Clipboard";
            if (btnIcon) btnIcon.textContent = "📋";
        }, 2500);
    } catch (e) {
        textarea.select();
        document.execCommand("copy");
        alert("SQL copied to clipboard!");
    }
}

window.loadMorePreviewRows = loadMorePreviewRows;
window.showAllPreviewRows = showAllPreviewRows;
window.openJournalSqlModal = openJournalSqlModal;
window.closeJournalSqlModal = closeJournalSqlModal;
window.copyJournalSqlScript = copyJournalSqlScript;
