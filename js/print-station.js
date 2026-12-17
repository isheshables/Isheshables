/* =========================================================
   SHEESHABLES WMS — PRINTING STATION CONTROLLER JS
   Carton Routing Slip & Process Card Generation
   High-Contrast Warehouse Grade Visual Replica (Reference Exact)
   ========================================================= */

const $ = id => document.getElementById(id);
const n = v => String(v ?? "").trim();

function getFirstName(fullName) {
    if (!fullName) return "";
    const clean = String(fullName).trim();
    if (!clean) return "";
    const first = clean.split(/\s+/)[0];
    return capitalize(first);
}

// Master Available Boxes List across ALL projects and stations
let masterBoxes = [];
let activeStationFilter = "ALL"; // "ALL" | "book_inventory" | "journal_inventory" | "rebox" | "journal_rebox"
let activeProjectFilter = "ALL";

const STATION_CONFIG = {
    book_inventory: { label: "Book Inventory", short: "Book Inv", icon: "📚" },
    journal_inventory: { label: "Journal Inventory", short: "Journal Inv", icon: "📑" },
    rebox: { label: "Book Rebox", short: "Book Rebox", icon: "📦" },
    journal_rebox: { label: "Journal Rebox", short: "Journal Rebox", icon: "📰" }
};

function getStationShort(source) {
    return STATION_CONFIG[source]?.short || "Carton";
}

function normalizeStationSource(val) {
    if (!val) return "ALL";
    const clean = String(val).trim().toLowerCase();
    if (clean.includes("journal_rebox")) return "journal_rebox";
    if (clean.includes("journal_inv") || clean.includes("journal_packing") || clean === "journal" || clean === "journals") return "journal_inventory";
    if (clean.includes("book_inv") || clean.includes("packing_list") || clean === "inventory" || clean === "book") return "book_inventory";
    if (clean.includes("rebox")) return "rebox";
    return "ALL";
}

let printStationMode = "single"; // "single" | "batch"
let printLayoutMode = "single";  // "single" | "2up" | "4up"
let currentZoom = 1.0;
let selectedSingleBookIndex = 0;
let customSingleSlipOverride = null;
let scannedPrintQueue = []; // FIFO Barcode Scan Queue: 1st scanned = #1 printed

function normalizeBarcodeKey(val) {
    return String(val ?? "").replace(/[-\s]/g, "").trim().toLowerCase();
}

function getBookScanTimestampMs(b) {
    if (!b) return Number.POSITIVE_INFINITY;
    const raw = b._scanOrderTime || b.scanned_at || b.inventory_date || b.scannedAt || b.inventoryDate;
    if (!raw) return Number.POSITIVE_INFINITY;
    const ms = typeof raw === "number" ? raw : new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

/**
 * Sort books strictly First-Scanned -> First-Printed (FIFO by scan timestamp).
 * Unscanned items (no timestamp) remain at the end in their original order.
 */
function sortBooksByFirstScanOrder(list) {
    if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? [...list] : [];
    return list
        .map((item, idx) => ({ item, idx, ms: getBookScanTimestampMs(item) }))
        .sort((a, b) => {
            if (a.ms !== b.ms) return a.ms - b.ms;
            return a.idx - b.idx;
        })
        .map(entry => entry.item);
}

let currentBoxData = {
    source: "rebox",    // "book_inventory" | "journal_inventory" | "rebox" | "journal_rebox"
    project: "Jaguar",
    lotno: "Lot-151",
    boxno: "RB-0069",
    displayBox: "RB-069",
    quantity: 30,       // Physical books total
    isbnCount: 30,      // ISBN total
    operator: "",       // First name who inventoried or reboxed (from database only, never printer)
    cuttingOperator: "", // Optional cutting operator/initials
    scannerOperator: "", // Optional scanner operator/initials
    scannerType: "IBML", // "Ricoh/Canon" | "IBML" | ""
    category: "IBML",
    templateStyle: "box", // "box" (carton routing slip) | "book_slips" (individual book slips) | "both" (box + all book slips)
    boxSlipStyle: "new2026", // "new2026" (default / exact user grid) | "classic" (photo replica)
    books: [],          // Individual books inside current box
    paperTint: "white",
    scannableMode: "none", // "none" | "barcode" | "qrcode"
    processes: {
        inventory: true, // Always checked by default (Reference Photo & User Spec)
        cutting: false,
        endorsement: false,
        scanning: false,
        storage: false
    },
    remarksNotes: {
        mismatch: "",
        rejects: "",
        excess: "",
        duplicate: "",
        notApproved: ""
    }
};

let batchConfig = {
    station: "ALL",
    project: "Jaguar",
    fromBox: "RB-0001",
    toBox: "RB-0010"
};

/* =========================================================
   INITIALIZATION
   ========================================================= */

document.addEventListener("DOMContentLoaded", async () => {
    // 1. User authentication badge
    const user = localStorage.getItem("userName") || localStorage.getItem("username") || "Staff";
    if ($("stationUserDisplay")) $("stationUserDisplay").textContent = user;

    // Check cached books from operational station in sessionStorage
    try {
        const cachedRaw = sessionStorage.getItem("sheeshables_print_books");
        if (cachedRaw) {
            const cachedList = JSON.parse(cachedRaw);
            if (Array.isArray(cachedList) && cachedList.length > 0) {
                currentBoxData.books = sortBooksByFirstScanOrder(cachedList);
            }
        }
    } catch (e) {
        console.warn("Notice reading cached print books:", e);
    }

    // 2. Parse URL parameters if any (e.g. ?source=book_inventory&project=Apollo&lot=P3MPH-07&box=BOX-003&qty=23&isbns=3)
    const urlParams = parseUrlParameters();
    if (urlParams?.source && urlParams.source !== "ALL") {
        activeStationFilter = urlParams.source;
    }
    if (urlParams?.category || urlParams?.scannerType) {
        currentBoxData.scannerType = urlParams.category || urlParams.scannerType;
        currentBoxData.category = currentBoxData.scannerType;
    }
    if (urlParams?.template) {
        setTemplateStyle(urlParams.template);
    } else {
        updateTemplateStyleUi();
    }
    if (urlParams?.bookIdx !== undefined && !isNaN(urlParams.bookIdx)) {
        selectedSingleBookIndex = urlParams.bookIdx;
    }
    if (urlParams?.isbn) {
        const books = getBooksForCurrentBox();
        const foundIdx = books.findIndex(b => String(b.isbn || b.barcode || b.print_issn || "").toLowerCase() === urlParams.isbn.toLowerCase());
        if (foundIdx !== -1) {
            selectedSingleBookIndex = foundIdx;
        } else {
            customSingleSlipOverride = {
                isbn: urlParams.isbn,
                title: urlParams.title || "",
                expublist: "No"
            };
        }
    }
    updateScannerHardwareUi();

    // 3. Initialize with verified database snapshot of all 117 boxes immediately
    initializeDefaultBoxList(urlParams);

    // 4. Setup batch dropdown options
    populateBatchDropdowns();

    // 5. Render initial preview
    updateSlipPreview();

    // 6. Egress-optimized live sync:
    //    - If opened directly for a specific box (?box=...), ONLY fetch that 1 box (~5 KB instead of all 4 tables).
    //    - Otherwise load lightweight box summaries once (click "Sync" anytime to refresh).
    //    - Realtime auto-refetch of all 4 tables is disabled to prevent massive Supabase egress spikes.
    if (urlParams?.box) {
        const activeEntry = findMatchingBox(urlParams.box, urlParams.project, urlParams.source) || masterBoxes[0];
        if (activeEntry) {
            verifySingleBoxLive(activeEntry);
        }
    } else {
        loadLiveBoxesData(urlParams);
    }

    // 7. Setup keyboard shortcut (Ctrl+P / Cmd+P)
    window.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
            e.preventDefault();
            triggerPrint();
        }
    });
});

/* =========================================================
   MASTER BOX LIST INITIALIZATION & POPULATION
   ========================================================= */

/**
 * Pre-populates all 117 verified warehouse boxes immediately so the user
 * NEVER sees an empty dropdown or only 1 box while waiting for network.
 */
function initializeDefaultBoxList(urlParams = null) {
    const rawBoxData = [{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0001","count":32,"titlesCount":32},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0002","count":30,"titlesCount":30},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0003","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0004","count":32,"titlesCount":32},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0006","count":26,"titlesCount":26},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0010","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0011","count":24,"titlesCount":24},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0012","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0013","count":21,"titlesCount":21},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0014","count":34,"titlesCount":34},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0015","count":21,"titlesCount":21},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0017","count":31,"titlesCount":31},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0018","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0020","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0022","count":32,"titlesCount":32},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0024","count":30,"titlesCount":30},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0025","count":22,"titlesCount":22},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0026","count":22,"titlesCount":22},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0028","count":24,"titlesCount":24},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0029","count":30,"titlesCount":30},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0031","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0032","count":32,"titlesCount":32},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0033","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0034","count":29,"titlesCount":29},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0036","count":34,"titlesCount":34},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0037","count":26,"titlesCount":26},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0038","count":35,"titlesCount":35},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0039","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0040","count":26,"titlesCount":26},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0042","count":21,"titlesCount":21},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0043","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0044","count":23,"titlesCount":23},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0045","count":31,"titlesCount":31},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0046","count":23,"titlesCount":23},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0047","count":20,"titlesCount":20},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0048","count":32,"titlesCount":32},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0049","count":16,"titlesCount":16},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0050","count":17,"titlesCount":17},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0051","count":28,"titlesCount":28},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0052","count":26,"titlesCount":26},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0053","count":22,"titlesCount":22},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0054","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0055","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0056","count":24,"titlesCount":24},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0060","count":21,"titlesCount":21},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0061","count":23,"titlesCount":23},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0063","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0065","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0066","count":26,"titlesCount":26},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0067","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0069","count":30,"titlesCount":30},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0072","count":20,"titlesCount":20},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0073","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0074","count":31,"titlesCount":31},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0075","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0076","count":26,"titlesCount":26},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0077","count":32,"titlesCount":32},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0080","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0081","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0082","count":18,"titlesCount":18},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0084","count":20,"titlesCount":20},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0085","count":28,"titlesCount":28},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0086","count":20,"titlesCount":20},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0087","count":21,"titlesCount":21},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0088","count":22,"titlesCount":22},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0089","count":17,"titlesCount":17},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0091","count":29,"titlesCount":29},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0092","count":28,"titlesCount":28},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0093","count":31,"titlesCount":31},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0094","count":28,"titlesCount":28},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0095","count":26,"titlesCount":26},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0098","count":29,"titlesCount":29},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0099","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0101","count":18,"titlesCount":18},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0102","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0105","count":20,"titlesCount":20},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0106","count":26,"titlesCount":26},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0108","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0111","count":20,"titlesCount":20},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0112","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0113","count":28,"titlesCount":28},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0116","count":23,"titlesCount":23},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0117","count":19,"titlesCount":19},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0118","count":21,"titlesCount":21},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0120","count":24,"titlesCount":24},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0122","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0123","count":23,"titlesCount":23},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0124","count":13,"titlesCount":13},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0128","count":33,"titlesCount":33},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0129","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0132","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0133","count":24,"titlesCount":24},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0134","count":28,"titlesCount":28},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0135","count":22,"titlesCount":22},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0137","count":24,"titlesCount":24},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0140","count":28,"titlesCount":28},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0141","count":24,"titlesCount":24},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0142","count":33,"titlesCount":33},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0144","count":22,"titlesCount":22},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0145","count":22,"titlesCount":22},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0147","count":24,"titlesCount":24},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0149","count":22,"titlesCount":22},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0150","count":27,"titlesCount":27},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0153","count":22,"titlesCount":22},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0154","count":25,"titlesCount":25},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0155","count":32,"titlesCount":32},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0158","count":26,"titlesCount":26},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-0159","count":32,"titlesCount":32},{"project":"Jaguar","lotno":"Lot-151","boxno":"RB-631","count":25,"titlesCount":25},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0005","count":12,"titlesCount":8},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0007","count":16,"titlesCount":16},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0009","count":12,"titlesCount":11},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0016","count":19,"titlesCount":19},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0019","count":19,"titlesCount":18},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0021","count":20,"titlesCount":20},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0023","count":16,"titlesCount":16},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0027","count":10,"titlesCount":10},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0030","count":15,"titlesCount":13},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0035","count":9,"titlesCount":4},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0041","count":17,"titlesCount":17},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0057","count":25,"titlesCount":24},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0059","count":15,"titlesCount":13},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0064","count":16,"titlesCount":15},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0068","count":17,"titlesCount":12},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0070","count":10,"titlesCount":6},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0071","count":21,"titlesCount":21},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0078","count":11,"titlesCount":11},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0079","count":11,"titlesCount":9},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0083","count":17,"titlesCount":16},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0090","count":8,"titlesCount":6},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0096","count":17,"titlesCount":15},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0097","count":8,"titlesCount":4},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0100","count":13,"titlesCount":13},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0103","count":14,"titlesCount":12},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0104","count":20,"titlesCount":16},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0107","count":24,"titlesCount":24},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0109","count":13,"titlesCount":6},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0110","count":11,"titlesCount":11},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0114","count":21,"titlesCount":21},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0115","count":23,"titlesCount":22},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0119","count":18,"titlesCount":17},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0121","count":13,"titlesCount":12},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0125","count":11,"titlesCount":5},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0126","count":12,"titlesCount":10},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0127","count":11,"titlesCount":5},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0130","count":18,"titlesCount":16},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0131","count":26,"titlesCount":26},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0136","count":35,"titlesCount":35},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0138","count":17,"titlesCount":13},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0139","count":12,"titlesCount":5},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0143","count":16,"titlesCount":16},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0146","count":16,"titlesCount":11},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0148","count":13,"titlesCount":10},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0151","count":25,"titlesCount":25},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0152","count":11,"titlesCount":5},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0156","count":20,"titlesCount":20},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0157","count":17,"titlesCount":15},{"project":"Journal","lotno":"Lot-151","boxno":"RB-0160","count":14,"titlesCount":7},{"project":"Mustang","lotno":"Lot-151","boxno":"RB-0008","count":18,"titlesCount":18},{"project":"Mustang","lotno":"Lot-151","boxno":"RB-0062","count":23,"titlesCount":23}];

    masterBoxes = rawBoxData.map(b => {
        const src = b.project.toLowerCase() === "journal" ? "journal_rebox" : "rebox";
        return {
            ...b,
            source: src,
            titlesCount: b.titlesCount || b.count,
            operator: b.operator || "",
            key: `${src}||${b.project}||${b.lotno}||${b.boxno}`,
            displayBox: formatBoxNumber(b.boxno, "short")
        };
    });

    // If custom box passed in URL parameters (e.g. from Book or Journal Inventory), inject upfront
    if (urlParams?.box) {
        const urlSource = urlParams.source || "book_inventory";
        const scannerTypeVal = urlParams.category || urlParams.scannerType || urlParams.scanner || urlParams.machine || "";
        const customEntry = {
            source: urlSource,
            project: urlParams.project || "General",
            lotno: urlParams.lot || "Lot-01",
            boxno: urlParams.box,
            count: urlParams.qty || 1,
            titlesCount: urlParams.isbns || urlParams.qty || 1,
            operator: urlParams.operator || "",
            scannerType: scannerTypeVal,
            key: `${urlSource}||${urlParams.project || "General"}||${urlParams.lot || "Lot-01"}||${urlParams.box}`,
            displayBox: formatBoxNumber(urlParams.box, "short")
        };
        if (scannerTypeVal) {
            currentBoxData.scannerType = scannerTypeVal;
        }
        const exists = masterBoxes.some(b => b.key === customEntry.key || (b.boxno.toLowerCase() === customEntry.boxno.toLowerCase() && b.project.toLowerCase() === customEntry.project.toLowerCase()));
        if (!exists) {
            masterBoxes.unshift(customEntry);
        }
    }

    updateStationFilterCounts();
    updateProjectFilterCounts();
    renderMasterBoxDropdown(urlParams);
    populateBatchDropdowns();
}

