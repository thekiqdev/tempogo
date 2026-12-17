/**
 * L3 — publicar câmara via WHIP (WebRTC-HTTP Ingestion Protocol).
 * Compatível com MediaMTX (`/.../whip`).
 */

export type WhipSession = {
  pc: RTCPeerConnection;
  resourceUrl: string | null;
};

function waitIceComplete(pc: RTCPeerConnection, timeoutMs = 4000): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    pc.addEventListener("icegatheringstatechange", onChange);
    window.setTimeout(done, timeoutMs);
  });
}

export async function startWhipPublish(
  stream: MediaStream,
  whipUrl: string,
): Promise<WhipSession> {
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
  });
  for (const track of stream.getTracks()) {
    if (track.kind === "video") {
      const transceiver = pc.addTransceiver(track, { direction: "sendonly" });
      // OpenCV/worker lê melhor H264 via RTSP do que VP8 (WHIP default no Chrome).
      const caps = RTCRtpSender.getCapabilities?.("video");
      if (caps?.codecs?.length && typeof transceiver.setCodecPreferences === "function") {
        const prefer = (m: string) =>
          caps.codecs.filter((c) => c.mimeType.toLowerCase() === m);
        const ordered = [
          ...prefer("video/h264"),
          ...prefer("video/vp8"),
          ...caps.codecs.filter(
            (c) => !["video/h264", "video/vp8"].includes(c.mimeType.toLowerCase()),
          ),
        ];
        if (ordered.length) transceiver.setCodecPreferences(ordered);
      }
    } else {
      pc.addTrack(track, stream);
    }
  }
  const offer = await pc.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
  await pc.setLocalDescription(offer);
  await waitIceComplete(pc);

  const sdp = pc.localDescription?.sdp;
  if (!sdp) {
    pc.close();
    throw new Error("Falha ao criar oferta WebRTC (SDP vazio)");
  }

  const res = await fetch(whipUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/sdp",
      Accept: "application/sdp",
    },
    body: sdp,
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    pc.close();
    throw new Error(
      `WHIP falhou (${res.status}): ${body.trim().slice(0, 180) || res.statusText}`,
    );
  }
  const answer = await res.text();
  const location = res.headers.get("Location");
  let resourceUrl: string | null = null;
  if (location) {
    try {
      resourceUrl = new URL(location, whipUrl).toString();
    } catch {
      resourceUrl = location;
    }
  }
  await pc.setRemoteDescription({ type: "answer", sdp: answer });
  return { pc, resourceUrl };
}

export async function stopWhipPublish(session: WhipSession | null): Promise<void> {
  if (!session) return;
  try {
    if (session.resourceUrl) {
      await fetch(session.resourceUrl, {
        method: "DELETE",
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined);
    }
  } finally {
    try {
      session.pc.close();
    } catch {
      /* ignore */
    }
  }
}
