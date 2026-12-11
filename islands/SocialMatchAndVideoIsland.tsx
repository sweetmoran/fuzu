// islands/SocialMatchAndVideoIsland.tsx
import { useEffect, useRef, useState } from "preact/hooks";

interface MatchCandidate {
  id: number;
  email: string;
  age: number | null;
  educationLevel: string | null;
  build: string | null;
  preferences: string | null;
  photos: string[] | null;
  usdkBalance: number;
  distanceKm: number;
  compatibilityScore: number;
}

interface RentalProperty {
  id: number;
  title: string;
  nightlyRateUsdk: number;
  distanceKm: number;
}

interface ChatMessage {
  senderId: number;
  text: string;
  timestamp: string;
}

export default function SocialMatchAndVideoIsland({
  currentUserId,
  userLat = -0.7167,
  userLng = 36.4333,
}: {
  currentUserId: number;
  userLat?: number;
  userLng?: number;
}) {
  const [subTab, setSubTab] = useState<"match" | "chat" | "meet">("match");

  // --- MATCH TAB STATE ---
  const [candidates, setCandidates] = useState<MatchCandidate[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [radiusKm, setRadiusKm] = useState(50);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [matchedUser, setMatchedUser] = useState<MatchCandidate | null>(null);

  // --- WEBRTC VIDEO & CHAT STATE ---
  const [activePeerId, setActivePeerId] = useState<number | null>(null);
  const [callStatus, setCallStatus] = useState<"IDLE" | "CALLING" | "CONNECTED">("IDLE");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draftMsg, setDraftMsg] = useState("");
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  // --- MEET TAB (AIRBNB / GUEST RENTALS) STATE ---
  const [rentals, setRentals] = useState<RentalProperty[]>([]);
  const [nights, setNights] = useState(1);
  const [bookingStatus, setBookingStatus] = useState<string>("");

  // 1. Fetch PostGIS Ranked Match Candidates
  const fetchMatches = async () => {
    setLoadingMatches(true);
    try {
      const res = await fetch(
        `/api/social/match?lat=${userLat}&lng=${userLng}&radiusKm=${radiusKm}`
      );
      const data = await res.json();
      if (data.candidates) {
        setCandidates(data.candidates);
        setCurrentIdx(0);
      }
    } catch (err) {
      console.error("Failed to fetch PostGIS matches:", err);
    } finally {
      setLoadingMatches(false);
    }
  };

  // 2. Fetch PostGIS Ranked Rentals for Meet Tab
  const fetchRentals = async () => {
    try {
      const res = await fetch(`/api/social/meet?lat=${userLat}&lng=${userLng}`);
      const data = await res.json();
      if (data.rentals) {
        setRentals(data.rentals);
      }
    } catch (err) {
      console.error("Failed to fetch rentals:", err);
    }
  };

  useEffect(() => {
    fetchMatches();
    fetchRentals();
  }, [radiusKm]);

  // 3. Handle Left / Right Swipe Action
  const handleSwipe = async (direction: "LEFT" | "RIGHT") => {
    const candidate = candidates[currentIdx];
    if (!candidate) return;

    try {
      const res = await fetch("/api/social/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUserId: candidate.id,
          action: direction,
        }),
      });
      const result = await res.json();
      if (direction === "RIGHT" && result.isMutualMatch) {
        setMatchedUser(candidate);
        setActivePeerId(candidate.id);
      }
    } catch (err) {
      console.error("Swipe error:", err);
    }

    setCurrentIdx((prev) => prev + 1);
  };

  // 4. WebRTC Signaling Server (SSE Listener + POST Relay)
  useEffect(() => {
    if (!currentUserId) return;

    const evtSource = new EventSource(`/api/social/signal?userId=${currentUserId}`);

    evtSource.onmessage = async (event) => {
      try {
        const signal = JSON.parse(event.data);
        if (signal.targetUserId !== currentUserId) return;

        if (signal.type === "chat-message") {
          setMessages((prev) => [
            ...prev,
            {
              senderId: signal.senderId,
              text: signal.payload.text,
              timestamp: new Date().toLocaleTimeString(),
            },
          ]);
        } else if (signal.type === "offer") {
          setActivePeerId(signal.senderId);
          setSubTab("chat");
          await handleIncomingOffer(signal.senderId, signal.payload);
        } else if (signal.type === "answer" && pcRef.current) {
          await pcRef.current.setRemoteDescription(
            new RTCSessionDescription(signal.payload)
          );
          setCallStatus("CONNECTED");
        } else if (signal.type === "ice-candidate" && pcRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(signal.payload));
        }
      } catch (err) {
        console.error("Signaling parse error:", err);
      }
    };

    return () => {
      evtSource.close();
    };
  }, [currentUserId]);

  const sendSignal = async (targetUserId: number, type: string, payload: unknown) => {
    await fetch("/api/social/signal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        senderId: currentUserId,
        targetUserId,
        type,
        payload,
      }),
    });
  };

  const initPeerConnection = async (peerId: number) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
        setCallStatus("CONNECTED");
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal(peerId, "ice-candidate", event.candidate);
      }
    };

    pcRef.current = pc;
    return pc;
  };

  const startVideoCall = async () => {
    if (!activePeerId) return;
    setCallStatus("CALLING");
    const pc = await initPeerConnection(activePeerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await sendSignal(activePeerId, "offer", offer);
  };

  const handleIncomingOffer = async (
    peerId: number,
    offer: RTCSessionDescriptionInit
  ) => {
    const pc = await initPeerConnection(peerId);
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await sendSignal(peerId, "answer", answer);
    setCallStatus("CONNECTED");
  };

  const endVideoCall = () => {
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setCallStatus("IDLE");
  };

  const toggleAudio = () => {
    const audioTrack = localStreamRef.current?.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      setMicMuted(!audioTrack.enabled);
    }
  };

  const toggleVideo = () => {
    const videoTrack = localStreamRef.current?.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setCamOff(!videoTrack.enabled);
    }
  };

  const sendChatMessage = async () => {
    if (!draftMsg.trim() || !activePeerId) return;
    const text = draftMsg.trim();
    setDraftMsg("");
    setMessages((prev) => [
      ...prev,
      { senderId: currentUserId, text, timestamp: new Date().toLocaleTimeString() },
    ]);
    await sendSignal(activePeerId, "chat-message", { text });
  };

  // 5. Book Rental in USDK for Safe Date Meetup
  const bookRental = async (rentalId: number) => {
    setBookingStatus("Processing USDK escrow booking...");
    try {
      const res = await fetch("/api/social/meet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rentalId,
          nights,
          guestPartnerId: activePeerId,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setBookingStatus(`Confirmed! Escrow Tx: ${data.txHash?.slice(0, 14)}...`);
      } else {
        setBookingStatus(`Booking failed: ${data.error}`);
      }
    } catch (err) {
      setBookingStatus("Network error while booking rental.");
    }
  };

  const activeCandidate = candidates[currentIdx];

  return (
    <div class="bg-[#0f131a] text-gray-100 rounded-xl border border-gray-800 p-6">
      {/* Sub-navigation: Match | Chat | Meet */}
      <div class="flex flex-wrap items-center justify-between gap-4 border-b border-gray-800 pb-4 mb-6">
        <div class="flex gap-2">
          {(["match", "chat", "meet"] as const).map((tab) => (
            <button
              onClick={() => setSubTab(tab)}
              class={`px-5 py-2 rounded-lg text-sm font-bold uppercase tracking-wide transition ${
                subTab === tab
                  ? "bg-pink-600 text-white shadow-lg shadow-pink-600/20"
                  : "bg-gray-900 text-gray-400 hover:text-white"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div class="text-xs text-gray-400 flex items-center gap-3">
          <span>
            GPS: {userLat.toFixed(4)}, {userLng.toFixed(4)}
          </span>
          {activePeerId && (
            <span class="px-2.5 py-1 rounded bg-emerald-950 text-emerald-400 border border-emerald-800">
              Active Match ID: #{activePeerId}
            </span>
          )}
        </div>
      </div>

      {/* Mutual Match Banner */}
      {matchedUser && (
        <div class="mb-6 p-4 rounded-xl bg-gradient-to-r from-pink-900/50 to-indigo-900/50 border border-pink-500/40 flex items-center justify-between">
          <div>
            <p class="text-sm font-bold text-pink-300">
              It's a Mutual Match with {matchedUser.email}!
            </p>
            <p class="text-xs text-gray-300">
              Distance: {matchedUser.distanceKm.toFixed(1)} km away • Compatibility:{" "}
              {matchedUser.compatibilityScore}%
            </p>
          </div>
          <div class="flex gap-2">
            <button
              onClick={() => {
                setMatchedUser(null);
                setSubTab("chat");
              }}
              class="px-4 py-2 bg-pink-600 hover:bg-pink-500 rounded-lg text-xs font-bold"
            >
              Open Webcam & Chat
            </button>
            <button
              onClick={() => setMatchedUser(null)}
              class="px-3 py-2 bg-gray-800 rounded-lg text-xs"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* ================= 1. MATCH TAB (SWIPE CARDS) ================= */}
      {subTab === "match" && (
        <div class="max-w-md mx-auto">
          <div class="flex items-center justify-between mb-4">
            <label class="text-xs text-gray-400">
              Search Radius: <strong class="text-white">{radiusKm} km</strong>
            </label>
            <input
              type="range"
              min="5"
              max="250"
              value={radiusKm}
              onInput={(e) =>
                setRadiusKm(Number((e.target as HTMLInputElement).value))
              }
              class="w-44"
            />
          </div>

          {loadingMatches ? (
            <div class="h-96 flex items-center justify-center bg-gray-900 rounded-2xl border border-gray-800">
              <p class="text-sm text-gray-400 animate-pulse">
                Calculating PostGIS spatial compatibility...
              </p>
            </div>
          ) : activeCandidate ? (
            <div class="bg-[#151a23] rounded-2xl border border-gray-800 overflow-hidden shadow-xl">
              {/* Photo Banner */}
              <div class="relative h-72 bg-gray-900 flex items-center justify-center">
                {activeCandidate.photos && activeCandidate.photos.length > 0 ? (
                  <img
                    src={activeCandidate.photos[0]}
                    alt="Profile"
                    class="w-full h-full object-cover"
                  />
                ) : (
                  <div class="text-center p-6">
                    <div class="w-20 h-20 rounded-full bg-pink-600/20 border border-pink-500/40 mx-auto flex items-center justify-center text-2xl font-bold text-pink-400 mb-2">
                      {activeCandidate.email.slice(0, 2).toUpperCase()}
                    </div>
                    <p class="text-xs text-gray-500">Verified HisaFX Member</p>
                  </div>
                )}

                <span class="absolute top-3 right-3 px-3 py-1 rounded-full bg-black/75 text-xs font-bold text-emerald-400 border border-emerald-500/30">
                  {activeCandidate.compatibilityScore}% Match
                </span>
                <span class="absolute bottom-3 left-3 px-3 py-1 rounded-full bg-black/75 text-xs text-gray-200">
                  📍 {activeCandidate.distanceKm.toFixed(1)} km away
                </span>
              </div>

              {/* Profile Details */}
              <div class="p-5">
                <div class="flex items-baseline justify-between mb-2">
                  <h3 class="text-lg font-bold">
                    {activeCandidate.email.split("@")[0]},{" "}
                    <span class="text-gray-400 font-normal">
                      {activeCandidate.age || 25}
                    </span>
                  </h3>
                  <span class="text-xs font-semibold text-amber-400">
                    Wallet: {activeCandidate.usdkBalance.toLocaleString()} USDK
                  </span>
                </div>

                <div class="flex flex-wrap gap-2 my-3 text-xs">
                  {activeCandidate.educationLevel && (
                    <span class="px-2.5 py-1 rounded bg-gray-800 text-gray-300">
                      🎓 {activeCandidate.educationLevel}
                    </span>
                  )}
                  {activeCandidate.build && (
                    <span class="px-2.5 py-1 rounded bg-gray-800 text-gray-300 capitalize">
                      ✨ Build: {activeCandidate.build}
                    </span>
                  )}
                </div>

                {activeCandidate.preferences && (
                  <p class="text-xs text-gray-400 mb-5">
                    "{activeCandidate.preferences}"
                  </p>
                )}

                {/* Left / Right Swipe Controls */}
                <div class="grid grid-cols-2 gap-4">
                  <button
                    onClick={() => handleSwipe("LEFT")}
                    class="py-3 rounded-xl bg-gray-800 hover:bg-rose-950 hover:text-rose-400 border border-gray-700 font-bold text-sm transition"
                  >
                    ✕ PASS (LEFT)
                  </button>
                  <button
                    onClick={() => handleSwipe("RIGHT")}
                    class="py-3 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-sm shadow-lg shadow-pink-600/20 transition"
                  >
                    ♥ MATCH (RIGHT)
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div class="h-80 flex flex-col items-center justify-center bg-gray-900 rounded-2xl border border-gray-800 p-6 text-center">
              <p class="text-sm text-gray-300 mb-3">
                No more profiles within {radiusKm} km.
              </p>
              <button
                onClick={fetchMatches}
                class="px-4 py-2 bg-pink-600 rounded-lg text-xs font-bold"
              >
                Refresh Discovery
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================= 2. CHAT & WEBRTC VIDEO TAB ================= */}
      {subTab === "chat" && (
        <div class="grid lg:grid-cols-3 gap-6">
          {/* WebRTC Video Stage */}
          <div class="lg:col-span-2 bg-black rounded-xl border border-gray-800 p-4 flex flex-col justify-between">
            <div class="flex items-center justify-between mb-3">
              <div class="flex items-center gap-2">
                <span
                  class={`w-2.5 h-2.5 rounded-full ${
                    callStatus === "CONNECTED"
                      ? "bg-emerald-500 animate-pulse"
                      : callStatus === "CALLING"
                      ? "bg-amber-400 animate-ping"
                      : "bg-gray-600"
                  }`}
                />
                <span class="text-xs font-semibold uppercase text-gray-300">
                  WebRTC Video Status: {callStatus}
                </span>
              </div>

              <div class="flex items-center gap-2">
                <input
                  type="number"
                  placeholder="Match User ID"
                  value={activePeerId || ""}
                  onInput={(e) =>
                    setActivePeerId(Number((e.target as HTMLInputElement).value))
                  }
                  class="w-32 bg-gray-900 border border-gray-700 rounded px-2.5 py-1 text-xs"
                />
                {callStatus === "IDLE" ? (
                  <button
                    onClick={startVideoCall}
                    class="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 rounded text-xs font-bold"
                  >
                    Start Webcam Call
                  </button>
                ) : (
                  <button
                    onClick={endVideoCall}
                    class="px-3 py-1 bg-rose-600 hover:bg-rose-500 rounded text-xs font-bold"
                  >
                    End Call
                  </button>
                )}
              </div>
            </div>

            {/* Dual Video Feeds */}
            <div class="relative grid grid-cols-1 md:grid-cols-2 gap-3 h-80 bg-gray-950 rounded-lg overflow-hidden p-2">
              <div class="relative bg-gray-900 rounded-lg overflow-hidden flex items-center justify-center">
                <video
                  ref={remoteVideoRef}
                  autoplay
                  playsinline
                  class="w-full h-full object-cover"
                />
                <span class="absolute bottom-2 left-2 px-2 py-0.5 bg-black/70 text-[11px] rounded">
                  Match Webcam
                </span>
              </div>
              <div class="relative bg-gray-900 rounded-lg overflow-hidden flex items-center justify-center">
                <video
                  ref={localVideoRef}
                  autoplay
                  muted
                  playsinline
                  class="w-full h-full object-cover"
                />
                <span class="absolute bottom-2 left-2 px-2 py-0.5 bg-black/70 text-[11px] rounded">
                  Your Webcam
                </span>
              </div>
            </div>

            {/* Media Controls */}
            <div class="flex justify-center gap-3 mt-4">
              <button
                onClick={toggleAudio}
                class={`px-4 py-1.5 rounded text-xs font-semibold ${
                  micMuted ? "bg-rose-600" : "bg-gray-800 hover:bg-gray-700"
                }`}
              >
                {micMuted ? "Unmute Mic" : "Mute Mic"}
              </button>
              <button
                onClick={toggleVideo}
                class={`px-4 py-1.5 rounded text-xs font-semibold ${
                  camOff ? "bg-rose-600" : "bg-gray-800 hover:bg-gray-700"
                }`}
              >
                {camOff ? "Turn Camera On" : "Turn Camera Off"}
              </button>
            </div>
          </div>

          {/* Real-Time Text Chat Panel */}
          <div class="bg-[#151a23] rounded-xl border border-gray-800 p-4 flex flex-col h-[460px]">
            <h3 class="text-sm font-bold border-b border-gray-800 pb-2 mb-3">
              Encrypted Match Chat
            </h3>

            <div class="flex-1 overflow-y-auto space-y-2 pr-1">
              {messages.length === 0 ? (
                <p class="text-xs text-gray-500 text-center mt-12">
                  Send a message or start a webcam call with your match.
                </p>
              ) : (
                messages.map((m, idx) => (
                  <div
                    key={idx}
                    class={`p-2.5 rounded-lg text-xs max-w-[85%] ${
                      m.senderId === currentUserId
                        ? "bg-pink-600 text-white ml-auto"
                        : "bg-gray-800 text-gray-200"
                    }`}
                  >
                    <p>{m.text}</p>
                    <span class="block text-[10px] opacity-70 mt-1">
                      {m.timestamp}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div class="flex gap-2 mt-3 pt-2 border-t border-gray-800">
              <input
                type="text"
                value={draftMsg}
                onInput={(e) =>
                  setDraftMsg((e.target as HTMLInputElement).value)
                }
                onKeyDown={(e) => e.key === "Enter" && sendChatMessage()}
                placeholder="Type a message..."
                class="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-xs"
              />
              <button
                onClick={sendChatMessage}
                class="px-4 py-2 bg-pink-600 hover:bg-pink-500 rounded-lg text-xs font-bold"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= 3. MEET TAB (AIRBNB / GUEST RENTALS) ================= */}
      {subTab === "meet" && (
        <div>
          <div class="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <h3 class="text-lg font-bold">
                Verified Guest Rentals & AirBnB Date Venues
              </h3>
              <p class="text-xs text-gray-400">
                Sorted by PostGIS distance from your location • Paid securely in
                USDK escrow
              </p>
            </div>
            <div class="flex items-center gap-2">
              <label class="text-xs text-gray-400">Duration (Nights):</label>
              <input
                type="number"
                min="1"
                max="30"
                value={nights}
                onInput={(e) =>
                  setNights(Math.max(1, Number((e.target as HTMLInputElement).value)))
                }
                class="w-20 bg-gray-900 border border-gray-700 rounded px-2.5 py-1 text-xs"
              />
            </div>
          </div>

          {bookingStatus && (
            <div class="mb-4 p-3 rounded-lg bg-blue-950/60 border border-blue-700 text-xs text-blue-300">
              {bookingStatus}
            </div>
          )}

          <div class="grid md:grid-cols-3 gap-4">
            {rentals.length === 0 ? (
              <div class="col-span-3 p-8 text-center bg-gray-900 rounded-xl border border-gray-800 text-xs text-gray-400">
                No verified guest properties listed nearby yet.
              </div>
            ) : (
              rentals.map((r) => (
                <div
                  key={r.id}
                  class="bg-[#151a23] p-4 rounded-xl border border-gray-800 flex flex-col justify-between"
                >
                  <div>
                    <div class="flex justify-between items-start mb-2">
                      <h4 class="font-bold text-sm">{r.title}</h4>
                      <span class="text-xs px-2 py-0.5 rounded bg-gray-800 text-emerald-400">
                        {r.distanceKm.toFixed(1)} km
                      </span>
                    </div>
                    <p class="text-xs text-gray-400 mb-4">
                      Rate: <strong class="text-white">{r.nightlyRateUsdk} USDK</strong> / night
                    </p>
                  </div>
                  <button
                    onClick={() => bookRental(r.id)}
                    class="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-xs font-bold"
                  >
                    Book Date Venue ({(r.nightlyRateUsdk * nights).toFixed(2)} USDK)
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
