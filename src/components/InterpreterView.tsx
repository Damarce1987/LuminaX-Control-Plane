import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, AlertCircle } from "lucide-react";

interface InterpreterViewProps {
  hasGeminiKey: boolean;
}

const LANGUAGES = [
  { code: "en", label: "Inglés (English)" },
  { code: "es", label: "Español (Spanish)" },
  { code: "pt", label: "Portugués (Português)" },
  { code: "fr", label: "Francés (Français)" },
  { code: "de", label: "Alemán (Deutsch)" },
  { code: "it", label: "Italiano (Italiano)" },
  { code: "zh", label: "Chino (中文)" },
  { code: "ja", label: "Japonés (日本語)" },
  { code: "ko", label: "Coreano (한국어)" },
];

const VOICES = [
  { id: "", label: "Espejar voz del hablante" },
  { id: "Kore", label: "Kore" },
  { id: "Puck", label: "Puck" },
  { id: "Charon", label: "Charon" },
  { id: "Fenrir", label: "Fenrir" },
  { id: "Zephyr", label: "Zephyr" },
];

function pcmFloatToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToPcmFloat(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export default function InterpreterView({ hasGeminiKey }: InterpreterViewProps) {
  const [targetLang, setTargetLang] = useState("en");
  const [voice, setVoice] = useState("");
  const [active, setActive] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inputLines, setInputLines] = useState<string[]>([]);
  const [outputLines, setOutputLines] = useState<string[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);

  const stopSession = () => {
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      void outputCtxRef.current.close();
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    nextStartTimeRef.current = 0;
    setActive(false);
    setConnecting(false);
  };

  useEffect(() => {
    return () => {
      stopSession();
    };
  }, []);

  const schedulePlayback = (base64Audio: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    const pcm = base64ToPcmFloat(base64Audio);
    const buffer = ctx.createBuffer(1, pcm.length, 24000);
    buffer.getChannelData(0).set(pcm);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
  };

  const startSession = async () => {
    setError(null);
    setConnecting(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const params = new URLSearchParams({ target: targetLang });
      if (voice) params.set("voice", voice);
      const ws = new WebSocket(`${protocol}//${window.location.host}/live-translate?${params.toString()}`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            ready?: boolean;
            error?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            audio?: string;
            closed?: boolean;
          };

          if (msg.error) {
            setError(msg.error);
            stopSession();
            return;
          }
          if (msg.ready) {
            setConnecting(false);
            setActive(true);
            const source = inputCtx.createMediaStreamSource(stream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;
            source.connect(processor);
            processor.connect(inputCtx.destination);
            processor.onaudioprocess = (e) => {
              if (ws.readyState !== WebSocket.OPEN) return;
              const base64 = pcmFloatToBase64(e.inputBuffer.getChannelData(0));
              ws.send(JSON.stringify({ audio: base64 }));
            };
          }
          if (msg.inputTranscript) {
            setInputLines((prev) => [...prev.slice(-19), msg.inputTranscript!]);
          }
          if (msg.outputTranscript) {
            setOutputLines((prev) => [...prev.slice(-19), msg.outputTranscript!]);
          }
          if (msg.audio) {
            schedulePlayback(msg.audio);
          }
          if (msg.closed) {
            stopSession();
          }
        } catch {
          // ignore invalid packet
        }
      };

      ws.onerror = () => {
        setError("No se pudo establecer la conexión WebSocket con el puente de traducción en vivo.");
        stopSession();
      };

      ws.onclose = () => {
        stopSession();
      };
    } catch (err) {
      setError(
        err instanceof Error
          ? `No se pudo acceder al micrófono: ${err.message}`
          : "No se pudo iniciar la captura de audio.",
      );
      stopSession();
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Intérprete de voz en tiempo real
        </h1>
        <p className="text-sm text-slate-400">
          Traduce reuniones técnicas, presentaciones de la ANM y conversaciones con inversionistas
          internacionales de voz a voz (entrada 16 kHz PCM, salida 24 kHz PCM).
        </p>
      </div>

      {!hasGeminiKey && (
        <div className="border border-amber-500/30 bg-amber-950/20 rounded-lg p-4 flex items-start gap-3 text-sm text-amber-200">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p>
            No se detectó una clave <span className="font-mono">GEMINI_API_KEY</span> en{" "}
            <span className="font-medium">Settings &gt; Secrets</span>. Agrega tu clave para
            activar la traducción en vivo.
          </p>
        </div>
      )}

      {/* Controls */}
      <section className="border border-[#1e2633] bg-[#0f141c] rounded-lg p-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="grid sm:grid-cols-2 gap-4 flex-1 max-w-xl">
            <div className="space-y-1.5">
              <label htmlFor="target-lang" className="block text-xs text-slate-400">
                Idioma de salida
              </label>
              <select
                id="target-lang"
                value={targetLang}
                disabled={active || connecting}
                onChange={(e) => setTargetLang(e.target.value)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm text-slate-200 disabled:opacity-50"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="voice-select" className="block text-xs text-slate-400">
                Voz de interpretación
              </label>
              <select
                id="voice-select"
                value={voice}
                disabled={active || connecting}
                onChange={(e) => setVoice(e.target.value)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm text-slate-200 disabled:opacity-50"
              >
                {VOICES.map((v) => (
                  <option key={v.id || "mirror"} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {(inputLines.length > 0 || outputLines.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setInputLines([]);
                  setOutputLines([]);
                }}
                className="px-3.5 py-2.5 text-xs font-medium text-slate-300 border border-[#2a3446] rounded-md hover:bg-[#1a2230] transition-colors cursor-pointer"
              >
                Limpiar transcripción
              </button>
            )}
            {active || connecting ? (
              <button
                type="button"
                onClick={stopSession}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-rose-600 text-white rounded-md hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MicOff className="w-4 h-4" />
                <span>Detener sesión</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startSession}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                <span>Iniciar intérprete</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-[#1e2633] flex items-center justify-between text-xs text-slate-400">
          <span>
            Estado:{" "}
            <strong
              className={
                active ? "text-emerald-400" : connecting ? "text-amber-400" : "text-slate-300"
              }
            >
              {active
                ? "Conectado (transmitiendo audio)"
                : connecting
                  ? "Estableciendo puente WebSocket..."
                  : "En espera"}
            </strong>
          </span>
          <span className="font-mono text-slate-500">gemini-4-live-translate · v1beta</span>
        </div>
      </section>

      {error && (
        <div className="border border-rose-500/30 bg-rose-950/20 rounded-lg p-4 flex items-start gap-3 text-sm text-rose-300">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <p>{error}</p>
        </div>
      )}

      {/* Transcript Split */}
      <div className="grid md:grid-cols-2 gap-6 items-stretch">
        <section className="border border-[#1e2633] bg-[#0f141c] rounded-lg p-5 min-h-[260px] flex flex-col">
          <h2 className="text-xs font-medium text-slate-400 pb-3 border-b border-[#1e2633]">
            Audio de entrada (transcripción original)
          </h2>
          <div className="flex-1 pt-4 space-y-2 text-sm text-slate-200 leading-relaxed">
            {inputLines.length === 0 ? (
              <p className="text-slate-500">Habla por tu micrófono para ver la transcripción aquí.</p>
            ) : (
              inputLines.map((line, i) => <p key={i}>{line}</p>)
            )}
          </div>
        </section>

        <section className="border border-[#1e2633] bg-[#0f141c] rounded-lg p-5 min-h-[260px] flex flex-col">
          <h2 className="text-xs font-medium text-amber-400 pb-3 border-b border-[#1e2633]">
            Traducción en vivo ({LANGUAGES.find((l) => l.code === targetLang)?.label})
          </h2>
          <div className="flex-1 pt-4 space-y-2 text-sm text-slate-100 leading-relaxed">
            {outputLines.length === 0 ? (
              <p className="text-slate-500">
                La traducción de voz se reproducirá automáticamente y aparecerá en texto aquí.
              </p>
            ) : (
              outputLines.map((line, i) => <p key={i}>{line}</p>)
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
