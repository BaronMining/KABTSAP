const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let token = localStorage.getItem("kabtsap_token");
let me = null, conversations = [], active = null, socket = null, typingTimer = null;
let authMode = "login";

function toast(msg){const e=document.createElement("div");e.className="toast";e.textContent=msg;$("#toast").appendChild(e);setTimeout(()=>e.remove(),3000)}
function api(path, options={}){return fetch(path,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{}) ,...(options.headers||{})}}).then(async r=>{const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"Request failed");return d})}

function setAuthMode(mode){
  authMode=mode;
  $$(".auth-tabs button").forEach(b=>b.classList.toggle("active",b.dataset.auth===mode));
  $("#registerFields").classList.toggle("hidden",mode!=="register");
  $("#email").classList.toggle("hidden",mode!=="register");
  $("#login").placeholder=mode==="login"?"Username or email":"Username";
  $("#authSubmit").textContent=mode==="login"?"Enter Kabtsap":"Create my account";
}
$$(".auth-tabs button").forEach(b=>b.onclick=()=>setAuthMode(b.dataset.auth));

$("#authForm").onsubmit=async e=>{
  e.preventDefault();
  try{
    const body=authMode==="login"
      ? {login:$("#login").value,password:$("#password").value}
      : {name:$("#name").value,username:$("#username").value,email:$("#email").value,password:$("#password").value};
    const d=await api(`/api/auth/${authMode==="login"?"login":"register"}`,{method:"POST",body:JSON.stringify(body)});
    token=d.token;localStorage.setItem("kabtsap_token",token);await startApp();
  }catch(err){toast(err.message)}
};

async function startApp(){
  if(!token)return;
  try{
    me=(await api("/api/me")).user;
    $("#authView").classList.add("hidden");$("#appView").classList.remove("hidden");
    $("#profileMini").innerHTML=`Signed in as <b>${escapeHtml(me.name)}</b> · @${escapeHtml(me.username)}`;
    connectSocket();await loadConversations();
  }catch(e){localStorage.removeItem("kabtsap_token");token=null}
}

function connectSocket(){
  socket=io({auth:{token}});
  socket.on("connect",()=>console.log("Kabtsap realtime connected"));
  socket.on("presence:update",p=>renderPresence(p));
  socket.on("message:new",async m=>{
    if(active && Number(m.conversation_id)===Number(active.id)){appendMessage(m);scrollMessages()}
    await loadConversations(false);
  });
  socket.on("typing",p=>{if(active && Number(p.userId)!==Number(me.id)){ $("#typing").textContent=p.typing?"typing…":"" }});
  socket.on("message:read",()=>{});
  socket.on("reaction:update",p=>{if(active)loadMessages()});
  socket.on("call:incoming",handleIncomingCall);
  socket.on("call:answer",handleCallAnswer);
  socket.on("call:ice",handleRemoteIce);
  socket.on("call:end",()=>endCall(false));
}

