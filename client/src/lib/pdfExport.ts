import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AppSettings, EquipmentDetailResponse, MaintenanceLog, PartReplacement, SparePart } from '../types';
import {
  CATEGORY_META,
  DISPOSITION_LABELS,
  formatCurrency,
  formatDate,
  formatDateTime,
  MAINT_TYPE_META,
  REASON_LABELS,
  STATUS_META,
} from './constants';

async function loadLogoDataUrl(logoFilename?: string): Promise<string | null> {
  if (!logoFilename) return null;
  try {
    const res = await fetch(`/uploads/${logoFilename}`);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSide = 240;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = (e) => {
        URL.revokeObjectURL(url);
        reject(e);
      };
      img.src = url;
    });
  } catch {
    return null;
  }
}

function drawHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  settings?: AppSettings,
  logoDataUrl?: string | null
) {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Navy header bar
  doc.setFillColor(11, 37, 69);
  doc.rect(0, 0, pageWidth, 30, 'F');
  // Sky accent stripe
  doc.setFillColor(14, 165, 233);
  doc.rect(0, 30, pageWidth, 1.5, 'F');

  let textX = 14;
  if (logoDataUrl) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(12, 4.5, 21, 21, 2, 2, 'F');
      doc.addImage(logoDataUrl, 'PNG', 13.5, 6, 18, 18);
      textX = 37;
    } catch {}
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text(settings?.org_name || 'PERUM LPPNPI (AIRNAV INDONESIA)', textX, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(186, 230, 253);
  const subLine = [
    settings?.branch_name || 'Divisi Teknik CNS-ATM',
    settings?.branch_code ? `(${settings.branch_code})` : '',
    settings?.company_phone ? `• ${settings.company_phone}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  doc.text(subLine, textX, 16.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(title, textX, 24.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(226, 232, 240);
  doc.text(subtitle, pageWidth - 14, 16.5, { align: 'right' });
  doc.text(`Dicetak: ${formatDateTime(new Date().toISOString())}`, pageWidth - 14, 23, { align: 'right' });

  doc.setTextColor(15, 23, 42);
}

function addFooters(doc: jsPDF) {
  const pages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('SIPAL AirNav — Dokumen Resmi Riwayat Pemeliharaan Peralatan CNS-ATM', 14, pageHeight - 8);
    doc.text(`Halaman ${i} dari ${pages}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
  }
}

