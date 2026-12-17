let previewRows=[];
let previewReady=false;

function adminOnly(){
    const role=(localStorage.getItem("role")||"").trim().toLowerCase();
    if(role!=="admin"){
        alert("⛔ Admin access only.");
        window.location.href="dashboard.html";
        return false;
    }
    return true;
}

function n(v){return String(v??"").trim()}

function parseCSV(text){
    const rows=[]; let row=[]; let value=""; let insideQuotes=false;
    for(let i=0;i<text.length;i++){
        const char=text[i], next=text[i+1];

        if(char==='"'){
            if(insideQuotes && next==='"'){value+='"';i++;}
            else insideQuotes=!insideQuotes;
            continue;
        }

        if(char===","&&!insideQuotes){
            row.push(value.trim());
            value="";
            continue;
        }

        if((char==="\n"||char==="\r")&&!insideQuotes){
            if(char==="\r"&&next==="\n")i++;
            row.push(value.trim());
            value="";
            if(row.some(x=>x!==""))rows.push(row);
            row=[];
            continue;
        }

        value+=char;
    }

    if(value!==""||row.length){
        row.push(value.trim());
        if(row.some(x=>x!==""))rows.push(row);
    }

    return rows;
}

function headerIndex(headers,names){
    return headers.findIndex(h=>names.includes(h));
}

function escapeHtml(value){
    return String(value??"").replace(/[&<>"']/g,m=>({
        "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"
    }[m]));
}

function setProgress(text,type=""){
    const el=document.getElementById("progress");
    el.textContent=text;
    el.className=type;
}

async function previewFile(){
    if(!adminOnly())return;

    const file=document.getElementById("csvFile").files[0];
    if(!file){
        alert("Please select a CSV file.");
        return;
    }

    try{
        setProgress("Reading CSV...");
        const rows=parseCSV(await file.text());

        if(rows.length<2){
            setProgress("CSV file has no data rows.","error");
            alert("CSV file has no data.");
            return;
        }

        const headers=rows[0].map(h=>
            String(h||"").trim().replace(/^\uFEFF/,"").toLowerCase()
        );

        const isbnIndex=headerIndex(headers,["isbn"]);
        const titleIndex=headerIndex(headers,["title"]);
        const projectIndex=headerIndex(headers,["project"]);
        const lotIndex=headerIndex(headers,["lotno","lot no","lot"]);
        const boxIndex=headerIndex(headers,["boxno","box no","box"]);
        const qtyPartIndex=headerIndex(headers,["quantitiy/part","quantity/part","quantity","quantitiy","qty/part","qty","part","parts","volume","volumes"]);

        if([isbnIndex,titleIndex,projectIndex,lotIndex].some(i=>i===-1)){
            setProgress(
                "CSV headers are incorrect.\nRequired: ISBN, TITLE, PROJECT, LOTNO",
                "error"
            );
            alert("CSV headers are incorrect.\n\nRequired:\nISBN\nTITLE\nPROJECT\nLOTNO\n\nBOXNO and QUANTITY/PART are optional.");
            return;
        }

        const seen=new Set();
        const duplicateSet=new Set();

        previewRows=rows.slice(1).map((row,index)=>{
            const isbn=n(row[isbnIndex]);
            const title=n(row[titleIndex]);
            const project=n(row[projectIndex]);
            const lotno=n(row[lotIndex]);
            let quantity_part=1;
            if(qtyPartIndex!==-1){
                const p=parseInt(n(row[qtyPartIndex]),10);
                if(!isNaN(p)&&p>0) quantity_part=p;
            }

            const key=isbn.toUpperCase();
            if(key){
                if(seen.has(key))duplicateSet.add(key);
                seen.add(key);
            }

            return {
                sourceRow:index+2,
                isbn,
                title,
                project,
                lotno,
                quantity_part,
                // IMPORTANT: Reboxing uploads always start unassigned.
                boxno:null
            };
        }).filter(r=>r.isbn);

        previewRows.forEach(r=>{
            r.invalid=!r.title||!r.project||!r.lotno||duplicateSet.has(r.isbn.toUpperCase());
            r.reason=duplicateSet.has(r.isbn.toUpperCase())
                ?"Duplicate ISBN in CSV"
                :(!r.title||!r.project||!r.lotno
                    ?"Missing required value"
                    :"Ready");
        });

        renderPreview(duplicateSet);
        previewReady=previewRows.length>0 && previewRows.every(r=>!r.invalid);

        document.getElementById("uploadButton").disabled=!previewReady;

        if(previewReady){
            setProgress(
                `Preview ready. ${previewRows.length} records are valid and unassigned.\nClick "Upload to Reboxing" to continue.`,
                "successbox"
            );
        }else{
            setProgress(
                "Please fix the invalid rows or duplicate ISBNs before uploading.",
                "warning"
            );
        }
    }catch(error){
        console.error("REBOXING CSV ERROR:",error);
        setProgress("Error reading CSV.\n"+error.message,"error");
        alert("Error reading CSV:\n\n"+error.message);
    }
}

