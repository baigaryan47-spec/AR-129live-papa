const nameInput = document.querySelector("#name-input");
const roomInput = document.querySelector("#room-input");
const joinButton = document.querySelector("#join-button");
const shareButton = document.querySelector("#share-button");
const installButton = document.querySelector("#install-button");
const leaveButton = document.querySelector("#leave-button");
const micButton = document.querySelector("#mic-button");
const cameraButton = document.querySelector("#camera-button");
const localVideo = document.querySelector("#local-video");
const remoteVideo = document.querySelector("#remote-video");
const remotePlaceholder = document.querySelector("#remote-placeholder");
const roomBadge = document.querySelector("#room-badge");
const playerBadge = document.querySelector("#player-badge");
const statusMessage = document.querySelector("#status-message");
const gameMessage = document.querySelector("#game-message");
const authUser = document.querySelector("#auth-user");
const githubSignInButton = document.querySelector("#github-sign-in");
const signOutButton = document.querySelector("#sign-out");
const gameCells = [...document.querySelectorAll(".game-cell")];
const resetGameButton = document.querySelector("#reset-game");

let socket;
let supabaseClient;
let peerConnection;
let localStream;
let roomCode;
let playerMark;
let peerId;
let pendingCandidates = [];
let pendingInstallPrompt;
let game = { board: Array(9).fill(null), turn: "X", winner: null };

function setStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("error", isError);
}

function renderAuth(session) {
  const user = session?.user;
  authUser.textContent = user?.user_metadata?.full_name || user?.email || "Not signed in";
  githubSignInButton.hidden = Boolean(user);
  githubSignInButton.disabled = Boolean(user);
  signOutButton.hidden = !user;
}

async function initializeAuth() {
  if (!window.supabase?.createClient) {
    githubSignInButton.disabled = true;
    authUser.textContent = "Sign-in service unavailable";
    setStatus("Could not load the sign-in service. Refresh and try again.", true);
    return;
  }

  let config;
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    if (!response.ok) throw new Error(`Configuration request failed (${response.status}).`);
    config = await response.json();
  } catch (error) {
    githubSignInButton.disabled = true;
    authUser.textContent = "Sign-in configuration unavailable";
    setStatus(`Could not load sign-in configuration: ${error.message}`, true);
    return;
  }

  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    githubSignInButton.disabled = true;
    authUser.textContent = "Sign-in not configured";
    setStatus("Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY on the server to enable GitHub sign-in.", true);
    return;
  }

  try {
    supabaseClient = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
  } catch (error) {
    githubSignInButton.disabled = true;
    authUser.textContent = "Sign-in configuration invalid";
    setStatus(`Supabase configuration is invalid: ${error.message}`, true);
    return;
  }
  supabaseClient.auth.onAuthStateChange((_event, session) => renderAuth(session));

  const { data: { session }, error } = await supabaseClient.auth.getSession();
  if (error) {
    setStatus(`Could not check your sign-in: ${error.message}`, true);
    return;
  }

  renderAuth(session);
  if (window.location.pathname === "/auth/callback") {
    if (session) {
      window.location.replace("/");
    } else {
      setStatus("GitHub sign-in did not finish. Please try again.", true);
    }
  }
}

function setJoined(joined) {
  joinButton.disabled = joined;
  shareButton.disabled = !joined;
  leaveButton.disabled = !joined;
  micButton.disabled = !joined;
  cameraButton.disabled = !joined;
  gameCells.forEach((cell) => { cell.disabled = !joined; });
  resetGameButton.disabled = !joined;
}

function renderGame() {
  gameCells.forEach((cell, index) => {
    const mark = game.board[index];
    cell.textContent = mark || "";
    cell.classList.toggle("mark-x", mark === "X");
    cell.classList.toggle("mark-o", mark === "O");
    cell.setAttribute("aria-label", mark ? `${mark}, cell ${index + 1}` : `Empty cell ${index + 1}`);
    cell.disabled = !socket || !roomCode || Boolean(mark) || Boolean(game.winner) || game.turn !== playerMark;
  });

  if (!roomCode) {
    gameMessage.textContent = "Join a room to play with your friend.";
  } else if (game.winner === "draw") {
    gameMessage.textContent = "It's a draw! Play another?";
  } else if (game.winner) {
    gameMessage.textContent = game.winner === playerMark ? "You won! Nice one." : "Your friend won this round.";
  } else if (!peerId) {
    gameMessage.textContent = `You're ${playerMark}. Waiting for your friend to join.`;
  } else {
    gameMessage.textContent = game.turn === playerMark ? "Your turn — make a move." : "Your friend's turn.";
  }
}