/**
 * Render Available Boxes Dropdown
 */
function renderMasterBoxDropdown(urlParams = null) {
    const select = $("masterBoxSelect");
    if (!select) return;

    let filtered = masterBoxes;
    if (activeStationFilter !== "ALL") {
        filtered = filtered.filter(b => b.source === activeStationFilter);
    }
    if (activeProjectFilter !== "ALL") {
        filtered = filtered.filter(b => b.project.toLowerCase() === activeProjectFilter.toLowerCase());
    }

    select.innerHTML = "";

    filtered.forEach(b => {
        const opt = document.createElement("option");
        opt.value = b.key;
        const shortName = b.displayBox;
        const physCount = b.count;
        const isbnCount = b.titlesCount || b.count;
        const srcTag = `[${getStationShort(b.source)}]`;
        opt.textContent = `${srcTag} ${shortName} — ${b.project} • ${b.lotno} (${physCount} phys / ${isbnCount} isbns)`;
        select.appendChild(opt);
    });

    const badge = $("totalBoxesBadge");
    if (badge) {
        badge.textContent = `${filtered.length} boxes`;
    }

    // Determine target box selection
    let targetEntry = null;

    if (urlParams?.box) {
        targetEntry = findMatchingBox(urlParams.box, urlParams.project, urlParams.source);
    }

    if (!targetEntry) {
        // Default to RB-069 or first in filtered
        targetEntry = filtered.find(b => getBoxNumberInt(b.boxno) === 69);
    }

    if (!targetEntry && filtered.length > 0) {
        targetEntry = filtered[0];
    }

    if (targetEntry) {
        select.value = targetEntry.key;
        applySelectedBoxData(targetEntry);
    }
}

/**
 * Update Station Filter counts and UI badges dynamically
 */
function updateStationFilterCounts() {
    const counts = {
        ALL: masterBoxes.length,
        book_inventory: 0,
        journal_inventory: 0,
        rebox: 0,
        journal_rebox: 0
    };
    masterBoxes.forEach(b => {
        if (counts[b.source] !== undefined) counts[b.source]++;
    });

    if ($("countBadgeAll")) $("countBadgeAll").textContent = counts.ALL;
    if ($("countBadgeBookInv")) $("countBadgeBookInv").textContent = counts.book_inventory;
    if ($("countBadgeJournalInv")) $("countBadgeJournalInv").textContent = counts.journal_inventory;
    if ($("countBadgeRebox")) $("countBadgeRebox").textContent = counts.rebox;
    if ($("countBadgeJournalRebox")) $("countBadgeJournalRebox").textContent = counts.journal_rebox;
}

/**
 * Filter Available Boxes by Operational Station Source
 */
function setStationSourceFilter(station) {
    activeStationFilter = station;

    const btnMap = {
        ALL: "stationFilterAll",
        book_inventory: "stationFilterBookInv",
        journal_inventory: "stationFilterJournalInv",
        rebox: "stationFilterRebox",
        journal_rebox: "stationFilterJournalRebox"
    };

    Object.keys(btnMap).forEach(key => {
        const btn = $(btnMap[key]);
        if (btn) {
            if (key === station) {
                btn.className = (key === "ALL" ? "py-1.5 px-2.5 rounded-xl text-[11px] font-extrabold transition text-center shadow-xs bg-slate-900 text-white flex items-center justify-center gap-1 col-span-2 cursor-pointer" : "py-1.5 px-2 rounded-xl text-[10.5px] font-extrabold transition text-center shadow-xs bg-indigo-600 text-white flex items-center justify-center gap-1 cursor-pointer");
            } else {
                btn.className = (key === "ALL" ? "py-1.5 px-2.5 rounded-xl text-[11px] font-bold transition text-center bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center justify-center gap-1 col-span-2 cursor-pointer" : "py-1.5 px-2 rounded-xl text-[10.5px] font-bold transition text-center bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center justify-center gap-1 cursor-pointer");
            }
        }
    });

    const badge = $("stationFilterBadge");
    if (badge) {
        if (station === "ALL") badge.textContent = "All Sources";
        else badge.textContent = STATION_CONFIG[station]?.label || station;
    }

    const batchStationSelect = $("batchStationSelect");
    if (batchStationSelect && batchStationSelect.value !== station) {
        batchStationSelect.value = station;
    }

    activeProjectFilter = "ALL";
    updateProjectFilterCounts();
    renderMasterBoxDropdown();
    populateBatchDropdowns();
}

function onBatchStationChanged(station) {
    setStationSourceFilter(station);
}

/**
 * Update Project Filter counts and total badge dynamically
 */
function updateProjectFilterCounts() {
    let pool = masterBoxes;
    if (activeStationFilter !== "ALL") {
        pool = masterBoxes.filter(b => b.source === activeStationFilter);
    }

    const projectCounts = { ALL: pool.length };
    pool.forEach(b => {
        const p = b.project || "General";
        projectCounts[p] = (projectCounts[p] || 0) + 1;
    });

    // Dynamically render project filter buttons
    const container = $("projectFilterContainer");
    if (container) {
        container.innerHTML = "";
        const projects = Object.keys(projectCounts);

        projects.forEach(p => {
            const count = projectCounts[p];
            const btn = document.createElement("button");
            btn.type = "button";
            btn.id = `filterBtn_${p}`;
            btn.onclick = () => filterBoxList(p);
            const isActive = activeProjectFilter.toLowerCase() === p.toLowerCase();
            btn.className = isActive
                ? "px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-slate-800 text-white transition cursor-pointer shrink-0"
                : "px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 transition cursor-pointer shrink-0";
            btn.textContent = `${p === "ALL" ? "All" : p} (${count})`;
            container.appendChild(btn);
        });
    }

    // Update batchProjectSelect
    const batchProj = $("batchProjectSelect");
    if (batchProj) {
        batchProj.innerHTML = "";
        const distinctProjects = Object.keys(projectCounts).filter(p => p !== "ALL");
        if (distinctProjects.length === 0) {
            distinctProjects.push("General");
            projectCounts["General"] = pool.length;
        }
        distinctProjects.forEach(p => {
            const opt = document.createElement("option");
            opt.value = p;
            opt.textContent = `${p} (${projectCounts[p] || 0} boxes)`;
            batchProj.appendChild(opt);
        });
        if (distinctProjects.length > 0) {
            if (!distinctProjects.includes(batchConfig.project)) {
                batchConfig.project = distinctProjects[0];
            }
            batchProj.value = batchConfig.project;
        }
    }

    const badge = $("totalBoxesBadge");
    if (badge) {
        let filteredCount = pool.length;
        if (activeProjectFilter !== "ALL") {
            filteredCount = pool.filter(b => b.project.toLowerCase() === activeProjectFilter.toLowerCase()).length;
        }
        badge.textContent = `${filteredCount} boxes`;
    }
}

/**
 * Manual 1-click refresh of boxes
 */
async function refreshBoxList() {
    const icon = $("refreshIcon");
    if (icon) icon.classList.add("animate-spin");
    setLoadingState(true);
    try {
        await loadLiveBoxesData();
        const curSelectVal = $("masterBoxSelect")?.value;
        const found = masterBoxes.find(b => b.key === curSelectVal);
        if (found) {
            applySelectedBoxData(found);
            verifySingleBoxLive(found);
        }
    } catch (e) {
        console.warn("Manual refresh notice:", e);
    } finally {
        if (icon) icon.classList.remove("animate-spin");
        setLoadingState(false);
    }
}

function filterBoxList(proj) {
    activeProjectFilter = proj;
    updateProjectFilterCounts();
    renderMasterBoxDropdown();
}

/**
 * Handler when user selects ANY box from master dropdown
 * AUTOMATICALLY INPUTS: Project, Lotno, RB Box, and Quantity of the box!
 */
function onMasterBoxSelected(boxKey) {
    const found = masterBoxes.find(b => b.key === boxKey);
    if (!found) return;

    applySelectedBoxData(found);
    verifySingleBoxLive(found);
}

/**
 * Auto-inputs Project, Lot, Box, and Quantity into all controls and state
 */
function applySelectedBoxData(boxEntry) {
    const proj = boxEntry.project || "Jaguar";
    const lot = boxEntry.lotno || "Lot-151";
    const boxCode = boxEntry.displayBox || formatBoxNumber(boxEntry.boxno, "short");
    const physQty = boxEntry.count || 30;
    const isbnQty = boxEntry.titlesCount || physQty;
    const rawOp = boxEntry.operator || "";
    const opFirstName = getFirstName(rawOp) || "";

    // 1. Auto-input into controls
    if ($("autoProjectInput")) $("autoProjectInput").value = proj.toUpperCase();
    if ($("autoLotInput")) $("autoLotInput").value = lot;
    if ($("autoBoxInput")) $("autoBoxInput").value = boxCode;
    if ($("autoPhysicalQtyInput")) $("autoPhysicalQtyInput").value = physQty;
    if ($("autoIsbnQtyInput")) $("autoIsbnQtyInput").value = isbnQty;
    if ($("autoOperatorInput")) $("autoOperatorInput").value = opFirstName;
    if ($("autoCuttingInput")) $("autoCuttingInput").value = currentBoxData.cuttingOperator || "";
    if ($("autoScannerInput")) $("autoScannerInput").value = currentBoxData.scannerOperator || "";
    if ($("autoQtyInput")) $("autoQtyInput").value = physQty;

    // 2. Update global printing state
    currentBoxData.source = boxEntry.source || "rebox";
    currentBoxData.project = proj;
    currentBoxData.lotno = lot;
    currentBoxData.boxno = boxEntry.boxno;
    currentBoxData.displayBox = boxCode;
    currentBoxData.quantity = physQty;
    currentBoxData.isbnCount = isbnQty;
    currentBoxData.operator = opFirstName;
    if (boxEntry.scannerType || boxEntry.category) {
        currentBoxData.scannerType = boxEntry.scannerType || boxEntry.category;
        currentBoxData.category = currentBoxData.scannerType;
    }
    if (Array.isArray(boxEntry.books) && boxEntry.books.length > 0) {
        currentBoxData.books = sortBooksByFirstScanOrder(boxEntry.books);
    } else {
        const cachedKey = sessionStorage.getItem("sheeshables_print_box_key") || "";
        if (cachedKey && cachedKey !== boxEntry.key) {
            currentBoxData.books = [];
        }
    }
    selectedSingleBookIndex = 0;
    customSingleSlipOverride = null;
    if (currentBoxData.templateStyle === "single_slip") {
        populateSingleBookDropdown();
    }
    updateScannerHardwareUi();
    updateMainPrintButton();

    // 3. Update summary badge
    const hint = $("verifiedBoxHint");
    if (hint) {
        const opText = opFirstName ? ` by <strong>${escapeHtml(opFirstName)}</strong>` : "";
        const srcTag = STATION_CONFIG[boxEntry.source]?.short ? `[${STATION_CONFIG[boxEntry.source].short}] ` : "";
        if (physQty !== isbnQty) {
            hint.innerHTML = `✔ ${srcTag}<strong>${physQty} physical books</strong> (${isbnQty} ISBNs)${opText}`;
        } else {
            hint.innerHTML = `✔ ${srcTag}<strong>${physQty} books</strong> (${isbnQty} ISBNs)${opText}`;
        }
    }

    // 4. Update the routing slip preview immediately
    updateSlipPreview();
}

/**
 * Quick search matching box number: e.g. "BOX-002", "69", "5", "62", "22", "RB-069"
 */
function quickSearchBox(query) {
    if (!query) return;
    const cleanQ = query.trim().toLowerCase();
    const queryNum = getBoxNumberInt(cleanQ);

    // Search in currently active station + project filter first, then station, then all
    let candidates = masterBoxes;
    if (activeStationFilter !== "ALL") {
        candidates = candidates.filter(b => b.source === activeStationFilter);
    }
    if (activeProjectFilter !== "ALL") {
        candidates = candidates.filter(b => b.project.toLowerCase() === activeProjectFilter.toLowerCase());
    }

    let match = candidates.find(b => {
        if (queryNum !== null && getBoxNumberInt(b.boxno) === queryNum) return true;
        if (b.displayBox.toLowerCase() === cleanQ) return true;
        if (b.boxno.toLowerCase() === cleanQ) return true;
        return b.boxno.toLowerCase().includes(cleanQ) || b.project.toLowerCase().includes(cleanQ);
    });

    if (!match && activeProjectFilter !== "ALL") {
        let pool = activeStationFilter !== "ALL" ? masterBoxes.filter(b => b.source === activeStationFilter) : masterBoxes;
        match = pool.find(b => {
            if (queryNum !== null && getBoxNumberInt(b.boxno) === queryNum) return true;
            if (b.displayBox.toLowerCase() === cleanQ) return true;
            if (b.boxno.toLowerCase() === cleanQ) return true;
            return b.boxno.toLowerCase().includes(cleanQ) || b.project.toLowerCase().includes(cleanQ);
        });
    }

    if (!match && activeStationFilter !== "ALL") {
        match = masterBoxes.find(b => {
            if (queryNum !== null && getBoxNumberInt(b.boxno) === queryNum) return true;
            if (b.displayBox.toLowerCase() === cleanQ) return true;
            if (b.boxno.toLowerCase() === cleanQ) return true;
            return b.boxno.toLowerCase().includes(cleanQ) || b.project.toLowerCase().includes(cleanQ);
        });
        if (match) {
            setStationSourceFilter("ALL");
        }
    }

    if (match) {
        const select = $("masterBoxSelect");
        if (select) {
            if (activeProjectFilter !== "ALL" && match.project.toLowerCase() !== activeProjectFilter.toLowerCase()) {
                filterBoxList("ALL");
            }
            select.value = match.key;
            applySelectedBoxData(match);
        }
    }
}

