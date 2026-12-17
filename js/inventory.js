/* =========================================================
   INVENTORY.JS
   NORMAL INVENTORY
========================================================= */


/* =========================================================
   GLOBAL STATE
========================================================= */

let project = "";
let lot = "";
let box = "";

let books = [];

let currentIssueBook = null;

let busy = false;

// Box placement confirmation & quantity state
let pendingBoxConfirmBook = null;
let pendingBoxConfirmTargetBox = null;
let pendingBoxConfirmQtyPart = 1;
let hasDbQuantityPartCol = false;

/* =========================================================
   QUANTITY & MULTI-PART LOGIC (SAME AS REBOXING)
========================================================= */

async function checkDatabaseQuantityPartColumn() {
    try {
        const { data, error } = await sb.from("packing_list").select("*").limit(1);
        hasDbQuantityPartCol = Boolean(!error && data && data.length > 0 && "quantity_part" in data[0]);
    } catch (e) {
        hasDbQuantityPartCol = false;
    }
}

function getQuantityPart(record) {
    if (!record) return 1;
    if (record.parts !== undefined && record.parts !== null && !isNaN(Number(record.parts))) {
        const v = parseInt(record.parts, 10);
        if (v >= 1) return v;
    }
    if (record.quantity_part !== undefined && record.quantity_part !== null && !isNaN(Number(record.quantity_part))) {
        const v = parseInt(record.quantity_part, 10);
        if (v >= 1) return v;
    }
    if (record.quantity !== undefined && record.quantity !== null && !isNaN(Number(record.quantity))) {
        const v = parseInt(record.quantity, 10);
        if (v >= 1) return v;
    }
    const remarks = String(record.remarks || "");
    const jsonMatch = remarks.match(/"parts"\s*:\s*"?(\d+)"?/i);
    if (jsonMatch && jsonMatch[1]) {
        const v = parseInt(jsonMatch[1], 10);
        if (v >= 1) return v;
    }
    const match = remarks.match(/(?:Qty\/Part|Quantity\/Part|Quantitiy\/Part|Parts?|Qty|Volumes?)\s*:\s*(\d+)/i);
    if (match) {
        const v = parseInt(match[1], 10);
        if (v >= 1) return v;
    }
    return 1;
}

/* =========================================================
   STATUS RULES
========================================================= */

const CLOSED_STATUSES = new Set([

    "Completed",

    "Completed - Missing Book",

    "Endorsed"

]);


const ACCOUNTED_STATUSES = new Set([

    "Processable",

    "Ok For Scanning",

    "Counterfeit - authenticity or provenance cannot be verified",

    "Duplicate - same title, volume and issue already sourced",

    "Damaged, incomplete or unscannable (e.g. missing pages, water or mold damage)",

    "Incorrect - not an approved title",

    "Reject Unscannable",

    "Hold Volume Incomplete",

    "Missing Book",

    "Mismatch Processable"

]);


/* =========================================================
   HELPERS
========================================================= */

function n(value) {

    return String(
        value ?? ""
    ).trim();

}