function clearRemoteVideo() {
  remoteVideo.srcObject = null;
  remotePlaceholder.hidden = false;
}

function closePeerConnection() {
  if (peerConnection) {
    peerConnection.onicecandidate = null;
    peerConnection.ontrack = null;
    peerConnection.close();
    peerConnection = null;
  }
  pendingCandidates = [];
  clearRemoteVideo();
}

function sendSignal(data) {
  if (socket?.connected && peerId) socket.emit("signal", { to: peerId, data });
}

function createPeerConnection() {
  if (peerConnection) return peerConnection;

  peerConnection = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
  });

  localStream?.getTracks().forEach((track) => peerConnection.addTrack(track, localStream));
  peerConnection.onicecandidate = ({ candidate }) => {
    if (candidate) sendSignal({ candidate });
  };
  peerConnection.ontrack = ({ streams }) => {
    remoteVideo.srcObject = streams[0];
    remotePlaceholder.hidden = true;
    remoteVideo.play().catch(() => {});
  };
  peerConnection.onconnectionstatechange = () => {
    const state = peerConnection?.connectionState;
    if (state === "connected") setStatus("You're connected. Enjoy the hangout!");
    if (state === "failed") setStatus("Connection failed. Try leaving and rejoining the room.", true);
  };

  return peerConnection;
}

async function flushCandidates() {
  const connection = peerConnection;
  if (!connection?.remoteDescription) return;
  const candidates = pendingCandidates;
  pendingCandidates = [];
  for (const candidate of candidates) {
    await connection.addIceCandidate(candidate);
  }
}

async function handleSignal({ from, data }) {
  if (!data || !from) return;
  peerId = from;
  const connection = createPeerConnection();

  try {
    if (data.description?.type === "offer") {
      await connection.setRemoteDescription(data.description);
      await flushCandidates();
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      sendSignal({ description: connection.localDescription });
    } else if (data.description?.type === "answer") {
      await connection.setRemoteDescription(data.description);
      await flushCandidates();
    } else if (data.candidate) {
      if (connection.remoteDescription) {
        await connection.addIceCandidate(data.candidate);
      } else {
        pendingCandidates.push(data.candidate);
      }
    }
  } catch (error) {
    setStatus(`Call setup failed: ${error.message}`, true);
  }
}

async function startCall(peer) {
  peerId = peer.id;
  const connection = createPeerConnection();
  try {
    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    sendSignal({ description: connection.localDescription });
  } catch (error) {
    setStatus(`Could not start the call: ${error.message}`, true);
  }
}

function resetRoomState() {
  closePeerConnection();
  localStream?.getTracks().forEach((track) => track.stop());
  localStream = null;
  localVideo.srcObject = null;
  socket?.disconnect();
  socket = null;
  roomCode = null;
  playerMark = null;
  peerId = null;
  roomBadge.textContent = "Not in a room";
  playerBadge.textContent = "Join to play";
  micButton.innerHTML = '<span class="control-icon">🎙</span><span>Mute mic</span>';
  cameraButton.innerHTML = '<span class="control-icon">▣</span><span>Turn camera off</span>';
  setJoined(false);
  game = { board: Array(9).fill(null), turn: "X", winner: null };
  renderGame();
}

