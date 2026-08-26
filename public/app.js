/* =========================================================
   KABTSAP APPLICATION
========================================================= */


let token =
  localStorage.getItem("kabtsap_token");


let currentUser = null;

let currentChat = null;

let registerMode = true;


/* =========================================================
   HELPER
========================================================= */

function $(id) {

  return document.getElementById(id);

}


/* =========================================================
   SHOW / HIDE
========================================================= */

function show(id) {

  const element = $(id);

  if (element) {

    element.style.display = "";

  }

}


function hide(id) {

  const element = $(id);

  if (element) {

    element.style.display = "none";

  }

}


/* =========================================================
   API REQUEST
========================================================= */

async function api(url, options = {}) {

  const requestOptions = {
    ...options,

    headers: {
      ...(options.headers || {})
    }

  };


  /* Authentication */

  if (token) {

    requestOptions.headers.Authorization =
      `Bearer ${token}`;

  }


  /* JSON */

  if (
    requestOptions.body &&
    typeof requestOptions.body !== "string"
  ) {

    requestOptions.headers["Content-Type"] =
      "application/json";

    requestOptions.body =
      JSON.stringify(
        requestOptions.body
      );

  }


  const response =
    await fetch(
      url,
      requestOptions
    );


  let data = {};

  try {

    data =
      await response.json();

  }

  catch {

    data = {};

  }


  if (!response.ok) {

    throw new Error(
      data.error ||
      data.message ||
      `Request failed (${response.status})`
    );

  }


  return data;

}


/* =========================================================
   GET STARTED
========================================================= */

$("startBtn").addEventListener(
  "click",
  function() {

    hide("welcomeScreen");

    show("authScreen");

    setRegisterMode(true);

  }
);


/* =========================================================
   AUTH MODE
========================================================= */

function setRegisterMode(register) {

  registerMode = register;


  $("authError").textContent = "";

  $("authSuccess").style.display =
    "none";


  if (registerMode) {

    $("authTitle").textContent =
      "Create your Kabtsap account";


    $("authDescription").textContent =
      "Join Kabtsap and start chatting.";


    $("nameInput").style.display =
      "block";


    $("usernameInput").style.display =
      "block";


    $("nameInput").required =
      true;


    $("usernameInput").required =
      true;


    $("authSubmit").textContent =
      "Create Account";


    $("switchAuth").textContent =
      "Already have an account? Sign in";

  }

  else {

    $("authTitle").textContent =
      "Sign in to Kabtsap";


    $("authDescription").textContent =
      "Welcome back. Sign in to continue.";


    $("nameInput").style.display =
      "none";


    $("usernameInput").style.display =
      "none";


    $("nameInput").required =
      false;


    $("usernameInput").required =
      false;


    $("authSubmit").textContent =
      "Sign In";


    $("switchAuth").textContent =
      "Don't have an account? Create one";

  }

}


/* =========================================================
   SWITCH LOGIN / REGISTER
========================================================= */

$("switchAuth").addEventListener(
  "click",
  function() {

    setRegisterMode(
      !registerMode
    );

  }
);


/* =========================================================
   REGISTRATION / LOGIN
========================================================= */

$("authForm").addEventListener(
  "submit",
  async function(event) {

    event.preventDefault();


    $("authError").textContent =
      "";


    $("authSuccess").style.display =
      "none";


    /* -----------------------------
       VALUES
    ----------------------------- */

    const name =
      $("nameInput").value.trim();


    const username =
      $("usernameInput").value
        .trim()
        .toLowerCase();


    const email =
      $("emailInput").value
        .trim()
        .toLowerCase();


    const password =
      $("passwordInput").value;


    /* -----------------------------
       VALIDATION
    ----------------------------- */

    if (registerMode) {

      if (name.length < 2) {

        $("authError").textContent =
          "Please enter your full name.";

        return;

      }


      if (username.length < 3) {

        $("authError").textContent =
          "Username must be at least 3 characters.";

        return;

      }


      if (!/^[a-zA-Z0-9_.]+$/.test(username)) {

        $("authError").textContent =
          "Username can only contain letters, numbers, underscores and dots.";

        return;

      }

    }


    if (!email.includes("@")) {

      $("authError").textContent =
        "Please enter a valid email address.";

      return;

    }


    if (password.length < 6) {

      $("authError").textContent =
        "Password must contain at least 6 characters.";

      return;

    }


    /* -----------------------------
       BUTTON
    ----------------------------- */

    const submitButton =
      $("authSubmit");


    submitButton.disabled =
      true;


    submitButton.textContent =
      registerMode
        ? "Creating Account..."
        : "Signing In...";


    try {

      /* ---------------------------
         ENDPOINT
      --------------------------- */

      const endpoint =
        registerMode
          ? "/api/auth/register"
          : "/api/auth/login";


      /* ---------------------------
         REQUEST BODY
      --------------------------- */

      let body;


      if (registerMode) {

        body = {

          name: name,

          username: username,

          email: email,

          password: password

        };

      }

      else {

        body = {

          email: email,

          password: password

        };

      }


      /* ---------------------------
         SEND
      --------------------------- */

      const result =
        await api(
          endpoint,
          {
            method: "POST",
            body: body
          }
        );


      /* ---------------------------
         TOKEN
      --------------------------- */

      if (!result.token) {

        throw new Error(
          "Server did not return a login token."
        );

      }


      token =
        result.token;


      localStorage.setItem(
        "kabtsap_token",
        token
      );


      /* ---------------------------
         USER
      --------------------------- */

      currentUser =
        result.user ||
        null;


      /* ---------------------------
         SUCCESS
      --------------------------- */

      $("authSuccess").textContent =
        registerMode
          ? "Account created successfully!"
          : "Signed in successfully!";


      $("authSuccess").style.display =
        "block";


      /* ---------------------------
         OPEN APP
      --------------------------- */

      setTimeout(
        function() {

          openApplication();

        },
        400
      );


    }

    catch (error) {

      console.error(
        "Authentication error:",
        error
      );


      $("authError").textContent =
        error.message ||
        "Unable to complete the request.";

    }


    finally {

      submitButton.disabled =
        false;


      submitButton.textContent =
        registerMode
          ? "Create Account"
          : "Sign In";

    }

  }
);


