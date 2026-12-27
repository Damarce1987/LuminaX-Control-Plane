import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { INITIAL_INVENTORY, INITIAL_PHASES } from "./data/seedData";
import type {
  HealthStatus,
  InventoryRecord,
  NavTab,
  RoadmapPhase,
  VerificationStatus,
} from "./types/lumina";
import OverviewView from "./components/OverviewView";
import InventoryView from "./components/InventoryView";
import AnmReportView, { type AnmReportPrefill } from "./components/AnmReportView";
import OracleZkpView from "./components/OracleZkpView";
import EvaluatorView from "./components/EvaluatorView";
import InterpreterView from "./components/InterpreterView";
import StudioView from "./components/StudioView";
import RecordModal from "./components/RecordModal";

const STORAGE_INVENTORY_KEY = "luminax_inventory_v1";
const STORAGE_PHASES_KEY = "luminax_phases_v1";

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: "resumen", label: "Resumen" },
  { id: "inventario", label: "Inventario" },
  { id: "anm", label: "Reportes ANM" },
  { id: "oracle", label: "Oracle #1" },
  { id: "evaluador", label: "Evaluador" },
  { id: "interprete", label: "Intérprete" },
  { id: "estudio", label: "Estudio" },
];

function loadSavedInventory(): InventoryRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_INVENTORY_KEY);
    if (!raw) return INITIAL_INVENTORY;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as InventoryRecord[]) : INITIAL_INVENTORY;
  } catch {
    return INITIAL_INVENTORY;
  }
}

