let token = localStorage.getItem("kabtsap_token");

let currentUser = null;
let currentChat = null;
let registerMode = false;


/* =========================
   HELPERS
========================= */

function $(id) {
  return document.getElementById(id);
}


function show(id) {
  $(id).style.display = "";
}


function hide(id) {
  $(id).style.display = "none";
}


/* =========================
   API
========================= */

async function api(url, options = {}) {

  options.headers = {
    ...(options.headers || {})
  };

  if (token) {

    options.headers.Authorization =
      `Bearer ${token}`;

  }


  if (
    options.body &&
    typeof options.body !== "string"
  ) {

    options.headers["Content-Type"] =
      "application/json";

    options.body =
      JSON.stringify(options.body);

  }


  const response =
    await fetch(url, options);


  let data = {};

  try {

    data =
      await response.json();

  } catch {

  }


  if (!response.ok) {

    throw new Error(
      data.error ||
      "Something went wrong"
    );

  }


  return data;
}


/* =========================
   START
========================= */

$("startBtn").onclick = () => {

  hide("welcomeScreen");

  show("authScreen");

};


/* =========================
   SWITCH LOGIN / REGISTER
========================= */

$("switchAuth").onclick = () => {

  registerMode =
    !registerMode;


  if (registerMode) {

    $("authTitle").textContent =
      "Create your Kabtsap account";

    $("authDescription").textContent =
      "Join Kabtsap and start chatting.";

    $("nameInput").style.display =
      "block";

    $("switchAuth").textContent =
      "Already have an account?";

  } else {

    $("authTitle").textContent =
      "Sign in to Kabtsap";

    $("authDescription").textContent =
      "Sign in to start chatting.";

    $("nameInput").style.display =
      "none";

    $("switchAuth").textContent =
      "Create an account";

  }

};


/* =========================
   LOGIN / REGISTER
========================= */

$("authForm").onsubmit =
  async function(event) {

    event.preventDefault();


    $("authError").textContent =
      "";


    const email =
      $("emailInput").value.trim();

    const password =
      $("passwordInput").value;

    const name =
      $("nameInput").value.trim();


    try {

      let endpoint;


      if (registerMode) {

        endpoint =
          "/api/auth/register";

      } else {

        endpoint =
          "/api/auth/login";

      }


      const body = {

        email,
        password

      };


      if (registerMode) {

        body.name = name;

      }


      const result =
        await api(
          endpoint,
          {
            method: "POST",
            body
          }
        );


      token =
        result.token;


      localStorage.setItem(
        "kabtsap_token",
        token
      );


      currentUser =
        result.user;


      openApplication();


    } catch (error) {

      $("authError").textContent =
        error.message;

    }

  };


/* =========================
   OPEN APPLICATION
========================= */

function openApplication() {

  hide("welcomeScreen");

  hide("authScreen");

  show("chatScreen");


  $("accountName").textContent =
    currentUser.name ||
    currentUser.email;


  $("logoutBtn").style.display =
    "block";


  loadChats();

}


/* =========================
   LOGOUT
========================= */

$("logoutBtn").onclick = () => {

  localStorage.removeItem(
    "kabtsap_token"
  );

  location.reload();

};


/* =========================
   LOAD USER
========================= */

async function loadUser() {

  if (!token) {

    return;

  }


  try {

    const result =
      await api("/api/me");


    currentUser =
      result.user;


    openApplication();


  } catch {

    localStorage.removeItem(
      "kabtsap_token"
    );

    token = null;

  }

}


/* =========================
   LOAD CHATS
========================= */

async function loadChats() {

  try {

    const result =
      await api("/api/chats");


    const list =
      $("chatList");


    list.innerHTML =
      "";


    if (
      !result.chats ||
      result.chats.length === 0
    ) {

      list.innerHTML = `

        <div class="empty-chat">

          <div class="empty-icon">
            💬
          </div>

          <p>No conversations yet</p>

          <small>
            Your conversations will appear here.
          </small>

        </div>

      `;

      return;

    }


    result.chats.forEach(
      chat => {

        const button =
          document.createElement(
            "button"
          );


        button.style.cssText = `

          width:100%;
          padding:15px;
          border:0;
          border-bottom:1px solid #19352b;
          background:transparent;
          color:white;
          text-align:left;

        `;


        button.textContent =
          chat.name ||
          chat.email ||
          "Chat";


        button.onclick =
          () => openChat(chat);


        list.appendChild(
          button
        );

      }
    );


  } catch (error) {

    console.log(
      "Could not load chats:",
      error
    );

  }

}


/* =========================
   OPEN CHAT
========================= */

async function openChat(chat) {

  currentChat =
    chat;


  $("chatTitle").textContent =
    chat.name ||
    chat.email ||
    "Chat";


  $("chatStatus").textContent =
    "Conversation";


  $("messages").innerHTML =
    "";


  try {

    const result =
      await api(
        `/api/chats/${chat.id}/messages`
      );


    if (
      !result.messages ||
      result.messages.length === 0
    ) {

      $("messages").innerHTML = `

        <div class="empty-messages">

          No messages yet.
          Start the conversation!

        </div>

      `;

      return;

    }


    result.messages.forEach(
      message => {

        displayMessage(
          message
        );

      }
    );


  } catch (error) {

    $("messages").innerHTML = `

      <div class="empty-messages">

        Unable to load messages.

      </div>

    `;

  }

}


/* =========================
   DISPLAY MESSAGE
========================= */

function displayMessage(message) {

  const element =
    document.createElement(
      "div"
    );


  const mine =
    currentUser &&
    message.sender_id ===
    currentUser.id;


  element.textContent =
    message.content;


  element.style.cssText = `

    max-width:70%;

    width:max-content;

    padding:10px 14px;

    margin:8px 0;

    border-radius:14px;

    background:
      ${mine ? "#1b543e" : "#14271f"};

    margin-left:
      ${mine ? "auto" : "0"};

    word-wrap:break-word;

  `;


  $("messages").appendChild(
    element
  );


  $("messages").scrollTop =
    $("messages").scrollHeight;

}


/* =========================
   SEND MESSAGE
========================= */

$("messageForm").onsubmit =
  async function(event) {

    event.preventDefault();


    if (!currentChat) {

      alert(
        "Please select a conversation first."
      );

      return;

    }


    const input =
      $("messageInput");


    const content =
      input.value.trim();


    if (!content) {

      return;

    }


    try {

      const result =
        await api(
          `/api/chats/${currentChat.id}/messages`,
          {
            method: "POST",

            body: {
              content
            }

          }
        );


      displayMessage(
        result.message
      );


      input.value =
        "";


    } catch (error) {

      alert(
        error.message
      );

    }

  };


/* =========================
   SEARCH
========================= */

$("searchInput").addEventListener(
  "input",
  function() {

    const search =
      this.value.toLowerCase();


    document
      .querySelectorAll(
        "#chatList button"
      )
      .forEach(button => {

        button.style.display =
          button.textContent
            .toLowerCase()
            .includes(search)
            ? ""
            : "none";

      });

  }
);


/* =========================
   INITIALIZE
========================= */

loadUser();
