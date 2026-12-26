import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Plus,
  Printer,
  QrCode,
  ScanLine,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  ConfirmDeleteModal,
  EmptyState,
  FormField,
  KpiCard,
  Modal,
  PageHeader,
  RowActionButtons,
  StatusText,
  btnPrimary,
  btnSecondary,
  btnTeal,
  inputClass,
  selectClass,
} from '../ui/Primitives.tsx';

interface OrderOption {
  id: number;
  orderNo: string;
  styleNumber: string;
}

interface QrRecord {
  id: number;
  qrCode: string;
  entityType: string;
  entityRef: string;
  orderId: number | null;
  orderNo: string;
  styleNumber: string;
  buyerName: string;
  supplierName: string;
  colour: string;
  sizeInfo: string;
  dyeLot: string;
  gsm: number;
  qty: number;
  unit: string;
  currentLocation: string;
  status: string;
  remarks: string;
}

interface ScanLog {
  id: number;
  qrId: number;
  qrCode: string;
  scanStage: string;
  actionType: string;
  location: string;
  scannedBy: string;
  userRole: string;
  result: string;
  remarks: string;
  scannedAt: string;
}

const ENTITY_TYPES = ['Fabric Roll', 'Trims Batch', 'Production Bundle', 'Finished Carton'];
const SCAN_STAGES = [
  'Fabric Inward',
  'Fabric Inspection',
  'Stores',
  'Fabric Issue',
  'Cutting',
  'Printing',
  'Embroidery',
  'Sewing',
  'Finishing',
  'Quality',
  'Packing',
  'Shipment',
];