function loadSavedPhases(): RoadmapPhase[] {
  try {
    const raw = localStorage.getItem(STORAGE_PHASES_KEY);
    if (!raw) return INITIAL_PHASES;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) && parsed.length === 5 ? (parsed as RoadmapPhase[]) : INITIAL_PHASES;
  } catch {
    return INITIAL_PHASES;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("resumen");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [records, setRecords] = useState<InventoryRecord[]>(loadSavedInventory);
  const [phases, setPhases] = useState<RoadmapPhase[]>(loadSavedPhases);

  const [inventoryFilterKey, setInventoryFilterKey] = useState(0);
  const [inventoryPhaseFilter, setInventoryPhaseFilter] = useState<number | undefined>(undefined);
  const [inventoryStatusFilter, setInventoryStatusFilter] = useState<VerificationStatus | "todos">(
    "todos",
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<InventoryRecord | null>(null);
  const [evaluatorPrefill, setEvaluatorPrefill] = useState<InventoryRecord | null>(null);
  const [anmPrefill, setAnmPrefill] = useState<AnmReportPrefill | null>(null);

  const [hasGeminiKey, setHasGeminiKey] = useState<boolean>(true);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_INVENTORY_KEY, JSON.stringify(records));
    } catch {
      // ignore storage quota error
    }
  }, [records]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PHASES_KEY, JSON.stringify(phases));
    } catch {
      // ignore storage quota error
    }
  }, [phases]);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((data: HealthStatus) => {
        if (typeof data.hasGeminiKey === "boolean") {
          setHasGeminiKey(data.hasGeminiKey);
        }
      })
      .catch(() => {
        // Keep optimistic default so transient boot errors do not show false alerts
      });
  }, []);

  const handleToggleTask = (phaseNumber: number, taskId: string) => {
    setPhases((prev) =>
      prev.map((phase) =>
        phase.phase !== phaseNumber
          ? phase
          : {
              ...phase,
              tasks: phase.tasks.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t)),
            },
      ),
    );
  };

  const handleOpenInventoryFilter = (phase?: number, status?: VerificationStatus) => {
    setInventoryPhaseFilter(phase);
    setInventoryStatusFilter(status ?? "todos");
    setInventoryFilterKey((k) => k + 1);
    setActiveTab("inventario");
  };

  const handleSaveRecord = (saved: InventoryRecord) => {
    setRecords((prev) => {
      const exists = prev.some((r) => r.id === saved.id);
      if (exists) {
        return prev.map((r) => (r.id === saved.id ? saved : r));
      }
      return [saved, ...prev];
    });
  };

  const handleDeleteRecord = (id: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== id));
  };

  const handleCycleStatus = (id: string) => {
    const order: VerificationStatus[] = ["pendiente", "verificado", "bloqueado"];
    setRecords((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const nextIdx = (order.indexOf(r.verificationStatus) + 1) % order.length;
        return {
          ...r,
          verificationStatus: order[nextIdx],
          updatedAt: new Date().toISOString().slice(0, 10),
        };
      }),
    );
  };

  const handleSendToEvaluator = (record: InventoryRecord) => {
    setEvaluatorPrefill(record);
    setActiveTab("evaluador");
  };

  const handleResetDefaults = () => {
    setRecords(INITIAL_INVENTORY);
    setPhases(INITIAL_PHASES);
  };

  const handleNavigate = (tab: NavTab) => {
    if (tab === "inventario") {
      setInventoryPhaseFilter(undefined);
      setInventoryStatusFilter("todos");
      setInventoryFilterKey((k) => k + 1);
    }
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#090c10] text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[#1e2633] bg-[#090c10]/95 backdrop-blur-sm">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => handleNavigate("resumen")}
            className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            LuminaX
          </button>

          {/* Zone 2: 5 concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Navegación principal">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  activeTab === item.id
                    ? "text-slate-100 border-amber-500"
                    : "text-slate-400 border-transparent hover:text-slate-200"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingRecord(null);
                setModalOpen(true);
              }}
              className="hidden sm:inline-flex items-center px-4 py-2 text-xs font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Agregar registro
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Abrir menú de navegación"
              className="md:hidden p-2 text-slate-300 hover:text-slate-100 rounded-md cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#1e2633] bg-[#0f141c] px-4 py-3 space-y-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`block w-full text-left px-3 py-2 rounded-md text-sm font-medium ${
                  activeTab === item.id ? "bg-[#1e2633] text-slate-100" : "text-slate-400"
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setEditingRecord(null);
                setModalOpen(true);
              }}
              className="block w-full text-center mt-2 px-4 py-2.5 text-sm font-medium bg-amber-600 text-slate-950 rounded-md"
            >
              Agregar registro
            </button>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 pt-8">
        {activeTab === "resumen" && (
          <OverviewView
            records={records}
            phases={phases}
            onToggleTask={handleToggleTask}
            onNavigate={handleNavigate}
            onOpenInventoryFilter={handleOpenInventoryFilter}
          />
        )}

        {activeTab === "inventario" && (
          <InventoryView
            key={inventoryFilterKey}
            records={records}
            initialPhaseFilter={inventoryPhaseFilter}
            initialStatusFilter={inventoryStatusFilter}
            onEdit={(rec) => {
              setEditingRecord(rec);
              setModalOpen(true);
            }}
            onDelete={handleDeleteRecord}
            onCycleStatus={handleCycleStatus}
            onSendToEvaluator={handleSendToEvaluator}
            onResetDefaults={handleResetDefaults}
          />
        )}

        {activeTab === "anm" && (
          <AnmReportView
            hasGeminiKey={hasGeminiKey}
            anmPrefill={anmPrefill}
            anmRecords={records.filter(
              (r) => r.kind === "documento_anm" || r.phase === 1 || r.phase === 5,
            )}
          />
        )}

        {activeTab === "oracle" && (
          <OracleZkpView
            records={records}
            onNavigate={handleNavigate}
            onSendToAnmReport={(prefill) => {
              setAnmPrefill(prefill);
              setActiveTab("anm");
            }}
          />
        )}

        {activeTab === "evaluador" && (
          <EvaluatorView prefillRecord={evaluatorPrefill} hasGeminiKey={hasGeminiKey} />
        )}

        {activeTab === "interprete" && <InterpreterView hasGeminiKey={hasGeminiKey} />}

        {activeTab === "estudio" && <StudioView hasGeminiKey={hasGeminiKey} />}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#1e2633] bg-[#090c10] py-6">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>LuminaX Control Plane · Inventario canónico y recuperación</span>
          <span>Separa fuentes autoritativas de espejos externos y fixtures de prueba</span>
        </div>
      </footer>

      <RecordModal
        open={modalOpen}
        editingRecord={editingRecord}
        onClose={() => {
          setModalOpen(false);
          setEditingRecord(null);
        }}
        onSave={handleSaveRecord}
      />
    </div>
  );
}
