/**
 * Gerador de documentos e prescrições em PDF 100% no cliente (jsPDF),
 * sem dependência de conexão com a internet.
 */

import { jsPDF } from 'jspdf';
import type {
  Anamnesis,
  DiagnosisRecord,
  FollowUpRecord,
  LabExamRecord,
  Patient,
  PrescriptionItem,
  PrescriptionRecord,
  TreatmentRecord,
} from '../types/clinical';

function formatDateBr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const clean = iso.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function addPageHeader(doc: jsPDF, clinicName: string, subtitle: string): number {
  doc.setFillColor(15, 76, 92);
  doc.rect(0, 0, 210, 24, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(clinicName || 'TrichoClin — Tricologia Clínica', 15, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(subtitle, 15, 17.5);

  doc.setTextColor(15, 23, 42);
  return 34;
}

function addFooter(doc: jsPDF) {
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(15, 282, 195, 282);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Documento gerado localmente (modo offline — LGPD) em ${new Date().toLocaleString('pt-BR')}`,
      15,
      287
    );
    doc.text(`Página ${i} de ${pageCount}`, 195, 287, { align: 'right' });
  }
}

export function downloadPrescriptionPdf(params: {
  clinicName: string;
  patient: Patient;
  prescription: PrescriptionRecord;
}): void {
  const { clinicName, patient, prescription } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = addPageHeader(doc, clinicName, 'Prescrição Tricológica Clínica');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Paciente: ${patient.full_name}`, 15, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const metaLine = [
    patient.cpf_masked ? `Documento: ${patient.cpf_masked}` : null,
    patient.birth_date ? `Nascimento: ${formatDateBr(patient.birth_date)}` : null,
    `Data da prescrição: ${formatDateBr(prescription.prescribed_at)}`,
  ]
    .filter(Boolean)
    .join('   |   ');
  doc.text(metaLine, 15, y);
  y += 6;

  doc.setDrawColor(203, 213, 225);
  doc.line(15, y, 195, y);
  y += 9;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(prescription.title, 15, y);
  y += 8;

  let items: PrescriptionItem[] = [];
  try {
    items = JSON.parse(prescription.items_json || '[]');
  } catch {
    items = [];
  }

  items.forEach((item, idx) => {
    if (y > 245) {
      doc.addPage();
      y = 22;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(
      `${idx + 1}. ${item.substance}${item.concentration ? ` — ${item.concentration}` : ''}`,
      15,
      y
    );
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    if (item.vehicle) {
      const lines = doc.splitTextToSize(`Veículo / Apresentação: ${item.vehicle}`, 175);
      doc.text(lines, 20, y);
      y += lines.length * 4.8;
    }
    if (item.posology) {
      const lines = doc.splitTextToSize(`Posologia: ${item.posology}`, 175);
      doc.text(lines, 20, y);
      y += lines.length * 4.8;
    }
    if (item.duration) {
      doc.text(`Duração: ${item.duration}`, 20, y);
      y += 5.5;
    }
    y += 3;
  });

  if (prescription.general_instructions) {
    y += 4;
    if (y > 240) {
      doc.addPage();
      y = 22;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('Orientações Gerais', 15, y);
    y += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const instrLines = doc.splitTextToSize(prescription.general_instructions, 180);
    doc.text(instrLines, 15, y);
    y += instrLines.length * 5 + 8;
  }

  // Bloco de assinatura
  const sigY = Math.max(y + 14, 244);
  doc.setDrawColor(100, 116, 139);
  doc.line(55, sigY, 155, sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(prescription.prescriber_name, 105, sigY + 5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(prescription.prescriber_registry, 105, sigY + 10, { align: 'center' });

  addFooter(doc);
  const safeName = patient.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`prescricao-${safeName}-${prescription.prescribed_at}.pdf`);
}

export function downloadLgpdConsentPdf(params: {
  clinicName: string;
  prescriberName: string;
  patient: Patient;
}): void {
  const { clinicName, prescriberName, patient } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = addPageHeader(
    doc,
    clinicName,
    'Termo de Consentimento para Tratamento de Dados de Saúde (LGPD — Lei nº 13.709/2018)'
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Identificação do Titular (Paciente)', 15, y);
  y += 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Nome completo: ${patient.full_name}`, 15, y);
  y += 5.2;
  doc.text(
    `Documento: ${patient.cpf_masked || 'Não informado'}   |   Nascimento: ${formatDateBr(patient.birth_date)}   |   Telefone: ${patient.phone || 'Não informado'}`,
    15,
    y
  );
  y += 9;

  const paragraphs = [
    '1. FINALIDADE: Autorizo o registro e o armazenamento dos meus dados pessoais e dados sensíveis de saúde (anamnese, exames laboratoriais, diagnósticos, prescrições, evolução clínica e registros fotográficos/tricoscópicos do couro cabeludo e hastes capilares) exclusivamente para fins de avaliação, acompanhamento e documentação do tratamento tricológico.',
    '2. ARMAZENAMENTO LOCAL E SEGURANÇA: Fui informado(a) de que o prontuário eletrônico opera localmente no dispositivo da clínica (sem envio automático a servidores de terceiros) e que cópias de segurança são geradas somente de forma criptografada sob custódia do profissional responsável.',
    `3. AUTORIZAÇÃO DE REGISTRO DE IMAGENS CLÍNICAS: ${patient.lgpd_image_consent ? 'AUTORIZADO para fins exclusivos de documentação evolutiva em prontuário tricoscópico.' : 'NÃO AUTORIZADO / PENDENTE DE ASSINATURA.'}`,
    '4. DIREITOS DO TITULAR (ART. 18 DA LGPD): A qualquer momento posso solicitar acesso, retificação, cópia ou eliminação dos meus dados pessoais e arquivos de imagem armazenados, respeitados os prazos legais de guarda de prontuário.',
  ];

  for (const text of paragraphs) {
    const lines = doc.splitTextToSize(text, 180);
    doc.text(lines, 15, y);
    y += lines.length * 5.1 + 4;
  }

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Status registrado no sistema: ${patient.lgpd_consent ? `Consentimento registrado em ${formatDateBr(patient.lgpd_consent_at)} (Versão ${patient.lgpd_consent_version})` : 'Aguardando assinatura e confirmação'}`,
    15,
    y
  );
  y += 28;

  doc.setDrawColor(100, 116, 139);
  doc.line(20, y, 95, y);
  doc.line(115, y, 190, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(patient.full_name, 57.5, y + 5, { align: 'center' });
  doc.text('Assinatura do Paciente / Responsável', 57.5, y + 9.5, { align: 'center' });
  doc.text(prescriberName || 'Profissional Responsável', 152.5, y + 5, { align: 'center' });
  doc.text(clinicName || 'Clínica de Tricologia', 152.5, y + 9.5, { align: 'center' });

  addFooter(doc);
  const safeName = patient.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`termo-lgpd-${safeName}.pdf`);
}

export function downloadPatientSummaryPdf(params: {
  clinicName: string;
  patient: Patient;
  anamneses: Anamnesis[];
  diagnoses: DiagnosisRecord[];
  treatments: TreatmentRecord[];
  exams: LabExamRecord[];
  followUps: FollowUpRecord[];
  trichoscopyCount: number;
}): void {
  const { clinicName, patient, anamneses, diagnoses, treatments, exams, followUps, trichoscopyCount } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = addPageHeader(doc, clinicName, 'Resumo do Prontuário Tricológico Clínico');

  const ensureSpace = (needed: number) => {
    if (y + needed > 272) {
      doc.addPage();
      y = 20;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(patient.full_name, 15, y);
  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `Nascimento: ${formatDateBr(patient.birth_date)} · Sexo: ${patient.sex} · Telefone: ${patient.phone || '—'} · Tricoscopias registradas: ${trichoscopyCount}`,
    15,
    y
  );
  y += 9;

  const drawSection = (title: string, lines: string[]) => {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 76, 92);
    doc.text(title, 15, y);
    y += 2;
    doc.setDrawColor(226, 232, 240);
    doc.line(15, y, 195, y);
    y += 5.5;
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);

    if (lines.length === 0) {
      doc.setTextColor(100, 116, 139);
      doc.text('Sem registros lançados neste módulo.', 15, y);
      doc.setTextColor(15, 23, 42);
      y += 7;
      return;
    }

    for (const line of lines) {
      const wrapped = doc.splitTextToSize(line, 180);
      ensureSpace(wrapped.length * 4.8 + 3);
      doc.text(wrapped, 15, y);
      y += wrapped.length * 4.8 + 2;
    }
    y += 3;
  };

  drawSection(
    'Anamnese mais recente',
    anamneses.slice(0, 2).map(
      (a) =>
        `[${formatDateBr(a.recorded_at)}] Queixa: ${a.chief_complaint}. Início: ${a.onset_duration || '—'}. Padrão: ${a.shedding_pattern || '—'}. Histórico familiar: ${a.family_history || '—'}.`
    )
  );

  drawSection(
    'Diagnósticos',
    diagnoses.map(
      (d) =>
        `[${formatDateBr(d.diagnosed_at)}] ${d.condition_name}${d.cid10_code ? ` (${d.cid10_code})` : ''} — ${d.severity} / ${d.status}${d.classification_scale ? ` · Escala: ${d.classification_scale}` : ''}`
    )
  );

  drawSection(
    'Tratamentos',
    treatments.map(
      (t) =>
        `[${formatDateBr(t.start_date)}] ${t.title} (${t.status}) — ${t.sessions_completed}/${t.sessions_planned} sessões · ${t.modality}`
    )
  );

  drawSection(
    'Exames Registrados',
    exams.slice(0, 8).map(
      (e) => `[${formatDateBr(e.exam_date)}] ${e.exam_name} (${e.reference_status}): ${e.result_summary}`
    )
  );

  drawSection(
    'Últimos Retornos',
    followUps.slice(0, 5).map(
      (f) =>
        `[${formatDateBr(f.visit_date)}] Evolução: ${f.clinical_evolution} · Adesão: ${f.adherence}${f.next_visit_date ? ` · Próximo retorno: ${formatDateBr(f.next_visit_date)}` : ''}`
    )
  );

  addFooter(doc);
  const safeName = patient.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`resumo-prontuario-${safeName}.pdf`);
}