async function loadConversations(selectFirst=true){
  conversations=(await api("/api/conversations")).conversations;
  renderConversations();
  if(selectFirst && conversations.length)openConversation(conversations[0]);
}
function otherMember(c){
  return c.members.find(x=>Number(x.id)!==Number(me.id)) || c.members[0] || {};
}
function titleFor(c){return c.kind==="group"?c.title:(otherMember(c).name||"Conversation")}
function avatarLetter(c){return (titleFor(c)[0]||"K").toUpperCase()}
function renderConversations(){
  const el=$("#conversationList");el.innerHTML="";
  conversations.forEach(c=>{
    const d=document.createElement("div");d.className="conversation"+(active&&active.id===c.id?" selected":"");
    d.innerHTML=`<div class="avatar">${escapeHtml(avatarLetter(c))}</div><div class="conv-main"><strong>${escapeHtml(titleFor(c))}</strong><small>${escapeHtml(c.last_message?.body||"Start a conversation")}</small></div>`;
    d.onclick=()=>openConversation(c);el.appendChild(d);
  });
}
async function openConversation(c){
  active=c;renderConversations();
  $("#emptyChat").classList.add("hidden");$("#chatPanel").classList.remove("hidden");$("#appView").classList.add("chat-open");
  $("#chatTitle").textContent=titleFor(c);$("#chatAvatar").textContent=avatarLetter(c);
  updateSubtitle();
  socket?.emit("conversation:join",c.id);
  await loadMessages();
}
function updateSubtitle(){
  if(!active)return;
  if(active.kind==="group")$("#chatSubtitle").textContent=`${active.members.length} members`;
  else {
    const u=otherMember(active);$("#chatSubtitle").textContent=isOnline(u.id)?"online":`last seen ${new Date(u.last_seen).toLocaleString()}`;
  }
}
async function loadMessages(){
  const d=await api(`/api/conversations/${active.id}/messages`);
  $("#messages").innerHTML="";d.messages.forEach(appendMessage);scrollMessages();
}
function appendMessage(m){
  if($("#messages").querySelector(`[data-id="${m.id}"]`))return;
  const mine=Number(m.sender_id)===Number(me.id);
  const e=document.createElement("div");e.className="message"+(mine?" mine":"");e.dataset.id=m.id;
  const time=new Date(m.created_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
  const reactions=(m.reactions||[]).map(r=>`<span class="reaction">${escapeHtml(r.emoji)}</span>`).join(" ");
  e.innerHTML=`${active.kind==="group"&&!mine?`<div class="sender">${escapeHtml(m.sender_name||"User")}</div>`:""}<div>${escapeHtml(m.body)}</div><div class="meta">${time} ${mine?"✓✓":""}</div>${reactions}`;
  e.onclick=()=>reactToMessage(m.id);
  $("#messages").appendChild(e);
}
function scrollMessages(){requestAnimationFrame(()=>$("#messages").scrollTop=$("#messages").scrollHeight)}
$("#composer").onsubmit=async e=>{
  e.preventDefault();const body=$("#messageInput").value.trim();if(!body||!active)return;
  $("#messageInput").value="";$("#typing").textContent="";
  try{await api(`/api/conversations/${active.id}/messages`,{method:"POST",body:JSON.stringify({body})})}catch(err){toast(err.message)}
};
$("#messageInput").addEventListener("input",()=>{
  if(!active||!socket)return;
  socket.emit("typing",{conversationId:active.id,typing:true});
  clearTimeout(typingTimer);typingTimer=setTimeout(()=>socket.emit("typing",{conversationId:active.id,typing:false}),800);
});
async function reactToMessage(id){
  const emoji=prompt("React with an emoji:", "❤️");if(!emoji)return;
  try{await api(`/api/messages/${id}/reaction`,{method:"POST",body:JSON.stringify({emoji})});await loadMessages()}catch(e){toast(e.message)}
}

$("#search").oninput=async e=>{
  const q=e.target.value.trim();if(!q){$("#searchResults").classList.add("hidden");return}
  try{
    const d=await api(`/api/users/search?q=${encodeURIComponent(q)}`);const el=$("#searchResults");el.innerHTML="";
    d.users.forEach(u=>{const x=document.createElement("div");x.className="result";x.innerHTML=`<div class="avatar">${escapeHtml((u.name[0]||"K").toUpperCase())}</div><div><b>${escapeHtml(u.name)}</b><small>@${escapeHtml(u.username)}</small></div><button>Chat</button>`;x.querySelector("button").onclick=async()=>{const c=await api("/api/conversations/direct",{method:"POST",body:JSON.stringify({userId:u.id})});$("#search").value="";el.classList.add("hidden");await loadConversations(false);const found=conversations.find(c=>Number(c.id)===Number(c.conversationId||c.id));if(found)openConversation(found);else await loadConversations(true)};el.querySelector("button").click};el.appendChild(x)});
    el.classList.remove("hidden");
  }catch(err){toast(err.message)}
};

$("#logoutBtn").onclick=()=>{localStorage.removeItem("kabtsap_token");location.reload()};
$("#newGroupBtn").onclick=async()=>{
  const title=prompt("Group name:");if(!title)return;
  const raw=prompt("Enter member usernames separated by commas:");if(!raw)return;
  const ids=[];for(const username of raw.split(",").map(x=>x.trim()).filter(Boolean)){try{const d=await api(`/api/users/search?q=${encodeURIComponent(username)}`);const u=d.users.find(x=>x.username.toLowerCase()===username.toLowerCase());if(u)ids.push(u.id)}catch{}}
  if(!ids.length)return toast("No matching users found.");
  try{await api("/api/conversations/group",{method:"POST",body:JSON.stringify({title,userIds:ids})});await loadConversations(true)}catch(e){toast(e.message)}
};

