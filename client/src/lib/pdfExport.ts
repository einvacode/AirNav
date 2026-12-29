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
