/* ============================================================
   5) app.js PATCHES
   Add/replace these small sections.
   ============================================================ */

/* Replace titleFor() with: */
function titleFor(c){
  if(c.channel==="whatsapp") return c.external_name || c.external_phone || "WhatsApp";
  return c.kind==="group" ? c.title : (otherMember(c).name || "Conversation");
}

/* Replace updateSubtitle() with: */
function updateSubtitle(){
  if(!active)return;
  if(active.channel==="whatsapp"){
    $("#chatSubtitle").textContent = `WhatsApp · ${active.external_phone || ""}`;
    return;
  }
  if(active.kind==="group")$("#chatSubtitle").textContent=`${active.members.length} members`;
  else{
    const u=otherMember(active);
    $("#chatSubtitle").textContent=isOnline(u.id)?"online":`last seen ${new Date(u.last_seen).toLocaleString()}`;
  }
}

/* Add this button handler before the logout handler: */
$("#newWhatsAppBtn").onclick=async()=>{
  const phone=prompt("WhatsApp number (example +256700123456):");
  if(!phone)return;
  const name=prompt("Contact name (optional):") || "";
  try{
    const d=await api("/api/whatsapp/conversations",{
      method:"POST",
      body:JSON.stringify({phone,name})
    });
    await loadConversations(false);
    const found=conversations.find(c=>Number(c.id)===Number(d.conversationId));
    if(found) openConversation(found);
    else await loadConversations(true);
  }catch(e){toast(e.message)}
};

/* In appendMessage(), change the mine calculation to: */
const mine=Number(m.sender_id)===Number(me.id);

/* And change the message HTML line to this version: */
e.innerHTML=`${
  active.kind==="group"&&!mine
    ? `<div class="sender">${escapeHtml(m.sender_name||"User")}</div>`
    : ""
}<div>${escapeHtml(m.body)}</div>
<div class="meta">${time} ${
  mine
    ? (active.channel==="whatsapp"
        ? (m.external_status==="read"?"✓✓":m.external_status==="delivered"?"✓✓":"✓")
        : "✓✓")
    : ""
}</div>${reactions}`;

/* Optional: add this socket listener inside connectSocket(): */
socket.on("whatsapp:status",()=>{ if(active) loadMessages(); });