/**
 * Manual edit handler for the 4 auto-input fields
 */
function onAutoFieldsChanged() {
    const proj = $("autoProjectInput")?.value || currentBoxData.project;
    const lot = $("autoLotInput")?.value || currentBoxData.lotno;
    const boxCode = $("autoBoxInput")?.value || currentBoxData.displayBox;
    const rawPhys = $("autoPhysicalQtyInput")?.value ?? $("autoQtyInput")?.value;
    const physVal = parseInt(rawPhys, 10);
    const rawIsbn = $("autoIsbnQtyInput")?.value;
    const isbnVal = parseInt(rawIsbn, 10);
    const rawOp = $("autoOperatorInput")?.value || "";
    const opFirstName = getFirstName(rawOp) || rawOp.trim() || "";
    const cuttingVal = $("autoCuttingInput")?.value || "";
    const scannerVal = $("autoScannerInput")?.value || "";

    currentBoxData.project = proj;
    currentBoxData.lotno = lot;
    currentBoxData.displayBox = boxCode;
    currentBoxData.quantity = !isNaN(physVal) && physVal >= 0 ? physVal : 0;
    currentBoxData.isbnCount = !isNaN(isbnVal) && isbnVal >= 0 ? isbnVal : currentBoxData.quantity;
    currentBoxData.operator = opFirstName;
    currentBoxData.cuttingOperator = cuttingVal.trim();
    currentBoxData.scannerOperator = scannerVal.trim();

    if ($("autoQtyInput")) $("autoQtyInput").value = currentBoxData.quantity;

    const hint = $("verifiedBoxHint");
    if (hint) {
        const opText = opFirstName ? ` by <strong>${escapeHtml(opFirstName)}</strong>` : "";
        hint.innerHTML = `✔ <strong>${currentBoxData.quantity} physical books</strong> (${currentBoxData.isbnCount} ISBNs)${opText}`;
    }

    updateSlipPreview();
}

/**
 * Switch slip design template: "box" (or "new2026") | "single_slip" | "book_slips" | "both" | "classic"
 */
function setTemplateStyle(style) {
    if (style === "classic") {
        currentBoxData.templateStyle = "box";
        currentBoxData.boxSlipStyle = "classic";
    } else if (style === "new2026") {
        currentBoxData.templateStyle = "box";
        currentBoxData.boxSlipStyle = "new2026";
    } else if (style === "single_slip" || style === "single") {
        currentBoxData.templateStyle = "single_slip";
    } else if (style === "book_slips" || style === "both") {
        currentBoxData.templateStyle = style;
    } else {
        currentBoxData.templateStyle = "box";
    }

    updateTemplateStyleUi();
    updateMainPrintButton();
    updateSlipPreview();
}

function setBoxSlipSubStyle(subStyle) {
    currentBoxData.boxSlipStyle = subStyle === "classic" ? "classic" : "new2026";
    updateTemplateStyleUi();
    updateSlipPreview();
}

function updatePrintPageOrientation() {
    let styleEl = document.getElementById("dynamicPageOrientationStyle");
    if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "dynamicPageOrientationStyle";
        document.head.appendChild(styleEl);
    }
    const tpl = currentBoxData.templateStyle || "box";
    if (tpl === "book_slips" || tpl === "single_slip") {
        // Strict A5 Landscape for book slips (210mm x 148mm)
        styleEl.textContent = `@media print { @page { size: A5 landscape !important; margin: 5mm !important; } }`;
    } else if (tpl === "both") {
        styleEl.textContent = `@media print { @page { size: A5 landscape !important; margin: 5mm !important; } }`;
    } else {
        // Strict A6 Landscape for Box routing slips (148mm x 105mm)
        styleEl.textContent = `@media print { @page { size: A6 landscape !important; margin: 4mm 5mm !important; } }`;
    }
}

function updateTemplateStyleUi() {
    const tpl = currentBoxData.templateStyle || "box";
    const sub = currentBoxData.boxSlipStyle || "new2026";

    updatePrintPageOrientation();

    const badge = $("activeTemplateBadge");
    if (badge) {
        if (tpl === "single_slip") badge.textContent = "Single Slip (A5)";
        else if (tpl === "book_slips") badge.textContent = "All Slips (A5)";
        else if (tpl === "both") badge.textContent = "Box + Slips (A5)";
        else badge.textContent = sub === "classic" ? "Classic Box" : "2026 Box";
    }

    const btnBox = $("tplModeBox") || $("tplModeNew");
    const btnSingleSlip = $("tplModeSingleSlip");
    const btnBookSlips = $("tplModeBookSlips");
    const btnBoth = $("tplModeBoth");
    const activeCls = "py-2 px-1.5 rounded-xl text-xs font-black transition text-center shadow-xs bg-indigo-600 text-white flex items-center justify-center gap-1 cursor-pointer";
    const inactiveCls = "py-2 px-1.5 rounded-xl text-xs font-black transition text-center bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center justify-center gap-1 cursor-pointer";

    if (btnBox) btnBox.className = tpl === "box" ? activeCls : inactiveCls;
    if (btnSingleSlip) btnSingleSlip.className = tpl === "single_slip" ? activeCls : inactiveCls;
    if (btnBookSlips) btnBookSlips.className = tpl === "book_slips" ? activeCls : inactiveCls;
    if (btnBoth) btnBoth.className = tpl === "both" ? activeCls : inactiveCls;

    // Single Slip Book Picker panel visibility & sync
    const singlePicker = $("singleSlipBookPicker");
    if (singlePicker) {
        if (tpl === "single_slip") {
            singlePicker.style.display = "block";
            populateSingleBookDropdown();
        } else {
            singlePicker.style.display = "none";
        }
    }

    // Sub-style row for Carton Layout (New 2026 Grid vs Classic)
    const subRow = $("boxSlipStyleSubRow");
    if (subRow) {
        subRow.style.display = (tpl === "book_slips" || tpl === "single_slip") ? "none" : "flex";
    }

    const btnSubNew = $("btnSubStyleNew");
    const btnSubClassic = $("btnSubStyleClassic");
    if (btnSubNew && btnSubClassic) {
        if (sub === "new2026") {
            btnSubNew.className = "px-2 py-0.5 rounded-md bg-white text-indigo-700 shadow-2xs font-extrabold cursor-pointer";
            btnSubClassic.className = "px-2 py-0.5 rounded-md text-slate-600 hover:text-slate-900 cursor-pointer";
        } else {
            btnSubClassic.className = "px-2 py-0.5 rounded-md bg-white text-indigo-700 shadow-2xs font-extrabold cursor-pointer";
            btnSubNew.className = "px-2 py-0.5 rounded-md text-slate-600 hover:text-slate-900 cursor-pointer";
        }
    }
}

/* =========================================================
   SINGLE BOOK SLIP SELECTION & EDITOR FUNCTIONS
   ========================================================= */

function populateSingleBookDropdown() {
    const select = $("singleBookSelect");
    if (!select) return;

    const books = getBooksForCurrentBox();
    const total = books.length;
    const countBadge = $("singleSlipBookCountBadge");
    if (countBadge) {
        countBadge.textContent = `Book ${Math.min(selectedSingleBookIndex + 1, Math.max(1, total))} of ${total}`;
    }

    select.innerHTML = "";
    if (total === 0) {
        const opt = document.createElement("option");
        opt.value = "0";
        opt.textContent = "#1 — [Custom Book Slip]";
        select.appendChild(opt);
    } else {
        books.forEach((b, idx) => {
            const opt = document.createElement("option");
            opt.value = String(idx);
            const num = `#${idx + 1}`;
            const isbn = b.isbn || b.barcode || b.print_issn || "NO-ISBN";
            const rawTitle = b.title || b.journal_name || b.physical_title || "";
            const shortTitle = rawTitle.length > 35 ? rawTitle.slice(0, 32) + "..." : rawTitle;
            opt.textContent = `${num} — ${isbn} ${shortTitle ? '• ' + shortTitle : ''}`;
            select.appendChild(opt);
        });
    }

    if (selectedSingleBookIndex >= total && total > 0) {
        selectedSingleBookIndex = total - 1;
    }
    select.value = String(selectedSingleBookIndex);

    syncSingleBookFieldsFromSelected();
}

function syncSingleBookFieldsFromSelected() {
    const books = getBooksForCurrentBox();
    const b = books[selectedSingleBookIndex] || {};
    const isbnInput = $("customSlipIsbn");
    const expubSelect = $("customSlipExPub");
    const titleInput = $("customSlipTitle");

    if (isbnInput) isbnInput.value = b.isbn || b.barcode || b.print_issn || "";
    if (expubSelect) expubSelect.value = b.expublist || b.ex_pub_list || "No";
    if (titleInput) titleInput.value = b.title || b.journal_name || b.physical_title || "";
}

function onSingleBookSelected(val) {
    const idx = parseInt(val, 10);
    if (!isNaN(idx)) {
        selectedSingleBookIndex = idx;
        customSingleSlipOverride = null;
        syncSingleBookFieldsFromSelected();
        const countBadge = $("singleSlipBookCountBadge");
        const books = getBooksForCurrentBox();
        if (countBadge) countBadge.textContent = `Book ${idx + 1} of ${books.length}`;
        updateSlipPreview();
    }
}

function stepSingleBook(delta) {
    const books = getBooksForCurrentBox();
    if (books.length === 0) return;
    let nextIdx = selectedSingleBookIndex + delta;
    if (nextIdx < 0) nextIdx = books.length - 1;
    if (nextIdx >= books.length) nextIdx = 0;
    selectedSingleBookIndex = nextIdx;
    customSingleSlipOverride = null;
    const select = $("singleBookSelect");
    if (select) select.value = String(selectedSingleBookIndex);
    syncSingleBookFieldsFromSelected();
    const countBadge = $("singleSlipBookCountBadge");
    if (countBadge) countBadge.textContent = `Book ${selectedSingleBookIndex + 1} of ${books.length}`;
    updateSlipPreview();
}

function filterSingleBookDropdown(query) {
    const q = String(query || "").trim().toLowerCase();
    const select = $("singleBookSelect");
    if (!select) return;
    const books = getBooksForCurrentBox();

    const matchedIdx = books.findIndex(b => {
        const isbn = String(b.isbn || b.barcode || b.print_issn || "").toLowerCase();
        const title = String(b.title || b.journal_name || b.physical_title || "").toLowerCase();
        return isbn.includes(q) || title.includes(q);
    });

    if (matchedIdx !== -1) {
        selectedSingleBookIndex = matchedIdx;
        select.value = String(matchedIdx);
        syncSingleBookFieldsFromSelected();
        const countBadge = $("singleSlipBookCountBadge");
        if (countBadge) countBadge.textContent = `Book ${matchedIdx + 1} of ${books.length}`;
        const hint = $("singleBookStatusHint");
        if (hint) hint.textContent = `Found #${matchedIdx + 1}`;
        updateSlipPreview();
    } else {
        const hint = $("singleBookStatusHint");
        if (hint) hint.textContent = q ? "No match" : "Exact match";
    }
}

function onCustomSlipFieldChanged() {
    const isbn = $("customSlipIsbn")?.value || "";
    const expub = $("customSlipExPub")?.value || "No";
    const title = $("customSlipTitle")?.value || "";

    customSingleSlipOverride = {
        isbn: isbn.trim(),
        expublist: expub,
        title: title.trim()
    };

    updateSlipPreview();
}

window.printThisSingleSlip = function(bookIndex) {
    selectedSingleBookIndex = Math.max(0, parseInt(bookIndex, 10) || 0);
    customSingleSlipOverride = null;
    setTemplateStyle("single_slip");
    const select = $("singleBookSelect");
    if (select) select.value = String(selectedSingleBookIndex);
    syncSingleBookFieldsFromSelected();
    triggerPrint();
};

/* =========================================================
   BARCODE SCAN-TO-PRINT QUEUE (FIRST SCAN -> FIRST PRINT)
   ========================================================= */

function setScanQueueStatus(msg, tone = "success") {
    const el = $("scanQueueStatusMsg");
    if (!el) return;
    if (!msg) {
        el.classList.add("hidden");
        el.textContent = "";
        return;
    }
    el.classList.remove("hidden");
    el.className = tone === "error"
        ? "text-[10.5px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1"
        : tone === "warn"
            ? "text-[10.5px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1"
            : "text-[10.5px] font-bold text-emerald-800 bg-emerald-100/70 border border-emerald-200 rounded-lg px-2 py-1";
    el.textContent = msg;
}

function renderScannedPrintQueueUI() {
    const badge = $("scanQueueCountBadge");
    const listWrap = $("scanQueueListWrap");
    const listItems = $("scanQueueListItems");

    if (badge) {
        badge.textContent = scannedPrintQueue.length > 0
            ? `${scannedPrintQueue.length} scanned (FIFO)`
            : "1st Scan → 1st Print";
    }

    if (!listWrap || !listItems) return;

    if (scannedPrintQueue.length === 0) {
        listWrap.classList.add("hidden");
        listItems.innerHTML = "";
        return;
    }

    listWrap.classList.remove("hidden");
    listItems.innerHTML = scannedPrintQueue.map((item, idx) => {
        const code = item.isbn || item.barcode || item.print_issn || "NO-ISBN";
        const title = item.title || item.journal_name || item.physical_title || "Unlisted Title";
        const shortTitle = title.length > 32 ? title.slice(0, 29) + "..." : title;
        const boxTag = item.boxno ? ` • ${formatBoxNumber(item.boxno, "short")}` : "";
        return `
            <div class="flex items-center justify-between gap-1.5 bg-white border border-emerald-200 rounded-lg px-2 py-1 text-[10.5px]">
                <div class="min-w-0 flex-1 flex items-center gap-1.5">
                    <span class="shrink-0 font-black text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">#${idx + 1}</span>
                    <div class="truncate">
                        <span class="font-mono font-black text-slate-900">${escapeHtml(code)}</span>
                        <span class="text-slate-500 font-semibold">${escapeHtml(boxTag)} • ${escapeHtml(shortTitle)}</span>
                    </div>
                </div>
                <button
                    type="button"
                    onclick="removeFromScannedPrintQueue(${idx})"
                    class="shrink-0 text-rose-500 hover:text-rose-700 font-black px-1 cursor-pointer"
                    title="Remove from print list"
                >✕</button>
            </div>
        `;
    }).join("");
}

