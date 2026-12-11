import { define } from "@/fresh_define.ts";
// ----------------------------------------------------------------------------
export const handler = define.handlers({
  // GET: Server-Sent Events (SSE) stream for incoming WebRTC offers, answers, ICE candidates & chat
  GET(ctx) { const req = ctx.req;
    const user = ctx.state.user as { id: number } | undefined;
    if (!user) {
      return new Response("Unauthorized", { status: 401 });
    }

    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId");
    if (!roomId) {
      return new Response("roomId query parameter required", { status: 400 });
    }

    const channel = new BroadcastChannel(`hisafx-webrtc-${roomId}`);
    const encoder = new TextEncoder();

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "CONNECTED", roomId, userId: user.id })}\n\n`));

        channel.onmessage = (event) => {
          const msg = event.data;
          // Do not echo sender's own signaling packets back to sender
          if (msg.senderId !== user.id) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(msg)}\n\n`));
          }
        };
      },
      cancel() {
        channel.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      },
    });
  },

  // POST: Relay WebRTC SDP Offer/Answer, ICE Candidate, or Encrypted Text Message
  async POST(ctx) { const req = ctx.req;
    const user = ctx.state.user as { id: number } | undefined;
    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { roomId, type, payload } = await req.json();
    // type: "offer" | "answer" | "ice-candidate" | "chat-message" | "hangup"
    if (!roomId || !type) {
      return Response.json({ error: "roomId and type are required" }, { status: 400 });
    }

    const channel = new BroadcastChannel(`hisafx-webrtc-${roomId}`);
    channel.postMessage({
      senderId: user.id,
      roomId,
      type,
      payload,
      timestamp: Date.now(),
    });
    channel.close();

    return Response.json({ relayed: true, type, roomId });
  },
};

// ----------------------------------------------------------------------------