export function QrTrackingView({
  canCreate,
  canDelete,
}: {
  canCreate: boolean;
  canDelete: boolean;
}) {
  const [codes, setCodes] = useState<QrRecord[]>([]);
  const [logs, setLogs] = useState<ScanLog[]>([]);
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Scan console
  const [scanInput, setScanInput] = useState('');
  const [scanStage, setScanStage] = useState('Fabric Issue');
  const [scanLocation, setScanLocation] = useState('');
  const [scanning, setScanning] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    entityType: 'Fabric Roll',
    entityRef: '',
    orderId: '',
    styleNumber: '',
    buyerName: '',
    supplierName: '',
    colour: '',
    sizeInfo: '',
    dyeLot: '',
    gsm: '',
    qty: '',
    unit: 'kg',
    currentLocation: 'Main Store',
  });

  // Label preview modal
  const [labelItem, setLabelItem] = useState<QrRecord | null>(null);
  const [labelDataUrl, setLabelDataUrl] = useState('');
  const [itemLogs, setItemLogs] = useState<ScanLog[]>([]);

  const [deleteTarget, setDeleteTarget] = useState<QrRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [qrRes, oRes] = await Promise.all([
        authFetch('/api/qr-codes'),
        authFetch('/api/orders'),
      ]);
      if (qrRes.ok) {
        const data = await qrRes.json();
        setCodes(data.codes || []);
        setLogs(data.recentLogs || []);
      }
      if (oRes.ok) setOrders(await oRes.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load QR codes.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function openLabelModal(item: QrRecord) {
    setLabelItem(item);
    setLabelDataUrl('');
    try {
      const url = await QRCode.toDataURL(item.qrCode, { width: 220, margin: 1 });
      setLabelDataUrl(url);
      const lRes = await authFetch(`/api/qr-codes/${item.id}/logs`);
      if (lRes.ok) setItemLogs(await lRes.json());
    } catch {
      setLabelDataUrl('');
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await authFetch('/api/qr-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          orderId: form.orderId ? Number(form.orderId) : null,
          gsm: Number(form.gsm || 0),
          qty: Number(form.qty || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to generate QR code.');
      setCreateOpen(false);
      setNotice(`Generated unique QR code ${data.qrCode}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QR creation failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleScanSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!scanInput.trim()) return;
    setScanning(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/qr-codes/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrCode: scanInput.trim(),
          scanStage,
          location: scanLocation.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setError(data.error || 'Duplicate scan blocked.');
        await loadAll();
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Scan failed.');
      setNotice(`Verified ${data.item.qrCode} at "${scanStage}" — status updated to ${data.item.status}.`);
      setScanInput('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan error.');
    } finally {
      setScanning(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/qr-codes/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed.');
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Barcode & QR Code Tracking"
        subtitle="Generate unique scannable QR labels for fabric rolls, trims batches, production bundles, and finished cartons with full scan traceability and duplicate protection."
        actions={
          canCreate ? (
            <button type="button" onClick={() => setCreateOpen(true)} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> Generate QR Label
            </button>
          ) : undefined
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard label="Registered QR Labels" value={codes.length} tone="navy" />
        <KpiCard label="Fabric & Trims" value={codes.filter((c) => c.entityType.startsWith('Fabric') || c.entityType.startsWith('Trims')).length} tone="teal" />
        <KpiCard label="Bundles & Cartons" value={codes.filter((c) => c.entityType.startsWith('Production') || c.entityType.startsWith('Finished')).length} />
        <KpiCard label="Duplicate Blocks" value={logs.filter((l) => l.result === 'Duplicate Blocked').length} tone={logs.some((l) => l.result === 'Duplicate Blocked') ? 'rose' : 'default'} />
      </div>

      {/* Live Scan Console (USB / Bluetooth / Manual Entry) */}
      <form onSubmit={handleScanSubmit} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0F223D]">
          <ScanLine className="w-4 h-4 text-[#0F766E]" />
          Live QR / Barcode Scanner Console (USB, Bluetooth, or Manual Entry)
        </div>
        <div className="grid sm:grid-cols-4 gap-3">
          <input
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Scan or type QR code (e.g., AA-FR-26-...)"
            className={`${inputClass} sm:col-span-2 font-mono`}
          />
          <select value={scanStage} onChange={(e) => setScanStage(e.target.value)} className={selectClass}>
            {SCAN_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
          </select>
          <button type="submit" disabled={scanning || !scanInput.trim()} className={btnTeal}>
            {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <QrCode className="w-3.5 h-3.5" />}
            Verify & Log Scan
          </button>
        </div>
        <input
          value={scanLocation}
          onChange={(e) => setScanLocation(e.target.value)}
          placeholder="Optional location / bay (e.g., Cutting Table 2, Line 4, Bay B)"
          className={`${inputClass} max-w-md`}
        />
      </form>

      {/* QR Registry Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 text-xs font-semibold text-[#0F223D]">
          QR Label Registry ({codes.length})
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading QR registry...</div>
        ) : codes.length === 0 ? (
          <div className="p-6"><EmptyState title="No QR codes generated yet" description="Generate unique labels for fabric rolls, trims batches, production bundles, or finished cartons." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">QR Code</th>
                  <th className="px-3 py-2.5 font-semibold">Type / Ref</th>
                  <th className="px-3 py-2.5 font-semibold">Order / Style</th>
                  <th className="px-3 py-2.5 font-semibold">Colour / Lot / Size</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Qty</th>
                  <th className="px-3 py-2.5 font-semibold">Current Location</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {codes.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 font-mono font-semibold text-[#0F223D]">{c.qrCode}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-900">{c.entityType}</div>
                      <div className="text-[11px] text-slate-500">{c.entityRef}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div>{c.orderNo || '—'}</div>
                      <div className="text-[11px] text-slate-500">{c.styleNumber}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {[c.colour, c.dyeLot ? `Lot ${c.dyeLot}` : '', c.sizeInfo].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{c.qty} {c.unit}</td>
                    <td className="px-3 py-2 text-slate-700">{c.currentLocation}</td>
                    <td className="px-3 py-2"><StatusText status={c.status} /></td>
                    <td className="px-3 py-2 text-right">
                      <RowActionButtons
                        label={c.qrCode}
                        extra={
                          <button
                            type="button"
                            onClick={() => void openLabelModal(c)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-200 text-[#0F223D] hover:bg-slate-100 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" /> Label
                          </button>
                        }
                        onDelete={canDelete ? () => setDeleteTarget(c) : undefined}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Scan Audit Log */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 text-xs font-semibold text-[#0F223D]">
          Recent Scan Audit Log ({logs.length})
        </div>
        {logs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No scans recorded yet.</div>
        ) : (
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="px-3 py-2 font-semibold">QR Code</th>
                  <th className="px-3 py-2 font-semibold">Stage</th>
                  <th className="px-3 py-2 font-semibold">Location</th>
                  <th className="px-3 py-2 font-semibold">Scanned By</th>
                  <th className="px-3 py-2 font-semibold">Result</th>
                  <th className="px-3 py-2 font-semibold">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id} className={l.result === 'Duplicate Blocked' ? 'bg-rose-50/60' : ''}>
                    <td className="px-3 py-2 font-mono">{l.qrCode}</td>
                    <td className="px-3 py-2">{l.scanStage}</td>
                    <td className="px-3 py-2 text-slate-600">{l.location}</td>
                    <td className="px-3 py-2">{l.scannedBy} ({l.userRole})</td>
                    <td className={`px-3 py-2 font-semibold ${l.result === 'Duplicate Blocked' ? 'text-rose-700' : 'text-emerald-700'}`}>{l.result}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-500">{new Date(l.scannedAt).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create QR Modal */}
      <Modal open={createOpen} title="Generate Unique QR Label" onClose={() => setCreateOpen(false)} maxWidth="max-w-xl">
        <form onSubmit={handleGenerate} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <FormField label="Entity Type" required>
              <select
                value={form.entityType}
                onChange={(e) => setForm((f) => ({ ...f, entityType: e.target.value, unit: e.target.value.startsWith('Fabric') ? 'kg' : 'pcs' }))}
                className={selectClass}
              >
                {ENTITY_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </FormField>
            <FormField label="Reference No (Roll / Batch / Bundle / Carton)" required>
              <input required value={form.entityRef} onChange={(e) => setForm((f) => ({ ...f, entityRef: e.target.value }))} placeholder="e.g., ROLL-101 / BND-04" className={inputClass} />
            </FormField>
            <FormField label="Linked Order">
              <select
                value={form.orderId}
                onChange={(e) => {
                  const o = orders.find((x) => String(x.id) === e.target.value);
                  setForm((f) => ({ ...f, orderId: e.target.value, styleNumber: o?.styleNumber || f.styleNumber }));
                }}
                className={selectClass}
              >
                <option value="">General / Stock</option>
                {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>)}
              </select>
            </FormField>
            <FormField label="Style Number">
              <input value={form.styleNumber} onChange={(e) => setForm((f) => ({ ...f, styleNumber: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Colour / Shade">
              <input value={form.colour} onChange={(e) => setForm((f) => ({ ...f, colour: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Dye Lot / Batch">
              <input value={form.dyeLot} onChange={(e) => setForm((f) => ({ ...f, dyeLot: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Size / Breakdown">
              <input value={form.sizeInfo} onChange={(e) => setForm((f) => ({ ...f, sizeInfo: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Quantity & Unit">
              <div className="flex gap-2">
                <input type="number" step="0.01" value={form.qty} onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))} className={inputClass} />
                <input value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} className={`${inputClass} w-20`} />
              </div>
            </FormField>
            <FormField label="Supplier / Buyer">
              <input value={form.supplierName} onChange={(e) => setForm((f) => ({ ...f, supplierName: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Initial Location">
              <input value={form.currentLocation} onChange={(e) => setForm((f) => ({ ...f, currentLocation: e.target.value }))} className={inputClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Generate QR
            </button>
          </div>
        </form>
      </Modal>

      {/* Printable Label Modal */}
      <Modal open={Boolean(labelItem)} title={labelItem ? `QR Label — ${labelItem.qrCode}` : 'QR Label'} onClose={() => setLabelItem(null)} maxWidth="max-w-lg">
        {labelItem && (
          <div className="space-y-4">
            <div className="border-2 border-slate-900 rounded-lg p-4 flex items-center gap-4 bg-white">
              {labelDataUrl ? (
                <img src={labelDataUrl} alt={labelItem.qrCode} className="w-32 h-32 shrink-0" />
              ) : (
                <div className="w-32 h-32 flex items-center justify-center bg-slate-100 text-xs">Loading QR...</div>
              )}
              <div className="text-xs space-y-1 min-w-0">
                <div className="font-bold text-sm text-[#0F223D]">AYNGARAN APPARELS</div>
                <div className="font-mono font-semibold text-slate-900">{labelItem.qrCode}</div>
                <div>{labelItem.entityType}: <strong>{labelItem.entityRef}</strong></div>
                {labelItem.orderNo && <div>Order: {labelItem.orderNo} · {labelItem.styleNumber}</div>}
                {labelItem.colour && <div>Colour: {labelItem.colour} {labelItem.dyeLot ? `(Lot ${labelItem.dyeLot})` : ''}</div>}
                <div>Qty: <strong>{labelItem.qty} {labelItem.unit}</strong></div>
                <div>Location: {labelItem.currentLocation}</div>
              </div>
            </div>
            {itemLogs.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700">Traceability History</div>
                <div className="max-h-36 overflow-y-auto space-y-1 text-[11px]">
                  {itemLogs.map((l) => (
                    <div key={l.id} className="flex justify-between px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200">
                      <span><strong>{l.scanStage}</strong> — {l.location} ({l.scannedBy})</span>
                      <span className={l.result === 'Duplicate Blocked' ? 'text-rose-700 font-semibold' : 'text-emerald-700 font-semibold'}>{l.result}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => window.print()} className={btnTeal}>
                <Printer className="w-3.5 h-3.5" /> Print Label
              </button>
              <button type="button" onClick={() => setLabelItem(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete QR Code"
        entityLabel={deleteTarget ? <strong>{deleteTarget.qrCode}</strong> : 'this QR record'}
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
