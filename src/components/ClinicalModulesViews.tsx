import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileDown,
  FilePlus2,
  Paperclip,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { triggerLocalDownload } from '../services/cryptoBackup';
import {
  applyProtocolToPatient,
  dbClient,
  deleteAnamnesis,
  deleteClinicalDocument,
  deleteDiagnosis,
  deleteFollowUp,
  deleteLabExam,
  deletePrescription,
  deleteProtocol,
  deleteTreatment,
  getPatientClinicalBundle,
  incrementTreatmentSession,
  listAnamneses,
  listClinicalDocuments,
  listDiagnoses,
  listFollowUps,
  listLabExams,
  listPrescriptions,
  listProtocols,
  listTreatments,
  saveAnamnesis,
  saveClinicalDocument,
  saveDiagnosis,
  saveFollowUp,
  saveLabExam,
  savePrescription,
  saveProtocol,
  saveTreatment,
} from '../services/dbClient';
import { formatBytes } from '../services/imageCompression';
import {
  downloadLgpdConsentPdf,
  downloadPatientSummaryPdf,
  downloadPrescriptionPdf,
} from '../services/pdfGenerator';
import type {
  Anamnesis,
  ClinicalDocumentRecord,
  DiagnosisRecord,
  FollowUpRecord,
  LabExamRecord,
  ModuleKey,
  Patient,
  PrescriptionItem,
  PrescriptionRecord,
  ProtocolTemplate,
  TimelineEvent,
  TreatmentRecord,
} from '../types/clinical';
import { BlobMediaPreview } from './PWAControls';

const todayIso = () => new Date().toISOString().slice(0, 10);

async function downloadOpfsBlob(blobId: string) {
  const { blob, bytes } = await dbClient.readBlob(blobId);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  triggerLocalDownload(new Blob([copy.buffer], { type: blob.mime_type }), blob.filename);
}

// ============================================================================
// ANAMNESE
// ============================================================================