export async function exportEquipmentCardPdf(detail: EquipmentDetailResponse, settings?: AppSettings) {
  const { equipment: eq, maintenance, replacements, summary } = detail;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoDataUrl = await loadLogoDataUrl(settings?.company_logo);

  drawHeader(
    doc,
    'KARTU RIWAYAT PERALATAN (EQUIPMENT HISTORY CARD)',
    `Kode Alat: ${eq.code}`,
    settings,
    logoDataUrl
  );

  // Section 1: Equipment Identity & Lifecycle
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(11, 37, 69);
  doc.text('1. IDENTITAS & SIKLUS HIDUP PERALATAN', 14, 37);

  autoTable(doc, {
    startY: 40,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [15, 23, 42] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 38 },
      1: { cellWidth: 53 },
      2: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 38 },
      3: { cellWidth: 53 },
    },
    body: [
      ['Kode Alat', eq.code, 'Kategori', CATEGORY_META[eq.category]?.label || eq.category],
      ['Nama Peralatan', eq.name, 'Status Saat Ini', STATUS_META[eq.status]?.label || eq.status],
      ['Merk / Model', `${eq.brand || '-'} / ${eq.model || '-'}`, 'Serial Number', eq.serial_number || '-'],
      ['No. BMN / Inventaris', eq.asset_number || '-', 'Lokasi Penempatan', eq.location],
      ['Tanggal Pembelian', formatDate(eq.purchase_date), 'Nilai Perolehan', formatCurrency(eq.purchase_price)],
      ['Vendor / Penyedia', eq.vendor || '-', 'No. PO / Kontrak', eq.po_number || '-'],
      ['Tanggal Terpasang', formatDate(eq.install_date), 'Tgl Commissioning', formatDate(eq.commissioning_date)],
      ['No. BA Pemasangan', eq.ba_install_number || '-', 'Masa Garansi s/d', formatDate(eq.warranty_until)],
      ['Frekuensi / Rating', `${eq.frequency || '-'} | ${eq.power_rating || '-'}`, 'Total Downtime', `${summary.total_downtime_minutes} menit`],
    ],
  });

  // Section 2: Maintenance History
  let y = (doc as any).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(11, 37, 69);
  doc.text(`2. RIWAYAT PEMELIHARAAN (${maintenance.length} Catatan)`, 14, y);

  autoTable(doc, {
    startY: y + 3,
    theme: 'striped',
    headStyles: { fillColor: [11, 37, 69], fontSize: 8, textColor: 255 },
    styles: { fontSize: 7.8, cellPadding: 2, overflow: 'linebreak' },
    head: [['Tanggal', 'No. WO', 'Jenis', 'Pekerjaan & Tindakan', 'Pengukuran', 'Kondisi', 'Teknisi']],
    body:
      maintenance.length > 0
        ? maintenance.map((m) => [
            formatDate(m.start_date),
            m.work_order_no || '-',
            MAINT_TYPE_META[m.type]?.label.split(' ')[0] || m.type,
            `${m.title}\n${m.actions_taken}`,
            m.measurements || '-',
            m.condition_after,
            m.technician_name,
          ])
        : [['—', '—', '—', 'Belum ada catatan pemeliharaan', '—', '—', '—']],
  });

  // Section 3: Part Replacements
  y = (doc as any).lastAutoTable.finalY + 8;
  if (y > 245) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(11, 37, 69);
  doc.text(`3. RIWAYAT PERGANTIAN PART / MODUL (${replacements.length} Catatan)`, 14, y);

  autoTable(doc, {
    startY: y + 3,
    theme: 'striped',
    headStyles: { fillColor: [19, 64, 116], fontSize: 8, textColor: 255 },
    styles: { fontSize: 7.8, cellPadding: 2, overflow: 'linebreak' },
    head: [['Tanggal', 'Nama Part & P/N', 'Qty', 'S/N Lama', 'S/N Baru', 'Alasan', 'Teknisi']],
    body:
      replacements.length > 0
        ? replacements.map((r) => [
            formatDate(r.replacement_date),
            `${r.part_name}\nP/N: ${r.part_number || '-'}`,
            `${r.quantity} ${r.unit}`,
            r.old_serial_number || '-',
            r.new_serial_number || '-',
            REASON_LABELS[r.reason] || r.reason,
            r.technician_name,
          ])
        : [['—', 'Belum ada riwayat pergantian part', '—', '—', '—', '—', '—']],
  });

  // Signature block
  y = (doc as any).lastAutoTable.finalY + 14;
  if (y > 255) {
    doc.addPage();
    y = 24;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Disiapkan oleh,', 36, y, { align: 'center' });
  doc.text('Mengetahui / Memeriksa,', 162, y, { align: 'center' });
  doc.text('Teknisi CNS-ATM', 36, y + 5, { align: 'center' });
  doc.text('Manajer / Supervisor Teknik', 162, y + 5, { align: 'center' });
  doc.line(16, y + 24, 56, y + 24);
  doc.line(138, y + 24, 186, y + 24);

  addFooters(doc);
  doc.save(`Kartu-Riwayat-${eq.code}.pdf`);
}

