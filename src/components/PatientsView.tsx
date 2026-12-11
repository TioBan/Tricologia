import React, { useEffect, useState } from 'react';
import {
  FileDown,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  deletePatientWithLgpdErasure,
  listPatients,
  savePatient,
} from '../services/dbClient';
import { downloadLgpdConsentPdf } from '../services/pdfGenerator';
import type { ModuleKey, Patient } from '../types/clinical';

interface PatientsViewProps {
  activePatient: Patient | null;
  clinicName: string;
  prescriberName: string;
  onSelectPatient: (patient: Patient, navigateTo?: ModuleKey) => void;
  onDataChanged: () => void;
}

const EMPTY_FORM = {
  id: '' as string | undefined,
  full_name: '',
  cpf_masked: '',
  birth_date: '',
  sex: 'F' as Patient['sex'],
  phone: '',
  email: '',
  profession: '',
  address: '',
  emergency_contact: '',
  lgpd_consent: true,
  lgpd_consent_at: '',
  lgpd_consent_version: '1.0',
  lgpd_image_consent: true,
  notes: '',
};

export const PatientsView: React.FC<PatientsViewProps> = ({
  activePatient,
  clinicName,
  prescriberName,
  onSelectPatient,
  onDataChanged,
}) => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Patient | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  const load = async (q = search) => {
    setLoading(true);
    try {
      const rows = await listPatients(q);
      setPatients(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao listar pacientes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load('');
  }, []);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    void load(value);
  };

  const openNewForm = () => {
    setForm({ ...EMPTY_FORM, id: undefined });
    setError(null);
    setShowForm(true);
  };

  const openEditForm = (p: Patient) => {
    setForm({
      id: p.id,
      full_name: p.full_name,
      cpf_masked: p.cpf_masked || '',
      birth_date: p.birth_date || '',
      sex: p.sex,
      phone: p.phone || '',
      email: p.email || '',
      profession: p.profession || '',
      address: p.address || '',
      emergency_contact: p.emergency_contact || '',
      lgpd_consent: Boolean(p.lgpd_consent),
      lgpd_consent_at: p.lgpd_consent_at || '',
      lgpd_consent_version: p.lgpd_consent_version || '1.0',
      lgpd_image_consent: Boolean(p.lgpd_image_consent),
      notes: p.notes || '',
    });
    setError(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.full_name.trim()) {
      setError('Informe o nome completo do paciente.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await savePatient({
        id: form.id,
        full_name: form.full_name,
        cpf_masked: form.cpf_masked || null,
        birth_date: form.birth_date || null,
        sex: form.sex,
        phone: form.phone || null,
        email: form.email || null,
        profession: form.profession || null,
        address: form.address || null,
        emergency_contact: form.emergency_contact || null,
        lgpd_consent: form.lgpd_consent ? 1 : 0,
        lgpd_consent_at: form.lgpd_consent
          ? form.lgpd_consent_at || new Date().toISOString()
          : null,
        lgpd_consent_version: form.lgpd_consent_version || '1.0',
        lgpd_image_consent: form.lgpd_image_consent ? 1 : 0,
        notes: form.notes || null,
      });
      setShowForm(false);
      await load(search);
      onSelectPatient(saved);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar paciente.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteLgpd = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await deletePatientWithLgpdErasure(deleteTarget.id);
      setDeleteTarget(null);
      setDeleteConfirmText('');
      await load(search);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir dados do paciente.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Cadastro de Pacientes
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Cada prontuário possui identificador único (chave primária SQLite) com registro de
            consentimento e direito de eliminação LGPD.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewForm}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-900 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <UserPlus className="h-4 w-4" />
          Novo paciente
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
        >
          {error}
        </div>
      )}

      {/* Formulário de Cadastro / Edição */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-6"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-base font-semibold text-slate-900">
              {form.id ? 'Editar cadastro do paciente' : 'Novo cadastro de paciente'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              aria-label="Fechar formulário"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nome completo *
              </label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                placeholder="Ex.: Mariana Albuquerque Silva"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                CPF ou Documento
              </label>
              <input
                type="text"
                value={form.cpf_masked}
                onChange={(e) => setForm({ ...form, cpf_masked: e.target.value })}
                placeholder="000.000.000-00"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Data de nascimento
              </label>
              <input
                type="date"
                value={form.birth_date}
                onChange={(e) => setForm({ ...form, birth_date: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sexo</label>
              <select
                value={form.sex}
                onChange={(e) => setForm({ ...form, sex: e.target.value as Patient['sex'] })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
              >
                <option value="F">Feminino</option>
                <option value="M">Masculino</option>
                <option value="Outro">Outro</option>
                <option value="Não informado">Não informado</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Telefone / WhatsApp
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="(11) 99999-0000"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">E-mail</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="paciente@email.com"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Profissão</label>
              <input
                type="text"
                value={form.profession}
                onChange={(e) => setForm({ ...form, profession: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Contato de emergência
              </label>
              <input
                type="text"
                value={form.emergency_contact}
                onChange={(e) => setForm({ ...form, emergency_contact: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Endereço</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Observações administrativas / alertas
              </label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>
          </div>

          {/* Seção LGPD */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-teal-800" />
              Privacidade e Consentimento LGPD (Lei nº 13.709/2018)
            </div>
            <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.lgpd_consent}
                onChange={(e) => setForm({ ...form, lgpd_consent: e.target.checked })}
                className="mt-1 h-4 w-4 rounded border-slate-300 accent-teal-900"
              />
              <span>
                Titular consentiu com o armazenamento local de dados sensíveis de saúde no
                prontuário tricológico (Termo v{form.lgpd_consent_version}).
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.lgpd_image_consent}
                onChange={(e) => setForm({ ...form, lgpd_image_consent: e.target.checked })}
                className="mt-1 h-4 w-4 rounded border-slate-300 accent-teal-900"
              />
              <span>
                Titular autorizou registro fotográfico e tricoscópico exclusivo para documentação
                clínica evolutiva.
              </span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-900 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving ? 'Salvando em transação…' : 'Salvar paciente'}
            </button>
          </div>
        </form>
      )}

      {/* Barra de busca e tabela */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Buscar por nome, CPF, telefone ou e-mail…"
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
            />
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            {patients.length} paciente(s) listado(s)
          </p>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((k) => (
              <div key={k} className="h-11 rounded bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : patients.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-800">
              {search ? 'Nenhum paciente encontrado para essa busca.' : 'Nenhum paciente cadastrado.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Cadastre um paciente para vincular anamneses, imagens tricoscópicas, exames e
              prescrições.
            </p>
            {!search && (
              <button
                type="button"
                onClick={openNewForm}
                className="mt-4 rounded-lg bg-teal-900 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                Cadastrar primeiro paciente
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Paciente</th>
                  <th className="px-4 py-3">Contato</th>
                  <th className="px-4 py-3">LGPD</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patients.map((p) => {
                  const isActive = activePatient?.id === p.id;
                  return (
                    <tr
                      key={p.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        isActive ? 'bg-teal-50/40' : ''
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-900">
                          {p.full_name}
                          {isActive && (
                            <span className="ml-2 text-xs font-medium text-teal-800">
                              · Selecionado
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                          {p.cpf_masked || 'Sem documento'} · {p.sex}
                          {p.birth_date ? ` · ${p.birth_date}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                        <div>{p.phone || '—'}</div>
                        <div className="text-slate-400">{p.email || ''}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <span
                          className={
                            p.lgpd_consent ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'
                          }
                        >
                          {p.lgpd_consent ? 'Consentimento OK' : 'Pendente'}
                        </span>
                        <div className="text-slate-400">
                          {p.lgpd_image_consent ? 'Imagem autorizada' : 'Sem aut. imagem'}
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectPatient(p, 'tricoscopia')}
                            title="Selecionar paciente e abrir tricoscopia"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            Selecionar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadLgpdConsentPdf({
                                clinicName,
                                prescriberName,
                                patient: p,
                              })
                            }
                            title="Baixar Termo LGPD em PDF"
                            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                          >
                            <FileDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(p)}
                            title="Editar cadastro"
                            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteTarget(p);
                              setDeleteConfirmText('');
                            }}
                            title="Exclusão integral LGPD (banco + OPFS)"
                            className="rounded-md border border-slate-200 bg-white p-1.5 text-rose-600 hover:border-rose-300 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de confirmação de exclusão LGPD */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">
              Exclusão integral de dados (LGPD)
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Esta ação removerá permanentemente <strong>{deleteTarget.full_name}</strong> do banco
              SQLite (por integridade referencial <code>ON DELETE CASCADE</code>: anamneses,
              tricoscopias, exames, diagnósticos, prescrições, retornos e documentos) e apagará
              todos os seus arquivos binários no OPFS.
            </p>
            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Digite <strong>EXCLUIR</strong> para confirmar
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="EXCLUIR"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-rose-600 focus:outline-none"
              />
            </div>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleteConfirmText.trim().toUpperCase() !== 'EXCLUIR' || deleting}
                onClick={handleConfirmDeleteLgpd}
                className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Eliminando dados…' : 'Confirmar exclusão LGPD'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