async function joinRoom() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus("Camera and microphone need a secure connection (HTTPS or localhost).", true);
    return;
  }

  const requestedRoom = roomInput.value.trim();
  const requestedName = nameInput.value.trim() || "Guest";
  if (!/^[a-zA-Z0-9_-]{3,20}$/.test(requestedRoom)) {
    setStatus("Room name must be 3–20 letters, numbers, dashes, or underscores.", true);
    roomInput.focus();
    return;
  }

  joinButton.disabled = true;
  setStatus("Requesting camera and microphone access…");
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    localVideo.srcObject = localStream;
    socket = io();

    socket.on("connect", () => {
      socket.emit("join-room", { room: requestedRoom, name: requestedName });
    });
    socket.on("room-joined", async ({ room, playerMark: mark, peer, game: initialGame }) => {
      roomCode = room;
      playerMark = mark;
      game = initialGame;
      roomBadge.textContent = `Room: ${room}`;
      playerBadge.textContent = `You are ${mark}`;
      setJoined(true);
      setStatus(peer ? "Connecting your call…" : "Room ready. Share the room name with a friend.");
      renderGame();
      if (peer) await startCall(peer);
    });
    socket.on("peer-joined", () => {
      peerId = null;
      setStatus("Your friend joined. Connecting…");
      renderGame();
    });
    socket.on("peer-left", () => {
      peerId = null;
      closePeerConnection();
      setStatus("Your friend left. You can wait here or share the room again.");
      renderGame();
    });
    socket.on("signal", handleSignal);
    socket.on("game-state", (nextGame) => {
      game = nextGame;
      renderGame();
    });
    socket.on("room-error", (message) => {
      setStatus(message, true);
      resetRoomState();
    });
    socket.on("connect_error", () => {
      setStatus("Could not reach the server. Please try again.", true);
      resetRoomState();
    });
  } catch (error) {
    localStream?.getTracks().forEach((track) => track.stop());
    localStream = null;
    localVideo.srcObject = null;
    joinButton.disabled = false;
    setStatus(`Couldn't access your camera or microphone: ${error.message}`, true);
  }
}

joinButton.addEventListener("click", joinRoom);
githubSignInButton.addEventListener("click", async () => {
  if (!supabaseClient) return;
  githubSignInButton.disabled = true;
  try {
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: "github",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        scopes: "read:user user:email",
      },
    });
    if (error) throw error;
  } catch (error) {
    githubSignInButton.disabled = false;
    setStatus(`GitHub sign-in failed: ${error.message}`, true);
  }
});
signOutButton.addEventListener("click", async () => {
  if (!supabaseClient) return;
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) setStatus(`Sign-out failed: ${error.message}`, true);
  } catch (error) {
    setStatus(`Sign-out failed: ${error.message}`, true);
  }
});
shareButton.addEventListener("click", async () => {
  if (!roomCode) return;
  const inviteUrl = new URL("/", window.location.origin);
  inviteUrl.searchParams.set("room", roomCode);
  const shareData = {
    title: "Join my AR 129 room",
    text: `Join my video, audio, and game room: ${roomCode}`,
    url: inviteUrl.toString(),
  };

  try {
    if (navigator.share) {
      await navigator.share(shareData);
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`);
      setStatus("Invite copied. Send it to your friend.");
    } else {
      window.prompt("Copy this invite link:", inviteUrl.toString());
    }
  } catch (error) {
    if (error.name !== "AbortError") setStatus(`Couldn't share the invite: ${error.message}`, true);
  }
});
leaveButton.addEventListener("click", () => {
  socket?.emit("leave-room");
  resetRoomState();
  setStatus("You left the room.");
});
micButton.addEventListener("click", () => {
  const track = localStream?.getAudioTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  micButton.innerHTML = track.enabled
    ? '<span class="control-icon">🎙</span><span>Mute mic</span>'
    : '<span class="control-icon">🔇</span><span>Unmute mic</span>';
});
cameraButton.addEventListener("click", () => {
  const track = localStream?.getVideoTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  cameraButton.innerHTML = track.enabled
    ? '<span class="control-icon">▣</span><span>Turn camera off</span>'
    : '<span class="control-icon">◻</span><span>Turn camera on</span>';
});
gameCells.forEach((cell) => {
  cell.addEventListener("click", () => {
    if (socket && roomCode) socket.emit("game-move", Number(cell.dataset.index));
  });
});
resetGameButton.addEventListener("click", () => {
  if (socket && roomCode) socket.emit("game-reset");
});
roomInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") joinRoom();
});

const invitedRoom = new URLSearchParams(window.location.search).get("room");
if (invitedRoom && /^[a-zA-Z0-9_-]{3,20}$/.test(invitedRoom)) roomInput.value = invitedRoom;

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  pendingInstallPrompt = event;
  installButton.hidden = false;
});
installButton.addEventListener("click", async () => {
  if (!pendingInstallPrompt) return;
  pendingInstallPrompt.prompt();
  await pendingInstallPrompt.userChoice;
  pendingInstallPrompt = null;
  installButton.hidden = true;
});
window.addEventListener("appinstalled", () => {
  installButton.hidden = true;
  setStatus("AR 129 is installed on your device.");
});
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js").catch((error) => {
      console.error("Service worker registration failed:", error);
    });
  });
}

renderGame();
initializeAuth();