export async function exportMaintenanceReportPdf(
  logs: MaintenanceLog[],
  filterSubtitle: string,
  settings?: AppSettings
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const logoDataUrl = await loadLogoDataUrl(settings?.company_logo);
  drawHeader(doc, 'LAPORAN RIWAYAT PEMELIHARAAN PERALATAN CNS-ATM', filterSubtitle, settings, logoDataUrl);

  autoTable(doc, {
    startY: 36,
    theme: 'striped',
    headStyles: { fillColor: [11, 37, 69], fontSize: 8, textColor: 255 },
    styles: { fontSize: 7.5, cellPadding: 2, overflow: 'linebreak' },
    head: [['Tanggal', 'No. WO', 'Kode & Nama Alat', 'Jenis', 'Pekerjaan & Tindakan', 'Pengukuran', 'Downtime', 'Status Akhir', 'Teknisi']],
    body: logs.map((m) => [
      formatDate(m.start_date),
      m.work_order_no || '-',
      `${m.equipment_code || ''}\n${m.equipment_name || ''}`,
      m.type,
      `${m.title}\n${m.actions_taken}`,
      m.measurements || '-',
      `${m.downtime_minutes || 0} mnt`,
      m.condition_after,
      m.technician_name,
    ]),
  });

  addFooters(doc);
  doc.save(`Laporan-Pemeliharaan-AirNav-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportPartsReportPdf(
  replacements: PartReplacement[],
  inventory: SparePart[],
  filterSubtitle: string,
  settings?: AppSettings
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const logoDataUrl = await loadLogoDataUrl(settings?.company_logo);
  drawHeader(doc, 'LAPORAN PERGANTIAN PART & STOK SUKU CADANG', filterSubtitle, settings, logoDataUrl);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(11, 37, 69);
  doc.text(`1. RIWAYAT PERGANTIAN SUKU CADANG (${replacements.length} Transaksi)`, 14, 37);

  autoTable(doc, {
    startY: 40,
    theme: 'striped',
    headStyles: { fillColor: [11, 37, 69], fontSize: 8, textColor: 255 },
    styles: { fontSize: 7.5, cellPadding: 2 },
    head: [['Tanggal', 'Alat', 'Nama Part & P/N', 'Qty', 'S/N Lama', 'S/N Baru', 'Alasan', 'Disposisi Lama', 'Teknisi']],
    body: replacements.map((r) => [
      formatDate(r.replacement_date),
      `${r.equipment_code || ''}\n${r.equipment_name || ''}`,
      `${r.part_name}\nP/N: ${r.part_number || '-'}`,
      `${r.quantity} ${r.unit}`,
      r.old_serial_number || '-',
      r.new_serial_number || '-',
      REASON_LABELS[r.reason] || r.reason,
      DISPOSITION_LABELS[r.old_part_disposition] || r.old_part_disposition,
      r.technician_name,
    ]),
  });

  if (inventory.length > 0) {
    doc.addPage();
    drawHeader(doc, 'POSISI STOK SUKU CADANG GUDANG CNS-ATM', `Total Item: ${inventory.length}`, settings, logoDataUrl);
    autoTable(doc, {
      startY: 36,
      theme: 'striped',
      headStyles: { fillColor: [19, 64, 116], fontSize: 8, textColor: 255 },
      styles: { fontSize: 7.8, cellPadding: 2 },
      head: [['Kode', 'Part Number', 'Nama Suku Cadang', 'Kategori', 'Lokasi Rak', 'Stok', 'Min', 'Status', 'Harga Satuan']],
      body: inventory.map((s) => [
        s.part_code,
        s.part_number,
        s.name,
        s.category,
        s.storage_location || '-',
        `${s.stock_qty} ${s.unit}`,
        `${s.min_stock}`,
        s.stock_qty <= s.min_stock ? 'MENIPIS / KRITIS' : 'AMAN',
        formatCurrency(s.unit_price),
      ]),
    });
  }

  addFooters(doc);
  doc.save(`Laporan-SparePart-AirNav-${new Date().toISOString().slice(0, 10)}.pdf`);
}

// AMO Phase 1 — Official Certificate of Release to Service (RTS) PDF
export async function exportRtsCertificatePdf(log: MaintenanceLog, settings?: AppSettings) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoDataUrl = await loadLogoDataUrl(settings?.company_logo);
  const certNo = log.rts_cert_no || `RTS-${log.work_order_no || log.id}`;

  drawHeader(
    doc,
    'CERTIFICATE OF RELEASE TO SERVICE (RTS)',
    `No. Sertifikat: ${certNo}`,
    settings,
    logoDataUrl
  );

  // Official AMO Banner
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(16, 185, 129);
  doc.roundedRect(14, 36, 182, 13, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(6, 95, 70);
  doc.text('STATUS AMO: RELEASED TO SERVICE (TERKUNCI PERMANEN / AUDIT COMPLIANT)', 18, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(4, 120, 87);
  doc.text(
    'Sesuai Standar Pemeliharaan Fasilitas Telekomunikasi Penerbangan (CASR Part 171 / CASR Part 69 ATSEP / ICAO Annex 10)',
    18,
    46.5
  );

  // Section 1: Equipment & Work Order Identity
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 37, 69);
  doc.text('1. IDENTITAS WORK ORDER & PERALATAN', 14, 57);

  autoTable(doc, {
    startY: 60,
    theme: 'grid',
    styles: { fontSize: 8.3, cellPadding: 2.3, textColor: [15, 23, 42] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 38 },
      1: { cellWidth: 53 },
      2: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 38 },
      3: { cellWidth: 53 },
    },
    body: [
      ['No. Sertifikat RTS', certNo, 'No. Work Order', log.work_order_no || '-'],
      ['Kode Peralatan', log.equipment_code || '-', 'Kategori CNS-ATM', log.equipment_category || '-'],
      ['Nama Peralatan', log.equipment_name || '-', 'Lokasi / Cabang', `${log.branch_code ? `[${log.branch_code}] ` : ''}${log.equipment_location || log.branch_name || '-'}`],
      ['Jenis Pekerjaan', MAINT_TYPE_META[log.type]?.label || log.type, 'Downtime', `${log.downtime_minutes || 0} menit`],
      ['Waktu Mulai', formatDateTime(log.start_date), 'Waktu Selesai', formatDateTime(log.end_date)],
      ['Kondisi Sebelum', log.condition_before || '-', 'Kondisi Sesudah', log.condition_after || '-'],
    ],
  });

  // Section 2: Scope of Work & Measurement Results
  let y = (doc as any).lastAutoTable.finalY + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 37, 69);
  doc.text('2. RINCIAN PEKERJAAN & PARAMETER UKUR', 14, y);

  autoTable(doc, {
    startY: y + 3,
    theme: 'grid',
    styles: { fontSize: 8.2, cellPadding: 2.4, textColor: [15, 23, 42] },
    columnStyles: { 0: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 42 } },
    body: [
      ['Judul Pekerjaan', log.title],
      ['Ref. Dokumen / SOP', `${log.doc_reference || '-'}${log.notam_number ? `  |  NOTAM: ${log.notam_number}` : ''}`],
      ['Gejala / Temuan Awal', log.symptoms || '-'],
      ['Analisis Root Cause', log.root_cause || '-'],
      ['Tindakan Pemeliharaan', log.actions_taken || '-'],
      ['Parameter Pengukuran', log.measurements || '-'],
      ['Catatan Verifikasi QA/QC', log.inspection_notes || '-'],
    ],
  });

  // Section 2b: Structured Task Card (As-Found vs As-Left) if present
  y = (doc as any).lastAutoTable.finalY + 7;
  if (log.task_measurements && log.task_measurements.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 22;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(11, 37, 69);
    doc.text(`TASK CARD PARAMETER UKUR (AS-FOUND VS AS-LEFT)`, 14, y);
    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      headStyles: { fillColor: [19, 64, 116], fontSize: 7.8, textColor: 255 },
      styles: { fontSize: 7.8, cellPadding: 2 },
      head: [['Parameter', 'Satuan', 'Toleransi', 'As-Found', 'As-Left', 'Hasil']],
      body: log.task_measurements.map((tm) => [
        tm.param,
        tm.unit || '-',
        tm.tolerance || '-',
        tm.as_found || '-',
        tm.as_left || '-',
        tm.result || 'PASS',
      ]),
    });
    y = (doc as any).lastAutoTable.finalY + 7;
  }

  // Section 2c: Calibrated Test Equipment Traceability if present
  if (log.tools_used && log.tools_used.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 22;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(11, 37, 69);
    doc.text(`ALAT UKUR & TRACEABILITY KALIBRASI (${log.tools_used.length} Unit)`, 14, y);
    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      headStyles: { fillColor: [15, 118, 110], fontSize: 7.8, textColor: 255 },
      styles: { fontSize: 7.8, cellPadding: 2 },
      head: [['Kode Alat', 'Nama Alat Ukur', 'Serial Number', 'No. Sertifikat Kalibrasi', 'Berlaku s/d']],
      body: log.tools_used.map((tl) => [
        tl.tool_code,
        tl.name,
        tl.serial_number || '-',
        tl.cert_number || '-',
        formatDate(tl.next_cal_due),
      ]),
    });
    y = (doc as any).lastAutoTable.finalY + 7;
  }

  // Section 3: Replaced Parts (if any)
  if (log.replaced_parts && log.replaced_parts.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(11, 37, 69);
    doc.text(`3. SUKU CADANG YANG DIGANTI (${log.replaced_parts.length} Item)`, 14, y);
    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      headStyles: { fillColor: [11, 37, 69], fontSize: 8, textColor: 255 },
      styles: { fontSize: 7.8, cellPadding: 2 },
      head: [['Nama Suku Cadang', 'Merk / P/N', 'Qty', 'S/N Lama', 'S/N Baru']],
      body: log.replaced_parts.map((p) => [
        p.part_name || '-',
        `${p.part_brand || '-'} / ${p.part_number || '-'}`,
        `${p.quantity || 1} ${p.unit || 'Unit'}`,
        p.old_serial_number || '-',
        p.new_serial_number || '-',
      ]),
    });
    y = (doc as any).lastAutoTable.finalY + 8;
  }

  // Section 4: Dual Sign-Off Statement & Certification Box
  if (y > 225) {
    doc.addPage();
    y = 24;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 37, 69);
  doc.text('PERNYATAAN SERTIFIKASI & DUAL SIGN-OFF AMO', 14, y);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    'Dengan ini dinyatakan bahwa pekerjaan pemeliharaan/perbaikan pada peralatan di atas telah dilaksanakan sesuai prosedur teknis yang berlaku dan peralatan dinyatakan laik untuk kembali dioperasikan (Return to Service).',
    14,
    y + 5,
    { maxWidth: 182 }
  );

  autoTable(doc, {
    startY: y + 12,
    theme: 'grid',
    headStyles: { fillColor: [11, 37, 69], fontSize: 8.5, textColor: 255, halign: 'center' },
    styles: { fontSize: 8.2, cellPadding: 3, halign: 'center', textColor: [15, 23, 42] },
    head: [['TEKNISI PELAKSANA (PERFORMED BY)', 'INSPEKTOR / CERTIFYING STAFF (RELEASED BY)']],
    body: [
      [
        `Nama: ${log.technician_name || '-'}\nNo. Lisensi ATSEP: ${log.technician_license_no || '—'}\nTanggal Pelaksanaan: ${formatDateTime(log.end_date || log.start_date)}\n\n[Ditandatangani Secara Elektronik di SIPAL AirNav]`,
        `Nama: ${log.inspector_name || log.supervisor_name || '-'}\nNo. Lisensi ATSEP: ${log.inspector_license_no || '—'}\nTanggal Release (RTS): ${formatDateTime(log.inspected_at)}\n\n[TERVERIFIKASI & DIKUNCI PERMANEN — ${certNo}]`,
      ],
    ],
  });

  addFooters(doc);
  doc.save(`${certNo.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`);
}