function esc(value) {

    return String(
        value ?? ""
    ).replace(
        /[&<>"']/g,
        function(m) {

            return {

                "&": "&amp;",

                "<": "&lt;",

                ">": "&gt;",

                '"': "&quot;",

                "'": "&#039;"

            }[m];

        }
    );

}


function userName() {

    return (

        localStorage.getItem("userName") ||

        localStorage.getItem("username") ||

        "Unknown"

    );

}


function setText(id, value) {

    const element =
        document.getElementById(id);

    if (element) {

        element.textContent =
            value ?? "";

    }

}


/* =========================================================
   NOTICE
========================================================= */

function setNotice(
    message,
    type = ""
) {

    const notice =
        document.getElementById("notice");

    if (!notice) {

        return;

    }

    notice.textContent =
        message;

    notice.className =
        "notice";

    if (type) {

        notice.classList.add(type);

    }

}


/* =========================================================
   SCAN NOTICE
========================================================= */

function setScanNotice(
    message,
    type = ""
) {

    const notice =
        document.getElementById("scanNotice");

    if (!notice) {

        return;

    }

    notice.textContent =
        message;

    notice.className =
        "scan-notice";

    if (type) {

        notice.classList.add(type);

    }

    if (typeof playInventoryBeep === "function") {

        if (type === "ok") {

            playInventoryBeep(true);

        } else if (type === "bad" || type === "warn") {

            playInventoryBeep(false);

        }

    }

}


/* =========================================================
   PAGINATED SUPABASE READER
========================================================= */

async function fetchAllRows(
    table,
    columns,
    filters = [],
    pageSize = 1000
) {

    const rows = [];

    let from = 0;


    while (true) {

        let query =
            sb
                .from(table)
                .select(columns)
                .range(
                    from,
                    from + pageSize - 1
                );


        for (const filter of filters) {

            if (
                filter.type === "eq"
            ) {

                query =
                    query.eq(
                        filter.column,
                        filter.value
                    );

            }


            if (
                filter.type === "is"
            ) {

                query =
                    query.is(
                        filter.column,
                        filter.value
                    );

            }

        }


        const {
            data,
            error
        } = await query;


        if (error) {

            throw error;

        }


        const batch =
            data || [];


        rows.push(
            ...batch
        );


        if (
            batch.length <
            pageSize
        ) {

            break;

        }


        from +=
            pageSize;

    }


    return rows;

}


/* =========================================================
   ACCOUNTED
========================================================= */

function isAccounted(book) {

    const status =
        n(
            book?.inventory_status
        );


    if (
        ACCOUNTED_STATUSES.has(
            status
        )
    ) {

        return true;

    }


    if (
        /^Processable\s*-\s*Found in Box/i
            .test(status)
    ) {

        return true;

    }


    return false;

}


/* =========================================================
   INITIALIZE
========================================================= */

document.addEventListener(
    "DOMContentLoaded",
    async function() {

        setText(
            "userName",
            userName()
        );

        bindInventory();

        await checkDatabaseQuantityPartColumn();

        // Keyboard navigation for box confirmation modal
        window.addEventListener("keydown", function(e) {
            const modal = document.getElementById("boxConfirmModal");
            if (modal && !modal.hidden) {
                if (e.key === "Enter") {
                    e.preventDefault();
                    confirmPutInBox(true);
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    closeBoxConfirmModal(false);
                }
            }
        });

        await loadProjects();

    }
);


/* =========================================================
   BIND EVENTS
========================================================= */

function bindInventory() {


    const projectSelect =
        document.getElementById(
            "projectSelect"
        );


    const lotSelect =
        document.getElementById(
            "lotSelect"
        );


    const boxSelect =
        document.getElementById(
            "boxSelect"
        );


    const loadBoxBtn =
        document.getElementById(
            "loadBoxBtn"
        );


    const closeBoxBtn =
        document.getElementById(
            "closeBoxBtn"
        );


    const isbnInput =
        document.getElementById(
            "isbnInput"
        );


    const scanBtn =
        document.getElementById(
            "scanBtn"
        );


    const issueCategory =
        document.getElementById(
            "issueCategory"
        );


    /* PROJECT */

    if (projectSelect) {

        projectSelect.addEventListener(
            "change",
            loadLots
        );

    }


    /* LOT */

    if (lotSelect) {

        lotSelect.addEventListener(
            "change",
            loadBoxes
        );

    }


    /* BOX */

    if (boxSelect) {

        boxSelect.addEventListener(
            "change",
            function() {

                if (loadBoxBtn) {

                    loadBoxBtn.disabled =
                        !n(
                            boxSelect.value
                        );

                }

            }
        );

    }


    /* LOAD BOX */

    if (loadBoxBtn) {

        loadBoxBtn.addEventListener(
            "click",
            function() {
                promptScannerSelectionThen(() => {
                    loadBox();
                });
            }
        );

    }


    /* COMPLETE BOX */

    if (closeBoxBtn) {

        closeBoxBtn.addEventListener(
            "click",
            closeBox
        );

    }


    /* SCAN BUTTON */

    if (scanBtn) {

        scanBtn.addEventListener(
            "click",
            scanISBN
        );

    }


    /* ENTER SCAN */

    if (isbnInput) {

        isbnInput.addEventListener(
            "keydown",
            function(event) {

                if (
                    event.key === "Enter"
                ) {

                    event.preventDefault();

                    scanISBN();

                }

            }
        );

    }


    /* ISSUE */

    if (issueCategory) {

        issueCategory.addEventListener(
            "change",
            issueCategoryChanged
        );

    }

}


/* =========================================================
   LOAD PROJECTS
========================================================= */

async function loadProjects() {

    const projectSelect =
        document.getElementById(
            "projectSelect"
        );


    if (!projectSelect) {

        console.error(
            "projectSelect element not found."
        );

        return;

    }


    projectSelect.disabled =
        true;


    projectSelect.innerHTML =
        "<option value=''>Loading projects...</option>";


    try {

        /*
         * IMPORTANT:
         * Get ALL rows.
         */

        const rows =
            await fetchAllRows(
                "packing_list",
                "project"
            );


        const projects = [
            ...new Set(
                rows
                    .map(
                        row =>
                            n(row.project)
                    )
                    .filter(Boolean)
            )
        ];


        projects.sort(
            function(a,b) {

                return a.localeCompare(
                    b,
                    undefined,
                    {
                        numeric: true,
                        sensitivity: "base"
                    }
                );

            }
        );


        projectSelect.innerHTML =
            "<option value=''>Select Project</option>";


        projects.forEach(
            function(item) {

                projectSelect.add(
                    new Option(
                        item,
                        item
                    )
                );

            }
        );


        projectSelect.disabled =
            projects.length === 0;


        if (!projects.length) {

            projectSelect.innerHTML =
                "<option value=''>No projects found</option>";

            try {
                const { count } = await sb.from("journal_packing_list").select("id", { count: "exact", head: true });
                if (count && count > 0) {
                    setNotice("📢 No Book projects found in 'packing_list'. Manifests were detected in Journal Inventory — click 'Journals' in header to switch!", "warn");
                } else {
                    setNotice("No projects found in Book Packing List ('packing_list'). Upload a manifest via Admin Upload Center.", "warn");
                }
            } catch (e) {
                setNotice("No projects found in Book Packing List ('packing_list'). Upload a manifest via Admin Upload Center.", "warn");
            }

        }


        console.log(
            "ALL PROJECTS:",
            projects
        );

    }
    catch(error) {

        console.error(
            "PROJECT LOAD ERROR:",
            error
        );


        projectSelect.innerHTML =
            "<option value=''>Error loading projects</option>";


        alert(
            "Could not load projects.\n\n" +
            error.message
        );

    }

}


/* =========================================================
   LOAD LOTS
========================================================= */

async function loadLots() {

    project =
        n(
            document.getElementById(
                "projectSelect"
            )?.value
        );


    lot = "";

    box = "";


    resetBox();


    const lotSelect =
        document.getElementById(
            "lotSelect"
        );


    const boxSelect =
        document.getElementById(
            "boxSelect"
        );


    if (!lotSelect) {

        return;

    }


    lotSelect.disabled =
        true;


    lotSelect.innerHTML =
        "<option value=''>Loading lots...</option>";


    if (boxSelect) {

        boxSelect.disabled =
            true;

        boxSelect.innerHTML =
            "<option value=''>Select Box</option>";

    }


    if (!project) {

        lotSelect.innerHTML =
            "<option value=''>Select Lot</option>";

        return;

    }


    try {

        const rows =
            await fetchAllRows(
                "packing_list",
                "lotno",
                [
                    {
                        type: "eq",
                        column: "project",
                        value: project
                    }
                ]
            );


        const lots = [
            ...new Set(
                rows
                    .map(
                        row =>
                            n(row.lotno)
                    )
                    .filter(Boolean)
            )
        ];


        lots.sort(
            function(a,b) {

                return a.localeCompare(
                    b,
                    undefined,
                    {
                        numeric: true,
                        sensitivity: "base"
                    }
                );

            }
        );


        lotSelect.innerHTML =
            "<option value=''>Select Lot</option>";


        lots.forEach(
            function(item) {

                lotSelect.add(
                    new Option(
                        item,
                        item
                    )
                );

            }
        );


        lotSelect.disabled =
            lots.length === 0;


        if (!lots.length) {

            lotSelect.innerHTML =
                "<option value=''>No lots found</option>";

        }


        localStorage.setItem(
            "inventoryProject",
            project
        );


        console.log(
            "LOTS:",
            project,
            lots
        );

    }
    catch(error) {

        console.error(
            "LOT LOAD ERROR:",
            error
        );


        lotSelect.innerHTML =
            "<option value=''>Error loading lots</option>";


        alert(
            "Could not load lots.\n\n" +
            error.message
        );

    }

}


/* =========================================================
   LOAD BOXES
========================================================= */

async function loadBoxes() {

    project =
        n(
            document.getElementById(
                "projectSelect"
            )?.value
        );


    lot =
        n(
            document.getElementById(
                "lotSelect"
            )?.value
        );


    box = "";


    resetBox();


    const boxSelect =
        document.getElementById(
            "boxSelect"
        );


    const loadBoxBtn =
        document.getElementById(
            "loadBoxBtn"
        );


    if (!boxSelect) {

        return;

    }


    boxSelect.disabled =
        true;


    if (loadBoxBtn) {

        loadBoxBtn.disabled =
            true;

    }


    boxSelect.innerHTML =
        "<option value=''>Loading boxes...</option>";


    if (
        !project ||
        !lot
    ) {

        boxSelect.innerHTML =
            "<option value=''>Select Box</option>";

        return;

    }


    try {

        /*
         * Get packing list boxes.
         */

        const packing =
            await fetchAllRows(
                "packing_list",
                "boxno",
                [
                    {
                        type: "eq",
                        column: "project",
                        value: project
                    },
                    {
                        type: "eq",
                        column: "lotno",
                        value: lot
                    }
                ]
            );


        /*
         * Get box statuses.
         */

        const statuses =
            await fetchAllRows(
                "box_status",
                "boxno,status",
                [
                    {
                        type: "eq",
                        column: "project",
                        value: project
                    },
                    {
                        type: "eq",
                        column: "lotno",
                        value: lot
                    }
                ]
            );


        const statusMap =
            new Map();


        statuses.forEach(
            function(row) {

                statusMap.set(
                    n(row.boxno),
                    n(row.status)
                );

            }
        );


        const boxes = [
            ...new Set(
                packing
                    .map(
                        row =>
                            n(row.boxno)
                    )
                    .filter(Boolean)
            )
        ];


        /*
         * Remove completed / endorsed.
         */

        const activeBoxes =
            boxes.filter(
                function(boxNumber) {

                    return !CLOSED_STATUSES.has(
                        statusMap.get(
                            boxNumber
                        )
                    );

                }
            );


        activeBoxes.sort(
            function(a,b) {

                return a.localeCompare(
                    b,
                    undefined,
                    {
                        numeric: true,
                        sensitivity: "base"
                    }
                );

            }
        );


        boxSelect.innerHTML =
            "<option value=''>Select Box</option>";


        activeBoxes.forEach(
            function(item) {

                const status =
                    statusMap.get(item) ||
                    "In Progress";


                boxSelect.add(
                    new Option(
                        item +
                        " — " +
                        status,
                        item
                    )
                );

            }
        );


        boxSelect.disabled =
            activeBoxes.length === 0;


        if (!activeBoxes.length) {

            boxSelect.innerHTML =
                "<option value=''>No active boxes</option>";

        }


        // Enable scanner terminal immediately for active lot (same logic as reboxing)
        const isbnInput = document.getElementById("isbnInput");
        if (isbnInput) isbnInput.disabled = false;
        const scanBtn = document.getElementById("scanBtn");
        if (scanBtn) scanBtn.disabled = false;
        const openCameraBtn = document.getElementById("openCameraBtn");
        if (openCameraBtn) openCameraBtn.disabled = false;

        setNotice(
            `✅ Lot "${lot}" ready (${activeBoxes.length} boxes). Directly scan any barcode to identify its box, or choose a box above.`,
            "ok"
        );
        setScanNotice(
            "READY TO SCAN — ANY BOX",
            "ok"
        );
        setTimeout(() => isbnInput?.focus(), 60);


        console.log(
            "ACTIVE BOXES:",
            project,
            lot,
            activeBoxes
        );

    }
    catch(error) {

        console.error(
            "BOX LOAD ERROR:",
            error
        );


        boxSelect.innerHTML =
            "<option value=''>Error loading boxes</option>";


        alert(
            "Could not load boxes.\n\n" +
            error.message
        );

    }

}


/* =========================================================
   LOAD SELECTED BOX
========================================================= */

async function loadBox(targetBoxNumber) {

    const cleanTargetBox = (typeof targetBoxNumber === "string" && targetBoxNumber.trim() && !targetBoxNumber.startsWith("[object"))
        ? targetBoxNumber.trim()
        : null;

    project =
        n(
            document.getElementById(
                "projectSelect"
            )?.value
        );


    lot =
        n(
            document.getElementById(
                "lotSelect"
            )?.value
        );


    box =
        cleanTargetBox ||
        n(
            document.getElementById(
                "boxSelect"
            )?.value
        );

    if (cleanTargetBox) {
        const boxSel = document.getElementById("boxSelect");
        if (boxSel) boxSel.value = cleanTargetBox;
    }


    if (
        !project ||
        !lot ||
        !box
    ) {

        alert(
            "Please select Project, Lot and Box."
        );

        return;

    }

    const savedBoxHw = localStorage.getItem(`sheeshables_box_category_${project}_${lot}_${box}`) || localStorage.getItem(`sheeshables_scanner_hw_${project}_${lot}_${box}`);
    if (savedBoxHw) {
        currentScannerHardware = savedBoxHw;
    }
    updateScannerHardwareBadge();

    try {

        /*
         * Check existing box status.
         */

        const statusResult =
            await sb
                .from("box_status")
                .select(
                    "status,expected,scanned,remaining"
                )
                .eq(
                    "project",
                    project
                )
                .eq(
                    "lotno",
                    lot
                )
                .eq(
                    "boxno",
                    box
                )
                .maybeSingle();


        if (
            statusResult.error
        ) {

            throw statusResult.error;

        }


        if (
            CLOSED_STATUSES.has(
                n(
                    statusResult.data?.status
                )
            )
        ) {

            alert(
                "This box is already completed."
            );

            await loadBoxes();

            return;

        }


        /*
         * Load books for this box (select * to capture all standard and dynamic schema fields).
         */

        try {
            books =
                await fetchAllRows(
                    "packing_list",
                    "*",
                    [
                        {
                            type: "eq",
                            column: "project",
                            value: project
                        },
                        {
                            type: "eq",
                            column: "lotno",
                            value: lot
                        },
                        {
                            type: "eq",
                            column: "boxno",
                            value: box
                        }
                    ]
                );
        } catch (colFetchErr) {
            console.warn("Direct box query error, falling back to lot query:", colFetchErr);
            books = [];
        }

        // Resilient box fallback: if exact match returned 0, match case-insensitively or with/without "Box " prefix
        if (!books.length) {
            try {
                const lotRows = await fetchAllRows(
                    "packing_list",
                    "*",
                    [
                        {
                            type: "eq",
                            column: "project",
                            value: project
                        },
                        {
                            type: "eq",
                            column: "lotno",
                            value: lot
                        }
                    ]
                );
                const normTargetBox = box.toLowerCase().replace(/^box[\s-_]*/i, "").trim();
                books = lotRows.filter(function(row) {
                    const rowBox = n(row.boxno);
                    const normRowBox = rowBox.toLowerCase().replace(/^box[\s-_]*/i, "").trim();
                    return rowBox.toLowerCase() === box.toLowerCase() || (normRowBox && normRowBox === normTargetBox);
                });
            } catch (lotFallbackErr) {
                console.warn("Resilient lot rows fallback error:", lotFallbackErr);
            }
        }


        if (!books.length) {

            alert(
                "No books found in this box."
            );

            return;

        }


        /*
         * If box_status does not exist yet,
         * create an initial status.
         */

        if (!statusResult.data) {

            await sb
                .from("box_status")
                .upsert(
                    {
                        project: project,
                        lotno: lot,
                        boxno: box,
                        status: "In Progress",
                        expected: books.length,
                        scanned: books.filter(
                            isAccounted
                        ).length,
                        remaining:
                            Math.max(
                                books.length -
                                books.filter(
                                    isAccounted
                                ).length,
                                0
                            ),
                        updated_at:
                            new Date().toISOString()
                    },
                    {
                        onConflict:
                            "project,lotno,boxno"
                    }
                );

        }


        renderBooks();

        updateProgress();

        setNotice(
            `Box "${box}" loaded successfully (${books.length} items).`,
            "ok"
        );


        setText(
            "lastBox",
            box
        );


        document
            .getElementById(
                "isbnInput"
            )
            ?.focus();

    }
    catch(error) {

        console.error(
            "LOAD BOX ERROR:",
            error
        );


        alert(
            "Could not load box.\n\n" +
            error.message
        );

    }

}


/* =========================================================
   UPDATE PROGRESS
========================================================= */

function updateProgress() {

    const total =
        books.length;


    const accounted =
        books.filter(
            isAccounted
        ).length;


    const remaining =
        Math.max(
            total - accounted,
            0
        );


    const percentage =
        total === 0
            ? 0
            : Math.round(
                (
                    accounted /
                    total
                ) * 100
            );


    setText(
        "expected",
        total
    );


    setText(
        "scanned",
        accounted
    );


    setText(
        "remaining",
        remaining
    );


    setText(
        "percent",
        percentage + "%"
    );


    const progressBar =
        document.getElementById(
            "progressBar"
        );


    if (progressBar) {

        progressBar.style.width =
            percentage + "%";

    }


    const closeButton =
        document.getElementById(
            "closeBoxBtn"
        );


    if (closeButton) {

        closeButton.disabled =
            !(
                total > 0 &&
                percentage === 100
            );

        closeButton.textContent =
            percentage === 100
                ? "✅ COMPLETE BOX"
                : "🔒 COMPLETE BOX — " +
                  percentage + "%";

    }

    const printSlipBtn =
        document.getElementById(
            "printBoxSlipBtn"
        );
    const printBooksBtn =
        document.getElementById(
            "printAllBookSlipsBtn"
        );
    const printSingleBtn =
        document.getElementById(
            "printSingleSlipBtn"
        );

    if (printSlipBtn) {
        printSlipBtn.disabled = total === 0;
    }
    if (printBooksBtn) {
        printBooksBtn.disabled = total === 0;
    }
    if (printSingleBtn) {
        printSingleBtn.disabled = total === 0;
    }


    /*
     * Keep box_status synchronized.
     */

    if (
        project &&
        lot &&
        box &&
        total > 0
    ) {

        saveProgressStatus(
            total,
            accounted,
            remaining,
            percentage
        );

    }

}


/* =========================================================
   SAVE PROGRESS STATUS
========================================================= */

async function saveProgressStatus(
    total,
    accounted,
    remaining,
    percentage
) {

    try {

        await sb
            .from("box_status")
            .upsert(
                {

                    project:
                        project,

                    lotno:
                        lot,

                    boxno:
                        box,

                    status:
                        percentage === 100
                            ? "Completed"
                            : "In Progress",

                    expected:
                        total,

                    scanned:
                        accounted,

                    remaining:
                        remaining,

                    updated_at:
                        new Date().toISOString()

                },
                {
                    onConflict:
                        "project,lotno,boxno"
                }
            );

    }
    catch(error) {

        console.warn(
            "Could not update box progress:",
            error
        );

    }

}


/* =========================================================
   RENDER BOOKS
========================================================= */

function renderBooks() {

    const table =
        document.getElementById(
            "bookList"
        );


    if (!table) {

        return;

    }


    if (!books.length) {

        table.innerHTML = `
            <tr>
                <td
                    colspan="5"
                    style="
                        text-align:center;
                        padding:30px;
                        color:#6b7280;
                    "
                >
                    No books found.
                </td>
            </tr>
        `;

        setText(
            "booksCount",
            "0"
        );

        return;

    }


    /*
     * Sort:
     * Pending first,
     * then accounted books.
     */

    const sortedBooks =
        [...books].sort(
            function(a,b) {

                const aPending =
                    !n(a.inventory_status) ||
                    n(a.inventory_status) ===
                    "Pending";

                const bPending =
                    !n(b.inventory_status) ||
                    n(b.inventory_status) ===
                    "Pending";


                if (
                    aPending &&
                    !bPending
                ) {

                    return -1;

                }


                if (
                    !aPending &&
                    bPending
                ) {

                    return 1;

                }


                return 0;

            }
        );


    setText(
        "booksCount",
        sortedBooks.length
    );


    table.innerHTML =
        sortedBooks
            .map(
                function(book) {

                    const status =
                        n(
                            book.inventory_status
                        ) ||
                        "Pending";


                    let rowClass =
                        "pending";


                    /*
                     * PENDING
                     */

                    if (
                        status ===
                        "Pending"
                    ) {

                        rowClass =
                            "pending";

                    }


                    /*
                     * PROCESSABLE
                     */

                    else if (
                        status ===
                        "Processable" ||
                        status ===
                        "Ok For Scanning"
                    ) {

                        rowClass =
                            "ok";

                    }


                    /*
                     * FOUND IN OTHER BOX
                     */

                    else if (
                        /^Processable\s*-\s*Found in Box/i
                            .test(status)
                    ) {

                        rowClass =
                            "found-other-box";

                    }


                    /*
                     * REJECT
                     */

                    else if (
                        status.startsWith(
                            "Reject"
                        )
                    ) {

                        rowClass =
                            "bad";

                    }


                    /*
                     * MISSING
                     */

                    else if (
                        status ===
                        "Missing Book"
                    ) {

                        rowClass =
                            "missing";

                    }


                    /*
                     * MISMATCH
                     */

                    else if (
                        status ===
                        "Mismatch Processable"
                    ) {

                        rowClass =
                            "mismatch";

                    }


                    /*
                     * HOLD
                     */

                    else if (
                        status ===
                        "Hold Volume Incomplete"
                    ) {

                        rowClass =
                            "hold";

                    }


                    /*
                     * OTHER STATUS
                     */

                    else {

                        rowClass =
                            "other-status";

                    }


                    const qtyPart = getQuantityPart(book);
                    const partBadge = qtyPart >= 2
                        ? `<span style="display:inline-block; margin-left:6px; padding:2px 7px; border-radius:10px; font-size:10px; font-weight:800; background:#fef3c7; color:#92400e; border:1px solid #fde68a;">📚 ${qtyPart} Parts</span>`
                        : "";

                    return `
                        <tr
                            class="${rowClass}"
                            data-book-id="${esc(book.id)}"
                        >

                            <td>
                                ${esc(status)}
                            </td>

                            <td>
                                ${esc(book.isbn)}
                            </td>

                            <td>
                                <div style="font-weight:700;">${esc(book.title)} ${partBadge}</div>
                                ${book.physical_title ? `<small style="display:block;color:#b45309;font-size:11px;">Physical: ${esc(book.physical_title)}</small>` : ""}
                            </td>

                            <td>
                                ${esc(book.boxno || box)}
                            </td>

                            <td
                                style="text-align:center;"
                            >

                                <button
                                    type="button"
                                    class="issueBtn"
                                    onclick="openIssueModal('${esc(book.id)}')"
                                    title="Report Issue"
                                >
                                    ⚠
                                </button>

                            </td>

                        </tr>
                    `;

                }
            )
            .join("");

}


/* =========================================================
   SCAN ISBN & BOX CONFIRMATION LOGIC
   (Same logic as Reboxing, with automatic Box Notification & Quantity handling)
========================================================= */

async function scanISBN() {
    if (busy) return;

    const input = document.getElementById("isbnInput");
    const rawIsbn = n(input?.value);
    if (!rawIsbn) return;
    const cleanIsbn = rawIsbn.replace(/[-\s]/g, "");

    if (!project || !lot) {
        setNotice("Please select Project and Lot first.", "warn");
        setScanNotice("SELECT PROJECT & LOT", "warn");
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
        clearScanner();
        return;
    }

    busy = true;
    setScanNotice("IDENTIFYING BOOK...", "");

    try {
        // Query packing_list for this ISBN
        let query = sb.from("packing_list").select("*");
        if (cleanIsbn && cleanIsbn !== rawIsbn) {
            query = query.in("isbn", [rawIsbn, cleanIsbn]);
        } else {
            query = query.eq("isbn", rawIsbn);
        }

        let { data, error } = await query;
        if (error) throw error;

        // Fallback: dash-tolerant partial match if exact match returned nothing
        if ((!data || data.length === 0) && cleanIsbn.length >= 8) {
            try {
                const { data: altData } = await sb
                    .from("packing_list")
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

        clearScanner();

        if (!data || data.length === 0) {
            setText("lastIsbn", rawIsbn);
            setText("lastTitle", "Not Found in Manifest");
            setText("lastBox", "—");
            setText("lastStatus", "NOT FOUND");

            setNotice(`❌ UNKNOWN ISBN: Barcode "${rawIsbn}" not found in packing list.`, "bad");
            setScanNotice("🔴 NOT FOUND", "bad");
            if (typeof playInventoryBeep === "function") playInventoryBeep(false);
            return;
        }

        const normalizedProject = project.trim().toLowerCase();
        const normalizedLot = lot.trim().toLowerCase();

        // 1. Matches in current project & lot
        const currentLotMatches = data.filter(
            row => n(row.project).toLowerCase() === normalizedProject &&
                   n(row.lotno).toLowerCase() === normalizedLot
        );

        // 2. Matches in same project but other lots
        const sameProjectOtherLots = data.filter(
            row => n(row.project).toLowerCase() === normalizedProject &&
                   n(row.lotno).toLowerCase() !== normalizedLot
        );

        // 3. Matches in different projects
        const otherProjectRows = data.filter(
            row => n(row.project).toLowerCase() !== normalizedProject
        );

        // =====================================================
        // CASE 1: MATCH FOUND IN CURRENT PROJECT & LOT
        // =====================================================
        if (currentLotMatches.length > 0) {
            const pendingBook = currentLotMatches.find(row => !isAccounted(row));
            const accountedBook = currentLotMatches.find(row => isAccounted(row));

            // If all records in this lot are already accounted for:
            if (!pendingBook && accountedBook) {
                setText("lastIsbn", rawIsbn);
                setText("lastTitle", accountedBook.title);
                setText("lastBox", accountedBook.boxno || box);
                setText("lastStatus", accountedBook.inventory_status);

                setNotice(`⚠️ This ISBN is already accounted for in Box "${accountedBook.boxno}" (Status: ${accountedBook.inventory_status}).`, "warn");
                setScanNotice("ALREADY ACCOUNTED", "warn");
                if (typeof playInventoryBeep === "function") playInventoryBeep(false);
                return;
            }

            const bookToProcess = pendingBook || accountedBook;
            const targetBox = n(bookToProcess.boxno) || "Unassigned";
            const qtyPart = getQuantityPart(bookToProcess);

            const belongsToCurrentBox = Boolean(box) && isSameBox(targetBox, box);
            const isMultiPart = qtyPart >= 2;

            // Direct scan ONLY when it's a single-part book belonging to current box.
            // If it has multiple parts (qtyPart >= 2), ALWAYS prompt to verify all parts were received!
            // If it belongs to another box, ALWAYS prompt to confirm box placement!
            if (belongsToCurrentBox && !isMultiPart) {
                await processBookPlacement(bookToProcess, targetBox, qtyPart);
            } else {
                promptBoxConfirmation(bookToProcess, targetBox, qtyPart);
            }
            return;
        }

        // =====================================================
        // CASE 2: SAME PROJECT, DIFFERENT LOT
        // =====================================================
        if (sameProjectOtherLots.length > 0) {
            const targetLot = sameProjectOtherLots[0].lotno;
            const targetBox = sameProjectOtherLots[0].boxno || "—";
            setText("lastIsbn", rawIsbn);
            setText("lastTitle", sameProjectOtherLots[0].title);
            setText("lastBox", `Lot: ${targetLot} (Box ${targetBox})`);
            setText("lastStatus", "Wrong Lot");

            setNotice(`🚨 WRONG LOT: This book belongs to Lot "${targetLot}" (Box ${targetBox}). You selected Lot "${lot}".`, "bad");
            setScanNotice("🚨 WRONG LOT", "bad");
            if (typeof playInventoryBeep === "function") playInventoryBeep(false);
            return;
        }

        // =====================================================
        // CASE 3: DIFFERENT PROJECT (Routing Directive)
        // =====================================================
        if (otherProjectRows.length > 0) {
            const targetProj = otherProjectRows[0].project;
            const targetLot = otherProjectRows[0].lotno;
            const targetBox = otherProjectRows[0].boxno || "—";
            setText("lastIsbn", rawIsbn);
            setText("lastTitle", otherProjectRows[0].title);
            setText("lastBox", `Project: ${targetProj} (Box ${targetBox})`);
            setText("lastStatus", "Different Project");

            setNotice(`📢 ROUTING DIRECTIVE: Belongs to Project "${targetProj}" (Lot: ${targetLot}, Box: ${targetBox}). Please switch to Project "${targetProj}" to process it!`, "warn");
            setScanNotice(`📢 PROCESS IN ${targetProj.toUpperCase()}`, "warn");
            if (typeof playInventoryBeep === "function") playInventoryBeep(false);
            return;
        }

        // Fallback: Not in current lot
        setText("lastIsbn", rawIsbn);
        setText("lastTitle", "Not in Current Lot");
        setText("lastBox", "—");
        setText("lastStatus", "Not Found");
        setNotice(`❌ UNKNOWN ISBN: Barcode "${rawIsbn}" not found in current lot.`, "bad");
        setScanNotice("🔴 NOT FOUND", "bad");
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);

    } catch (error) {
        console.error("SCAN ERROR:", error);
        setNotice("Could not process scan: " + error.message, "bad");
        setScanNotice("SCAN ERROR", "bad");
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
    } finally {
        busy = false;
    }
}

function isSameBox(boxA, boxB) {
    if (!boxA || !boxB) return false;
    const a = n(boxA).toLowerCase().trim();
    const b = n(boxB).toLowerCase().trim();
    if (a === b) return true;
    const normA = a.replace(/^box[\s-_]*/i, "").trim();
    const normB = b.replace(/^box[\s-_]*/i, "").trim();
    return Boolean(normA && normA === normB);
}

/* =========================================================
   PROCESS BOOK PLACEMENT & SCAN DIRECTLY OR CONFIRMED
========================================================= */

async function processBookPlacement(book, targetBox, qtyPart = 1) {
    busy = true;
    try {
        const now = new Date().toISOString();
        const updatePayload = {
            inventory_status: "Processable",
            inventory_user: userName(),
            inventory_date: now,
            updated_at: now
        };

        if (hasDbQuantityPartCol) {
            updatePayload.quantity_part = qtyPart;
        } else if (qtyPart >= 2) {
            const currentRem = book.remarks || "";
            const qtyTag = `[Qty/Part: ${qtyPart}]`;
            if (!currentRem.includes(qtyTag)) {
                updatePayload.remarks = currentRem ? `${qtyTag} ${currentRem}` : qtyTag;
            }
        }

        const { data: updatedData, error: updateErr } = await sb
            .from("packing_list")
            .update(updatePayload)
            .eq("id", book.id)
            .select()
            .single();

        if (updateErr) throw updateErr;

        const isCurrentActiveBox = Boolean(box) && isSameBox(targetBox, box);

        // If targetBox is not the currently active box, automatically load targetBox
        if (!isCurrentActiveBox) {
            box = targetBox;
            const boxSelect = document.getElementById("boxSelect");
            if (boxSelect) boxSelect.value = targetBox;
            await loadBox(targetBox);
        } else {
            // Update in-memory record
            const localBook = books.find(b => b.id === book.id);
            if (localBook) {
                Object.assign(localBook, updatedData || updatePayload);
            }
            renderBooks();
            updateProgress();

            // Update box_status table in database
            const accountedCount = books.filter(isAccounted).length;
            await sb.from("box_status").upsert(
                {
                    project: project,
                    lotno: lot,
                    boxno: box,
                    status: "In Progress",
                    expected: books.length,
                    scanned: accountedCount,
                    remaining: Math.max(books.length - accountedCount, 0),
                    updated_at: now
                },
                { onConflict: "project,lotno,boxno" }
            );
        }

        // Update Last Scanned Item Card
        setText("lastIsbn", book.isbn);
        setText("lastTitle", book.title);
        setText("lastBox", targetBox);
        setText("lastStatus", "Processable");

        const partNote = qtyPart >= 2 ? ` (Complete ${qtyPart}-part set verified)` : "";
        if (isCurrentActiveBox) {
            setNotice(`🟢 Book marked Processable in Box "${targetBox}".${partNote}`, "ok");
            setScanNotice("PROCESSABLE", "ok");
        } else {
            setNotice(`🟢 Book put into Box "${targetBox}" and marked Processable.${partNote}`, "ok");
            setScanNotice(`PUT IN BOX ${targetBox}`, "ok");
        }
        if (typeof playInventoryBeep === "function") playInventoryBeep(true);

    } catch (e) {
        console.error("processBookPlacement error:", e);
        setNotice(`❌ Error putting book in box: ${e.message}`, "bad");
        setScanNotice("SAVE ERROR", "bad");
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
    } finally {
        busy = false;
        document.getElementById("isbnInput")?.focus();
    }
}

/* =========================================================
   BOX CONFIRMATION & QUANTITY VERIFICATION MODAL
========================================================= */

function promptBoxConfirmation(book, targetBox, qtyPart = 1) {
    pendingBoxConfirmBook = book;
    pendingBoxConfirmTargetBox = targetBox;
    pendingBoxConfirmQtyPart = qtyPart;

    const modal = document.getElementById("boxConfirmModal");
    if (!modal) {
        // Fallback confirm if modal DOM element not found
        const msg = qtyPart >= 2
            ? `📚 Multi-Part Book Detected (${qtyPart} Parts)!\n\n` +
              `Title: ${book.title}\n` +
              `ISBN: ${book.isbn}\n` +
              `Assigned Box: Box ${targetBox}\n\n` +
              `Did we receive COMPLETE ${qtyPart} books to put in Box ${targetBox}?`
            : `📦 Box Placement Identified!\n\n` +
              `Title: ${book.title}\n` +
              `ISBN: ${book.isbn}\n` +
              `Assigned Box: Box ${targetBox}\n\n` +
              `Do you want to put this book in Box ${targetBox}?`;
        const ok = confirm(msg);
        confirmPutInBox(ok);
        return;
    }

    const isCurrentBox = Boolean(box) && isSameBox(box, targetBox);
    const isMulti = qtyPart >= 2;

    setText("boxConfirmIsbn", book.isbn);
    setText("boxConfirmTitle", book.title || "Untitled Book");
    setText("boxConfirmProject", book.project || project);
    setText("boxConfirmLot", book.lotno || lot);
    setText("boxConfirmTargetBox", `Box ${targetBox}`);
    setText("boxConfirmQuestionBox", `Box ${targetBox}`);

    const switchNotice = document.getElementById("boxConfirmSwitchNotice");
    if (switchNotice) {
        switchNotice.style.display = (box && !isSameBox(box, targetBox)) ? "block" : "none";
    }

    const titleEl = document.getElementById("boxConfirmModalTitle");
    const subTitleEl = document.getElementById("boxConfirmModalSubtitle");
    const iconEl = document.getElementById("boxConfirmModalIcon");
    const labelEl = document.getElementById("boxConfirmTargetBoxLabel");
    const questionPromptEl = document.getElementById("boxConfirmQuestionPrompt");
    const multiPartWrap = document.getElementById("boxConfirmMultiPartWrap");
    const holdBtn = document.getElementById("boxConfirmHoldBtn");
    const yesText = document.getElementById("boxConfirmYesText");

    if (isMulti) {
        if (multiPartWrap) multiPartWrap.style.display = "block";
        if (holdBtn) holdBtn.style.display = "flex";
        setText("boxConfirmQtyPartNum", qtyPart);
        setText("boxConfirmQtyPartNum2", qtyPart);

        if (iconEl) iconEl.textContent = "📚";

        if (isCurrentBox) {
            if (titleEl) titleEl.textContent = `Verify Multi-Part Set (${qtyPart} Parts)`;
            if (subTitleEl) subTitleEl.textContent = "Assigned to Active Box — Parts Complete Check";
            if (labelEl) labelEl.textContent = "Current Active Box";
            if (questionPromptEl) {
                questionPromptEl.innerHTML = `Did we receive all <strong style="color:#b45309;">${qtyPart} parts</strong> to mark Processable in <span id="boxConfirmQuestionBox" style="color: #2563eb; font-weight: 900;">Box ${targetBox}</span>?`;
            }
            if (yesText) yesText.textContent = `Yes, Received Complete (${qtyPart} Parts) — Mark Processable`;
        } else {
            if (titleEl) titleEl.textContent = `Confirm Placement & Multi-Part (${qtyPart} Parts)`;
            if (subTitleEl) subTitleEl.textContent = "Different Box & Multi-Part Set Verification";
            if (labelEl) labelEl.textContent = "Target Box Identified";
            if (questionPromptEl) {
                questionPromptEl.innerHTML = `Do you want to put this <strong style="color:#b45309;">${qtyPart}-part book</strong> in <span id="boxConfirmQuestionBox" style="color: #2563eb; font-weight: 900;">Box ${targetBox}</span>?`;
            }
            if (yesText) yesText.textContent = `Yes, Received Complete (${qtyPart} Parts) — Put in Box ${targetBox}`;
        }
    } else {
        if (multiPartWrap) multiPartWrap.style.display = "none";
        if (holdBtn) holdBtn.style.display = "none";
        if (iconEl) iconEl.textContent = "📦";
        if (titleEl) titleEl.textContent = "Confirm Box Placement";
        if (subTitleEl) subTitleEl.textContent = "Assigned Box Verification";
        if (labelEl) labelEl.textContent = "Target Box Identified";
        if (questionPromptEl) {
            questionPromptEl.innerHTML = `Do you want to put this book in <span id="boxConfirmQuestionBox" style="color: #2563eb; font-weight: 900;">Box ${targetBox}</span>?`;
        }
        if (yesText) yesText.textContent = `Yes, Put Book in Box ${targetBox}`;
    }

    modal.hidden = false;

    // Focus confirmation action button immediately
    setTimeout(() => {
        document.getElementById("boxConfirmYesBtn")?.focus();
    }, 60);
}

async function confirmPutInBox(isConfirmed) {
    const modal = document.getElementById("boxConfirmModal");
    if (modal) modal.hidden = true;

    const book = pendingBoxConfirmBook;
    const targetBox = pendingBoxConfirmTargetBox;
    const qtyPart = pendingBoxConfirmQtyPart;

    pendingBoxConfirmBook = null;
    pendingBoxConfirmTargetBox = null;
    pendingBoxConfirmQtyPart = 1;

    if (!book) return;

    if (!isConfirmed) {
        setNotice(`⚠️ Scan Ignored — Book was NOT put in Box "${targetBox}".`, "warn");
        setScanNotice("SCAN IGNORED", "warn");
        if (typeof playInventoryBeep === "function") playInventoryBeep(false);
        document.getElementById("isbnInput")?.focus();
        return;
    }

    await processBookPlacement(book, targetBox, qtyPart);
}

function closeBoxConfirmModal(isConfirmed = false) {
    confirmPutInBox(isConfirmed);
}

function flagIncompleteFromBoxConfirm() {
    const book = pendingBoxConfirmBook;
    const qtyPart = pendingBoxConfirmQtyPart || 2;
    closeBoxConfirmModal(false);
    if (!book) return;

    openIssueModal(book.id);

    const categorySelect = document.getElementById("issueCategory");
    if (categorySelect) {
        categorySelect.value = "Hold / Volume Incomplete";
        issueCategoryChanged();
    }
    const holdInput = document.getElementById("holdReason");
    if (holdInput) {
        holdInput.value = `Incomplete multi-part set: Expected ${qtyPart} parts`;
    }
}


/* =========================================================
   CLEAR SCANNER
========================================================= */

function clearScanner() {

    const input =
        document.getElementById(
            "isbnInput"
        );


    if (input) {

        input.value = "";

        setTimeout(
            function() {

                input.focus();

            },
            50
        );

    }

}


/* =========================================================
   OPEN ISSUE MODAL
========================================================= */

function openIssueModal(id) {

    currentIssueBook =
        books.find(
            function(book) {

                return (
                    String(book.id) ===
                    String(id)
                );

            }
        ) || pendingBoxConfirmBook;


    if (!currentIssueBook) {

        alert(
            "Book not found."
        );

        return;

    }


    const modal =
        document.getElementById(
            "issueModal"
        );


    if (!modal) {

        return;

    }


    const info =
        document.getElementById(
            "issueBookInfo"
        );


    if (info) {

        info.innerHTML = `

            <strong>ISBN:</strong>
            ${esc(currentIssueBook.isbn)}

            <br>

            <strong>Title:</strong>
            ${esc(currentIssueBook.title)}

            <br>

            <strong>Box:</strong>
            ${esc(currentIssueBook.boxno || box)}

        `;

    }


    const category =
        document.getElementById(
            "issueCategory"
        );


    if (category) {

        category.value = "";

    }


    hideIssueFields();

    clearIssueFields();


    modal.hidden =
        false;

}


/* =========================================================
   ISSUE CATEGORY
========================================================= */

function issueCategoryChanged() {

    hideIssueFields();

    clearIssueFields();


    const category =
        n(
            document.getElementById(
                "issueCategory"
            )?.value
        );


    if (
        category ===
        "Mismatch Title"
    ) {

        showField(
            "mismatchFields"
        );

    }


    else if (
        category ===
        "Reject"
    ) {

        showField(
            "rejectFields"
        );

    }


    else if (
        category ===
        "Missing Book"
    ) {

        showField(
            "missingFields"
        );

    }


    else if (
        category ===
        "Hold / Volume Incomplete"
    ) {

        showField(
            "holdFields"
        );

    }

}


/* =========================================================
   SHOW FIELD
========================================================= */

function showField(id) {

    const element =
        document.getElementById(
            id
        );


    if (element) {

        element.hidden =
            false;

    }

}


/* =========================================================
   HIDE ISSUE FIELDS
========================================================= */

function hideIssueFields() {

    [

        "mismatchFields",

        "rejectFields",

        "missingFields",

        "holdFields"

    ]
    .forEach(
        function(id) {

            const element =
                document.getElementById(
                    id
                );


            if (element) {

                element.hidden =
                    true;

            }

        }
    );

}


/* =========================================================
   CLEAR ISSUE FIELDS
========================================================= */

function clearIssueFields() {

    [

        "physicalTitle",

        "physicalAuthor",

        "rejectReason",

        "holdReason"

    ]
    .forEach(
        function(id) {

            const element =
                document.getElementById(
                    id
                );


            if (element) {

                element.value =
                    "";

            }

        }
    );

}


/* =========================================================
   SAVE ISSUE
========================================================= */

async function saveIssue() {

    if (!currentIssueBook) {

        return;

    }


    const category =
        n(
            document.getElementById(
                "issueCategory"
            )?.value
        );


    if (!category) {

        alert(
            "Please select an issue category."
        );

        return;

    }


    let inventoryStatus = "";

    let issueReason = "";

    let physicalTitle = null;

    let physicalAuthor = null;


    /*
     * MISMATCH
     */

    if (
        category ===
        "Mismatch Title"
    ) {

        physicalTitle =
            n(
                document.getElementById(
                    "physicalTitle"
                )?.value
            );


        physicalAuthor =
            n(
                document.getElementById(
                    "physicalAuthor"
                )?.value
            ) || null;


        if (!physicalTitle) {

            alert(
                "Please enter the Physical Title."
            );

            return;

        }


        inventoryStatus =
            "Mismatch Processable";


        issueReason =
            "Physical Title: " +
            physicalTitle;


        if (physicalAuthor) {

            issueReason +=
                " | Physical Author: " +
                physicalAuthor;

        }

    }


    /*
     * REJECT
     */

    else if (
        category ===
        "Reject"
    ) {

        issueReason =
            n(
                document.getElementById(
                    "rejectReason"
                )?.value
            );


        if (!issueReason) {

            alert(
                "Please select a Reject Reason."
            );

            return;

        }


        inventoryStatus =
            "Reject Unscannable";

    }


    /*
     * MISSING
     */

    else if (
        category ===
        "Missing Book"
    ) {

        inventoryStatus =
            "Missing Book";


        issueReason =
            "Book not found inside the box";

    }


    /*
     * HOLD
     */

    else if (
        category ===
        "Hold / Volume Incomplete"
    ) {

        issueReason =
            n(
                document.getElementById(
                    "holdReason"
                )?.value
            );


        if (!issueReason) {

            issueReason =
                "Volume incomplete";

        }


        inventoryStatus =
            "Hold Volume Incomplete";

    }


    else {

        alert(
            "Invalid issue category."
        );

        return;

    }


    const now =
        new Date()
            .toISOString();


    busy = true;


    try {

        const result =
            await sb
                .from("packing_list")
                .update({

                    inventory_status:
                        inventoryStatus,

                    issue_type:
                        category,

                    issue_reason:
                        issueReason,

                    physical_title:
                        physicalTitle,

                    physical_author:
                        physicalAuthor,

                    inventory_user:
                        userName(),

                    inventory_date:
                        now,

                    updated_at:
                        now

                })
                .eq(
                    "id",
                    currentIssueBook.id
                )
                .select()
                .single();


        if (
            result.error
        ) {

            throw result.error;

        }


        Object.assign(
            currentIssueBook,
            result.data
        );


        const isbn =
            currentIssueBook.isbn;


        const title =
            currentIssueBook.title;


        closeIssueModal();


        renderBooks();

        updateProgress();


        setText(
            "lastIsbn",
            isbn
        );


        setText(
            "lastTitle",
            title
        );


        setText(
            "lastBox",
            box
        );


        setText(
            "lastStatus",
            inventoryStatus
        );


        setNotice(
            "⚠️ " +
            category +
            " saved successfully.",
            "warn"
        );


        setScanNotice(
            "⚠ ISSUE SAVED",
            "warn"
        );


        clearScanner();

    }
    catch(error) {

        console.error(
            "ISSUE SAVE ERROR:",
            error
        );


        alert(
            "Could not save issue.\n\n" +
            error.message
        );

    }
    finally {

        busy = false;

    }

}


/* =========================================================
   CLOSE ISSUE MODAL
========================================================= */

function closeIssueModal() {

    const modal =
        document.getElementById(
            "issueModal"
        );


    if (modal) {

        modal.hidden =
            true;

    }


    currentIssueBook =
        null;

}


/* =========================================================
   COMPLETE BOX
========================================================= */

async function closeBox() {

    updateProgress();


    const total =
        books.length;


    const accounted =
        books.filter(
            isAccounted
        ).length;


    if (
        total === 0
    ) {

        alert(
            "There are no books loaded."
        );

        return;

    }


    if (
        accounted !== total
    ) {

        alert(
            "The box must reach 100% before closing.\n\n" +
            "Expected: " +
            total +
            "\n" +
            "Accounted: " +
            accounted +
            "\n" +
            "Remaining: " +
            (total - accounted)
        );

        return;

    }


    const confirmClose =
        confirm(

            "Complete this box?\n\n" +

            "Project: " +
            project +

            "\nLot: " +
            lot +

            "\nBox: " +
            box +

            "\n\n" +

            "All " +
            total +
            " books are accounted for."

        );


    if (!confirmClose) {

        return;

    }


    const now =
        new Date()
            .toISOString();


    try {

        const result =
            await sb
                .from("box_status")
                .upsert(
                    {

                        project:
                            project,

                        lotno:
                            lot,

                        boxno:
                            box,

                        status:
                            "Completed",

                        expected:
                            total,

                        scanned:
                            accounted,

                        remaining:
                            0,

                        updated_at:
                            now

                    },
                    {
                        onConflict:
                            "project,lotno,boxno"
                    }
                );


        if (
            result.error
        ) {

            throw result.error;

        }


        alert(
            "✅ BOX COMPLETED\n\n" +
            "Project: " +
            project +
            "\nLot: " +
            lot +
            "\nBox: " +
            box +
            "\n\n" +
            "All " +
            total +
            " books in this box have been completed."
        );


        localStorage.removeItem(
            "inventoryProject"
        );

        localStorage.removeItem(
            "inventoryLot"
        );

        localStorage.removeItem(
            "inventoryBox"
        );


        resetBox();


        await loadBoxes();

    }
    catch(error) {

        console.error(
            "COMPLETE BOX ERROR:",
            error
        );


        alert(
            "Could not complete box.\n\n" +
            error.message
        );

    }

}


/* =========================================================
   RESET BOX
========================================================= */

function resetBox() {

    books = [];

    box = "";
    currentScannerHardware = "";
    if (typeof updateScannerHardwareBadge === "function") {
        updateScannerHardwareBadge();
    }

    const printSlipBtn =
        document.getElementById(
            "printBoxSlipBtn"
        );
    const printBooksBtn =
        document.getElementById(
            "printAllBookSlipsBtn"
        );
    const printSingleBtn =
        document.getElementById(
            "printSingleSlipBtn"
        );

    if (printSlipBtn) {
        printSlipBtn.disabled = true;
    }
    if (printBooksBtn) {
        printBooksBtn.disabled = true;
    }
    if (printSingleBtn) {
        printSingleBtn.disabled = true;
    }


    setText(
        "expected",
        "0"
    );

    setText(
        "scanned",
        "0"
    );

    setText(
        "remaining",
        "0"
    );

    setText(
        "percent",
        "0%"
    );


    setText(
        "booksCount",
        "0"
    );


    setText(
        "lastIsbn",
        "-"
    );

    setText(
        "lastTitle",
        "-"
    );

    setText(
        "lastBox",
        "-"
    );

    setText(
        "lastStatus",
        "-"
    );


    setNotice(
        "Select Project, Lot and Box."
    );


    setScanNotice(
        "READY TO SCAN"
    );


    const bar =
        document.getElementById(
            "progressBar"
        );


    if (bar) {

        bar.style.width =
            "0%";

    }


    const table =
        document.getElementById(
            "bookList"
        );


    if (table) {

        table.innerHTML = `

            <tr>

                <td
                    colspan="5"
                    style="
                        text-align:center;
                        padding:30px;
                        color:#6b7280;
                    "
                >
                    Select a Box.
                </td>

            </tr>

        `;

    }


    const loadBoxBtn =
        document.getElementById(
            "loadBoxBtn"
        );


    if (loadBoxBtn) {

        loadBoxBtn.disabled =
            true;

    }


    const closeBoxBtn =
        document.getElementById(
            "closeBoxBtn"
        );


    if (closeBoxBtn) {

        closeBoxBtn.disabled =
            true;

        closeBoxBtn.textContent =
            "🔒 COMPLETE BOX — 0%";

    }

}


/* =========================================================
   DASHBOARD NAVIGATION
========================================================= */

function goToDashboard() {

    window.location.href =
        "dashboard.html";

}


/* =========================================================
   GLOBAL FUNCTIONS
========================================================= */

window.loadProjects =
    loadProjects;

window.loadLots =
    loadLots;

window.loadBoxes =
    loadBoxes;

window.loadBox =
    loadBox;

window.scanISBN =
    scanISBN;

window.openIssueModal =
    openIssueModal;

window.closeIssueModal =
    closeIssueModal;

window.saveIssue =
    saveIssue;

window.closeBox =
    closeBox;

window.goToDashboard =
    goToDashboard;

window.confirmPutInBox =
    confirmPutInBox;

window.closeBoxConfirmModal =
    closeBoxConfirmModal;

function printCurrentInventoryBox(template = "box") {
    if (!box || !project) {
        alert("Please load a box first before printing.");
        return;
    }
    const physQty = books.reduce((sum, b) => sum + getQuantityPart(b), 0);
    const isbnQty = books.length;
    let op = "";
    for (let i = books.length - 1; i >= 0; i--) {
        const u = books[i].inventory_user || books[i].scanned_by;
        if (u && String(u).trim()) {
            op = String(u).trim();
            break;
        }
    }
    if (!op) op = userName();
    const pProj = encodeURIComponent(project);
    const pLot = encodeURIComponent(lot);
    const pBox = encodeURIComponent(box);
    const pQty = encodeURIComponent(physQty);
    const pIsbns = encodeURIComponent(isbnQty);
    const pOp = encodeURIComponent(op);
    const pScanner = encodeURIComponent(currentScannerHardware || localStorage.getItem("sheeshables_active_category") || localStorage.getItem("sheeshables_active_scanner_hw") || "");
    const pTpl = encodeURIComponent(template);

    // Save active box books sorted first-scanned-first to sessionStorage for zero-latency slip rendering
    const orderedBooks = [...books]
        .map((item, idx) => {
            const raw = item?.inventory_date || item?.scanned_at;
            const ms = raw ? new Date(raw).getTime() : Number.POSITIVE_INFINITY;
            return { item, idx, ms: Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY };
        })
        .sort((a, b) => (a.ms !== b.ms ? a.ms - b.ms : a.idx - b.idx))
        .map(entry => entry.item);
    try {
        sessionStorage.setItem("sheeshables_print_books", JSON.stringify(orderedBooks));
        sessionStorage.setItem("sheeshables_print_box_key", `book_inventory||${project}||${lot}||${box}`);
    } catch (e) {
        console.warn("Notice saving books for print station:", e);
    }

    window.open(`print-station.html?source=book_inventory&project=${pProj}&lot=${pLot}&box=${pBox}&qty=${pQty}&isbns=${pIsbns}&operator=${pOp}&scannerType=${pScanner}&category=${pScanner}&template=${pTpl}`, "_blank");
}

window.printCurrentInventoryBox = printCurrentInventoryBox;

window.flagIncompleteFromBoxConfirm =
    flagIncompleteFromBoxConfirm;

/* =========================================================
   BOX CATEGORY SELECTION (Ricoh/Canon vs IBML)
   Where to send the box
   ========================================================= */

let currentScannerHardware = localStorage.getItem("sheeshables_active_category") || localStorage.getItem("sheeshables_active_scanner_hw") || "";
let pendingScannerCallback = null;

function updateCategoryButtonsUi() {
    const btnRicoh = document.getElementById("catBtnRicoh");
    const btnIbml = document.getElementById("catBtnIbml");
    if (btnRicoh) {
        btnRicoh.classList.toggle("active-ricoh", currentScannerHardware === "Ricoh/Canon");
    }
    if (btnIbml) {
        btnIbml.classList.toggle("active-ibml", currentScannerHardware === "IBML");
    }
}

function selectBoxCategory(cat) {
    selectScannerHardware(cat);
}

function updateScannerHardwareBadge() {
    updateCategoryButtonsUi();
    const badge = document.getElementById("scannerLineHeaderBadge");
    const text = document.getElementById("scannerLineHeaderText");
    const icon = document.getElementById("scannerLineHeaderIcon");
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
    const modal = document.getElementById("scannerSelectModalOverlay");
    if (!modal) {
        if (pendingScannerCallback) pendingScannerCallback(currentScannerHardware);
        return;
    }

    const cardRicoh = document.getElementById("scannerCardRicoh");
    const cardIbml = document.getElementById("scannerCardIbml");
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
    const modal = document.getElementById("scannerSelectModalOverlay");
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
    if (project && lot && box) {
        localStorage.setItem(`sheeshables_scanner_hw_${project}_${lot}_${box}`, type);
        localStorage.setItem(`sheeshables_box_category_${project}_${lot}_${box}`, type);
    }
    updateScannerHardwareBadge();

    const modal = document.getElementById("scannerSelectModalOverlay");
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
    const modal = document.getElementById("scannerSelectModalOverlay");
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

window.openScannerSelectModal = openScannerSelectModal;
window.closeScannerSelectModal = closeScannerSelectModal;
window.selectScannerHardware = selectScannerHardware;
window.selectBoxCategory = selectBoxCategory;
window.promptScannerSelectionThen = promptScannerSelectionThen;