async function lookupBookByScannedBarcode(rawBarcode) {
    const cleanTarget = normalizeBarcodeKey(rawBarcode);
    if (!cleanTarget) return null;

    const matchesItem = (b) => {
        if (!b) return false;
        return [b.isbn, b.barcode, b.issn, b.print_issn].some(v => v && normalizeBarcodeKey(v) === cleanTarget);
    };

    // 1. Check currently loaded box books first
    if (Array.isArray(currentBoxData.books)) {
        const localHit = currentBoxData.books.find(matchesItem);
        if (localHit) return { ...localHit };
    }

    // 2. Check all boxes already synced in memory
    for (const box of masterBoxes) {
        if (Array.isArray(box.books)) {
            const hit = box.books.find(matchesItem);
            if (hit) return { ...hit };
        }
    }

    // 3. Live Supabase lookup across all 4 tables
    if (typeof sb !== "undefined" && sb.from) {
        const tables = ["rebox_packing_list", "journal_rebox_packing_list", "packing_list", "journal_packing_list"];
        for (const tbl of tables) {
            try {
                const { data, error } = await sb
                    .from(tbl)
                    .select("*")
                    .or(`isbn.eq.${rawBarcode},isbn.ilike.%${cleanTarget}%`)
                    .limit(5);
                if (!error && Array.isArray(data) && data.length > 0) {
                    const exact = data.find(matchesItem) || data[0];
                    if (exact) return { ...exact };
                }
            } catch (e) {
                // continue to next table
            }
        }
    }

    return null;
}

async function scanBarcodeIntoPrintQueue() {
    const input = $("barcodeScanQueueInput");
    const rawCode = n(input?.value);
    if (!rawCode) {
        input?.focus();
        return;
    }

    if (input) {
        input.value = "";
        input.focus();
    }

    setScanQueueStatus(`⏳ Looking up ${rawCode}...`, "success");

    const matched = await lookupBookByScannedBarcode(rawCode);
    const nowMs = Date.now();
    const queueEntry = matched
        ? {
            ...matched,
            isbn: matched.isbn || rawCode,
            _scanOrderTime: nowMs,
            _fromScanQueue: true
        }
        : {
            isbn: rawCode,
            title: "",
            expublist: "No",
            inventory_user: currentBoxData.operator || "",
            boxno: currentBoxData.boxno || currentBoxData.displayBox || "",
            _scanOrderTime: nowMs,
            _fromScanQueue: true
        };

    // Append to END so 1st scanned = #1 printed (strict FIFO order)
    scannedPrintQueue.push(queueEntry);
    const position = scannedPrintQueue.length;

    if (matched) {
        const shortTitle = (matched.title || matched.journal_name || "").slice(0, 36);
        setScanQueueStatus(`✅ #${position} added: ${queueEntry.isbn}${shortTitle ? " — " + shortTitle : ""}`, "success");
    } else {
        setScanQueueStatus(`⚠️ #${position} added (not in DB, barcode only): ${rawCode}`, "warn");
    }

    // Auto-switch to All Slips (A5) if currently on Box Slip so the scanned print list shows immediately
    if (currentBoxData.templateStyle === "box") {
        currentBoxData.templateStyle = "book_slips";
        updateTemplateStyleUi();
    } else if (currentBoxData.templateStyle === "single_slip") {
        selectedSingleBookIndex = position - 1;
        populateSingleBookDropdown();
    }

    renderScannedPrintQueueUI();
    updateMainPrintButton();
    updateSlipPreview();
    input?.focus();
}

function removeFromScannedPrintQueue(idx) {
    if (idx < 0 || idx >= scannedPrintQueue.length) return;
    scannedPrintQueue.splice(idx, 1);
    if (selectedSingleBookIndex >= scannedPrintQueue.length && scannedPrintQueue.length > 0) {
        selectedSingleBookIndex = scannedPrintQueue.length - 1;
    }
    if (scannedPrintQueue.length === 0) {
        setScanQueueStatus("", "success");
    }
    renderScannedPrintQueueUI();
    if (currentBoxData.templateStyle === "single_slip") {
        populateSingleBookDropdown();
    }
    updateMainPrintButton();
    updateSlipPreview();
}

function clearScannedPrintQueue() {
    scannedPrintQueue = [];
    selectedSingleBookIndex = 0;
    setScanQueueStatus("", "success");
    renderScannedPrintQueueUI();
    if (currentBoxData.templateStyle === "single_slip") {
        populateSingleBookDropdown();
    }
    updateMainPrintButton();
    updateSlipPreview();
    $("barcodeScanQueueInput")?.focus();
}

/**
 * Retrieve the list of books for the active carton (First Scanned -> First Printed)
 */
function getBooksForCurrentBox() {
    // If operator scanned barcodes directly in Print Station, strictly print in scan order (FIFO)
    if (Array.isArray(scannedPrintQueue) && scannedPrintQueue.length > 0) {
        return scannedPrintQueue;
    }

    if (Array.isArray(currentBoxData.books) && currentBoxData.books.length > 0) {
        return sortBooksByFirstScanOrder(currentBoxData.books);
    }

    try {
        const rawCached = sessionStorage.getItem("sheeshables_print_books");
        if (rawCached) {
            const parsed = JSON.parse(rawCached);
            if (Array.isArray(parsed) && parsed.length > 0) {
                const ordered = sortBooksByFirstScanOrder(parsed);
                currentBoxData.books = ordered;
                return ordered;
            }
        }
    } catch (e) {}

    const count = parseInt(currentBoxData.quantity || currentBoxData.isbnCount || 1, 10);
    const safeCount = Math.max(1, isNaN(count) ? 1 : count);
    const fallbackList = [];
    for (let i = 1; i <= safeCount; i++) {
        fallbackList.push({
            isbn: "",
            title: "",
            expublist: "No",
            inventory_user: currentBoxData.operator || "",
            boxno: currentBoxData.boxno || currentBoxData.displayBox || ""
        });
    }
    return fallbackList;
}

/**
 * GENERATE BOOK SLIP HTML (Exact 1:1 replica of _For_Process.docx template scaled for A5)
 * Standard A5 landscape card format (210mm x 148mm):
 * 1. Barcode of ISBN (EAN13 / CODE128)
 * 2. For IBML / For Ricoh/Canon (Calibri 26pt Bold)
 * 3. ExPubList: No (13pt)
 * 4. Title: [Full Book Title] (13pt)
 * 5. Inventory by: [First Name] (13pt)
 *    BOX NO: [Box Number] (14pt Bold)
 */
function generateBookSlipHtml(book, boxData, uid, index = 0, total = 1) {
    const rawIsbn = String(book.isbn || book.barcode || book.print_issn || "").trim();
    const rawCategory = boxData.scannerType || boxData.category || "IBML";
    const categoryText = String(rawCategory || "IBML").trim();
    const expub = book.expublist || book.ex_pub_list || "No";
    const title = book.title || book.journal_name || book.physical_title || "";
    const rawOp = book.inventory_user || book.scanned_by || boxData.operator || "";
    const operatorFirst = getFirstName(rawOp) || "";
    const bookOwnBox = book._fromScanQueue && book.boxno ? formatBoxNumber(book.boxno, "short") : "";
    const boxCode = bookOwnBox || boxData.displayBox || formatBoxNumber(boxData.boxno, "short") || book.boxno || "";

    return `
        <div class="book-slip-item" id="bookSlip_${uid}">
            <div class="single-slip-action-bar no-print" style="display:flex;align-items:center;gap:6px;">
                <span class="px-2 py-1 bg-emerald-50 text-emerald-800 text-[10px] font-black rounded-lg border border-emerald-200" title="Print order (First Scanned → First Printed)">
                    #${index + 1} of ${total}
                </span>
                <button type="button" onclick="printThisSingleSlip(${index})" class="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-600 hover:text-white text-indigo-700 text-[10.5px] font-extrabold rounded-lg border border-indigo-200 transition shadow-2xs flex items-center gap-1 cursor-pointer" title="Print this single slip on A5">
                    <span>🖨️</span> <span>Print Single (A5)</span>
                </button>
            </div>
            <!-- 1. Barcode of ISBN -->
            <div class="book-slip-barcode-area">
                <svg id="bookBarcodeSvg_${uid}"></svg>
            </div>

            <!-- 2. For Category -->
            <div class="book-slip-for-header">
                For ${escapeHtml(categoryText)}
            </div>

            <!-- 3. ExPubList -->
            <div class="book-slip-field book-slip-expub">
                ExPubList: ${escapeHtml(expub)}
            </div>

            <!-- 4. Title -->
            <div class="book-slip-field book-slip-title">
                Title: ${title ? escapeHtml(title) : ""}
            </div>

            <!-- 5. Footer: Inventory by & BOX NO -->
            <div class="book-slip-footer">
                <div class="book-slip-footer-inv">Inventory by: ${operatorFirst ? escapeHtml(operatorFirst) : ""}</div>
                <div class="book-slip-footer-box">BOX NO: ${boxCode ? escapeHtml(boxCode) : ""}</div>
            </div>
        </div>
    `;
}

/**
 * Vector Barcode Generator for Book Slips (JsBarcode)
 * Tries EAN13 if 13 digits (exact digit grouping as in reference docx), falls back to CODE128
 */
function renderBookBarcode(svgId, isbnVal) {
    const el = document.getElementById(svgId);
    if (!el) return;
    const rawVal = String(isbnVal ?? "").trim();
    if (!rawVal) {
        el.innerHTML = '<text x="0" y="26" dominant-baseline="middle" text-anchor="start" font-family="Calibri, Arial, sans-serif" font-size="14" font-weight="bold" fill="#64748b">[NO ISBN / UNBARCODED]</text>';
        return;
    }

    const digitsOnly = rawVal.replace(/\\D/g, "");
    let success = false;

    // 1. Try EAN-13 if exactly 13 digits (produces identical 9 780552 145923 layout)
    if (digitsOnly.length === 13 && typeof window.JsBarcode === "function") {
        try {
            window.JsBarcode(el, digitsOnly, {
                format: "EAN13",
                width: 2.0,
                height: 44,
                displayValue: true,
                fontSize: 14,
                font: "Calibri, Arial, sans-serif",
                textMargin: 3,
                margin: 0
            });
            success = true;
        } catch (e) {
            success = false;
        }
    }

    // 2. Fallback to CODE128 (supports 10-digit ISBNs, ISSNs, alphanumeric barcodes)
    if (!success && typeof window.JsBarcode === "function") {
        try {
            window.JsBarcode(el, rawVal, {
                format: "CODE128",
                width: 1.8,
                height: 44,
                displayValue: true,
                fontSize: 13,
                font: "Calibri, Arial, sans-serif",
                textMargin: 3,
                margin: 0
            });
            success = true;
        } catch (err) {
            console.warn("JsBarcode error for", rawVal, err);
        }
    }

    // 3. Fallback text representation if barcode engine fails
    if (!success) {
        el.innerHTML = `<text x="0" y="26" dominant-baseline="middle" text-anchor="start" font-family="Calibri, Arial, sans-serif" font-size="14" font-weight="bold" fill="#000000">${escapeHtml(rawVal)}</text>`;
    }
}

function generateBoxSlipBySubStyle(data, uid, isCompact = false) {
    if (data.boxSlipStyle === "classic") {
        return generateClassicSlipHtml(data, uid, isCompact);
    }
    return generateNewGridSlipHtml(data, uid, isCompact);
}

/**
 * Switch scanner hardware line: "" (None) | "Ricoh/Canon" | "IBML"
 */
function setScannerHardware(type) {
    currentBoxData.scannerType = type || "";
    currentBoxData.category = type || "";
    updateScannerHardwareUi();
    updateSlipPreview();
}

function updateScannerHardwareUi() {
    const cur = currentBoxData.scannerType || "";
    const badge = $("activeScannerBadge");
    if (badge) {
        badge.textContent = cur || "None";
        badge.className = cur
            ? "text-[10px] text-indigo-700 font-extrabold bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200"
            : "text-[10px] text-slate-600 font-extrabold bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200";
    }

    const btnNone = $("scannerBtnNone");
    const btnRicoh = $("scannerBtnRicoh");
    const btnIbml = $("scannerBtnIbml");

    const activeCls = "py-2 px-2 rounded-xl text-xs font-black transition text-center shadow-xs bg-indigo-600 text-white flex items-center justify-center gap-1";
    const inactiveCls = "py-2 px-2 rounded-xl text-xs font-black transition text-center bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center justify-center gap-1";

    if (btnNone) btnNone.className = !cur ? activeCls : inactiveCls;
    if (btnRicoh) btnRicoh.className = cur === "Ricoh/Canon" ? activeCls : inactiveCls;
    if (btnIbml) btnIbml.className = cur === "IBML" ? activeCls : inactiveCls;
}

/* =========================================================
   STATION MODE TOGGLE: SINGLE VS BATCH
   ========================================================= */

function setStationMode(mode) {
    printStationMode = mode;

    const btnSingle = $("tabModeSingle");
    const btnBatch = $("tabModeBatch");
    const secSingle = $("singleModeSection");
    const secBatch = $("batchModeSection");

    if (mode === "batch") {
        if (btnBatch) {
            btnBatch.className = "py-2 px-3 rounded-xl text-xs font-black transition text-center shadow-xs bg-white text-slate-900 flex items-center justify-center gap-1.5";
        }
        if (btnSingle) {
            btnSingle.className = "py-2 px-3 rounded-xl text-xs font-black transition text-center text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5";
        }
        if (secSingle) secSingle.classList.add("hidden");
        if (secBatch) secBatch.classList.remove("hidden");
        if ($("batchPreviewCounter")) $("batchPreviewCounter").style.display = "inline-flex";
    } else {
        if (btnSingle) {
            btnSingle.className = "py-2 px-3 rounded-xl text-xs font-black transition text-center shadow-xs bg-white text-slate-900 flex items-center justify-center gap-1.5";
        }
        if (btnBatch) {
            btnBatch.className = "py-2 px-3 rounded-xl text-xs font-black transition text-center text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5";
        }
        if (secBatch) secBatch.classList.add("hidden");
        if (secSingle) secSingle.classList.remove("hidden");
        if ($("batchPreviewCounter")) $("batchPreviewCounter").style.display = "none";
    }

    updateMainPrintButton();
    updateSlipPreview();
}

