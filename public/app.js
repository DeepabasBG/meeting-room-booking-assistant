const chatMessagesEl = document.getElementById("chat-messages");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const sendBtn = document.getElementById("send-btn");
const clearBtn = document.getElementById("clear-btn");

let conversation = [];

async function refreshSidebar() {
  try {
    const res = await fetch("/api/state");
    const data = await res.json();

    document.getElementById("today-label").textContent = data.today;

    const roomsList = document.getElementById("rooms-list");
    roomsList.innerHTML = data.rooms
      .map(
        (r) => `
        <div class="info-card">
          <div class="info-card-header">
            <span>${r.name}</span>
            <span class="tag">Cap: ${r.capacity}</span>
          </div>
          <div class="info-meta">Floor ${r.floor} • ${r.equipment.join(", ")}</div>
        </div>`
      )
      .join("");

    const bookingsList = document.getElementById("bookings-list");
    bookingsList.innerHTML =
      data.bookings.length === 0
        ? `<div class="info-meta">No active bookings.</div>`
        : data.bookings
            .map(
              (b) => `
          <div class="info-card">
            <div class="info-card-header">
              <span>${b.roomName} (${b.id})</span>
              <span class="tag">${b.employeeId}</span>
            </div>
            <div class="info-meta">
              ${b.date} • ${b.startTime}–${b.endTime}<br/>
              ${b.title} (${b.attendees} ppl)
            </div>
          </div>`
            )
            .join("");
  } catch (err) {
    console.error("Failed to refresh state:", err);
  }
}

function appendMessage(role, text, trace = []) {
  const wrapper = document.createElement("div");
  wrapper.className = `message ${role}`;

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;
  wrapper.appendChild(bubble);

  if (trace.length > 0) {
    const details = document.createElement("details");
    details.className = "tool-trace";
    details.innerHTML = `<summary>MCP Tool Calls (${trace.length})</summary>`;

    trace.forEach((t) => {
      const item = document.createElement("div");
      item.className = `trace-item ${t.isError ? "err" : "ok"}`;
      item.textContent = `Step ${t.step}: ${t.tool}(${JSON.stringify(t.args)}) → ${
        t.isError ? "REJECTED: " : ""
      }${t.result}`;
      details.appendChild(item);
    });

    wrapper.appendChild(details);
  }

  chatMessagesEl.appendChild(wrapper);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

async function sendMessage(text) {
  if (!text.trim()) return;

  conversation.push({ role: "user", content: text });
  appendMessage("user", text);
  chatInput.value = "";
  sendBtn.disabled = true;

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: conversation })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");

    conversation.push({ role: "assistant", content: data.reply });
    appendMessage("assistant", data.reply, data.trace || []);
    await refreshSidebar();
  } catch (err) {
    appendMessage("assistant", `Error: ${err.message}`);
  } finally {
    sendBtn.disabled = false;
    chatInput.focus();
  }
}

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendMessage(chatInput.value);
});

document.querySelectorAll(".chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    sendMessage(btn.dataset.prompt);
  });
});

clearBtn.addEventListener("click", () => {
  conversation = [];
  chatMessagesEl.innerHTML = `
    <div class="message assistant">
      <div class="bubble">Conversation cleared. How can I help with your meeting room booking?</div>
    </div>`;
});

refreshSidebar();
