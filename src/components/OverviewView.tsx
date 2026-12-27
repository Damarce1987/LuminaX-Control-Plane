import { useState } from "react";
import { ArrowRight, CheckSquare, Square, ShieldAlert, FileCheck2 } from "lucide-react";
import { HERO_IMAGE, CORE_IMAGE, VAULT_IMAGE } from "../data/seedData";
import type { InventoryRecord, NavTab, RoadmapPhase } from "../types/lumina";

interface OverviewViewProps {
  records: InventoryRecord[];
  phases: RoadmapPhase[];
  onToggleTask: (phaseNumber: number, taskId: string) => void;
  onNavigate: (tab: NavTab) => void;
  onOpenInventoryFilter: (phase?: number, status?: InventoryRecord["verificationStatus"]) => void;
}

function ImageWithFallback({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#141a24] text-slate-500 text-xs px-4 text-center ${className ?? ""}`}
      >
        <span>{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export default function OverviewView({
  records,
  phases,
  onToggleTask,
  onNavigate,
  onOpenInventoryFilter,
}: OverviewViewProps) {
  const verifiedCount = records.filter((r) => r.verificationStatus === "verificado").length;
  const pendingCount = records.filter((r) => r.verificationStatus === "pendiente").length;
  const blockedCount = records.filter((r) => r.verificationStatus === "bloqueado").length;

  const totalTasks = phases.reduce((acc, p) => acc + p.tasks.length, 0);
  const doneTasks = phases.reduce((acc, p) => acc + p.tasks.filter((t) => t.done).length, 0);
  const progressPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  return (
    <div className="space-y-10 pb-12">
      {/* Hero Split */}
      <section className="relative overflow-hidden border border-[#1e2633] bg-[#0f141c] rounded-lg">
        <div className="grid lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 p-8 lg:p-12 flex flex-col justify-between gap-8">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span>Cierre 2026</span>
                <span aria-hidden="true">·</span>
                <span>ANM &amp; Minerales</span>
                <span aria-hidden="true">·</span>
                <span>RWA Solana</span>
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-[2.65rem] font-bold tracking-tight text-slate-100 leading-[1.12]">
                Plano de control canónico para LuminaX
              </h1>
              <p className="text-[15px] leading-relaxed text-slate-400 max-w-xl">
                Consolida repositorios, expedientes de la ANM, espejos en CoinGecko y CoinMarketCap, y
                contratos en Solana en una sola fuente verificable. Ninguna URL o dirección sin
                auditar se convierte en valor por defecto.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate("inventario")}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Abrir inventario</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate("oracle")}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-200 border border-[#2a3446] bg-[#141a24] rounded-md hover:bg-[#1a2230] hover:border-amber-500/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Oracle #1 · ZKP</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate("evaluador")}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-400 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Evaluar expediente</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 relative min-h-[260px] lg:min-h-[360px]">
            <ImageWithFallback
              src={HERO_IMAGE}
              alt="Terreno mineral andino y estratos geológicos al amanecer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090c10]/85 via-[#090c10]/20 to-transparent lg:bg-gradient-to-r lg:from-[#0f141c] lg:via-[#0f141c]/15 lg:to-transparent" />
            <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-xs text-slate-300 font-mono">
              <span>Vertical prioritaria: Minerales &amp; ANM</span>
              <span className="tabular-nums">Horizonte 2030</span>
            </div>
          </div>
        </div>
      </section>

      {/* 4-column Tabular Metrics Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-[#1e2633] bg-[#0f141c] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#1e2633]">
        <button
          type="button"
          onClick={() => onOpenInventoryFilter(undefined, "verificado")}
          className="p-6 text-left hover:bg-[#141a24] transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-400">Registros verificados</p>
          <p className="mt-2 text-3xl font-mono font-semibold text-emerald-400 tabular-nums">
            {verifiedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">De {records.length} en inventario</p>
        </button>

        <button
          type="button"
          onClick={() => onOpenInventoryFilter(undefined, "pendiente")}
          className="p-6 text-left hover:bg-[#141a24] transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-400">Pendientes de auditoría</p>
          <p className="mt-2 text-3xl font-mono font-semibold text-amber-400 tabular-nums">
            {pendingCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Requieren enlace o firma oficial</p>
        </button>

        <button
          type="button"
          onClick={() => onOpenInventoryFilter(undefined, "bloqueado")}
          className="p-6 text-left hover:bg-[#141a24] transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-400">Bloqueados / acción urgente</p>
          <p className="mt-2 text-3xl font-mono font-semibold text-rose-400 tabular-nums">
            {blockedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Rotación de credencial o espejo</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("inventario")}
          className="p-6 text-left hover:bg-[#141a24] transition-colors cursor-pointer"
        >
          <p className="text-xs text-slate-400">Avance roadmap</p>
          <p className="mt-2 text-3xl font-mono font-semibold text-slate-100 tabular-nums">
            {progressPct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {doneTasks} de {totalTasks} hitos completados
          </p>
        </button>
      </section>

      {/* Two Vertical Spotlights */}
      <section className="grid md:grid-cols-2 gap-6 items-stretch">
        <article className="border border-[#1e2633] bg-[#0f141c] rounded-lg overflow-hidden flex flex-col">
          <div className="aspect-[16/9] relative bg-[#141a24]">
            <ImageWithFallback
              src={CORE_IMAGE}
              alt="Muestras de núcleo geológico con cuarzo y calcopirita sobre bandeja técnica"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0f141c] via-transparent to-transparent" />
          </div>
          <div className="p-6 flex-1 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <p className="text-xs text-amber-400 font-medium">Frente minero y regulatorio</p>
              <h2 className="text-xl font-semibold text-slate-100">ANM y trazabilidad geológica</h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                Centraliza resoluciones, títulos mineros y paquetes técnicos de exploración para que
                cada respaldo en materias primas cuente con evidencia verificable.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenInventoryFilter(1)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>Ver registros ANM</span>
              </button>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate("anm")}
                className="text-sm font-medium text-slate-300 hover:text-slate-100 transition-colors cursor-pointer"
              >
                Generar reporte ANM
              </button>
            </div>
          </div>
        </article>

        <article className="border border-[#1e2633] bg-[#0f141c] rounded-lg overflow-hidden flex flex-col">
          <div className="aspect-[16/9] relative bg-[#141a24]">
            <ImageWithFallback
              src={VAULT_IMAGE}
              alt="Archivo de custodia de reservas minerales y auditoría institucional"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0f141c] via-transparent to-transparent" />
          </div>
          <div className="p-6 flex-1 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <p className="text-xs text-amber-400 font-medium">Custodia y mercados</p>
              <h2 className="text-xl font-semibold text-slate-100">
                RWA en Solana, listados y bolsa
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                Separa estrictamente mainnet, devnet y fixtures de prueba. Mantiene los espejos de
                CoinGecko y CoinMarketCap diferenciados de los contratos autoritativos.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenInventoryFilter(5)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>Revisar Fase 5 RWA</span>
              </button>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate("evaluador")}
                className="text-sm font-medium text-slate-300 hover:text-slate-100 transition-colors cursor-pointer"
              >
                Evaluar cumplimiento
              </button>
            </div>
          </div>
        </article>
      </section>

      {/* Interactive 5-Phase Recovery Roadmap */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold text-slate-100">
              Hoja de ruta de recuperación LuminaX
            </h2>
            <p className="text-sm text-slate-400">
              Marca cada hito conforme se verifique con evidencia en repositorios, consola cloud o
              fuentes oficiales.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums whitespace-nowrap">
            Progreso global: {doneTasks}/{totalTasks}
          </span>
        </div>

        <div className="border border-[#1e2633] bg-[#0f141c] rounded-lg divide-y divide-[#1e2633]">
          {phases.map((phase) => {
            const completed = phase.tasks.filter((t) => t.done).length;
            const total = phase.tasks.length;
            return (
              <div key={phase.phase} className="p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-slate-100">
                      0{phase.phase}. {phase.title}
                    </h3>
                    <p className="text-sm text-slate-400">{phase.objective}</p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <span className="text-xs font-mono text-slate-400 tabular-nums">
                      {completed}/{total} completados
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenInventoryFilter(phase.phase)}
                      className="text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Ver registros
                    </button>
                  </div>
                </div>

                <ul className="grid md:grid-cols-2 gap-2.5">
                  {phase.tasks.map((task) => (
                    <li key={task.id}>
                      <button
                        type="button"
                        onClick={() => onToggleTask(phase.phase, task.id)}
                        className="w-full flex items-start gap-2.5 text-left py-2 px-3 rounded-md hover:bg-[#141a24] transition-colors cursor-pointer"
                      >
                        {task.done ? (
                          <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                        )}
                        <span
                          className={`text-sm leading-snug ${
                            task.done ? "text-slate-400 line-through" : "text-slate-200"
                          }`}
                        >
                          {task.label}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