/* =========================================================
   BATCH MODE LOGIC
   ========================================================= */

function populateBatchDropdowns() {
    const projSelect = $("batchProjectSelect");
    const fromSelect = $("batchFromSelect");
    const toSelect = $("batchToSelect");
    if (!projSelect || !fromSelect || !toSelect) return;

    let pool = masterBoxes;
    if (activeStationFilter !== "ALL") {
        pool = masterBoxes.filter(b => b.source === activeStationFilter);
    }

    const targetProj = batchConfig.project || "Jaguar";
    const projBoxes = pool.filter(b => b.project.toLowerCase() === targetProj.toLowerCase());

    fromSelect.innerHTML = "";
    toSelect.innerHTML = "";

    projBoxes.forEach(b => {
        const optFrom = document.createElement("option");
        optFrom.value = b.boxno;
        optFrom.textContent = `[${getStationShort(b.source)}] ${b.displayBox} (${b.count} phys / ${b.titlesCount} isbns)`;
        fromSelect.appendChild(optFrom);

        const optTo = document.createElement("option");
        optTo.value = b.boxno;
        optTo.textContent = `[${getStationShort(b.source)}] ${b.displayBox} (${b.count} phys / ${b.titlesCount} isbns)`;
        toSelect.appendChild(optTo);
    });

    if (projBoxes.length > 0) {
        fromSelect.value = projBoxes[0].boxno;
        toSelect.value = projBoxes[Math.min(9, projBoxes.length - 1)].boxno;
        batchConfig.fromBox = fromSelect.value;
        batchConfig.toBox = toSelect.value;
    }

    updateBatchSummary();
}

function onBatchProjectChanged(proj) {
    batchConfig.project = proj;
    populateBatchDropdowns();
    updateSlipPreview();
}

function onBatchRangeChanged() {
    const fromSelect = $("batchFromSelect");
    const toSelect = $("batchToSelect");
    if (fromSelect && toSelect) {
        batchConfig.fromBox = fromSelect.value;
        batchConfig.toBox = toSelect.value;
    }
    updateBatchSummary();
    updateSlipPreview();
}

function setBatchPreset(preset) {
    let pool = masterBoxes;
    if (activeStationFilter !== "ALL") {
        pool = masterBoxes.filter(b => b.source === activeStationFilter);
    }
    const targetProj = batchConfig.project || "Jaguar";
    const projBoxes = pool.filter(b => b.project.toLowerCase() === targetProj.toLowerCase());
    if (projBoxes.length === 0) return;

    const fromSelect = $("batchFromSelect");
    const toSelect = $("batchToSelect");

    if (preset === "all") {
        fromSelect.value = projBoxes[0].boxno;
        toSelect.value = projBoxes[projBoxes.length - 1].boxno;
    } else if (preset === "first10") {
        fromSelect.value = projBoxes[0].boxno;
        toSelect.value = projBoxes[Math.min(9, projBoxes.length - 1)].boxno;
    } else if (preset === "first20") {
        fromSelect.value = projBoxes[0].boxno;
        toSelect.value = projBoxes[Math.min(19, projBoxes.length - 1)].boxno;
    }

    onBatchRangeChanged();
}

function getBatchSelectedBoxes() {
    let pool = masterBoxes;
    if (activeStationFilter !== "ALL") {
        pool = masterBoxes.filter(b => b.source === activeStationFilter);
    }
    const targetProj = batchConfig.project || "Jaguar";
    const projBoxes = pool.filter(b => b.project.toLowerCase() === targetProj.toLowerCase());

    const fromNum = getBoxNumberInt(batchConfig.fromBox);
    const toNum = getBoxNumberInt(batchConfig.toBox);

    if (fromNum === null || toNum === null) return projBoxes.slice(0, 10);

    const minNum = Math.min(fromNum, toNum);
    const maxNum = Math.max(fromNum, toNum);

    const result = projBoxes.filter(b => {
        const bNum = getBoxNumberInt(b.boxno);
        return bNum !== null && bNum >= minNum && bNum <= maxNum;
    });

    return result.length > 0 ? result : projBoxes.slice(0, 10);
}

function updateBatchSummary() {
    const boxes = getBatchSelectedBoxes();
    const count = boxes.length;

    let sheetCount = count;
    if (printLayoutMode === "2up") {
        sheetCount = Math.ceil(count / 2);
    } else if (printLayoutMode === "4up") {
        sheetCount = Math.ceil(count / 4);
    }

    const badge = $("batchCountBadge");
    if (badge) badge.textContent = `${count} boxes`;

    const hint = $("batchSummaryHint");
    if (hint) {
        hint.innerHTML = `Ready to print <strong>${count} boxes</strong> (${sheetCount} A6 card${sheetCount > 1 ? 's' : ''} in ${getLayoutLabel(printLayoutMode)})`;
    }

    const counter = $("batchPreviewCounter");
    if (counter) {
        counter.textContent = `${count} boxes • ${sheetCount} card${sheetCount > 1 ? 's' : ''}`;
    }

    updateMainPrintButton();
}

function updateMainPrintButton() {
    const btnText = $("mainPrintButtonText");
    if (!btnText) return;

    const tpl = currentBoxData.templateStyle || "box";
    const books = getBooksForCurrentBox();
    const bookCount = books.length;

    if (printStationMode === "batch") {
        const count = getBatchSelectedBoxes().length;
        if (tpl === "single_slip") {
            btnText.textContent = `Print Single Slip (${count} Cartons in Batch)`;
        } else if (tpl === "book_slips") {
            btnText.textContent = `Print Book Slips (${count} Cartons in Batch)`;
        } else if (tpl === "both") {
            btnText.textContent = `Print ${count} Box Slips + All Book Slips`;
        } else {
            let cards = count;
            if (printLayoutMode === "2up") cards = Math.ceil(count / 2);
            if (printLayoutMode === "4up") cards = Math.ceil(count / 4);
            btnText.textContent = `Print ${count} Box Slips (${cards} Card${cards > 1 ? 's' : ''})`;
        }
    } else {
        if (tpl === "single_slip") {
            const displayIdx = bookCount > 0 ? selectedSingleBookIndex + 1 : 1;
            btnText.textContent = `Print Single Slip #${displayIdx} (A5)`;
        } else if (tpl === "book_slips") {
            btnText.textContent = `Print All ${bookCount} Book Slips (A5)`;
        } else if (tpl === "both") {
            btnText.textContent = `Print 1 Box Slip + ${bookCount} Book Slips (A5)`;
        } else {
            btnText.textContent = "Print Box Slip (A6)";
        }
    }
}

/* =========================================================
   INTERACTIVE PROCESS CHECKMARKS (● FILLED / ○ OPEN)
   ========================================================= */

function toggleProcess(stage) {
    if (currentBoxData.processes[stage] !== undefined) {
        currentBoxData.processes[stage] = !currentBoxData.processes[stage];
        updateProcessCheckmarkUI();
        updateSlipPreview();
    }
}

function resetProcessChecks() {
    currentBoxData.processes = {
        inventory: true,
        cutting: false,
        endorsement: false,
        scanning: false,
        storage: false
    };
    updateProcessCheckmarkUI();
    updateSlipPreview();
}

function updateProcessCheckmarkUI() {
    const stages = ["inventory", "cutting", "endorsement", "scanning", "storage"];
    stages.forEach(s => {
        const isChecked = currentBoxData.processes[s];
        const btn = $(`chkProc${capitalize(s)}`);
        const badge = $(`badgeProc${capitalize(s)}`);

        if (badge) {
            badge.textContent = isChecked ? "●" : "○";
            badge.className = isChecked ? "text-xs font-black text-indigo-900" : "text-xs text-slate-400";
        }

        if (btn) {
            if (isChecked) {
                btn.className = "p-2 rounded-xl border border-indigo-300 bg-indigo-50 font-bold text-indigo-900 flex items-center justify-between transition cursor-pointer";
            } else {
                btn.className = "p-2 rounded-xl border border-slate-200 bg-white font-medium text-slate-700 flex items-center justify-between hover:bg-slate-50 transition cursor-pointer";
            }
        }
    });
}

/**
 * Click handler directly on circles inside routing slip
 */
window.toggleSlipCircle = function(stage, event) {
    if (event) event.stopPropagation();
    toggleProcess(stage);
};

/* =========================================================
   SCANNABLE MODES: PHOTO REPLICA / BARCODE 128 / 2D QR CODE
   ========================================================= */

function setScannableMode(mode) {
    currentBoxData.scannableMode = mode;

    ["scanModeNone", "scanModeBarcode", "scanModeQrcode"].forEach(id => {
        const btn = $(id);
        if (btn) btn.className = "py-2 px-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition text-center";
    });

    const activeBtn = $(`scanMode${capitalize(mode)}`);
    if (activeBtn) {
        activeBtn.className = "py-2 px-2 rounded-xl border border-indigo-600 bg-indigo-50 text-indigo-700 transition text-center";
    }

    updateSlipPreview();
}

/* =========================================================
   REMARKS NOTES
   ========================================================= */

function onRemarkNoteChanged(field, val) {
    if (currentBoxData.remarksNotes[field] !== undefined) {
        currentBoxData.remarksNotes[field] = val ? String(val).trim() : "";
        updateSlipPreview();
    }
}

/* =========================================================
   PAPER TINTS & LAYOUT CONTROLS
   ========================================================= */

function setPaperTint(tint = "white") {
    currentBoxData.paperTint = "white";
    updateSlipPreview();
}

function setPrintLayout(layout) {
    printLayoutMode = layout;
    const body = document.body;
    body.classList.remove("print-mode-single", "print-mode-2up", "print-mode-4up");
    body.classList.add(`print-mode-${layout}`);

    ["btnLayoutSingle", "btnLayout2up", "btnLayout4up"].forEach(id => {
        const btn = $(id);
        if (btn) {
            btn.classList.remove("bg-indigo-600", "text-white");
            btn.classList.add("bg-white", "text-slate-700");
        }
    });

    const activeBtn = $(`btnLayout${capitalize(layout)}`);
    if (activeBtn) {
        activeBtn.classList.add("bg-indigo-600", "text-white");
        activeBtn.classList.remove("bg-white", "text-slate-700");
    }

    const badge = $("layoutBadge");
    if (badge) {
        badge.textContent = getLayoutLabel(layout);
    }

    updateBatchSummary();
    updateSlipPreview();
}

function getLayoutLabel(layout) {
    if (layout === "2up") return "2 Cards / Sheet (Half)";
    if (layout === "4up") return "4 Cards / A4 Sheet (4 × A6)";
    return "A6 Standard Card (148 × 105 mm)";
}

function setZoom(val) {
    currentZoom = val;
    const wrapper = $("livePreviewWrapper");
    if (wrapper) {
        wrapper.style.transform = `scale(${val})`;
    }
}

/* =========================================================
   ROUTING SLIP HTML GENERATOR (EXACT REFERENCE REPLICA)
   Supports:
   1. New 2026 Grid Format (Exact User Excel Specification)
   2. Classic Photo Replica (Jaguar Lot-151 with Remarks)
   ========================================================= */

function generateSlipHtml(data, uniqueId = "", isCompact = false) {
    if (data.templateStyle === "classic") {
        return generateClassicSlipHtml(data, uniqueId, isCompact);
    }
    return generateNewGridSlipHtml(data, uniqueId, isCompact);
}

/**
 * NEW 2026 GRID LAYOUT (Exact User Spec / Excel Mockup)
 * Left: Inventory (with name), Cutting, Scanner, Physical Book Count & ISBN COUNT
 * Right: PROJECT, LOTNO, RB NO
 */
function generateNewGridSlipHtml(data, uniqueId = "", isCompact = false) {
    const rawProject = String(data.project || "PROJECT").trim().toUpperCase();
    const rawLot = String(data.lotno || "LOTNO").trim();
    const rawBox = String(data.displayBox || formatBoxNumber(data.boxno, "short") || "RB NO").trim();
    const physicalQty = (data.quantity !== undefined && data.quantity !== null && data.quantity !== "") ? data.quantity : "";
    const isbnQty = (data.isbnCount !== undefined && data.isbnCount !== null && data.isbnCount !== "") ? data.isbnCount : physicalQty;
    const rawOperator = data.operator || "";
    const firstName = getFirstName(rawOperator) || "";
    const cuttingOp = data.cuttingOperator || "";
    const scannerOp = data.scannerOperator || "";
    const rawCategory = data.category || data.scannerType || "";
    const categoryText = String(rawCategory).trim().toUpperCase();
    const paperClass = "paper-white";
    const compactClass = isCompact ? "slip-compact" : "";
    const hasBarcodeClass = data.scannableMode === "barcode" ? "has-barcode" : "";

    const boxTagText = rawBox.toUpperCase().startsWith("RB") ? "RB BOX NO" : "BOX NO";

    // Scannable Code Element
    let scannableHtml = "";
    if (data.scannableMode === "barcode") {
        scannableHtml = `<div class="barcode-wrapper barcode-new"><svg id="barcodeSvg_${uniqueId}"></svg></div>`;
    } else if (data.scannableMode === "qrcode") {
        scannableHtml = `<div class="qr-wrapper qr-new" id="qrContainer_${uniqueId}"></div>`;
    }

    return `
        <div class="routing-slip ${paperClass} new-grid-slip ${compactClass} ${hasBarcodeClass}" id="slip_${uniqueId}">
            <div class="new-slip-grid">
                <!-- ================= LEFT COLUMN ================= -->
                <div class="new-col-left">
                    <!-- Row 1: Inventory -->
                    <div class="new-row new-row-inv">
                        <div class="cell-header-label">
                            <span>Inventory:</span>
                        </div>
                        <div class="operator-name-large">${firstName ? escapeHtml(firstName) : ""}</div>
                    </div>

                    <!-- Row 2: Cutting -->
                    <div class="new-row new-row-cutting">
                        <div class="cell-header-label">
                            <span>Cutting:</span>
                        </div>
                        <div class="operator-name-large">${cuttingOp ? escapeHtml(cuttingOp) : ""}</div>
                    </div>

                    <!-- Row 3: Scanner -->
                    <div class="new-row new-row-scanner">
                        <div class="cell-header-label">
                            <span>Scanner</span>
                        </div>
                        <div class="operator-name-large">${scannerOp ? escapeHtml(scannerOp) : ""}</div>
                    </div>

                    <!-- Row 4: Physical book count & Isbn count -->
                    <div class="new-row new-row-counts">
                        <div class="count-box count-box-phys">
                            <div class="count-box-title">Physical<br>book<br>count</div>
                            <div class="count-box-num">${physicalQty !== "" ? physicalQty : ""}</div>
                        </div>
                        <div class="count-box count-box-isbn">
                            <div class="count-box-title">Isbn<br>count</div>
                            <div class="count-box-num">${isbnQty !== "" ? isbnQty : ""}</div>
                        </div>
                    </div>

                    <!-- Row 5: Destination Category (RICOH/CANON vs IBML) -->
                    <div class="new-row new-row-category">
                        <div class="category-name-large">${categoryText ? escapeHtml(categoryText) : ""}</div>
                    </div>
                </div>

                <!-- ================= RIGHT COLUMN ================= -->
                <div class="new-col-right">
                    <!-- Row 1: PROJECT -->
                    <div class="new-right-cell right-cell-project">
                        <div class="project-title-new">${escapeHtml(rawProject)}</div>
                    </div>

                    <!-- Row 2: LOT NO -->
                    <div class="new-right-cell right-cell-lot">
                        <div class="lot-title-new">${escapeHtml(rawLot)}</div>
                    </div>

                    <!-- Row 3: RB / BOX NO (THE BIGGEST) -->
                    <div class="new-right-cell right-cell-box">
                        <div class="box-title-new">${escapeHtml(rawBox)}</div>
                        ${scannableHtml}
                    </div>
                </div>
            </div>
        </div>
    `;
}

