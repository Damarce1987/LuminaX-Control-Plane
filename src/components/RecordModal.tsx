import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type {
  InventoryRecord,
  RecordKind,
  RuntimeEnvironment,
  SourceTier,
  VerificationStatus,
} from "../types/lumina";

interface RecordModalProps {
  open: boolean;
  editingRecord: InventoryRecord | null;
  onClose: () => void;
  onSave: (record: InventoryRecord) => void;
}

export default function RecordModal({ open, editingRecord, onClose, onSave }: RecordModalProps) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<RecordKind>("repositorio");
  const [phase, setPhase] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [sourceTier, setSourceTier] = useState<SourceTier>("autoritativo");
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>("pendiente");
  const [environment, setEnvironment] = useState<RuntimeEnvironment>("produccion");
  const [owner, setOwner] = useState("");
  const [endpointOrRef, setEndpointOrRef] = useState("");
  const [envVarKey, setEnvVarKey] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (editingRecord) {
      setName(editingRecord.name);
      setKind(editingRecord.kind);
      setPhase(editingRecord.phase);
      setSourceTier(editingRecord.sourceTier);
      setVerificationStatus(editingRecord.verificationStatus);
      setEnvironment(editingRecord.environment);
      setOwner(editingRecord.owner);
      setEndpointOrRef(editingRecord.endpointOrRef);
      setEnvVarKey(editingRecord.envVarKey);
      setNotes(editingRecord.notes);
    } else {
      setName("");
      setKind("repositorio");
      setPhase(1);
      setSourceTier("autoritativo");
      setVerificationStatus("pendiente");
      setEnvironment("staging");
      setOwner("");
      setEndpointOrRef("");
      setEnvVarKey("");
      setNotes("");
    }
  }, [editingRecord, open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      id: editingRecord?.id ?? `rec-${Date.now()}`,
      name: name.trim(),
      kind,
      phase,
      sourceTier,
      verificationStatus,
      environment,
      owner: owner.trim() || "Sin asignar",
      endpointOrRef: endpointOrRef.trim(),
      envVarKey: envVarKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
      notes: notes.trim(),
      updatedAt: new Date().toISOString().slice(0, 10),
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingRecord ? "Editar registro" : "Nuevo registro canónico"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="w-full max-w-xl rounded-lg border border-[#2a3446] bg-[#0f141c] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e2633]">
          <h2 className="text-base font-semibold text-slate-100">
            {editingRecord ? "Editar registro del inventario" : "Agregar registro canónico"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="p-1 text-slate-400 hover:text-slate-100 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="space-y-1">
            <label className="block text-xs text-slate-400">Nombre del recurso *</label>
            <input
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Contrato Solana RWA o Título minero ANM"
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Tipo</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as RecordKind)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="repositorio">Repositorio</option>
                <option value="servicio">Servicio</option>
                <option value="dominio">Dominio</option>
                <option value="espejo_externo">Espejo externo</option>
                <option value="contrato_solana">Contrato Solana</option>
                <option value="documento_anm">ANM / Regulatorio</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Fase</label>
              <select
                value={phase}
                onChange={(e) => setPhase(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-2.5 py-2 text-xs text-slate-200"
              >
                <option value={1}>Fase 1</option>
                <option value={2}>Fase 2</option>
                <option value={3}>Fase 3</option>
                <option value={4}>Fase 4</option>
                <option value={5}>Fase 5</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Entorno</label>
              <select
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as RuntimeEnvironment)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="produccion">Producción</option>
                <option value="staging">Staging</option>
                <option value="devnet">Devnet</option>
                <option value="local">Local</option>
                <option value="test-fixture">Test fixture</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Clasificación de fuente</label>
              <select
                value={sourceTier}
                onChange={(e) => setSourceTier(e.target.value as SourceTier)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="autoritativo">Autoritativo</option>
                <option value="espejo_externo">Espejo externo</option>
                <option value="fixture_prueba">Fixture de prueba</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Estado de verificación</label>
              <select
                value={verificationStatus}
                onChange={(e) => setVerificationStatus(e.target.value as VerificationStatus)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="pendiente">Pendiente de auditoría</option>
                <option value="verificado">Verificado</option>
                <option value="bloqueado">Bloqueado</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Responsable / equipo</label>
              <input
                type="text"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="Ej. Arquitectura Core"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Variable de entorno</label>
              <input
                type="text"
                value={envVarKey}
                onChange={(e) => setEnvVarKey(e.target.value)}
                placeholder="Ej. SOLANA_RWA_MAINNET_MINT"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs text-slate-400">
              URL verificada, radicado ANM o referencia (dejar vacío si aún no se verifica)
            </label>
            <input
              type="text"
              value={endpointOrRef}
              onChange={(e) => setEndpointOrRef(e.target.value)}
              placeholder="https://... o código oficial"
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm font-mono text-slate-100"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs text-slate-400">Notas de auditoría y sincronización</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Reglas de propiedad, custodia o verificación pendiente..."
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#1e2633]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 cursor-pointer"
            >
              {editingRecord ? "Guardar cambios" : "Crear registro"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