$("#statusBtn").onclick=async()=>{
  const text=prompt("Write a status (expires in 24 hours):");if(!text)return;
  try{await api("/api/status",{method:"POST",body:JSON.stringify({body:text})});toast("Status posted.");showStatuses()}catch(e){toast(e.message)}
};

$$(".nav-tabs button").forEach(b=>b.onclick=()=>{
  $$(".nav-tabs button").forEach(x=>x.classList.remove("active"));b.classList.add("active");
  if(b.dataset.panel==="status")showStatuses();
  else if(b.dataset.panel==="contacts")showContacts();
  else if(b.dataset.panel==="calls")showCalls();
});

async function showStatuses(){
  const d=await api("/api/status");$("#conversationList").innerHTML=d.statuses.length?d.statuses.map(s=>`<div class="conversation"><div class="avatar">${escapeHtml((s.name[0]||"K").toUpperCase())}</div><div class="conv-main"><strong>${escapeHtml(s.name)}</strong><small>${escapeHtml(s.body)}</small></div></div>`).join(""):`<div style="padding:25px;color:var(--muted)">No recent statuses.</div>`;
}
async function showContacts(){
  const d=await api("/api/users/search?q=a");$("#conversationList").innerHTML=d.users.map(u=>`<div class="conversation" onclick="startDirect(${u.id})"><div class="avatar">${escapeHtml((u.name[0]||"K").toUpperCase())}</div><div class="conv-main"><strong>${escapeHtml(u.name)}</strong><small>@${escapeHtml(u.username)}</small></div></div>`).join("");
}
window.startDirect=async id=>{const d=await api("/api/conversations/direct",{method:"POST",body:JSON.stringify({userId:id})});await loadConversations(true);};
function showCalls(){ $("#conversationList").innerHTML=`<div style="padding:25px;color:var(--muted)">Voice and video calling are wired through WebRTC signaling. Open a chat and use ☎ or ▣ to start a call.</div>` }

function isOnline(id){return onlineUsers.has(Number(id))}
const onlineUsers=new Set();
function renderPresence(p){if(p.online)onlineUsers.add(Number(p.userId));else onlineUsers.delete(Number(p.userId));updateSubtitle();}

let peer=null, localStream=null, callTarget=null;
async function startCall(type){
  if(!active||active.kind==="group"){toast("Calls are currently for direct chats.");return}
  callTarget=otherMember(active).id;
  try{
    localStream=await navigator.mediaDevices.getUserMedia(type==="video"?{audio:true,video:true}:{audio:true});
    peer=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
    localStream.getTracks().forEach(t=>peer.addTrack(t,localStream));
    peer.onicecandidate=e=>e.candidate&&socket.emit("call:ice",{to:callTarget,candidate:e.candidate});
    peer.ontrack=e=>toast("Remote media stream received. Connect a media UI to display it.");
    const offer=await peer.createOffer();await peer.setLocalDescription(offer);
    socket.emit("call:offer",{to:callTarget,offer,callType:type});
    toast(`${type==="video"?"Video":"Voice"} call started…`);
  }catch(e){toast("Call unavailable: "+e.message);endCall(false)}
}
async function handleIncomingCall(data){
  if(!confirm(`Incoming ${data.callType} call. Answer?`))return;
  callTarget=data.from;
  try{
    localStream=await navigator.mediaDevices.getUserMedia(data.callType==="video"?{audio:true,video:true}:{audio:true});
    peer=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
    localStream.getTracks().forEach(t=>peer.addTrack(t,localStream));
    peer.onicecandidate=e=>e.candidate&&socket.emit("call:ice",{to:callTarget,candidate:e.candidate});
    await peer.setRemoteDescription(data.offer);
    const answer=await peer.createAnswer();await peer.setLocalDescription(answer);
    socket.emit("call:answer",{to:callTarget,answer});
  }catch(e){toast(e.message);endCall(false)}
}
async function handleCallAnswer(data){if(peer)await peer.setRemoteDescription(data.answer)}
async function handleRemoteIce(data){try{if(peer)await peer.addIceCandidate(data.candidate)}catch{}}
function endCall(notify=true){
  if(notify&&callTarget)socket.emit("call:end",{to:callTarget});
  localStream?.getTracks().forEach(t=>t.stop());peer?.close();peer=null;localStream=null;callTarget=null;toast("Call ended");
}
$("#voiceBtn").onclick=()=>startCall("voice");$("#videoBtn").onclick=()=>startCall("video");

function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]))}

setAuthMode("login");
startApp();