function renderPreview(duplicateSet){
    const card=document.getElementById("previewCard");
    const body=document.getElementById("previewBody");

    card.style.display="block";

    const invalid=previewRows.filter(r=>r.invalid).length;
    const duplicates=duplicateSet.size;

    document.getElementById("totalCount").textContent=previewRows.length;
    document.getElementById("validCount").textContent=previewRows.length-invalid;
    document.getElementById("invalidCount").textContent=invalid;
    document.getElementById("duplicateCount").textContent=duplicates;

    body.innerHTML=previewRows.map(r=>`
        <tr class="${r.invalid?"invalid":""}">
            <td>${r.sourceRow}</td>
            <td>${escapeHtml(r.isbn)}</td>
            <td>${escapeHtml(r.title)}</td>
            <td>${escapeHtml(r.project)}</td>
            <td>${escapeHtml(r.lotno)}</td>
            <td>
                <span class="badge ${r.invalid?"bad":"ok"}">
                    ${escapeHtml(r.reason)}
                </span>
            </td>
        </tr>
    `).join("");
}

async function uploadPreview(){
    if(!adminOnly()||!previewReady||!previewRows.length){
        alert("Please preview a valid CSV first.");
        return;
    }

    const confirmUpload=confirm(
        `Upload ${previewRows.length} records into rebox_packing_list?\n\n`+
        `All records will be created with BOXNO = NULL.`
    );
    if(!confirmUpload)return;

    const progress=document.getElementById("progress");
    const button=document.getElementById("uploadButton");
    button.disabled=true;

    try{
        // Check against existing reboxing records first.
        setProgress("Checking existing Reboxing ISBNs...");

        const isbnList=previewRows.map(r=>r.isbn);
        const existing=new Set();

        for(let i=0;i<isbnList.length;i+=500){
            const chunk=isbnList.slice(i,i+500);
            const {data,error}=await sb
                .from("rebox_packing_list")
                .select("isbn")
                .in("isbn",chunk);

            if(error)throw error;
            (data||[]).forEach(r=>existing.add(n(r.isbn).toUpperCase()));
        }

        const alreadyExists=previewRows.filter(
            r=>existing.has(r.isbn.toUpperCase())
        );

        if(alreadyExists.length){
            const sample=alreadyExists.slice(0,10).map(r=>r.isbn).join(", ");
            throw new Error(
                `${alreadyExists.length} ISBN(s) already exist in rebox_packing_list.`+
                `\nExample: ${sample}`+
                `\n\nNo records were uploaded.`
            );
        }

        const BATCH_SIZE=500;

        let hasDbCol=false;
        try{
            const {error:cErr}=await sb.from("rebox_packing_list").select("quantity_part").limit(1);
            hasDbCol=!cErr;
        }catch(e){hasDbCol=false;}

        for(let i=0;i<previewRows.length;i+=BATCH_SIZE){
            const batch=previewRows.slice(i,i+BATCH_SIZE).map(row=>{
                const item={
                    isbn:row.isbn,
                    title:row.title,
                    project:row.project,
                    lotno:row.lotno,
                    boxno:null
                };
                if(hasDbCol){
                    item.quantity_part=row.quantity_part||1;
                }else if(row.quantity_part&&row.quantity_part>1){
                    item.remarks=`[Qty/Part: ${row.quantity_part}]`;
                }
                return item;
            });

            progress.textContent=
                `Uploading Reboxing records...\n`+
                `${Math.min(i+BATCH_SIZE,previewRows.length)} / ${previewRows.length}`;

            const {error}=await sb
                .from("rebox_packing_list")
                .insert(batch);

            if(error)throw error;
        }

        setProgress(
            `Upload Complete!\n${previewRows.length} records added to Reboxing.\n`+
            `BOXNO remains NULL until the physical rebox is declared full.`,
            "successbox"
        );

        alert(
            `Reboxing Packing List uploaded successfully!\n\n`+
            `${previewRows.length} records added.\n\n`+
            `All BOXNO values remain NULL.`
        );

        previewRows=[];
        previewReady=false;
        document.getElementById("uploadButton").disabled=true;
        document.getElementById("csvFile").value="";
        document.getElementById("previewCard").style.display="none";

    }catch(error){
        console.error("REBOXING UPLOAD ERROR:",error);
        setProgress("Upload failed.\n"+error.message,"error");
        alert("Reboxing upload failed.\n\n"+error.message);
        button.disabled=false;
    }
}

function downloadTemplate(){
    const csv="ISBN,TITLE,PROJECT,LOTNO\n9781234567890,Sample Book,Mustang,120\n";
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=url;
    a.download="reboxing_packing_list_template.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function goToDashboard(){
    window.location.href="admin-dashboard.html";
}

document.addEventListener("DOMContentLoaded",()=>{
    if(!adminOnly())return;

    document.getElementById("userName").textContent=
        localStorage.getItem("userName")||
        localStorage.getItem("username")||
        "Admin";
});

window.previewFile=previewFile;
window.uploadPreview=uploadPreview;
window.downloadTemplate=downloadTemplate;
window.goToDashboard=goToDashboard;
