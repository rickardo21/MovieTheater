import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import Modal from "./Modal";
import { apiGet, type StreamInfo } from "../lib/api";
import { findProgress, removeProgress, saveProgress, type SavedTitle } from "../lib/store";

export interface PlayTarget extends SavedTitle {
  season?: number;
  episode?: number;
  label?: string;
}

const SEEK_SECONDS = 10;
const SAVE_EVERY_MS = 5000;

interface PlayerProps {
  target: PlayTarget;
  onNext?: () => void;
}

function Player({ target, onNext }: PlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastSave = useRef(0);
  const nextRef = useRef(onNext);
  nextRef.current = onNext;

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [debug, setDebug] = useState("");
  const [streamUrl, setStreamUrl] = useState("");
  const [copied, setCopied] = useState(false);

  // Copia l'indirizzo della playlist per aprirlo in un altro lettore (VLC, Infuse, ...)
  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(streamUrl);
      setCopied(true);
    } catch {
      const input = document.getElementById("stream-url") as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }
  };

  // Mostra a schermo perché Safari rifiuta il video (codice errore del lettore nativo)
  const handleVideoError = () => {
    const err = videoRef.current?.error;
    if (!err) return;
    const names: Record<number, string> = { 1: "annullato", 2: "rete", 3: "decodifica", 4: "sorgente non supportata o rifiutata (403?)" };
    setDebug((d) => `${d}\nErrore video ${err.code}: ${names[err.code] ?? ""} ${err.message || ""}`.trim());
    setStatus("error");
    setMessage("Safari non riesce a caricare il video.");
  };

  const { type, id, season, episode } = target;
  const streamPath =
    type === "tv" && season !== undefined && episode !== undefined
      ? `/api/vixsrc/tv/${id}/${season}/${episode}`
      : `/api/vixsrc/movie/${id}`;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let hls: Hls | null = null;
    let cancelled = false;
    setStatus("loading");

    apiGet<StreamInfo>(streamPath)
      .then((data) => {
        if (cancelled) return;
        setStreamUrl(data.masterUrl);
        setCopied(false);
        if (video.canPlayType("application/vnd.apple.mpegurl")) {
          // Su iPhone si preferisce il lettore nativo di Safari: non ha i limiti del browser sulle richieste
          setDebug(`Sorgente: ${new URL(data.masterUrl).host}`);
          video.src = data.masterUrl;
          setStatus("ready");
          video.play().catch(() => undefined);
        } else if (Hls.isSupported()) {
          hls = new Hls();
          hls.loadSource(data.masterUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (cancelled) return;
            setStatus("ready");
            video.play().catch(() => undefined);
          });
          hls.on(Hls.Events.ERROR, (_e, err) => {
            if (err.fatal && !cancelled) {
              setStatus("error");
              setMessage("La riproduzione si è interrotta.");
            }
          });
        } else {
          setStatus("error");
          setMessage("Questo dispositivo non supporta lo streaming.");
        }
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setStatus("error");
        setMessage(e instanceof Error ? e.message : "Sorgente non disponibile.");
      });

    return () => {
      cancelled = true;
      hls?.destroy();
    };
  }, [streamPath, attempt]);

  const persist = () => {
    const video = videoRef.current;
    if (!video || !video.duration || video.currentTime < 5) return;
    saveProgress({
      type,
      id,
      title: target.title,
      poster: target.poster,
      backdrop: target.backdrop,
      season,
      episode,
      position: video.currentTime,
      duration: video.duration,
      updatedAt: Date.now(),
    });
  };

  const handleTimeUpdate = () => {
    const now = Date.now();
    if (now - lastSave.current < SAVE_EVERY_MS) return;
    lastSave.current = now;
    persist();
  };

  // Riprende da dove eri arrivato, se mancano ancora più di 30 secondi alla fine
  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    const saved = findProgress(type, id, season, episode);
    if (saved && saved.position > 10 && saved.position < video.duration - 30) {
      video.currentTime = saved.position;
    }
  };

  const handleEnded = () => {
    if (nextRef.current) {
      nextRef.current();
    } else {
      removeProgress(type, id);
    }
  };

  const seek = (delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + delta));
  };

  return (
    <>
      <div className="player">
        <video
          ref={videoRef}
          playsInline
          controls
          onTimeUpdate={handleTimeUpdate}
          onPause={persist}
          onLoadedMetadata={handleLoadedMetadata}
          onEnded={handleEnded}
          onError={handleVideoError}
        />
        {/* Gli elementi restano sempre nella pagina e si nascondono: niente creazioni e rimozioni mentre il video parte */}
        <div className="player-overlay" hidden={status === "ready"}>
          <span className="spinner" hidden={status !== "loading"} aria-label="Caricamento" />
          <div className="player-error" hidden={status !== "error"}>
            <p>{message}</p>
            <button type="button" className="pill" onClick={() => setAttempt((n) => n + 1)}>
              Riprova
            </button>
          </div>
        </div>
      </div>
      {debug && <pre className="player-debug">{debug}</pre>}
      {streamUrl && (
        <div className="stream-url">
          <input id="stream-url" readOnly value={streamUrl} aria-label="Indirizzo della playlist" onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="pill" onClick={copyUrl}>
            {copied ? "Copiato" : "Copia indirizzo"}
          </button>
        </div>
      )}
      <div className="player-controls">
        <button type="button" className="pill" onClick={() => seek(-SEEK_SECONDS)}>
          −{SEEK_SECONDS} s
        </button>
        <button type="button" className="pill" onClick={() => seek(SEEK_SECONDS)}>
          +{SEEK_SECONDS} s
        </button>
        {onNext && (
          <button type="button" className="pill pill-primary" onClick={onNext}>
            Episodio successivo
          </button>
        )}
      </div>
    </>
  );
}

interface PlayerPopupProps {
  target: PlayTarget | null;
  onClose: () => void;
  onNext?: () => void;
}

// Il video si apre in una schermata modale con un modo chiaro per uscire
export default function PlayerPopup({ target, onClose, onNext }: PlayerPopupProps) {
  return (
    <Modal open={target !== null} title={target?.title ?? ""} subtitle={target?.label} onClose={onClose}>
      {target && (
        <Player key={`${target.type}-${target.id}-${target.season ?? 0}-${target.episode ?? 0}`} target={target} onNext={onNext} />
      )}
    </Modal>
  );
}