export const AnamnesisView: React.FC<{ patient: Patient; onDataChanged: () => void }> = ({
  patient,
  onDataChanged,
}) => {
  const [items, setItems] = useState<Anamnesis[]>([]);
  const [recordedAt, setRecordedAt] = useState(todayIso);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [onsetDuration, setOnsetDuration] = useState('');
  const [sheddingPattern, setSheddingPattern] = useState('');
  const [familyHistory, setFamilyHistory] = useState('');
  const [medications, setMedications] = useState('');
  const [allergies, setAllergies] = useState('');
  const [hormonalHistory, setHormonalHistory] = useState('');
  const [lifestyleStress, setLifestyleStress] = useState('');
  const [hairCareHabits, setHairCareHabits] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => setItems(await listAnamneses(patient.id));
  useEffect(() => {
    void load();
  }, [patient.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chiefComplaint.trim()) return;
    setSaving(true);
    try {
      await saveAnamnesis({
        patient_id: patient.id,
        recorded_at: recordedAt,
        chief_complaint: chiefComplaint.trim(),
        onset_duration: onsetDuration || null,
        shedding_pattern: sheddingPattern || null,
        family_history: familyHistory || null,
        medications: medications || null,
        allergies: allergies || null,
        hormonal_history: hormonalHistory || null,
        lifestyle_stress: lifestyleStress || null,
        hair_care_habits: hairCareHabits || null,
        clinical_notes: clinicalNotes || null,
      });
      setChiefComplaint('');
      setOnsetDuration('');
      setSheddingPattern('');
      setFamilyHistory('');
      setMedications('');
      setAllergies('');
      setHormonalHistory('');
      setLifestyleStress('');
      setHairCareHabits('');
      setClinicalNotes('');
      await load();
      onDataChanged();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Anamnese Tricológica</h1>
        <p className="mt-1 text-sm text-slate-600">
          Paciente: <strong className="text-slate-900">{patient.full_name}</strong>
        </p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Novo registro de anamnese</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
            <input
              type="date"
              value={recordedAt}
              onChange={(e) => setRecordedAt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Queixa principal *</label>
            <input
              type="text"
              required
              value={chiefComplaint}
              onChange={(e) => setChiefComplaint(e.target.value)}
              placeholder="Ex.: Afinamento progressivo em região frontal e queda acentuada há 6 meses"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tempo de evolução</label>
            <input
              type="text"
              value={onsetDuration}
              onChange={(e) => setOnsetDuration(e.target.value)}
              placeholder="Ex.: 6 meses / progressivo"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Padrão de queda / rarefação</label>
            <input
              type="text"
              value={sheddingPattern}
              onChange={(e) => setSheddingPattern(e.target.value)}
              placeholder="Ex.: Difusa, linha central alargada"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Histórico familiar</label>
            <input
              type="text"
              value={familyHistory}
              onChange={(e) => setFamilyHistory(e.target.value)}
              placeholder="Ex.: Pai e avô materno com AAG"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Medicamentos em uso</label>
            <input
              type="text"
              value={medications}
              onChange={(e) => setMedications(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Alergias</label>
            <input
              type="text"
              value={allergies}
              onChange={(e) => setAllergies(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Histórico hormonal / gestacional</label>
            <input
              type="text"
              value={hormonalHistory}
              onChange={(e) => setHormonalHistory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Estresse, sono e dieta</label>
            <input
              type="text"
              value={lifestyleStress}
              onChange={(e) => setLifestyleStress(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Hábitos capilares e químicas</label>
            <input
              type="text"
              value={hairCareHabits}
              onChange={(e) => setHairCareHabits(e.target.value)}
              placeholder="Frequência de lavagem, coloração, alisamento, fonte de calor…"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Notas clínicas</label>
            <textarea
              rows={2}
              value={clinicalNotes}
              onChange={(e) => setClinicalNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-teal-900 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Salvando…' : 'Salvar anamnese'}
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Nenhuma anamnese registrada para este paciente.
          </div>
        ) : (
          items.map((a) => (
            <article key={a.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{a.chief_complaint}</h3>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {a.recorded_at}
                    {a.onset_duration ? ` · Início: ${a.onset_duration}` : ''}
                    {a.shedding_pattern ? ` · ${a.shedding_pattern}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteAnamnesis(a.id);
                    await load();
                    onDataChanged();
                  }}
                  aria-label="Excluir anamnese"
                  className="rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 pt-2 border-t border-slate-100 text-xs sm:grid-cols-2">
                {a.family_history && (
                  <div>
                    <dt className="font-medium text-slate-500">Histórico familiar</dt>
                    <dd className="text-slate-800">{a.family_history}</dd>
                  </div>
                )}
                {a.medications && (
                  <div>
                    <dt className="font-medium text-slate-500">Medicamentos</dt>
                    <dd className="text-slate-800">{a.medications}</dd>
                  </div>
                )}
                {a.allergies && (
                  <div>
                    <dt className="font-medium text-slate-500">Alergias</dt>
                    <dd className="text-slate-800">{a.allergies}</dd>
                  </div>
                )}
                {a.hormonal_history && (
                  <div>
                    <dt className="font-medium text-slate-500">Hormonal</dt>
                    <dd className="text-slate-800">{a.hormonal_history}</dd>
                  </div>
                )}
                {a.lifestyle_stress && (
                  <div>
                    <dt className="font-medium text-slate-500">Estilo de vida / estresse</dt>
                    <dd className="text-slate-800">{a.lifestyle_stress}</dd>
                  </div>
                )}
                {a.hair_care_habits && (
                  <div>
                    <dt className="font-medium text-slate-500">Hábitos capilares</dt>
                    <dd className="text-slate-800">{a.hair_care_habits}</dd>
                  </div>
                )}
              </dl>
              {a.clinical_notes && <p className="text-xs text-slate-600 pt-1">{a.clinical_notes}</p>}
            </article>
          ))
        )}
      </div>
    </div>
  );
};

// ============================================================================
// DIAGNÓSTICO
// ============================================================================

export const DiagnosisView: React.FC<{ patient: Patient; onDataChanged: () => void }> = ({
  patient,
  onDataChanged,
}) => {
  const [items, setItems] = useState<DiagnosisRecord[]>([]);
  const [diagnosedAt, setDiagnosedAt] = useState(todayIso);
  const [cid10, setCid10] = useState('L64.9');
  const [conditionName, setConditionName] = useState('');
  const [scale, setScale] = useState('');
  const [severity, setSeverity] = useState<DiagnosisRecord['severity']>('Moderada');
  const [status, setStatus] = useState<DiagnosisRecord['status']>('Ativo');
  const [rationale, setRationale] = useState('');

  const load = async () => setItems(await listDiagnoses(patient.id));
  useEffect(() => {
    void load();
  }, [patient.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!conditionName.trim()) return;
    await saveDiagnosis({
      patient_id: patient.id,
      diagnosed_at: diagnosedAt,
      cid10_code: cid10 || null,
      condition_name: conditionName.trim(),
      classification_scale: scale || null,
      severity,
      status,
      clinical_rationale: rationale || null,
    });
    setConditionName('');
    setScale('');
    setRationale('');
    await load();
    onDataChanged();
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Diagnóstico Clínico</h1>
        <p className="mt-1 text-sm text-slate-600">
          Paciente: <strong className="text-slate-900">{patient.full_name}</strong>
        </p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
            <input
              type="date"
              value={diagnosedAt}
              onChange={(e) => setDiagnosedAt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Hipótese / Diagnóstico *</label>
            <input
              type="text"
              required
              value={conditionName}
              onChange={(e) => setConditionName(e.target.value)}
              placeholder="Ex.: Alopecia Androgenética Feminina"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">CID-10</label>
            <input
              type="text"
              value={cid10}
              onChange={(e) => setCid10(e.target.value)}
              placeholder="L64.9, L65.0, L63.9…"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Escala / Graduação</label>
            <input
              type="text"
              value={scale}
              onChange={(e) => setScale(e.target.value)}
              placeholder="Ex.: Ludwig I, Sinclair 2, Norwood-Hamilton IIIv"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Gravidade</label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as DiagnosisRecord['severity'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Leve">Leve</option>
              <option value="Moderada">Moderada</option>
              <option value="Avançada">Avançada</option>
              <option value="Em Remissão">Em Remissão</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as DiagnosisRecord['status'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Ativo">Ativo</option>
              <option value="Em Investigação">Em Investigação</option>
              <option value="Resolvido">Resolvido</option>
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">Raciocínio clínico / correlação tricoscópica</label>
            <textarea
              rows={2}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-lg bg-teal-900 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
          >
            Registrar diagnóstico
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {items.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">Nenhum diagnóstico registrado.</p>
        ) : (
          items.map((d) => (
            <div key={d.id} className="flex items-start justify-between gap-4 p-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {d.condition_name}
                  {d.cid10_code && (
                    <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                      CID {d.cid10_code}
                    </span>
                  )}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {d.diagnosed_at} · {d.severity} · {d.status}
                  {d.classification_scale ? ` · ${d.classification_scale}` : ''}
                </p>
                {d.clinical_rationale && (
                  <p className="mt-2 text-xs text-slate-700">{d.clinical_rationale}</p>
                )}
              </div>
              <button
                type="button"
                onClick={async () => {
                  await deleteDiagnosis(d.id);
                  await load();
                  onDataChanged();
                }}
                className="rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                aria-label="Excluir diagnóstico"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

// ============================================================================
// EXAMES (com anexo PDF/Imagem em OPFS)
// ============================================================================

export const LabExamsView: React.FC<{ patient: Patient; onDataChanged: () => void }> = ({
  patient,
  onDataChanged,
}) => {
  const [items, setItems] = useState<LabExamRecord[]>([]);
  const [examDate, setExamDate] = useState(todayIso);
  const [examName, setExamName] = useState('');
  const [category, setCategory] = useState<LabExamRecord['category']>('Laboratorial');
  const [resultSummary, setResultSummary] = useState('');
  const [refStatus, setRefStatus] = useState<LabExamRecord['reference_status']>('Normal');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => setItems(await listLabExams(patient.id));
  useEffect(() => {
    void load();
  }, [patient.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examName.trim() || !resultSummary.trim()) return;
    setSaving(true);
    try {
      let attachment: { filename: string; mimeType: string; bytes: Uint8Array } | undefined;
      if (file) {
        attachment = {
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          bytes: new Uint8Array(await file.arrayBuffer()),
        };
      }
      await saveLabExam({
        patient_id: patient.id,
        exam_date: examDate,
        exam_name: examName.trim(),
        category,
        result_summary: resultSummary.trim(),
        reference_status: refStatus,
        notes: notes || null,
        attachment,
      });
      setExamName('');
      setResultSummary('');
      setNotes('');
      setFile(null);
      await load();
      onDataChanged();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Exames Complementares</h1>
        <p className="mt-1 text-sm text-slate-600">
          Paciente: <strong className="text-slate-900">{patient.full_name}</strong> · Laudos em PDF ou
          imagem são arquivados localmente no OPFS.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
            <input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Nome do exame *</label>
            <input
              type="text"
              required
              value={examName}
              onChange={(e) => setExamName(e.target.value)}
              placeholder="Ex.: Ferritina sérica, 25-OH Vitamina D, TSH, Biópsia de couro cabeludo"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Categoria</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as LabExamRecord['category'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Laboratorial">Laboratorial</option>
              <option value="Biópsia">Biópsia</option>
              <option value="Tricograma">Tricograma</option>
              <option value="Imagem">Imagem</option>
              <option value="Outro">Outro</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Resultado resumido *</label>
            <input
              type="text"
              required
              value={resultSummary}
              onChange={(e) => setResultSummary(e.target.value)}
              placeholder="Ex.: Ferritina 24 ng/mL (abaixo do alvo tricológico ideal > 70 ng/mL)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Referência</label>
            <select
              value={refStatus}
              onChange={(e) => setRefStatus(e.target.value as LabExamRecord['reference_status'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Normal">Normal</option>
              <option value="Alterado">Alterado</option>
              <option value="Pendente">Pendente</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Anexar laudo (PDF ou imagem — salvo no OPFS)
            </label>
            <input
              type="file"
              accept="application/pdf,image/*"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Observações</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-teal-900 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Gravando…' : 'Salvar exame'}
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {items.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">Nenhum exame lançado.</p>
        ) : (
          items.map((ex) => (
            <div key={ex.id} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{ex.exam_name}</h3>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {ex.exam_date} · {ex.category} ·{' '}
                  <span
                    className={
                      ex.reference_status === 'Alterado'
                        ? 'font-medium text-amber-800'
                        : ex.reference_status === 'Normal'
                          ? 'font-medium text-emerald-700'
                          : 'text-slate-600'
                    }
                  >
                    {ex.reference_status}
                  </span>
                </p>
                <p className="mt-1.5 text-sm text-slate-800">{ex.result_summary}</p>
                {ex.notes && <p className="mt-1 text-xs text-slate-500">{ex.notes}</p>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {ex.blob_id && (
                  <button
                    type="button"
                    onClick={() => void downloadOpfsBlob(ex.blob_id!)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-teal-800" />
                    {ex.blob_filename || 'Baixar anexo'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await deleteLabExam(ex.id, ex.blob_id);
                    await load();
                    onDataChanged();
                  }}
                  className="rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                  aria-label="Excluir exame"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

// ============================================================================
// PROTOCOLOS REUTILIZÁVEIS
// ============================================================================

export const ProtocolsView: React.FC<{
  activePatient: Patient | null;
  prescriberName: string;
  prescriberRegistry: string;
  onDataChanged: () => void;
  onNavigate: (module: ModuleKey) => void;
}> = ({ activePatient, prescriberName, prescriberRegistry, onDataChanged, onNavigate }) => {
  const [protocols, setProtocols] = useState<ProtocolTemplate[]>([]);
  const [name, setName] = useState('');
  const [indication, setIndication] = useState('');
  const [durationWeeks, setDurationWeeks] = useState(12);
  const [sessionsPlanned, setSessionsPlanned] = useState(6);
  const [modalities, setModalities] = useState('');
  const [homeCare, setHomeCare] = useState('');
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => setProtocols(await listProtocols());
  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !indication.trim()) return;
    await saveProtocol({
      name: name.trim(),
      indication: indication.trim(),
      duration_weeks: durationWeeks,
      sessions_planned: sessionsPlanned,
      modalities: modalities.trim() || 'Terapia combinada em consultório',
      home_care_summary: homeCare.trim() || 'Acompanhamento domiciliar orientado',
      prescription_template_json: '[]',
      notes: notes || null,
    });
    setName('');
    setIndication('');
    setModalities('');
    setHomeCare('');
    setNotes('');
    await load();
    onDataChanged();
  };

  const handleApply = async (protocol: ProtocolTemplate) => {
    if (!activePatient) {
      setFeedback('Selecione um paciente no menu lateral antes de aplicar um protocolo.');
      return;
    }
    await applyProtocolToPatient({
      protocol,
      patientId: activePatient.id,
      startDate: todayIso(),
      createPrescriptionDraft: true,
      prescriberName,
      prescriberRegistry,
    });
    setFeedback(
      `Protocolo "${protocol.name}" aplicado em transação para ${activePatient.full_name} (tratamento e prescrição base gerados).`
    );
    onDataChanged();
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Protocolos Terapêuticos Reutilizáveis
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Modelos clínicos padronizados que podem ser aplicados com um clique ao paciente selecionado.
        </p>
      </div>

      {feedback && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-950">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-teal-800 shrink-0" />
            <span>{feedback}</span>
          </div>
          {activePatient && (
            <button
              type="button"
              onClick={() => onNavigate('tratamento')}
              className="text-xs font-semibold text-teal-900 underline cursor-pointer shrink-0"
            >
              Ver em Tratamentos
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {protocols.map((proto) => (
          <article key={proto.id} className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{proto.name}</h2>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {proto.duration_weeks} semanas · {proto.sessions_planned} sessões planejadas
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await deleteProtocol(proto.id);
                  await load();
                  onDataChanged();
                }}
                aria-label="Excluir protocolo"
                className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-700">
              <strong>Indicação:</strong> {proto.indication}
            </p>
            <p className="mt-1.5 text-xs text-slate-700">
              <strong>Consultório:</strong> {proto.modalities}
            </p>
            <p className="mt-1.5 text-xs text-slate-600">
              <strong>Home care:</strong> {proto.home_care_summary}
            </p>
            <div className="mt-auto pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500 truncate">
                {activePatient ? `Aplicar em: ${activePatient.full_name}` : 'Nenhum paciente ativo'}
              </span>
              <button
                type="button"
                disabled={!activePatient}
                onClick={() => void handleApply(proto)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" />
                Aplicar ao paciente
              </button>
            </div>
          </article>
        ))}
      </div>

      <form onSubmit={handleCreate} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Criar novo modelo de protocolo</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Nome do protocolo *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Protocolo Pós-Transplante Capilar"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Duração (semanas)</label>
            <input
              type="number"
              min={1}
              value={durationWeeks}
              onChange={(e) => setDurationWeeks(Number(e.target.value) || 1)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Sessões previstas</label>
            <input
              type="number"
              min={1}
              value={sessionsPlanned}
              onChange={(e) => setSessionsPlanned(Number(e.target.value) || 1)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Indicação clínica *</label>
            <input
              type="text"
              required
              value={indication}
              onChange={(e) => setIndication(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Modalidades em consultório</label>
            <input
              type="text"
              value={modalities}
              onChange={(e) => setModalities(e.target.value)}
              placeholder="Ex.: Laser baixa potência + Intradermoterapia"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">Resumo de home care / orientações</label>
            <textarea
              rows={2}
              value={homeCare}
              onChange={(e) => setHomeCare(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-lg bg-teal-900 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
          >
            Salvar modelo de protocolo
          </button>
        </div>
      </form>
    </div>
  );
};

// ============================================================================
// TRATAMENTO
// ============================================================================

export const TreatmentsView: React.FC<{
  patient: Patient;
  onDataChanged: () => void;
  onNavigate: (module: ModuleKey) => void;
}> = ({ patient, onDataChanged, onNavigate }) => {
  const [items, setItems] = useState<TreatmentRecord[]>([]);
  const [title, setTitle] = useState('');
  const [modality, setModality] = useState('');
  const [startDate, setStartDate] = useState(todayIso);
  const [expectedEnd, setExpectedEnd] = useState('');
  const [sessionsPlanned, setSessionsPlanned] = useState(6);
  const [notes, setNotes] = useState('');

  const load = async () => setItems(await listTreatments(patient.id));
  useEffect(() => {
    void load();
  }, [patient.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await saveTreatment({
      patient_id: patient.id,
      protocol_id: null,
      title: title.trim(),
      modality: modality.trim() || 'Terapia clínica combinada',
      start_date: startDate,
      expected_end_date: expectedEnd || null,
      sessions_planned: sessionsPlanned,
      sessions_completed: 0,
      status: 'Em Andamento',
      notes: notes || null,
    });
    setTitle('');
    setModality('');
    setNotes('');
    await load();
    onDataChanged();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Plano de Tratamento</h1>
          <p className="mt-1 text-sm text-slate-600">
            Paciente: <strong className="text-slate-900">{patient.full_name}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('protocolos')}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
        >
          Aplicar protocolo pronto
        </button>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Título do tratamento *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Terapia Capilar Estimulante — Ciclo 1"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Início</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Sessões planejadas</label>
            <input
              type="number"
              min={1}
              value={sessionsPlanned}
              onChange={(e) => setSessionsPlanned(Number(e.target.value) || 1)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Modalidades / procedimentos</label>
            <input
              type="text"
              value={modality}
              onChange={(e) => setModality(e.target.value)}
              placeholder="Ex.: MMP, LED 660nm, Microagulhamento, Ozonioterapia"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Previsão de término</label>
            <input
              type="date"
              value={expectedEnd}
              onChange={(e) => setExpectedEnd(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">Observações</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-lg bg-teal-900 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
          >
            Criar tratamento
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Nenhum tratamento vinculado a este paciente.
          </div>
        ) : (
          items.map((t) => {
            const pct = Math.min(100, Math.round((t.sessions_completed / Math.max(1, t.sessions_planned)) * 100));
            return (
              <article key={t.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{t.title}</h3>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      Início {t.start_date}
                      {t.expected_end_date ? ` · Prev. término ${t.expected_end_date}` : ''} ·{' '}
                      <strong className="text-slate-800">{t.status}</strong>
                    </p>
                    <p className="mt-1 text-xs text-slate-700">{t.modality}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={t.sessions_completed >= t.sessions_planned}
                      onClick={async () => {
                        const next = t.sessions_completed + 1;
                        const nextStatus: TreatmentRecord['status'] =
                          next >= t.sessions_planned ? 'Concluído' : 'Em Andamento';
                        await incrementTreatmentSession(t.id, patient.id, next, nextStatus);
                        await load();
                        onDataChanged();
                      }}
                      className="rounded-lg border border-teal-800 px-3 py-1.5 text-xs font-medium text-teal-900 hover:bg-teal-50 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      + Registrar sessão ({t.sessions_completed}/{t.sessions_planned})
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteTreatment(t.id);
                        await load();
                        onDataChanged();
                      }}
                      className="rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      aria-label="Excluir tratamento"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-teal-800 transition-all" style={{ width: `${pct}%` }} />
                </div>
                {t.notes && <p className="text-xs text-slate-600 whitespace-pre-line">{t.notes}</p>}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
};

// ============================================================================
// PRESCRIÇÃO (com gerador de PDF local + anexo digitalizado em OPFS)
// ============================================================================

export const PrescriptionsView: React.FC<{
  patient: Patient;
  clinicName: string;
  defaultPrescriberName: string;
  defaultPrescriberRegistry: string;
  onDataChanged: () => void;
}> = ({ patient, clinicName, defaultPrescriberName, defaultPrescriberRegistry, onDataChanged }) => {
  const [list, setList] = useState<PrescriptionRecord[]>([]);
  const [prescribedAt, setPrescribedAt] = useState(todayIso);
  const [title, setTitle] = useState('Prescrição Domiciliar Tricológica');
  const [prescriberName, setPrescriberName] = useState(defaultPrescriberName);
  const [prescriberRegistry, setPrescriberRegistry] = useState(defaultPrescriberRegistry);
  const [generalInstructions, setGeneralInstructions] = useState('');
  const [items, setItems] = useState<PrescriptionItem[]>([
    { substance: '', concentration: '', vehicle: '', posology: '', duration: '' },
  ]);
  const [file, setFile] = useState<File | null>(null);

  const load = async () => setList(await listPrescriptions(patient.id));
  useEffect(() => {
    void load();
  }, [patient.id]);

  const updateItem = (idx: number, field: keyof PrescriptionItem, value: string) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = items.filter((it) => it.substance.trim().length > 0);
    if (validItems.length === 0) return;

    let attachment: { filename: string; mimeType: string; bytes: Uint8Array } | undefined;
    if (file) {
      attachment = {
        filename: file.name,
        mimeType: file.type || 'application/pdf',
        bytes: new Uint8Array(await file.arrayBuffer()),
      };
    }

    await savePrescription({
      patient_id: patient.id,
      prescribed_at: prescribedAt,
      prescriber_name: prescriberName.trim() || 'Profissional Responsável',
      prescriber_registry: prescriberRegistry.trim() || 'Registro Profissional',
      title: title.trim() || 'Prescrição Clínica',
      items_json: JSON.stringify(validItems),
      general_instructions: generalInstructions || null,
      attachment,
    });
    setItems([{ substance: '', concentration: '', vehicle: '', posology: '', duration: '' }]);
    setGeneralInstructions('');
    setFile(null);
    await load();
    onDataChanged();
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Prescrições</h1>
        <p className="mt-1 text-sm text-slate-600">
          Paciente: <strong className="text-slate-900">{patient.full_name}</strong> · Gere PDFs
          offline para impressão ou arquive receitas assinadas no OPFS.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
            <input
              type="date"
              value={prescribedAt}
              onChange={(e) => setPrescribedAt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Título da receita</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Profissional prescritor</label>
            <input
              type="text"
              value={prescriberName}
              onChange={(e) => setPrescriberName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Conselho / Registro</label>
            <input
              type="text"
              value={prescriberRegistry}
              onChange={(e) => setPrescriberRegistry(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-700">Itens / Fórmulas</h3>
            <button
              type="button"
              onClick={() =>
                setItems((prev) => [
                  ...prev,
                  { substance: '', concentration: '', vehicle: '', posology: '', duration: '' },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:text-teal-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar item
            </button>
          </div>
          {items.map((item, idx) => (
            <div key={idx} className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 md:grid-cols-5">
              <input
                type="text"
                required
                placeholder="Substância / Ativo *"
                value={item.substance}
                onChange={(e) => updateItem(idx, 'substance', e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Concentração (ex.: 5%)"
                value={item.concentration}
                onChange={(e) => updateItem(idx, 'concentration', e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Veículo (ex.: Loção 60mL)"
                value={item.vehicle}
                onChange={(e) => updateItem(idx, 'vehicle', e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Posologia"
                value={item.posology}
                onChange={(e) => updateItem(idx, 'posology', e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Duração (ex.: 90 dias)"
                value={item.duration}
                onChange={(e) => updateItem(idx, 'duration', e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Orientações gerais</label>
            <textarea
              rows={2}
              value={generalInstructions}
              onChange={(e) => setGeneralInstructions(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Prescrição digitalizada assinada (opcional — OPFS)
            </label>
            <input
              type="file"
              accept="application/pdf,image/*"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-lg bg-teal-900 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
          >
            Salvar prescrição
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {list.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Nenhuma prescrição registrada para este paciente.
          </div>
        ) : (
          list.map((rx) => {
            let parsedItems: PrescriptionItem[] = [];
            try {
              parsedItems = JSON.parse(rx.items_json || '[]');
            } catch {
              parsedItems = [];
            }
            return (
              <article key={rx.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{rx.title}</h3>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {rx.prescribed_at} · {rx.prescriber_name} ({rx.prescriber_registry})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadPrescriptionPdf({ clinicName, patient, prescription: rx })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      Gerar PDF
                    </button>
                    {rx.blob_id && (
                      <button
                        type="button"
                        onClick={() => void downloadOpfsBlob(rx.blob_id!)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        Anexo
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await deletePrescription(rx.id, rx.blob_id);
                        await load();
                        onDataChanged();
                      }}
                      className="rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      aria-label="Excluir prescrição"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-700">
                  {parsedItems.map((it, i) => (
                    <li key={i}>
                      <strong>
                        {it.substance}
                        {it.concentration ? ` ${it.concentration}` : ''}
                      </strong>
                      {it.vehicle ? ` — ${it.vehicle}` : ''}
                      {it.posology ? ` · ${it.posology}` : ''}
                      {it.duration ? ` (${it.duration})` : ''}
                    </li>
                  ))}
                </ol>
                {rx.general_instructions && (
                  <p className="text-xs text-slate-500 pt-1 border-t border-slate-100">
                    {rx.general_instructions}
                  </p>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
};

// ============================================================================
// RETORNO
// ============================================================================

export const FollowUpsView: React.FC<{ patient: Patient; onDataChanged: () => void }> = ({
  patient,
  onDataChanged,
}) => {
  const [items, setItems] = useState<FollowUpRecord[]>([]);
  const [visitDate, setVisitDate] = useState(todayIso);
  const [nextVisitDate, setNextVisitDate] = useState('');
  const [adherence, setAdherence] = useState<FollowUpRecord['adherence']>('Alta');
  const [evolution, setEvolution] =
    useState<FollowUpRecord['clinical_evolution']>('Melhora Parcial');
  const [feedback, setFeedback] = useState('');
  const [adjustments, setAdjustments] = useState('');

  const load = async () => setItems(await listFollowUps(patient.id));
  useEffect(() => {
    void load();
  }, [patient.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveFollowUp({
      patient_id: patient.id,
      visit_date: visitDate,
      next_visit_date: nextVisitDate || null,
      adherence,
      clinical_evolution: evolution,
      shedding_feedback: feedback || null,
      adjustments: adjustments || null,
    });
    setNextVisitDate('');
    setFeedback('');
    setAdjustments('');
    await load();
    onDataChanged();
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Consultas de Retorno</h1>
        <p className="mt-1 text-sm text-slate-600">
          Paciente: <strong className="text-slate-900">{patient.full_name}</strong>
        </p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Data do retorno</label>
            <input
              type="date"
              value={visitDate}
              onChange={(e) => setVisitDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Próximo retorno</label>
            <input
              type="date"
              value={nextVisitDate}
              onChange={(e) => setNextVisitDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Adesão ao tratamento</label>
            <select
              value={adherence}
              onChange={(e) => setAdherence(e.target.value as FollowUpRecord['adherence'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Alta">Alta</option>
              <option value="Moderada">Moderada</option>
              <option value="Baixa">Baixa</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Evolução clínica</label>
            <select
              value={evolution}
              onChange={(e) =>
                setEvolution(e.target.value as FollowUpRecord['clinical_evolution'])
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Melhora Expressiva">Melhora Expressiva</option>
              <option value="Melhora Parcial">Melhora Parcial</option>
              <option value="Estável">Estável</option>
              <option value="Piora">Piora</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Relato de queda / sintomas</label>
            <textarea
              rows={2}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Ajustes de conduta</label>
            <textarea
              rows={2}
              value={adjustments}
              onChange={(e) => setAdjustments(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-lg bg-teal-900 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
          >
            Registrar retorno
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {items.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">Nenhum retorno registrado.</p>
        ) : (
          items.map((f) => (
            <div key={f.id} className="flex items-start justify-between gap-4 p-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {f.clinical_evolution} · Adesão {f.adherence}
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Visita {f.visit_date}
                  {f.next_visit_date ? ` · Próximo retorno ${f.next_visit_date}` : ''}
                </p>
                {f.shedding_feedback && (
                  <p className="mt-1.5 text-xs text-slate-700">{f.shedding_feedback}</p>
                )}
                {f.adjustments && (
                  <p className="mt-1 text-xs text-slate-500">Ajustes: {f.adjustments}</p>
                )}
              </div>
              <button
                type="button"
                onClick={async () => {
                  await deleteFollowUp(f.id);
                  await load();
                  onDataChanged();
                }}
                className="rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                aria-label="Excluir retorno"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

// ============================================================================
// DOCUMENTOS (Termo LGPD PDF + Anexos em OPFS)
// ============================================================================

export const DocumentsView: React.FC<{
  patient: Patient;
  clinicName: string;
  prescriberName: string;
  onDataChanged: () => void;
}> = ({ patient, clinicName, prescriberName, onDataChanged }) => {
  const [docs, setDocs] = useState<ClinicalDocumentRecord[]>([]);
  const [docDate, setDocDate] = useState(todayIso);
  const [docType, setDocType] = useState<ClinicalDocumentRecord['doc_type']>('Termo LGPD');
  const [title, setTitle] = useState('');
  const [contentText, setContentText] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const load = async () => setDocs(await listClinicalDocuments(patient.id));
  useEffect(() => {
    void load();
  }, [patient.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    let attachment: { filename: string; mimeType: string; bytes: Uint8Array } | undefined;
    if (file) {
      attachment = {
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        bytes: new Uint8Array(await file.arrayBuffer()),
      };
    }
    await saveClinicalDocument({
      patient_id: patient.id,
      doc_date: docDate,
      doc_type: docType,
      title: title.trim(),
      content_text: contentText || null,
      attachment,
    });
    setTitle('');
    setContentText('');
    setFile(null);
    await load();
    onDataChanged();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Documentos e Termos Clínicos
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Paciente: <strong className="text-slate-900">{patient.full_name}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => downloadLgpdConsentPdf({ clinicName, prescriberName, patient })}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-900 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
        >
          <FileDown className="h-4 w-4" />
          Gerar Termo LGPD (PDF)
        </button>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
            <input
              type="date"
              value={docDate}
              onChange={(e) => setDocDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tipo</label>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as ClinicalDocumentRecord['doc_type'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Termo LGPD">Termo LGPD</option>
              <option value="Autorização de Imagem">Autorização de Imagem</option>
              <option value="Relatório Clínico">Relatório Clínico</option>
              <option value="Declaração">Declaração</option>
              <option value="Anexo Externo">Anexo Externo</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Título *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Termo LGPD assinado digitalizado"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Anexar arquivo (PDF, imagem, vídeo — salvo no OPFS)
            </label>
            <input
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Texto / resumo</label>
            <input
              type="text"
              value={contentText}
              onChange={(e) => setContentText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-900 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
          >
            <FilePlus2 className="h-4 w-4" />
            Arquivar documento
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {docs.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">Nenhum documento arquivado.</p>
        ) : (
          docs.map((d) => (
            <div key={d.id} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{d.title}</h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {d.doc_date} · {d.doc_type}
                  {d.blob_size_bytes ? ` · ${formatBytes(d.blob_size_bytes)}` : ''}
                  {d.blob_sha256 ? ` · SHA ${d.blob_sha256.slice(0, 8)}` : ''}
                </p>
                {d.content_text && <p className="mt-1 text-xs text-slate-600">{d.content_text}</p>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {d.blob_id && (
                  <button
                    type="button"
                    onClick={() => void downloadOpfsBlob(d.blob_id!)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {d.blob_filename || 'Baixar'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await deleteClinicalDocument(d.id, d.blob_id);
                    await load();
                    onDataChanged();
                  }}
                  className="rounded p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                  aria-label="Excluir documento"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

// ============================================================================
// RESUMO CONSOLIDADO & HISTÓRICO CRONOLÓGICO
// ============================================================================

export const PatientSummaryView: React.FC<{
  patient: Patient;
  clinicName: string;
  onNavigate: (module: ModuleKey) => void;
}> = ({ patient, clinicName, onNavigate }) => {
  const [bundle, setBundle] = useState<Awaited<ReturnType<typeof getPatientClinicalBundle>> | null>(
    null
  );

  useEffect(() => {
    void getPatientClinicalBundle(patient.id).then(setBundle);
  }, [patient.id]);

  if (!bundle) {
    return <div className="h-64 rounded-xl bg-slate-100 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Resumo do Prontuário
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {patient.full_name} · {patient.sex}
            {patient.birth_date ? ` · Nasc. ${patient.birth_date}` : ''} ·{' '}
            {patient.lgpd_consent ? 'Consentimento LGPD ativo' : 'LGPD pendente'}
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadPatientSummaryPdf({
              clinicName,
              patient,
              anamneses: bundle.anamneses,
              diagnoses: bundle.diagnoses,
              treatments: bundle.treatments,
              exams: bundle.exams,
              followUps: bundle.followUps,
              trichoscopyCount: bundle.trichoscopies.length,
            })
          }
          className="inline-flex items-center gap-2 rounded-lg bg-teal-900 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
        >
          <FileDown className="h-4 w-4" />
          Exportar resumo (PDF)
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {[
          { label: 'Anamneses', value: bundle.anamneses.length, mod: 'anamnese' as ModuleKey },
          { label: 'Tricoscopias', value: bundle.trichoscopies.length, mod: 'tricoscopia' as ModuleKey },
          { label: 'Diagnósticos', value: bundle.diagnoses.length, mod: 'diagnostico' as ModuleKey },
          { label: 'Tratamentos', value: bundle.treatments.length, mod: 'tratamento' as ModuleKey },
          { label: 'Prescrições', value: bundle.prescriptions.length, mod: 'prescricao' as ModuleKey },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.mod)}
            className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-teal-700 transition-colors cursor-pointer"
          >
            <p className="text-xs text-slate-500">{card.label}</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {card.value}
            </p>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Diagnósticos e Tratamentos Ativos</h2>
          {bundle.diagnoses.length === 0 && bundle.treatments.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhum diagnóstico ou tratamento lançado ainda.</p>
          ) : (
            <div className="space-y-3 text-xs">
              {bundle.diagnoses.slice(0, 3).map((d) => (
                <div key={d.id} className="border-b border-slate-100 pb-2">
                  <p className="font-semibold text-slate-900">
                    {d.condition_name} {d.cid10_code ? `(${d.cid10_code})` : ''}
                  </p>
                  <p className="text-slate-500">
                    {d.severity} · {d.status}
                    {d.classification_scale ? ` · ${d.classification_scale}` : ''}
                  </p>
                </div>
              ))}
              {bundle.treatments.slice(0, 3).map((t) => (
                <div key={t.id} className="border-b border-slate-100 pb-2 last:border-0">
                  <p className="font-semibold text-slate-900">{t.title}</p>
                  <p className="text-slate-500 tabular-nums">
                    {t.status} · {t.sessions_completed}/{t.sessions_planned} sessões · {t.modality}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Últimas Tricoscopias</h2>
            <button
              type="button"
              onClick={() => onNavigate('tricoscopia')}
              className="text-xs font-medium text-teal-800 hover:text-teal-950 cursor-pointer"
            >
              Abrir galeria
            </button>
          </div>
          {bundle.trichoscopies.length === 0 ? (
            <p className="text-xs text-slate-500">Sem imagens tricoscópicas capturadas.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              {bundle.trichoscopies.slice(0, 3).map((tr) => (
                <div key={tr.id} className="space-y-1">
                  <div className="aspect-square overflow-hidden rounded-lg border border-slate-200">
                    <BlobMediaPreview
                      blobId={tr.blob_id}
                      mimeType={tr.mime_type}
                      alt={tr.scalp_region}
                    />
                  </div>
                  <p className="truncate text-[11px] font-medium text-slate-700">
                    {tr.scalp_region}
                  </p>
                  <p className="text-[10px] font-mono text-slate-400 tabular-nums">
                    {tr.captured_at}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export const PatientHistoryTimelineView: React.FC<{ patient: Patient }> = ({ patient }) => {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('Todos');

  useEffect(() => {
    void getPatientClinicalBundle(patient.id).then((b) => setEvents(b.timeline));
  }, [patient.id]);

  const categories = [
    'Todos',
    'Anamnese',
    'Tricoscopia',
    'Diagnóstico',
    'Exame',
    'Tratamento',
    'Prescrição',
    'Retorno',
    'Documento',
  ];

  const filtered =
    categoryFilter === 'Todos'
      ? events
      : events.filter((ev) => ev.category === categoryFilter);

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Histórico Cronológico do Paciente
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Linha do tempo unificada de <strong className="text-slate-900">{patient.full_name}</strong>{' '}
          ({events.length} evento(s) no prontuário).
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              categoryFilter === cat
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Nenhum evento encontrado nesta categoria.
        </div>
      ) : (
        <ol className="relative space-y-4 border-l border-slate-200 ml-3 pl-6">
          {filtered.map((ev) => (
            <li key={`${ev.category}-${ev.id}`} className="relative rounded-xl border border-slate-200 bg-white p-4">
              <span
                aria-hidden="true"
                className="absolute -left-[31px] top-5 h-2.5 w-2.5 rounded-full border-2 border-teal-800 bg-white"
              />
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {ev.date} · <span className="font-sans font-semibold text-teal-900">{ev.category}</span>
                  </p>
                  <h3 className="mt-0.5 text-sm font-semibold text-slate-900">{ev.title}</h3>
                  <p className="mt-1 text-xs text-slate-600">{ev.summary}</p>
                </div>
                {ev.blobId && ev.mimeType?.startsWith('image/') && (
                  <div className="h-16 w-20 overflow-hidden rounded-lg border border-slate-200 shrink-0">
                    <BlobMediaPreview
                      blobId={ev.blobId}
                      mimeType={ev.mimeType}
                      alt={ev.title}
                    />
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
