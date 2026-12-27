import { useEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import {
  Layers,
  Globe,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Download,
  Square,
  Play,
} from "lucide-react";

interface StudioViewProps {
  hasGeminiKey: boolean;
}

interface ParsedLayer {
  id: string;
  label: string;
  visible: boolean;
  index: number;
}

interface EditableTextNode {
  index: number;
  value: string;
}

function sanitizeSvg(raw: string): string {
  return DOMPurify.sanitize(raw, {
    USE_PROFILES: { svg: true },
    FORBID_TAGS: ["script", "foreignObject"],
    FORBID_ATTR: ["onload", "onerror", "onclick", "onmouseover"],
  });
}

export default function StudioView({ hasGeminiKey }: StudioViewProps) {
  const [subTab, setSubTab] = useState<"layers" | "world">("layers");

  // Layered SVG state (Nano Banana 3)
  const [layerPrompt, setLayerPrompt] = useState(
    "Diagrama técnico minimalista en vista transversal de un yacimiento mineral andino con 4 capas separadas: superficie topográfica, roca caja, veta mineral de cobre y cuarzo, y etiquetas tipográficas limpias en español.",
  );
  const [layerLoading, setLayerLoading] = useState(false);
  const [layerError, setLayerError] = useState<string | null>(null);
  const [svgDocString, setSvgDocString] = useState<string>("");
  const [layers, setLayers] = useState<ParsedLayer[]>([]);
  const [textNodes, setTextNodes] = useState<EditableTextNode[]>([]);
  const [accentColor, setAccentColor] = useState("#d97706");

  // Genie 4 World state
  const [worldPrompt, setWorldPrompt] = useState(
    "First-person POV aerial survey drone gliding steadily forward across an Andean mountain mineral concession at sunrise, exposed copper-stained rock strata and gravel access road below, natural wind and subtle rotor acoustics, no camera cuts.",
  );
  const [worldSteerText, setWorldSteerText] = useState(
    "Reveal a sunlit quartz and chalcopyrite outcrop ridge ahead",
  );
  const [worldStatus, setWorldStatus] = useState<"idle" | "connecting" | "live">("idle");
  const [worldError, setWorldError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const genieHandleRef = useRef<{
    stop: () => Promise<void>;
    sendKey: (action: "key_down" | "key_up", input: string) => void;
    steerWorld: (text: string) => Promise<void>;
  } | null>(null);

  const parseSvgMetadata = (cleanSvg: string) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(cleanSvg, "image/svg+xml");
    const svg = doc.querySelector("svg");
    if (!svg) return;

    const groups = Array.from(svg.querySelectorAll(":scope > g"));
    setLayers(
      groups.map((g, i) => ({
        id: g.getAttribute("id") || `layer-${i + 1}`,
        label: g.getAttribute("id") || g.getAttribute("inkscape:label") || `Capa ${i + 1}`,
        visible: g.getAttribute("visibility") !== "hidden" && g.getAttribute("display") !== "none",
        index: i,
      })),
    );

    const texts = Array.from(svg.querySelectorAll("text"));
    setTextNodes(texts.map((t, i) => ({ index: i, value: t.textContent ?? "" })));
  };

  const handleGenerateLayers = async () => {
    setLayerLoading(true);
    setLayerError(null);
    try {
      const res = await fetch("/api/layers/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: layerPrompt }),
      });
      const data = (await res.json()) as { svg?: string; message?: string };
      if (!res.ok) {
        setLayerError(data.message ?? `Error HTTP ${res.status}`);
        return;
      }
      if (data.svg) {
        const clean = sanitizeSvg(data.svg);
        setSvgDocString(clean);
        parseSvgMetadata(clean);
      }
    } catch (err) {
      setLayerError(err instanceof Error ? err.message : "Error de red al generar capas SVG.");
    } finally {
      setLayerLoading(false);
    }
  };

  const mutateSvg = (fn: (svg: SVGSVGElement) => void) => {
    if (!svgDocString) return;
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgDocString, "image/svg+xml");
    const svg = doc.querySelector("svg");
    if (!svg) return;
    fn(svg);
    const serialized = sanitizeSvg(new XMLSerializer().serializeToString(svg));
    setSvgDocString(serialized);
    parseSvgMetadata(serialized);
  };

  const toggleLayer = (idx: number) => {
    mutateSvg((svg) => {
      const groups = Array.from(svg.querySelectorAll(":scope > g"));
      const target = groups[idx];
      if (!target) return;
      const isHidden = target.getAttribute("visibility") === "hidden";
      if (isHidden) {
        target.removeAttribute("visibility");
      } else {
        target.setAttribute("visibility", "hidden");
      }
    });
  };

  const moveLayer = (idx: number, dir: -1 | 1) => {
    mutateSvg((svg) => {
      const groups = Array.from(svg.querySelectorAll(":scope > g"));
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= groups.length) return;
      const target = groups[idx];
      const sibling = groups[nextIdx];
      if (dir === -1) {
        svg.insertBefore(target, sibling);
      } else {
        svg.insertBefore(sibling, target);
      }
    });
  };

  const updateTextNode = (idx: number, value: string) => {
    mutateSvg((svg) => {
      const texts = Array.from(svg.querySelectorAll("text"));
      if (texts[idx]) texts[idx].textContent = value;
    });
  };

  const applyAccentToActiveShapes = () => {
    mutateSvg((svg) => {
      const shapes = Array.from(svg.querySelectorAll("path, rect, circle, polygon"));
      shapes.forEach((el, i) => {
        if (i % 3 === 0 && el.getAttribute("fill") !== "none") {
          el.setAttribute("fill", accentColor);
        }
      });
    });
  };

  const downloadSvg = () => {
    if (!svgDocString) return;
    const blob = new Blob([svgDocString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "luminax-schema.svg";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const stopWorld = async () => {
    const handle = genieHandleRef.current;
    genieHandleRef.current = null;
    if (handle) {
      await handle.stop();
    }
    setWorldStatus("idle");
  };

  useEffect(() => {
    return () => {
      if (genieHandleRef.current) {
        void genieHandleRef.current.stop();
        genieHandleRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (worldStatus !== "live") return;
    const keyMap: Record<string, string> = {
      KeyW: "key_w",
      KeyA: "key_a",
      KeyS: "key_s",
      KeyD: "key_d",
      ArrowUp: "arrow_up",
      ArrowDown: "arrow_down",
      ArrowLeft: "arrow_left",
      ArrowRight: "arrow_right",
    };

    const onDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const mapped = keyMap[e.code];
      if (mapped && genieHandleRef.current) {
        genieHandleRef.current.sendKey("key_down", mapped);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      const mapped = keyMap[e.code];
      if (mapped && genieHandleRef.current) {
        genieHandleRef.current.sendKey("key_up", mapped);
      }
    };
    const onBlur = () => {
      Object.values(keyMap).forEach((k) => genieHandleRef.current?.sendKey("key_up", k));
    };

    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [worldStatus]);

  const startWorld = async () => {
    setWorldError(null);
    setWorldStatus("connecting");

    try {
      const res = await fetch("/api/genie/session", { method: "POST" });
      const data = (await res.json()) as {
        interactionId?: string;
        authToken?: string;
        message?: string;
      };
      if (!res.ok || !data.interactionId || !data.authToken) {
        setWorldError(data.message ?? `Error HTTP ${res.status} al crear sesión Genie 4.`);
        setWorldStatus("idle");
        return;
      }

      // Dynamic import so @google/genai WebRTC helper loads only when user activates Genie 4
      const { GoogleGenAI } = await import("@google/genai");
      const clientAi = new GoogleGenAI({
        apiKey: data.authToken,
        apiVersion: "v1beta",
      });

      const session = await (
        clientAi.interactions as unknown as {
          connect: (
            id: string,
            opts: { transport: string },
          ) => Promise<{
            transport: { setVideoElement: (el: HTMLVideoElement) => void };
            receive: () => AsyncIterable<{ event_type?: string; error?: { message?: string } }>;
            send: (payload: unknown) => Promise<void>;
            complete: () => Promise<void>;
            detach: () => void;
          }>;
        }
      ).connect(data.interactionId, { transport: "webrtc" });

      if (videoRef.current) {
        session.transport.setVideoElement(videoRef.current);
      }

      const ended = (async () => {
        try {
          for await (const event of session.receive()) {
            if (event.event_type === "error") {
              setWorldError(event.error?.message ?? "Error en sesión Genie 4.");
            } else if (event.event_type === "interaction.completed") {
              setWorldStatus("idle");
            }
          }
        } catch (err) {
          setWorldError(err instanceof Error ? err.message : String(err));
        }
      })();

      await session.send({
        event_type: "world_setup",
        world_prompt: { text: worldPrompt },
      });

      let cooldownUntil = 0;
      genieHandleRef.current = {
        sendKey: (action, input) => {
          void session.send({ event_type: "user_action", action, input });
        },
        steerWorld: async (text) => {
          if (Date.now() < cooldownUntil) return;
          cooldownUntil = Date.now() + 2000;
          for (let i = 0; i < 10; i++) {
            await session.send(text);
            await new Promise((r) => setTimeout(r, 150));
          }
        },
        stop: async () => {
          try {
            await session.complete();
            await ended;
          } catch {
            session.detach();
          }
        },
      };

      setWorldStatus("live");
    } catch (err) {
      setWorldError(
        err instanceof Error ? err.message : "No fue posible iniciar la simulación Genie 4.",
      );
      setWorldStatus("idle");
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Estudio avanzado de visualización y simulación
        </h1>
        <p className="text-sm text-slate-400">
          Esquemas SVG editables por capas (Nano Banana 3) y exploración interactiva de terreno
          (Genie 4). Ambas funciones requieren una clave de API con facturación habilitada.
        </p>
      </div>

      {/* Paid Key Notice */}
      <div className="border border-amber-500/30 bg-amber-950/20 rounded-lg p-4 flex items-start gap-3 text-sm text-amber-200">
        <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p>
          Omitiste la configuración de clave de pago en el paso inicial. Cuando desees activar{" "}
          <span className="font-mono">gemini-nano-banana-3</span> o{" "}
          <span className="font-mono">models/genie-4</span>, selecciona una clave con facturación en{" "}
          <span className="font-medium">Settings &gt; Secrets</span>.
          {!hasGeminiKey ? " Actualmente no hay ninguna clave configurada." : ""}
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#0f141c] border border-[#1e2633] rounded-md w-fit">
        <button
          type="button"
          onClick={() => setSubTab("layers")}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
            subTab === "layers" ? "bg-[#1e2633] text-slate-100" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Capas SVG editables</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab("world")}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
            subTab === "world" ? "bg-[#1e2633] text-slate-100" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          <span>Simulador de concesión (Genie 4)</span>
        </button>
      </div>

      {subTab === "layers" ? (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-5 border border-[#1e2633] bg-[#0f141c] rounded-lg p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-100">
                Generador de esquemas por capas
              </h2>
              <p className="text-xs text-slate-400">
                Genera SVG editable saneado con DOMPurify para alternar grupos{" "}
                <span className="font-mono">&lt;g&gt;</span>, reordenar capas, editar texto y
                exportar.
              </p>
            </div>

            <textarea
              value={layerPrompt}
              onChange={(e) => setLayerPrompt(e.target.value)}
              rows={5}
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] p-3 text-sm text-slate-200 focus:border-amber-500 focus:outline-none"
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleGenerateLayers}
                disabled={layerLoading || !layerPrompt.trim()}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 disabled:opacity-40 transition-colors cursor-pointer"
              >
                {layerLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Layers className="w-4 h-4" />
                )}
                <span>{layerLoading ? "Generando capas..." : "Generar SVG editable"}</span>
              </button>
              {svgDocString && (
                <button
                  type="button"
                  onClick={downloadSvg}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-200 border border-[#2a3446] rounded-md hover:bg-[#1a2230] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar</span>
                </button>
              )}
            </div>

            {layerError && (
              <div className="p-3 rounded border border-rose-500/30 bg-rose-950/20 text-xs text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{layerError}</span>
              </div>
            )}

            {layers.length > 0 && (
              <div className="pt-4 border-t border-[#1e2633] space-y-3">
                <h3 className="text-xs font-semibold text-slate-300">Capas detectadas</h3>
                <div className="space-y-1.5">
                  {layers.map((layer) => (
                    <div
                      key={`${layer.id}-${layer.index}`}
                      className="flex items-center justify-between px-3 py-2 rounded border border-[#1e2633] bg-[#090c10] text-xs"
                    >
                      <span className="font-mono text-slate-200 truncate">{layer.label}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveLayer(layer.index, -1)}
                          className="p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
                          aria-label="Mover capa abajo"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveLayer(layer.index, 1)}
                          className="p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
                          aria-label="Mover capa arriba"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleLayer(layer.index)}
                          className="p-1 text-slate-400 hover:text-amber-400 cursor-pointer"
                          aria-label="Alternar visibilidad"
                        >
                          {layer.visible ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <label htmlFor="accent-picker" className="text-xs text-slate-400">
                    Color de acento:
                  </label>
                  <input
                    id="accent-picker"
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="w-7 h-7 rounded border border-[#2a3446] bg-transparent cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={applyAccentToActiveShapes}
                    className="px-2.5 py-1 text-xs border border-[#2a3446] rounded text-slate-200 hover:bg-[#1a2230] cursor-pointer"
                  >
                    Aplicar paleta
                  </button>
                </div>
              </div>
            )}

            {textNodes.length > 0 && (
              <div className="pt-4 border-t border-[#1e2633] space-y-2">
                <h3 className="text-xs font-semibold text-slate-300">Etiquetas editables</h3>
                {textNodes.map((t) => (
                  <input
                    key={t.index}
                    type="text"
                    value={t.value}
                    onChange={(e) => updateTextNode(t.index, e.target.value)}
                    className="w-full rounded border border-[#2a3446] bg-[#090c10] px-2.5 py-1.5 text-xs text-slate-200"
                  />
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-7 border border-[#1e2633] bg-[#0f141c] rounded-lg min-h-[380px] flex items-center justify-center p-6 overflow-auto">
            {svgDocString ? (
              <div
                className="w-full max-w-full flex items-center justify-center"
                // SVG content is strictly sanitized via DOMPurify with script/foreignObject/event attrs forbidden.
                dangerouslySetInnerHTML={{ __html: svgDocString }}
              />
            ) : (
              <div className="text-center space-y-2 text-slate-500">
                <Layers className="w-8 h-8 mx-auto text-slate-600" />
                <p className="text-sm text-slate-400">
                  El lienzo vectorial editable aparecerá aquí tras generar una arquitectura con
                  Nano Banana 3.
                </p>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-5 border border-[#1e2633] bg-[#0f141c] rounded-lg p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-100">
                Exploración interactiva de terreno
              </h2>
              <p className="text-xs text-slate-400">
                Sesión WebRTC de hasta 120s con token efímero del servidor. Usa W/A/S/D y flechas
                para navegar durante la transmisión.
              </p>
            </div>

            <textarea
              value={worldPrompt}
              onChange={(e) => setWorldPrompt(e.target.value)}
              disabled={worldStatus !== "idle"}
              rows={4}
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] p-3 text-sm text-slate-200 disabled:opacity-50"
            />

            {worldStatus === "live" ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={stopWorld}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-rose-600 text-white rounded-md hover:bg-rose-500 cursor-pointer"
                >
                  <Square className="w-4 h-4" />
                  <span>Finalizar sesión (detener facturación)</span>
                </button>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={worldSteerText}
                    onChange={(e) => setWorldSteerText(e.target.value)}
                    className="flex-1 rounded border border-[#2a3446] bg-[#090c10] px-3 py-2 text-xs text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => void genieHandleRef.current?.steerWorld(worldSteerText)}
                    className="px-3 py-2 text-xs font-medium bg-[#1e2633] text-slate-100 rounded hover:bg-[#2a3446] cursor-pointer"
                  >
                    Dirigir
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={startWorld}
                disabled={worldStatus === "connecting"}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 disabled:opacity-40 cursor-pointer"
              >
                {worldStatus === "connecting" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                <span>
                  {worldStatus === "connecting" ? "Conectando WebRTC..." : "Iniciar simulación"}
                </span>
              </button>
            )}

            {worldError && (
              <div className="p-3 rounded border border-rose-500/30 bg-rose-950/20 text-xs text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{worldError}</span>
              </div>
            )}
          </section>

          <section className="lg:col-span-7 border border-[#1e2633] bg-[#090c10] rounded-lg aspect-video relative overflow-hidden flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              className={`w-full h-full object-cover ${worldStatus === "live" ? "block" : "hidden"}`}
            />
            {worldStatus !== "live" && (
              <div className="text-center space-y-2 p-6 text-slate-500">
                <Globe className="w-8 h-8 mx-auto text-slate-600" />
                <p className="text-sm text-slate-400">
                  La transmisión de video interactiva 720p @ 24 fps se mostrará aquí al conectar con
                  Genie 4.
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
