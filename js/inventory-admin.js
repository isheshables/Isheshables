let csvRows=[];

function adminOnly(){
    const role=(localStorage.getItem("role")||"").trim().toLowerCase();
    if(role!=="admin"){
        alert("⛔ Admin access only.");
        window.location.href="dashboard.html";
        return false;
    }
    return true;
}

function parseCSV(text){
    const rows=[]; let row=[]; let value=""; let insideQuotes=false;
    for(let i=0;i<text.length;i++){
        const char=text[i], next=text[i+1];
        if(char==='"'){
            if(insideQuotes && next==='"'){value+='"';i++;}
            else insideQuotes=!insideQuotes;
            continue;
        }
        if(char===","&&!insideQuotes){row.push(value.trim());value="";continue;}
        if((char==="\n"||char==="\r")&&!insideQuotes){
            if(char==="\r"&&next==="\n")i++;
            row.push(value.trim());value="";
            if(row.some(x=>x!==""))rows.push(row);
            row=[];continue;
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

async function handleUpload(){
    if(!adminOnly())return;

    const file=document.getElementById("csvFile").files[0];
    if(!file){alert("Please select a CSV file.");return;}

    try{
        document.getElementById("progress").textContent="Reading CSV...";
        const rows=parseCSV(await file.text());
        if(rows.length<2){alert("CSV file has no data.");return;}

        const headers=rows[0].map(h=>String(h||"").trim().replace(/^\uFEFF/,"").toLowerCase());

        const isbnIndex=headerIndex(headers,["isbn"]);
        const titleIndex=headerIndex(headers,["title"]);
        const projectIndex=headerIndex(headers,["project"]);
        const lotIndex=headerIndex(headers,["lotno","lot no","lot"]);
        const boxIndex=headerIndex(headers,["boxno","box no","box"]);

        if([isbnIndex,titleIndex,projectIndex,lotIndex,boxIndex].some(i=>i===-1)){
            alert("CSV headers are incorrect.\n\nRequired:\nISBN\nTITLE\nPROJECT\nLOTNO\nBOXNO");
            return;
        }

        csvRows=rows.slice(1).map(row=>({
            isbn:String(row[isbnIndex]||"").trim(),
            title:String(row[titleIndex]||"").trim(),
            project:String(row[projectIndex]||"").trim(),
            lotno:String(row[lotIndex]||"").trim(),
            boxno:String(row[boxIndex]||"").trim()
        })).filter(r=>r.isbn);

        if(!csvRows.length){alert("No valid ISBN records found.");return;}

        await uploadCSV(csvRows);
    }catch(error){
        console.error("CSV ERROR:",error);
        alert("Error reading CSV:\n\n"+error.message);
        document.getElementById("progress").textContent="Upload failed.";
    }
}

async function uploadCSV(rows){
    const BATCH_SIZE=500;
    const progress=document.getElementById("progress");

    for(let i=0;i<rows.length;i+=BATCH_SIZE){
        const batch=rows.slice(i,i+BATCH_SIZE).map(row=>({
            isbn:row.isbn,
            title:row.title,
            project:row.project,
            lotno:row.lotno,
            boxno:row.boxno,
            status:"Pending",
            inventory_status:"Pending",
            endorsement_status:null,
            scanned_by:null,
            scanned_at:null
        }));

        progress.textContent=`Uploading ${Math.min(i+BATCH_SIZE,rows.length)} / ${rows.length}...`;

        const {error}=await sb.from("packing_list").insert(batch);
        if(error){
            console.error("Supabase upload error:",error);
            progress.textContent="Upload failed.";
            alert("Upload failed.\n\n"+error.message);
            return;
        }
    }

    progress.textContent=`Upload Complete: ${rows.length} records`;
    alert(`Upload Complete!\n\n${rows.length} records uploaded.`);
    document.getElementById("csvFile").value="";
}

function goToDashboard(){window.location.href="admin-dashboard.html";}

document.addEventListener("DOMContentLoaded",()=>{
    if(!adminOnly())return;
    document.getElementById("userName").textContent=
        localStorage.getItem("userName")||localStorage.getItem("username")||"Admin";
});

window.handleUpload=handleUpload;
window.goToDashboard=goToDashboard;