/**
 * CLASSIC ROUTING SLIP (Jaguar Lot-151 Photo Replica with Checkmarks & Remarks)
 */
function generateClassicSlipHtml(data, uniqueId = "", isCompact = false) {
    const projectText = (data.project || "JAGUAR").toUpperCase();
    const lotText = data.lotno || "Lot -151";
    const boxText = data.displayBox || formatBoxNumber(data.boxno, "short") || "RB-069";
    const physicalQty = (data.quantity !== undefined && data.quantity !== null) ? data.quantity : 30;
    const isbnQty = (data.isbnCount !== undefined && data.isbnCount !== null) ? data.isbnCount : physicalQty;
    const rawOperator = data.operator || "";
    const firstName = getFirstName(rawOperator) || "";
    const scannerType = data.scannerType || "";
    const paperClass = "paper-white";
    const notes = data.remarksNotes || {};
    const procs = data.processes || { inventory: true };
    const compactClass = isCompact ? "slip-compact" : "";

    // Scannable Code Element
    let scannableHtml = "";
    if (data.scannableMode === "barcode") {
        scannableHtml = `<div class="barcode-wrapper"><svg id="barcodeSvg_${uniqueId}"></svg></div>`;
    } else if (data.scannableMode === "qrcode") {
        scannableHtml = `<div class="qr-wrapper" id="qrContainer_${uniqueId}"></div>`;
    }

    return `
        <div class="routing-slip ${paperClass} ${compactClass}" id="slip_${uniqueId}">
            <div class="slip-grid">
                <!-- ================= TIER 1 (TOP) ================= -->
                <!-- Top-Left: Process Header + Inventory & Cutting Rows -->
                <div class="tier-cell tier-left tier-top">
                    <table class="process-table">
                        <thead>
                            <tr>
                                <th class="col-process">Process</th>
                                <th class="col-marker"></th>
                                <th class="col-qty col-qty-header">
                                    <div class="qty-hdr-main">No. of Books</div>
                                    <div class="qty-hdr-sub"><span>PHYS</span><span>ISBN</span></div>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td class="col-process">
                                    Inventory &amp;<br>Registration
                                    ${firstName ? `<div class="proc-operator-tag"><span>Inv:</span> <strong>${escapeHtml(firstName)}</strong></div>` : ""}
                                </td>
                                <td class="col-marker" onclick="toggleSlipCircle('inventory', event)">
                                    ${getCircleSvg(procs.inventory)}
                                </td>
                                <td class="col-qty">
                                    <div class="qty-split-box">
                                        <div class="qty-split-col">
                                            <span class="qty-number">${physicalQty}</span>
                                            <span class="qty-sub-label">Phys</span>
                                        </div>
                                        <div class="qty-split-divider">/</div>
                                        <div class="qty-split-col">
                                            <span class="qty-number">${isbnQty}</span>
                                            <span class="qty-sub-label">ISBN</span>
                                        </div>
                                    </div>
                                </td>
                            </tr>
                            <tr>
                                <td class="col-process">Cutting</td>
                                <td class="col-marker" onclick="toggleSlipCircle('cutting', event)">
                                    ${getCircleSvg(procs.cutting)}
                                </td>
                                <td class="col-qty"></td>
                            </tr>
                        </tbody>
                    </table>
                </div>

                <!-- Top-Right: Project Name (Century Gothic Medium Caps) -->
                <div class="tier-cell tier-right tier-top project-cell">
                    <div class="project-title">${escapeHtml(projectText)}</div>
                </div>

                <!-- ================= TIER 2 (MIDDLE) ================= -->
                <!-- Mid-Left: Book Endorsement, Scanning, Book Storage Rows -->
                <div class="tier-cell tier-left tier-mid">
                    <table class="process-table">
                        <tbody>
                            <tr>
                                <td class="col-process">Book Endorsement</td>
                                <td class="col-marker" onclick="toggleSlipCircle('endorsement', event)">
                                    ${getCircleSvg(procs.endorsement)}
                                </td>
                                <td class="col-qty"></td>
                            </tr>
                            <tr>
                                <td class="col-process">
                                    Scanning
                                    ${scannerType ? `<div class="proc-operator-tag"><span>Line:</span> <strong>${escapeHtml(scannerType)}</strong></div>` : ""}
                                </td>
                                <td class="col-marker" onclick="toggleSlipCircle('scanning', event)">
                                    ${getCircleSvg(procs.scanning || Boolean(scannerType))}
                                </td>
                                <td class="col-qty"></td>
                            </tr>
                            <tr>
                                <td class="col-process">Book Storage</td>
                                <td class="col-marker" onclick="toggleSlipCircle('storage', event)">
                                    ${getCircleSvg(procs.storage)}
                                </td>
                                <td class="col-qty"></td>
                            </tr>
                        </tbody>
                    </table>
                </div>

                <!-- Mid-Right: Lot Number (Century Gothic Medium Clean) -->
                <div class="tier-cell tier-right tier-mid lot-cell">
                    <div class="lot-title">${escapeHtml(lotText)}</div>
                </div>

                <!-- ================= TIER 3 (BOTTOM) ================= -->
                <!-- Bottom-Left: Remarks Section -->
                <div class="tier-cell tier-left tier-bottom remarks-cell">
                    <div class="remarks-header"><u>REMARKS</u></div>
                    <div class="remarks-list">
                        <div class="remarks-item">
                            <span>Mismatch Title-</span>
                            <span class="remarks-item-val">${escapeHtml(notes.mismatch || "")}</span>
                        </div>
                        <div class="remarks-item">
                            <span>Rejects -</span>
                            <span class="remarks-item-val">${escapeHtml(notes.rejects || "")}</span>
                        </div>
                        <div class="remarks-item">
                            <span>Excess (not in the PL) -</span>
                            <span class="remarks-item-val">${escapeHtml(notes.excess || "")}</span>
                        </div>
                        <div class="remarks-item">
                            <span>Duplicate -</span>
                            <span class="remarks-item-val">${escapeHtml(notes.duplicate || "")}</span>
                        </div>
                        <div class="remarks-item">
                            <span>Not yet approved -</span>
                            <span class="remarks-item-val">${escapeHtml(notes.notApproved || "")}</span>
                        </div>
                    </div>
                </div>

                <!-- Bottom-Right: RB Box Number (Century Gothic Bold Clean) -->
                <div class="tier-cell tier-right tier-bottom box-cell">
                    <div class="box-title">${escapeHtml(boxText)}</div>
                    ${scannableHtml}
                </div>
            </div>
        </div>
    `;
}

function getCircleSvg(isFilled) {
    if (isFilled) {
        return `
            <span class="marker-circle filled" title="Click to toggle check">
                <svg width="18" height="18" viewBox="0 0 18 18" style="display:inline-block;vertical-align:middle;">
                    <circle cx="9" cy="9" r="7.5" fill="#000000"/>
                </svg>
            </span>
        `;
    }
    return `
        <span class="marker-circle open" title="Click to toggle check">
            <svg width="18" height="18" viewBox="0 0 18 18" style="display:inline-block;vertical-align:middle;">
                <circle cx="9" cy="9" r="7" fill="none" stroke="#000000" stroke-width="1.8"/>
            </svg>
        </span>
    `;
}

/* =========================================================
   LIVE PREVIEW RENDERER
   ========================================================= */

function updateSlipPreview() {
    const previewContainer = $("livePreviewWrapper");
    if (!previewContainer) return;

    if (printStationMode === "batch") {
        renderBatchPreview(previewContainer);
    } else {
        renderSinglePreview(previewContainer);
    }
}

function renderSinglePreview(container) {
    const tpl = currentBoxData.templateStyle || "box";

    if (tpl === "single_slip") {
        const books = getBooksForCurrentBox();
        const totalBooks = books.length;
        if (selectedSingleBookIndex < 0) selectedSingleBookIndex = 0;
        if (selectedSingleBookIndex >= totalBooks && totalBooks > 0) selectedSingleBookIndex = totalBooks - 1;

        let book = books[selectedSingleBookIndex] || {
            isbn: "",
            title: "",
            expublist: "No",
            inventory_user: currentBoxData.operator || "",
            boxno: currentBoxData.boxno || currentBoxData.displayBox || ""
        };

        if (customSingleSlipOverride) {
            book = { ...book, ...customSingleSlipOverride };
        }

        const categoryText = currentBoxData.scannerType || currentBoxData.category || "IBML";
        const boxCode = currentBoxData.displayBox || formatBoxNumber(currentBoxData.boxno, "short");
        const displayIndex = totalBooks > 0 ? selectedSingleBookIndex + 1 : 1;

        let html = `
            <div class="no-print w-full max-w-[195mm] mb-3 p-3 bg-amber-50 border-2 border-amber-300 rounded-2xl flex flex-wrap items-center justify-between gap-2 shadow-xs">
                <div class="flex items-center gap-2.5">
                    <span class="text-xl">🏷️</span>
                    <div>
                        <div class="text-xs font-black text-amber-950 flex items-center gap-2">
                            <span>Single Book Slip (A5 Paper)</span>
                            <span class="text-[10px] bg-amber-200 text-amber-950 px-2 py-0.5 rounded-full font-extrabold">Book ${displayIndex} of ${totalBooks}</span>
                        </div>
                        <div class="text-[11px] text-amber-800 font-bold truncate max-w-[320px] sm:max-w-md mt-0.5">
                            ${book.isbn ? `ISBN: <span class="font-mono text-amber-950">${escapeHtml(book.isbn)}</span>` : '<span class="italic text-amber-600">No ISBN</span>'} • ${escapeHtml(book.title || "Custom Title")}
                        </div>
                    </div>
                </div>
                <div class="flex items-center gap-1.5 ml-auto">
                    <button type="button" onclick="stepSingleBook(-1)" class="px-3 py-1.5 bg-white hover:bg-amber-100 active:scale-95 text-amber-950 font-black text-xs rounded-xl border border-amber-300 transition cursor-pointer flex items-center gap-1 shadow-2xs" title="Previous book">
                        <span>◀</span> <span>Prev</span>
                    </button>
                    <button type="button" onclick="stepSingleBook(1)" class="px-3 py-1.5 bg-white hover:bg-amber-100 active:scale-95 text-amber-950 font-black text-xs rounded-xl border border-amber-300 transition cursor-pointer flex items-center gap-1 shadow-2xs" title="Next book">
                        <span>Next</span> <span>▶</span>
                    </button>
                </div>
            </div>
            <div class="book-slips-container flex flex-col items-center w-full">
                ${generateBookSlipHtml(book, currentBoxData, "single_active_slip", selectedSingleBookIndex, totalBooks)}
            </div>
        `;

        container.innerHTML = html;
        renderBookBarcode("bookBarcodeSvg_single_active_slip", book.isbn || book.barcode || book.print_issn || "");
        updateMainPrintButton();
        const badge = $("layoutBadge");
        if (badge) badge.textContent = "A5 Single Book Slip (210 × 148 mm)";
        return;
    }

    if (tpl === "book_slips") {
        const books = getBooksForCurrentBox();
        const isFromScanQueue = scannedPrintQueue.length > 0;
        const categoryText = currentBoxData.scannerType || currentBoxData.category || "IBML";
        const boxCode = currentBoxData.displayBox || formatBoxNumber(currentBoxData.boxno, "short");

        let html = `
            <div class="no-print w-full max-w-[195mm] mb-3 p-2.5 bg-indigo-50 border border-indigo-200 rounded-xl text-center shadow-xs">
                <div class="text-xs font-black text-indigo-900 flex items-center justify-center gap-1.5 flex-wrap">
                    <span>${isFromScanQueue ? "📷" : "📚"}</span>
                    <span>${books.length} Individual Book Slips ${isFromScanQueue ? "(Scanned Barcode Queue)" : `for ${escapeHtml(boxCode)}`}</span>
                    <span class="text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">1st Scan → 1st Print</span>
                </div>
                <div class="text-[11px] text-indigo-700 font-semibold mt-0.5">
                    Destination: <strong>For ${escapeHtml(categoryText)}</strong> • A5 Landscape Cardstock (210 × 148 mm)
                </div>
            </div>
            <div class="book-slips-container flex flex-col items-center w-full">
        `;

        const barcodeQueue = [];
        books.forEach((b, idx) => {
            const uid = `single_bk_${idx}`;
            html += generateBookSlipHtml(b, currentBoxData, uid, idx, books.length);
            barcodeQueue.push({
                id: `bookBarcodeSvg_${uid}`,
                isbn: b.isbn || b.barcode || b.print_issn || ""
            });
        });

        html += `</div>`;
        container.innerHTML = html;

        barcodeQueue.forEach(item => {
            renderBookBarcode(item.id, item.isbn);
        });
        updateMainPrintButton();
        const badge = $("layoutBadge");
        if (badge) badge.textContent = "A5 Book Slips (210 × 148 mm)";
        return;
    }

    if (tpl === "both") {
        const books = getBooksForCurrentBox();
        const isFromScanQueue = scannedPrintQueue.length > 0;
        const categoryText = currentBoxData.scannerType || currentBoxData.category || "IBML";
        const boxCode = currentBoxData.displayBox || formatBoxNumber(currentBoxData.boxno, "short");

        let html = `
            <div class="no-print w-full max-w-[195mm] mb-3 p-2.5 bg-indigo-50 border border-indigo-200 rounded-xl text-center shadow-xs">
                <div class="text-xs font-black text-indigo-900 flex items-center justify-center gap-1.5 flex-wrap">
                    <span>📑</span>
                    <span>1 Box Slip + ${books.length} Book Slips ${isFromScanQueue ? "(Scanned Barcode Queue)" : `for ${escapeHtml(boxCode)}`}</span>
                    <span class="text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">1st Scan → 1st Print</span>
                </div>
                <div class="text-[11px] text-indigo-700 font-semibold mt-0.5">
                    Box Slip (Page 1) followed by ${books.length} Book Slips (Pages 2–${books.length + 1}) • A5 Paper
                </div>
            </div>
            <div class="w-full flex flex-col items-center mb-6">
                ${generateBoxSlipBySubStyle(currentBoxData, "s_both_box")}
            </div>
            <div class="book-slips-container flex flex-col items-center w-full">
        `;

        const barcodeQueue = [];
        books.forEach((b, idx) => {
            const uid = `both_bk_${idx}`;
            html += generateBookSlipHtml(b, currentBoxData, uid, idx, books.length);
            barcodeQueue.push({
                id: `bookBarcodeSvg_${uid}`,
                isbn: b.isbn || b.barcode || b.print_issn || ""
            });
        });

        html += `</div>`;
        container.innerHTML = html;

        renderScannables(["s_both_box"], currentBoxData);
        barcodeQueue.forEach(item => {
            renderBookBarcode(item.id, item.isbn);
        });
        updateMainPrintButton();
        const badge = $("layoutBadge");
        if (badge) badge.textContent = "A5 Slips Batch (210 × 148 mm)";
        return;
    }

    // Default: Box Slip
    if (printLayoutMode === "2up") {
        container.innerHTML = `
            <div class="batch-sheet-2up">
                ${generateBoxSlipBySubStyle(currentBoxData, "s1_top")}
                <div class="cut-guide">✂ CUT HERE (A6 CARD SEPARATOR) ✂</div>
                ${generateBoxSlipBySubStyle(currentBoxData, "s1_bottom")}
            </div>
        `;
        renderScannables(["s1_top", "s1_bottom"], currentBoxData);
    } else if (printLayoutMode === "4up") {
        container.innerHTML = `
            <div class="batch-sheet-4up">
                ${generateBoxSlipBySubStyle(currentBoxData, "s1_1", true)}
                ${generateBoxSlipBySubStyle(currentBoxData, "s1_2", true)}
                ${generateBoxSlipBySubStyle(currentBoxData, "s1_3", true)}
                ${generateBoxSlipBySubStyle(currentBoxData, "s1_4", true)}
            </div>
        `;
        renderScannables(["s1_1", "s1_2", "s1_3", "s1_4"], currentBoxData);
    } else {
        container.innerHTML = generateBoxSlipBySubStyle(currentBoxData, "s1_single");
        renderScannables(["s1_single"], currentBoxData);
    }
    updateMainPrintButton();
}