/* =========================================================
   OPEN APPLICATION
========================================================= */

function openApplication() {

  hide("welcomeScreen");

  hide("authScreen");

  show("chatScreen");


  if (currentUser) {

    $("accountName").textContent =
      currentUser.username
        ? `@${currentUser.username}`
        : (
          currentUser.name ||
          currentUser.email ||
          "User"
        );

  }

  else {

    $("accountName").textContent =
      "User";

  }


  $("logoutBtn").style.display =
    "block";


  loadChats();

}


/* =========================================================
   LOGOUT
========================================================= */

$("logoutBtn").addEventListener(
  "click",
  function() {

    localStorage.removeItem(
      "kabtsap_token"
    );


    token = null;

    currentUser = null;

    currentChat = null;


    location.reload();

  }
);


/* =========================================================
   CHECK EXISTING LOGIN
========================================================= */

async function loadUser() {

  if (!token) {

    return;

  }


  try {

    const result =
      await api(
        "/api/me"
      );


    currentUser =
      result.user;


    openApplication();

  }

  catch (error) {

    console.log(
      "Session expired:",
      error
    );


    localStorage.removeItem(
      "kabtsap_token"
    );


    token = null;

  }

}


/* =========================================================
   LOAD CHATS
========================================================= */

async function loadChats() {

  const list =
    $("chatList");


  try {

    const result =
      await api(
        "/api/chats"
      );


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

          <p>
            No conversations yet
          </p>

          <small>
            Your conversations will appear here.
          </small>

        </div>

      `;

      return;

    }


    result.chats.forEach(
      function(chat) {

        createChatItem(
          chat
        );

      }
    );

  }

  catch (error) {

    console.error(
      "Chat loading error:",
      error
    );


    list.innerHTML = `

      <div class="empty-chat">

        <div class="empty-icon">
          ⚠️
        </div>

        <p>
          Unable to load chats
        </p>

        <small>
          ${escapeHtml(error.message)}
        </small>

      </div>

    `;

  }

}


/* =========================================================
   CREATE CHAT ITEM
========================================================= */

function createChatItem(chat) {

  const button =
    document.createElement(
      "button"
    );


  button.className =
    "chat-item";


  button.style.cssText = `

    width:100%;

    padding:15px 18px;

    border:0;

    border-bottom:1px solid #19352b;

    background:transparent;

    color:white;

    text-align:left;

    cursor:pointer;

  `;


  const name =
    chat.name ||
    chat.username ||
    chat.email ||
    "User";


  button.textContent =
    name;


  button.addEventListener(
    "click",
    function() {

      openChat(
        chat
      );

    }
  );


  $("chatList").appendChild(
    button
  );

}


/* =========================================================
   OPEN CHAT
========================================================= */

async function openChat(chat) {

  currentChat =
    chat;


  $("chatTitle").textContent =
    chat.name ||
    chat.username ||
    chat.email ||
    "Chat";


  $("chatStatus").textContent =
    chat.username
      ? `@${chat.username}`
      : "Conversation";


  $("messages").innerHTML = `

    <div class="empty-messages">

      Loading messages...

    </div>

  `;


  try {

    const result =
      await api(
        `/api/chats/${chat.id}/messages`
      );


    $("messages").innerHTML =
      "";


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
      function(message) {

        displayMessage(
          message
        );

      }
    );


  }

  catch (error) {

    console.error(
      "Messages error:",
      error
    );


    $("messages").innerHTML = `

      <div class="empty-messages">

        Unable to load messages.

        <br>

        ${escapeHtml(error.message)}

      </div>

    `;

  }

}


/* =========================================================
   DISPLAY MESSAGE
========================================================= */

function displayMessage(message) {

  const element =
    document.createElement(
      "div"
    );


  const senderId =
    message.sender_id ||
    message.senderId;


  const myId =
    currentUser &&
    (
      currentUser.id ||
      currentUser.user_id
    );


  const mine =
    String(senderId) ===
    String(myId);


  element.textContent =
    message.content ||
    "";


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


/* =========================================================
   SEND MESSAGE
========================================================= */

$("messageForm").addEventListener(
  "submit",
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

              content: content

            }

          }
        );


      if (result.message) {

        displayMessage(
          result.message
        );

      }


      input.value =
        "";


      input.focus();

    }

    catch (error) {

      alert(
        error.message
      );

    }

  }
);


/* =========================================================
   SEARCH CHATS
========================================================= */

$("searchInput").addEventListener(
  "input",
  function() {

    const search =
      this.value
        .trim()
        .toLowerCase();


    document
      .querySelectorAll(
        "#chatList .chat-item"
      )
      .forEach(
        function(button) {

          const text =
            button.textContent
              .toLowerCase();


          button.style.display =
            text.includes(search)
              ? ""
              : "none";

        }
      );

  }
);


/* =========================================================
   HTML ESCAPE
========================================================= */

function escapeHtml(value) {

  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

}


/* =========================================================
   START
========================================================= */

loadUser();
