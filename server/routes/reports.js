import express from 'express';
import ExcelJS from 'exceljs';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { hasBranchAccess, resolveBranchScope } from '../tenant.js';

const router = express.Router();

function styleHeaderRow(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2545' } };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  row.height = 24;
}

// GET /api/reports/export/equipment.xlsx
router.get('/export/equipment.xlsx', requireAuth, async (req, res) => {
  try {
    const { category = '', status = '' } = req.query;
    const branchScope = resolveBranchScope(req);
    const conds = [];
    const params = [];
    if (branchScope) { conds.push('e.branch_id = ?'); params.push(branchScope); }
    if (category && category !== 'ALL') { conds.push('e.category = ?'); params.push(category); }
    if (status && status !== 'ALL') { conds.push('e.status = ?'); params.push(status); }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const rows = db.prepare(`
      SELECT e.*, b.code AS branch_code, b.name AS branch_name,
        (SELECT COUNT(*) FROM maintenance_logs m WHERE m.equipment_id = e.id) AS total_maint,
        (SELECT COUNT(*) FROM part_replacements r WHERE r.equipment_id = e.id) AS total_parts
      FROM equipment e
      LEFT JOIN branches b ON b.id = e.branch_id
      ${where} ORDER BY b.code, e.category, e.code
    `).all(...params);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SIPAL AirNav';
    const ws = wb.addWorksheet('Daftar Peralatan');

    ws.columns = [
      { header: 'Cabang', key: 'branch_code', width: 10 },
      { header: 'Kode Alat', key: 'code', width: 16 },
      { header: 'Kategori', key: 'category', width: 10 },
      { header: 'Nama Peralatan', key: 'name', width: 34 },
      { header: 'Merk / Model', key: 'brand_model', width: 26 },
      { header: 'Serial Number', key: 'serial_number', width: 20 },
      { header: 'No. BMN', key: 'asset_number', width: 20 },
      { header: 'Lokasi', key: 'location', width: 28 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Tgl Beli', key: 'purchase_date', width: 13 },
      { header: 'Nilai Perolehan (Rp)', key: 'purchase_price', width: 18 },
      { header: 'Vendor', key: 'vendor', width: 24 },
      { header: 'Tgl Terpasang', key: 'install_date', width: 13 },
      { header: 'Tgl Commissioning', key: 'commissioning_date', width: 16 },
      { header: 'No. BA Pemasangan', key: 'ba_install_number', width: 22 },
      { header: 'Garansi s/d', key: 'warranty_until', width: 13 },
      { header: 'Frekuensi', key: 'frequency', width: 20 },
      { header: 'Total PM/CM', key: 'total_maint', width: 12 },
      { header: 'Ganti Part', key: 'total_parts', width: 12 },
    ];

    styleHeaderRow(ws.getRow(1));
    rows.forEach((r) => {
      ws.addRow({
        ...r,
        brand_model: [r.brand, r.model].filter(Boolean).join(' '),
      });
    });

    ws.getColumn('purchase_price').numFmt = '#,##0';

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="AirNav-Daftar-Peralatan-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reports/export/maintenance.xlsx
router.get('/export/maintenance.xlsx', requireAuth, async (req, res) => {
  try {
    const { category = '', type = '', equipment_id = '', date_from = '', date_to = '' } = req.query;
    const branchScope = resolveBranchScope(req);
    const conds = [];
    const params = [];
    if (branchScope) { conds.push('e.branch_id = ?'); params.push(branchScope); }
    if (category && category !== 'ALL') { conds.push('e.category = ?'); params.push(category); }
    if (type && type !== 'ALL') { conds.push('m.type = ?'); params.push(type); }
    if (equipment_id) { conds.push('m.equipment_id = ?'); params.push(Number(equipment_id)); }
    if (date_from) { conds.push('substr(m.start_date,1,10) >= ?'); params.push(date_from); }
    if (date_to) { conds.push('substr(m.start_date,1,10) <= ?'); params.push(date_to); }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const rows = db.prepare(`
      SELECT m.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category, b.code AS branch_code
      FROM maintenance_logs m
      JOIN equipment e ON e.id = m.equipment_id
      LEFT JOIN branches b ON b.id = e.branch_id
      ${where}
      ORDER BY m.start_date DESC
    `).all(...params);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SIPAL AirNav';
    const ws = wb.addWorksheet('Riwayat Pemeliharaan');

    ws.columns = [
      { header: 'Cabang', key: 'branch_code', width: 10 },
      { header: 'No. Work Order', key: 'work_order_no', width: 16 },
      { header: 'Tanggal Mulai', key: 'start_date', width: 18 },
      { header: 'Tanggal Selesai', key: 'end_date', width: 18 },
      { header: 'Kode Alat', key: 'equipment_code', width: 15 },
      { header: 'Nama Alat', key: 'equipment_name', width: 30 },
      { header: 'Kategori', key: 'equipment_category', width: 10 },
      { header: 'Jenis', key: 'type', width: 14 },
      { header: 'Judul Pekerjaan', key: 'title', width: 32 },
      { header: 'Gejala / Keluhan', key: 'symptoms', width: 28 },
      { header: 'Penyebab (Root Cause)', key: 'root_cause', width: 28 },
      { header: 'Tindakan Dilakukan', key: 'actions_taken', width: 36 },
      { header: 'Parameter Pengukuran', key: 'measurements', width: 32 },
      { header: 'Downtime (Menit)', key: 'downtime_minutes', width: 15 },
      { header: 'Kondisi Akhir', key: 'condition_after', width: 14 },
      { header: 'Teknisi', key: 'technician_name', width: 22 },
      { header: 'Supervisor', key: 'supervisor_name', width: 22 },
      { header: 'Biaya (Rp)', key: 'cost', width: 16 },
    ];

    styleHeaderRow(ws.getRow(1));
    rows.forEach((r) => ws.addRow(r));
    ws.getColumn('cost').numFmt = '#,##0';

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="AirNav-Riwayat-Pemeliharaan-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reports/export/parts.xlsx
router.get('/export/parts.xlsx', requireAuth, async (req, res) => {
  try {
    const { equipment_id = '', date_from = '', date_to = '' } = req.query;
    const branchScope = resolveBranchScope(req);
    const conds = [];
    const params = [];
    if (branchScope) { conds.push('e.branch_id = ?'); params.push(branchScope); }
    if (equipment_id) { conds.push('r.equipment_id = ?'); params.push(Number(equipment_id)); }
    if (date_from) { conds.push('r.replacement_date >= ?'); params.push(date_from); }
    if (date_to) { conds.push('r.replacement_date <= ?'); params.push(date_to); }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const replacements = db.prepare(`
      SELECT r.*, e.code AS equipment_code, e.name AS equipment_name, e.category AS equipment_category, b.code AS branch_code
      FROM part_replacements r
      JOIN equipment e ON e.id = r.equipment_id
      LEFT JOIN branches b ON b.id = e.branch_id
      ${where}
      ORDER BY r.replacement_date DESC
    `).all(...params);

    const inventory = branchScope
      ? db.prepare('SELECT sp.*, b.code AS branch_code FROM spare_parts sp LEFT JOIN branches b ON b.id = sp.branch_id WHERE sp.branch_id = ? ORDER BY sp.category, sp.part_code').all(branchScope)
      : db.prepare('SELECT sp.*, b.code AS branch_code FROM spare_parts sp LEFT JOIN branches b ON b.id = sp.branch_id ORDER BY b.code, sp.category, sp.part_code').all();

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SIPAL AirNav';

    const ws1 = wb.addWorksheet('Riwayat Pergantian Part');
    ws1.columns = [
      { header: 'Tanggal Ganti', key: 'replacement_date', width: 14 },
      { header: 'Kode Alat', key: 'equipment_code', width: 15 },
      { header: 'Nama Alat', key: 'equipment_name', width: 30 },
      { header: 'Nama Suku Cadang', key: 'part_name', width: 32 },
      { header: 'Part Number (P/N)', key: 'part_number', width: 20 },
      { header: 'Qty', key: 'quantity', width: 8 },
      { header: 'Satuan', key: 'unit', width: 10 },
      { header: 'S/N Part Lama', key: 'old_serial_number', width: 20 },
      { header: 'S/N Part Baru', key: 'new_serial_number', width: 20 },
      { header: 'Alasan', key: 'reason', width: 14 },
      { header: 'Status Part Lama', key: 'old_part_disposition', width: 16 },
      { header: 'Harga Satuan (Rp)', key: 'unit_cost', width: 16 },
      { header: 'Teknisi', key: 'technician_name', width: 22 },
      { header: 'Catatan', key: 'notes', width: 28 },
    ];
    styleHeaderRow(ws1.getRow(1));
    replacements.forEach((r) => ws1.addRow(r));
    ws1.getColumn('unit_cost').numFmt = '#,##0';

    const ws2 = wb.addWorksheet('Stok Suku Cadang');
    ws2.columns = [
      { header: 'Kode Part', key: 'part_code', width: 14 },
      { header: 'Part Number', key: 'part_number', width: 20 },
      { header: 'Nama Suku Cadang', key: 'name', width: 34 },
      { header: 'Kategori', key: 'category', width: 10 },
      { header: 'Merk', key: 'brand', width: 18 },
      { header: 'Kompatibilitas', key: 'compatible_equipment', width: 28 },
      { header: 'Lokasi Rak', key: 'storage_location', width: 22 },
      { header: 'Stok', key: 'stock_qty', width: 10 },
      { header: 'Stok Min.', key: 'min_stock', width: 10 },
      { header: 'Satuan', key: 'unit', width: 10 },
      { header: 'Harga Satuan (Rp)', key: 'unit_price', width: 16 },
    ];
    styleHeaderRow(ws2.getRow(1));
    inventory.forEach((r) => ws2.addRow(r));
    ws2.getColumn('unit_price').numFmt = '#,##0';

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="AirNav-Pergantian-dan-Stok-Part-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reports/export/equipment-card/:id.xlsx
router.get('/export/equipment-card/:id.xlsx', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id);
    if (!eq) return res.status(404).json({ error: 'Peralatan tidak ditemukan.' });
    if (!hasBranchAccess(req, eq.branch_id)) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses ke kartu peralatan cabang lain.' });
    }

    const maintenance = db.prepare('SELECT * FROM maintenance_logs WHERE equipment_id = ? ORDER BY start_date DESC').all(id);
    const replacements = db.prepare('SELECT * FROM part_replacements WHERE equipment_id = ? ORDER BY replacement_date DESC').all(id);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SIPAL AirNav';

    const wsInfo = wb.addWorksheet('Identitas Alat');
    wsInfo.columns = [{ header: 'Field', key: 'k', width: 26 }, { header: 'Nilai', key: 'v', width: 52 }];
    styleHeaderRow(wsInfo.getRow(1));
    [
      ['Kode Alat', eq.code],
      ['Nama Peralatan', eq.name],
      ['Kategori / Sub-Kategori', `${eq.category} — ${eq.sub_category || '-'}`],
      ['Merk / Model', `${eq.brand || '-'} / ${eq.model || '-'}`],
      ['Serial Number', eq.serial_number || '-'],
      ['Nomor BMN / Inventaris', eq.asset_number || '-'],
      ['Lokasi Penempatan', eq.location],
      ['Unit / Cabang', eq.unit_branch],
      ['Status Operasional', eq.status],
      ['Tanggal Pembelian', eq.purchase_date || '-'],
      ['Nilai Perolehan', `Rp ${Number(eq.purchase_price || 0).toLocaleString('id-ID')}`],
      ['Vendor / Penyedia', eq.vendor || '-'],
      ['No. PO / Kontrak', eq.po_number || '-'],
      ['Garansi s/d', eq.warranty_until || '-'],
      ['Tanggal Terpasang', eq.install_date || '-'],
      ['Tanggal Commissioning', eq.commissioning_date || '-'],
      ['No. BA Pemasangan', eq.ba_install_number || '-'],
      ['Frekuensi / Daya', `${eq.frequency || '-'} | ${eq.power_rating || '-'}`],
      ['Catatan Teknis', eq.specs_notes || '-'],
    ].forEach(([k, v]) => wsInfo.addRow({ k, v }));

    const wsMaint = wb.addWorksheet('Riwayat Pemeliharaan');
    wsMaint.columns = [
      { header: 'No. WO', key: 'work_order_no', width: 16 },
      { header: 'Tanggal', key: 'start_date', width: 18 },
      { header: 'Jenis', key: 'type', width: 14 },
      { header: 'Judul', key: 'title', width: 30 },
      { header: 'Tindakan', key: 'actions_taken', width: 38 },
      { header: 'Pengukuran', key: 'measurements', width: 30 },
      { header: 'Downtime (m)', key: 'downtime_minutes', width: 13 },
      { header: 'Kondisi Akhir', key: 'condition_after', width: 14 },
      { header: 'Teknisi', key: 'technician_name', width: 20 },
    ];
    styleHeaderRow(wsMaint.getRow(1));
    maintenance.forEach((m) => wsMaint.addRow(m));

    const wsPart = wb.addWorksheet('Riwayat Pergantian Part');
    wsPart.columns = [
      { header: 'Tanggal', key: 'replacement_date', width: 14 },
      { header: 'Nama Part', key: 'part_name', width: 30 },
      { header: 'Part Number', key: 'part_number', width: 20 },
      { header: 'Qty', key: 'quantity', width: 8 },
      { header: 'S/N Lama', key: 'old_serial_number', width: 20 },
      { header: 'S/N Baru', key: 'new_serial_number', width: 20 },
      { header: 'Alasan', key: 'reason', width: 14 },
      { header: 'Status Part Lama', key: 'old_part_disposition', width: 16 },
      { header: 'Teknisi', key: 'technician_name', width: 20 },
    ];
    styleHeaderRow(wsPart.getRow(1));
    replacements.forEach((r) => wsPart.addRow(r));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Kartu-Riwayat-${eq.code}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