function buildBatchSlipData(b) {
    const phys = (b.count !== undefined && b.count !== null) ? b.count : currentBoxData.quantity;
    const isbns = (b.titlesCount !== undefined && b.titlesCount !== null) ? b.titlesCount : phys;
    const op = b.operator || "";
    return {
        ...currentBoxData,
        ...b,
        quantity: phys,
        isbnCount: isbns,
        operator: op,
        templateStyle: currentBoxData.templateStyle || "box",
        boxSlipStyle: currentBoxData.boxSlipStyle || "new2026",
        cuttingOperator: currentBoxData.cuttingOperator || "",
        scannerOperator: currentBoxData.scannerOperator || "",
        displayBox: b.displayBox || formatBoxNumber(b.boxno, "short")
    };
}

function renderBatchPreview(container) {
    const boxes = getBatchSelectedBoxes();
    if (boxes.length === 0) {
        container.innerHTML = `<div class="p-8 text-center text-slate-500 font-bold">No cartons match selected range</div>`;
        return;
    }

    const tpl = currentBoxData.templateStyle || "box";

    if (tpl === "book_slips" || tpl === "both") {
        let html = `
            <div class="no-print w-full max-w-[4in] mb-3 p-2.5 bg-indigo-50 border border-indigo-200 rounded-xl text-center shadow-xs">
                <div class="text-xs font-black text-indigo-900 flex items-center justify-center gap-1.5">
                    <span>📚</span> <span>Batch Book Slips for ${boxes.length} Cartons</span>
                </div>
                <div class="text-[11px] text-indigo-700 font-semibold mt-0.5">
                    ${tpl === "both" ? "Includes Box Slips + All Book Slips" : "Individual Book Slips for all cartons"}
                </div>
            </div>
            <div class="book-slips-container flex flex-col items-center w-full">
        `;

        const barcodeQueue = [];
        const scannableQueue = [];

        boxes.forEach((b, bIdx) => {
            const bData = buildBatchSlipData(b);
            const boxBooks = (Array.isArray(b.books) && b.books.length > 0) ? sortBooksByFirstScanOrder(b.books) : getBatchFallbackBooks(bData);

            if (tpl === "both") {
                const boxUid = `batch_box_${b.boxno}_${bIdx}`;
                html += `
                    <div class="w-full flex flex-col items-center mb-6">
                        ${generateBoxSlipBySubStyle(bData, boxUid)}
                    </div>
                `;
                scannableQueue.push({ id: boxUid, data: bData });
            }

            boxBooks.forEach((book, bkIdx) => {
                const bkUid = `batch_bk_${bIdx}_${bkIdx}`;
                html += generateBookSlipHtml(book, bData, bkUid, bkIdx, boxBooks.length);
                barcodeQueue.push({
                    id: `bookBarcodeSvg_${bkUid}`,
                    isbn: book.isbn || book.barcode || book.print_issn || ""
                });
            });
        });

        html += `</div>`;
        container.innerHTML = html;

        scannableQueue.forEach(item => renderSingleScannable(item.id, item.data));
        barcodeQueue.forEach(item => renderBookBarcode(item.id, item.isbn));
        updateMainPrintButton();
        return;
    }

    let html = "";
    const scannableQueue = [];

    if (printLayoutMode === "2up") {
        // Pairs of 2 per sheet
        for (let i = 0; i < boxes.length; i += 2) {
            const b1 = boxes[i];
            const b2 = boxes[i + 1] || boxes[i]; // If odd, repeat or blank
            const uid1 = `b_${b1.boxno}_1`;
            const uid2 = `b_${b2.boxno}_2`;

            const b1Data = buildBatchSlipData(b1);
            const b2Data = buildBatchSlipData(b2);

            html += `
                <div class="batch-sheet-2up">
                    ${generateBoxSlipBySubStyle(b1Data, uid1)}
                    <div class="cut-guide">✂ CUT HERE (A6 CARD SEPARATOR) ✂</div>
                    ${generateBoxSlipBySubStyle(b2Data, uid2)}
                </div>
            `;
            scannableQueue.push({ id: uid1, data: b1Data }, { id: uid2, data: b2Data });
        }
    } else if (printLayoutMode === "4up") {
        // Groups of 4 per sheet
        for (let i = 0; i < boxes.length; i += 4) {
            html += `<div class="batch-sheet-4up">`;
            for (let j = 0; j < 4; j++) {
                const b = boxes[i + j];
                if (b) {
                    const uid = `b4_${b.boxno}_${j}`;
                    const bData = buildBatchSlipData(b);
                    html += generateBoxSlipBySubStyle(bData, uid, true);
                    scannableQueue.push({ id: uid, data: bData });
                }
            }
            html += `</div>`;
        }
    } else {
        // 1 slip per sheet
        boxes.forEach((b, idx) => {
            const uid = `b1_${b.boxno}_${idx}`;
            const bData = buildBatchSlipData(b);
            html += `
                <div class="w-full flex flex-col items-center mb-6">
                    ${generateBoxSlipBySubStyle(bData, uid)}
                </div>
            `;
            scannableQueue.push({ id: uid, data: bData });
        });
    }

    container.innerHTML = html;

    // Render all scannables
    scannableQueue.forEach(item => {
        renderSingleScannable(item.id, item.data);
    });
    updateMainPrintButton();
}

function getBatchFallbackBooks(bData) {
    const count = parseInt(bData.quantity || bData.count || 1, 10);
    const safeCount = Math.max(1, isNaN(count) ? 1 : count);
    const list = [];
    for (let i = 1; i <= safeCount; i++) {
        list.push({
            isbn: "",
            title: "",
            expublist: "No",
            inventory_user: bData.operator || "",
            boxno: bData.boxno || bData.displayBox || ""
        });
    }
    return list;
}

function renderScannables(uids, data) {
    uids.forEach(uid => renderSingleScannable(uid, data));
}

function renderSingleScannable(uid, data) {
    if (data.scannableMode === "barcode" && typeof window.JsBarcode === "function") {
        try {
            const el = $(`barcodeSvg_${uid}`);
            if (el) {
                const rawBox = data.boxno || data.displayBox || "RB-069";
                window.JsBarcode(el, rawBox, {
                    format: "CODE128",
                    width: 1.8,
                    height: 28,
                    displayValue: false,
                    margin: 0
                });
            }
        } catch (e) {
            console.warn("barcode render notice:", e);
        }
    } else if (data.scannableMode === "qrcode" && typeof window.QRCode === "function") {
        try {
            const el = $(`qrContainer_${uid}`);
            if (el) {
                el.innerHTML = "";
                const qrContent = JSON.stringify({
                    proj: data.project,
                    lot: data.lotno,
                    box: data.boxno || data.displayBox,
                    qty: data.quantity
                });
                new window.QRCode(el, {
                    text: qrContent,
                    width: 52,
                    height: 52,
                    correctLevel: window.QRCode.CorrectLevel.M
                });
            }
        } catch (e) {
            console.warn("qrcode render notice:", e);
        }
    }
}

/* =========================================================
   LIVE SUPABASE SYNC (ASYNC BACKGROUND FETCH ACROSS ALL 4 TABLES)
   ========================================================= */

let isLoadingLiveBoxes = false;

async function loadLiveBoxesData(urlParams = null) {
    if (isLoadingLiveBoxes) return;
    isLoadingLiveBoxes = true;
    setLoadingState(true);
    try {
        // Egress-optimized: select ONLY lightweight summary columns instead of SELECT *
        const sources = [
            { source: "rebox", table: "rebox_packing_list", cols: "project,lotno,boxno,scanned_by,remarks", fallbackCols: "project,lotno,boxno,scanned_by", userCol: "scanned_by", isJournal: false },
            { source: "journal_rebox", table: "journal_rebox_packing_list", cols: "project,lotno,boxno,parts,quantity_part,scanned_by", fallbackCols: "project,lotno,boxno,scanned_by", userCol: "scanned_by", isJournal: false },
            { source: "book_inventory", table: "packing_list", cols: "project,lotno,boxno,inventory_user,remarks", fallbackCols: "project,lotno,boxno,inventory_user", userCol: "inventory_user", isJournal: false },
            { source: "journal_inventory", table: "journal_packing_list", cols: "project,lotno,boxno,parts,inventory_user", fallbackCols: "project,lotno,boxno,inventory_user", userCol: "inventory_user", isJournal: true }
        ];

        const aggregatedBoxes = new Map();

        // Keep custom entry from URL params if passed
        if (urlParams?.box) {
            const urlSource = urlParams.source || "book_inventory";
            const customKey = `${urlSource}||${urlParams.project || "General"}||${urlParams.lot || "Lot-01"}||${urlParams.box}`;
            aggregatedBoxes.set(customKey, {
                source: urlSource,
                project: urlParams.project || "General",
                lotno: urlParams.lot || "Lot-01",
                boxno: urlParams.box,
                count: urlParams.qty || 1,
                titlesCount: urlParams.isbns || urlParams.qty || 1,
                operator: urlParams.operator || ""
            });
        }

        for (const src of sources) {
            try {
                let from = 0;
                const pageSize = 1000;
                let activeCols = src.cols;
                while (true) {
                    let pageData = null;
                    if (typeof sb !== "undefined" && sb.from) {
                        let { data, error } = await sb
                            .from(src.table)
                            .select(activeCols)
                            .neq("boxno", "")
                            .range(from, from + pageSize - 1);
                        if (error && activeCols !== src.fallbackCols) {
                            activeCols = src.fallbackCols;
                            const retry = await sb
                                .from(src.table)
                                .select(activeCols)
                                .neq("boxno", "")
                                .range(from, from + pageSize - 1);
                            data = retry.data;
                            error = retry.error;
                        }
                        if (!error && Array.isArray(data)) {
                            pageData = data;
                        }
                    }
                    if (!pageData || pageData.length === 0) break;

                    pageData.forEach(r => {
                        const proj = n(r.project) || "General";
                        const lot = n(r.lotno) || "Lot-01";
                        const box = n(r.boxno);
                        if (!box) return;

                        const key = `${src.source}||${proj}||${lot}||${box}`;
                        if (!aggregatedBoxes.has(key)) {
                            aggregatedBoxes.set(key, {
                                source: src.source,
                                project: proj,
                                lotno: lot,
                                boxno: box,
                                count: 0,
                                titlesCount: 0,
                                operator: ""
                            });
                        }
                        const b = aggregatedBoxes.get(key);
                        b.titlesCount++;
                        const phys = src.isJournal ? getJournalPartsCount(r) : getQuantityPart(r);
                        b.count += phys;

                        const userVal = r[src.userCol] || r.inventory_user || r.scanned_by;
                        if (userVal && !b.operator) {
                            b.operator = getFirstName(userVal);
                        }
                    });

                    from += pageSize;
                    if (pageData.length < pageSize) break;
                }
            } catch (srcErr) {
                console.warn(`Error querying ${src.table}:`, srcErr);
            }
        }

        if (aggregatedBoxes.size > 0) {
            masterBoxes = [...aggregatedBoxes.values()]
                .sort((a, b) => {
                    if (a.source !== b.source) return a.source.localeCompare(b.source);
                    if (a.project !== b.project) return a.project.localeCompare(b.project);
                    return a.boxno.localeCompare(b.boxno, undefined, { numeric: true });
                })
                .map(b => ({
                    ...b,
                    operator: b.operator || "",
                    key: `${b.source}||${b.project}||${b.lotno}||${b.boxno}`,
                    displayBox: formatBoxNumber(b.boxno, "short")
                }));

            updateStationFilterCounts();
            updateProjectFilterCounts();
            renderMasterBoxDropdown(urlParams);
            populateBatchDropdowns();
        }
    } catch (err) {
        console.warn("live boxes sync notice:", err);
    } finally {
        isLoadingLiveBoxes = false;
        setLoadingState(false);
    }
}
const loadLiveReboxData = loadLiveBoxesData; // alias for backwards compatibility

/**
 * Verify live count and declared issues directly for single selected box across all 4 tables
 */
async function verifySingleBoxLive(boxEntry) {
    try {
        let rows = null;
        let sourceTable = "";

        const tablesToCheck = [];
        if (boxEntry.source === "book_inventory") {
            tablesToCheck.push({ table: "packing_list", userCols: ["inventory_user", "scanned_by"], isJournal: false });
        } else if (boxEntry.source === "journal_inventory") {
            tablesToCheck.push({ table: "journal_packing_list", userCols: ["inventory_user", "scanned_by"], isJournal: true });
        } else if (boxEntry.source === "journal_rebox") {
            tablesToCheck.push({ table: "journal_rebox_packing_list", userCols: ["scanned_by", "inventory_user"], isJournal: false });
        } else if (boxEntry.source === "rebox") {
            tablesToCheck.push({ table: "rebox_packing_list", userCols: ["scanned_by", "inventory_user"], isJournal: false });
        }

        // Add remaining tables as fallbacks
        const allPossible = [
            { table: "rebox_packing_list", userCols: ["scanned_by", "inventory_user"], isJournal: false },
            { table: "journal_rebox_packing_list", userCols: ["scanned_by", "inventory_user"], isJournal: false },
            { table: "packing_list", userCols: ["inventory_user", "scanned_by"], isJournal: false },
            { table: "journal_packing_list", userCols: ["inventory_user", "scanned_by"], isJournal: true }
        ];
        allPossible.forEach(p => {
            if (!tablesToCheck.some(t => t.table === p.table)) {
                tablesToCheck.push(p);
            }
        });

        let matchedConfig = null;
        for (const t of tablesToCheck) {
            try {
                let query = sb.from(t.table).select("*").eq("boxno", boxEntry.boxno);
                if (boxEntry.project) query = query.eq("project", boxEntry.project);
                if (boxEntry.lotno) query = query.eq("lotno", boxEntry.lotno);
                const { data, error } = await query;
                if (!error && Array.isArray(data) && data.length > 0) {
                    rows = data;
                    sourceTable = t.table;
                    matchedConfig = t;
                    break;
                }
            } catch (err) {
                // continue to next table
            }
        }

        if (rows && rows.length > 0) {
            rows = sortBooksByFirstScanOrder(rows);
            const isJournal = matchedConfig?.isJournal || false;
            const livePhysQty = rows.reduce((sum, r) => sum + (isJournal ? getJournalPartsCount(r) : getQuantityPart(r)), 0);
            const liveIsbnQty = rows.length;

            // Extract operator who REBOXED or INVENTORIED it (never the person printing)
            let opUser = "";
            const userCols = matchedConfig?.userCols || ["scanned_by", "inventory_user"];
            for (const col of userCols) {
                for (let i = rows.length - 1; i >= 0; i--) {
                    const u = rows[i][col];
                    if (u && String(u).trim()) {
                        opUser = String(u).trim();
                        break;
                    }
                }
                if (opUser) break;
            }

            // Only extract first name if actually recorded in database. NEVER fall back to printer!
            const opFirstName = opUser ? getFirstName(opUser) : "";

            boxEntry.count = livePhysQty;
            boxEntry.titlesCount = liveIsbnQty;
            boxEntry.operator = opFirstName;
            boxEntry.books = rows;

            currentBoxData.quantity = livePhysQty;
            currentBoxData.isbnCount = liveIsbnQty;
            currentBoxData.operator = opFirstName;
            currentBoxData.books = rows;
            if (currentBoxData.templateStyle === "single_slip") {
                populateSingleBookDropdown();
            }

            if ($("autoPhysicalQtyInput")) $("autoPhysicalQtyInput").value = livePhysQty;
            if ($("autoIsbnQtyInput")) $("autoIsbnQtyInput").value = liveIsbnQty;
            if ($("autoOperatorInput")) $("autoOperatorInput").value = opFirstName;
            if ($("autoQtyInput")) $("autoQtyInput").value = livePhysQty;
            updateMainPrintButton();

            // Auto-detect declared issues
            const issueRows = rows.filter(r =>
                r.status === 'issue' ||
                (r.issue_type && String(r.issue_type).trim().length > 0) ||
                (r.inventory_status && (
                    r.inventory_status.toLowerCase().includes("mismatch") ||
                    r.inventory_status.toLowerCase().includes("reject") ||
                    r.inventory_status.toLowerCase().includes("counterfeit") ||
                    r.inventory_status.toLowerCase().includes("duplicate") ||
                    r.inventory_status.toLowerCase().includes("damaged") ||
                    r.inventory_status.toLowerCase().includes("incorrect") ||
                    r.inventory_status.toLowerCase().includes("missing")
                ))
            );

            // Reset notes
            currentBoxData.remarksNotes = {
                mismatch: "",
                rejects: "",
                excess: "",
                duplicate: "",
                notApproved: ""
            };

            issueRows.forEach(r => {
                const type = String(r.issue_type || r.inventory_status || "").toLowerCase();
                const reason = String(r.issue_reason || "").trim();
                const desc = reason || "1 Item";

                if (type.includes("mismatch") || type.includes("title")) {
                    currentBoxData.remarksNotes.mismatch = desc;
                } else if (type.includes("reject")) {
                    currentBoxData.remarksNotes.rejects = desc;
                } else if (type.includes("excess")) {
                    currentBoxData.remarksNotes.excess = desc;
                } else if (type.includes("duplicate")) {
                    currentBoxData.remarksNotes.duplicate = desc;
                } else if (type.includes("not approved") || type.includes("pending")) {
                    currentBoxData.remarksNotes.notApproved = desc;
                }
            });

            // Update UI inputs
            if ($("remMismatch")) $("remMismatch").value = currentBoxData.remarksNotes.mismatch;
            if ($("remRejects")) $("remRejects").value = currentBoxData.remarksNotes.rejects;
            if ($("remExcess")) $("remExcess").value = currentBoxData.remarksNotes.excess;
            if ($("remDuplicate")) $("remDuplicate").value = currentBoxData.remarksNotes.duplicate;
            if ($("remNotApproved")) $("remNotApproved").value = currentBoxData.remarksNotes.notApproved;

            const hint = $("verifiedBoxHint");
            if (hint) {
                const opText = opFirstName ? ` by <strong>${escapeHtml(opFirstName)}</strong>` : ` (No scan operator recorded)`;
                const srcTag = STATION_CONFIG[boxEntry.source]?.short ? `[${STATION_CONFIG[boxEntry.source].short}] ` : "";
                if (livePhysQty !== liveIsbnQty) {
                    hint.innerHTML = `✔ ${srcTag}<strong>${livePhysQty} physical books</strong> (${liveIsbnQty} ISBNs)${opText} verified live`;
                } else {
                    hint.innerHTML = `✔ ${srcTag}<strong>${livePhysQty} books</strong> (${liveIsbnQty} ISBNs)${opText} verified live`;
                }
            }

            updateSlipPreview();
        }
    } catch (e) {
        console.warn("verifySingleBoxLive notice:", e);
    }
}

function setLoadingState(isLoading) {
    const loader = $("loadingIndicator");
    if (loader) loader.style.display = isLoading ? "inline-flex" : "none";
}

/* =========================================================
   HELPERS & FORMATTERS
   ========================================================= */

function getQuantityPart(record) {
    if (!record) return 1;
    if (typeof record.quantity_part === "number" && record.quantity_part > 0) {
        return record.quantity_part;
    }
    if (record.quantity_part && !isNaN(parseInt(record.quantity_part, 10))) {
        const qp = parseInt(record.quantity_part, 10);
        if (qp > 0) return qp;
    }
    const remarks = String(record.remarks || "");
    const match = remarks.match(/(?:Qty\/Part|Quantity\/Part|Quantitiy\/Part|Part|Qty|Volumes?)\s*:\s*(\d+)/i);
    if (match && match[1]) {
        const v = parseInt(match[1], 10);
        if (v > 0) return v;
    }
    return 1;
}

function getJournalPartsCount(record) {
    if (!record) return 1;
    let p = record.parts;
    if (p !== undefined && p !== null && !isNaN(parseInt(p, 10))) {
        const val = parseInt(p, 10);
        if (val >= 1) return val;
    }
    if (record.quantity_part !== undefined && record.quantity_part !== null && !isNaN(parseInt(record.quantity_part, 10))) {
        const val = parseInt(record.quantity_part, 10);
        if (val >= 1) return val;
    }
    const remarks = String(record.remarks || "");
    const jsonMatch = remarks.match(/"parts"\s*:\s*"?(\d+)"?/i);
    if (jsonMatch && jsonMatch[1]) {
        const val = parseInt(jsonMatch[1], 10);
        if (val >= 1) return val;
    }
    const match = remarks.match(/(?:Parts?|Part|Qty|Volumes?)\s*:\s*(\d+)/i);
    if (match && match[1]) {
        const val = parseInt(match[1], 10);
        if (val >= 1) return val;
    }
    return 1;
}

function getBoxNumberInt(boxno) {
    if (!boxno) return null;
    const match = String(boxno).match(/\d+/);
    return match ? parseInt(match[0], 10) : null;
}

function findMatchingBox(query, project = null, source = null) {
    if (!query) return null;
    const cleanQ = query.trim().toLowerCase();
    const queryNum = getBoxNumberInt(cleanQ);

    let list = masterBoxes;
    if (source && source !== "ALL") {
        list = list.filter(b => b.source === source);
    }
    if (project && project !== "ALL") {
        list = list.filter(b => b.project.toLowerCase() === project.toLowerCase());
    }

    if (queryNum !== null) {
        const matchNum = list.find(b => getBoxNumberInt(b.boxno) === queryNum);
        if (matchNum) return matchNum;
    }

    return list.find(b => b.boxno.toLowerCase() === cleanQ || b.displayBox.toLowerCase() === cleanQ);
}

function formatBoxNumber(boxno, mode = "short") {
    if (!boxno) return "RB-069";
    const str = String(boxno).trim();
    if (mode === "raw") return str;

    const match = str.match(/^([A-Za-z]+[-_]?)0*(\d+)$/);
    if (match) {
        let prefix = match[1].toUpperCase();
        if (!prefix.endsWith("-") && !prefix.endsWith("_")) prefix += "-";
        const num = parseInt(match[2], 10);
        if (mode === "short") {
            return `${prefix}${String(num).padStart(3, "0")}`;
        }
        return `${prefix}${String(num).padStart(4, "0")}`;
    }

    if (/^\d+$/.test(str)) {
        const num = parseInt(str, 10);
        return `RB-${String(num).padStart(3, "0")}`;
    }

    return str;
}

function parseUrlParameters() {
    const params = new URLSearchParams(window.location.search);
    const pSource = params.get("source") || params.get("station") || params.get("module") || params.get("table");
    const pProj = params.get("project");
    const pLot = params.get("lot");
    const pBox = params.get("box") || params.get("boxno");
    const pQty = params.get("qty") || params.get("quantity");
    const pIsbns = params.get("isbns") || params.get("isbn") || params.get("titles");
    const pOp = params.get("operator") || params.get("user") || params.get("inv");
    const pScanner = params.get("category") || params.get("scannerType") || params.get("scanner") || params.get("machine");
    const pTemplate = params.get("template") || params.get("tpl") || params.get("mode");
    const pIsbn = params.get("isbn") || params.get("barcode");
    const pBookIdx = params.get("book_idx") || params.get("idx");

    const parsed = {};
    if (pSource) parsed.source = normalizeStationSource(pSource);
    if (pProj) parsed.project = pProj;
    if (pLot) parsed.lot = pLot;
    if (pBox) parsed.box = pBox;
    if (pQty) parsed.qty = parseInt(pQty, 10);
    if (pIsbns) parsed.isbns = parseInt(pIsbns, 10);
    if (pOp) parsed.operator = getFirstName(pOp);
    if (pScanner) {
        parsed.scannerType = pScanner;
        parsed.category = pScanner;
    }
    if (pTemplate) parsed.template = pTemplate;
    if (pIsbn) parsed.isbn = pIsbn;
    if (pBookIdx) parsed.bookIdx = parseInt(pBookIdx, 10);
    return Object.keys(parsed).length > 0 ? parsed : null;
}

function capitalize(str) {
    if (!str) return "";
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function escapeHtml(str) {
    if (!str) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/* =========================================================
   TRIGGER PRINT (WINDOW.PRINT)
   ========================================================= */

function triggerPrint() {
    updatePrintPageOrientation();
    window.print();
}

window.setTemplateStyle = setTemplateStyle;
window.setBoxSlipSubStyle = setBoxSlipSubStyle;
window.setScannerHardware = setScannerHardware;
window.setStationSourceFilter = setStationSourceFilter;
window.onBatchStationChanged = onBatchStationChanged;
window.refreshBoxList = refreshBoxList;
window.filterBoxList = filterBoxList;
window.onSingleBookSelected = onSingleBookSelected;
window.stepSingleBook = stepSingleBook;
window.filterSingleBookDropdown = filterSingleBookDropdown;
window.onCustomSlipFieldChanged = onCustomSlipFieldChanged;
window.populateSingleBookDropdown = populateSingleBookDropdown;
window.scanBarcodeIntoPrintQueue = scanBarcodeIntoPrintQueue;
window.removeFromScannedPrintQueue = removeFromScannedPrintQueue;
window.clearScannedPrintQueue = clearScannedPrintQueue;
