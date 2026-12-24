import React, { useEffect, useState } from 'react';
import { Plus, ArrowDownLeft, ArrowUpRight, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  FABRIC_SUBCATEGORIES,
  formatNumber,
  INVENTORY_CATEGORIES,
  TRIM_TYPES,
} from '../../lib/erp-constants.ts';
import {
  btnPrimary,
  btnSecondary,
  btnTeal,
  ConfirmDeleteModal,
  DetailGrid,
  FormField,
  inputClass,
  Modal,
  PageHeader,
  RowActionButtons,
  selectClass,
  StatusText,
} from '../ui/Primitives.tsx';

interface InventoryItem {
  id: number;
  itemCode: string;
  itemName: string;
  category: string;
  subCategory: string;
  supplierId?: number | null;
  supplierName: string;
  composition: string;
  gsm: number;
  colour: string;
  lotNumber: string;
  rollNumber: string;
  unit: string;
  unitRate: number;
  minStockLevel: number;
  reorderLevel: number;
  receivedTotal: number;
  issuedTotal: number;
  balanceQty: number;
  rejectedQty: number;
  location: string;
}

interface StockTxn {
  id: number;
  txnCode: string;
  txnDate: string;
  itemId: number;
  itemCode: string;
  supplierOrDept: string;
  txnType: string;
  inwardQty: number;
  outwardQty: number;
  balanceAfter: number;
  referenceDoc: string;
  userName: string;
  approvalStatus: string;
  notes: string;
}

interface TrimApproval {
  id: number;
  orderId: number | null;
  itemName: string;
  trimType: string;
  sampleImageUrl: string;
  submissionDate: string;
  approvalDate: string;
  status: string;
  comments: string;
}

export function InventoryWorkspaceView({
  mode,
  canCreate,
  canEdit,
  canApprove,
  canDelete,
}: {
  mode: 'fabric' | 'trims' | 'inventory';
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canDelete: boolean;
}) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [txns, setTxns] = useState<StockTxn[]>([]);
  const [trimsApprovals, setTrimsApprovals] = useState<TrimApproval[]>([]);
  const [orders, setOrders] = useState<Array<{ id: number; orderNo: string }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: number; companyName: string }>>([]);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [error, setError] = useState('');

  const [itemModal, setItemModal] = useState(false);
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [viewingItem, setViewingItem] = useState<InventoryItem | null>(null);
  const [deleteItemTarget, setDeleteItemTarget] = useState<InventoryItem | null>(null);
  const [deleteItemWarning, setDeleteItemWarning] = useState('');
  const [deletingItem, setDeletingItem] = useState(false);

  const [txnModal, setTxnModal] = useState<InventoryItem | null>(null);

  const [trimModal, setTrimModal] = useState(false);
  const [editingTrimId, setEditingTrimId] = useState<number | null>(null);
  const [viewingTrim, setViewingTrim] = useState<TrimApproval | null>(null);
  const [deleteTrimTarget, setDeleteTrimTarget] = useState<TrimApproval | null>(null);
  const [deletingTrim, setDeletingTrim] = useState(false);

  const [newItem, setNewItem] = useState<Record<string, string | number>>({
    category: mode === 'trims' ? 'Trims' : 'Raw Fabric',
    subCategory: mode === 'trims' ? 'Main Label' : 'Single Jersey',
    unit: mode === 'trims' ? 'pcs' : 'kg',
    gsm: mode === 'trims' ? 0 : 180,
    minStockLevel: 200,
    initialQty: 0,
  });

  const [txnForm, setTxnForm] = useState({
    txnType: 'Issue',
    qty: 0,
    supplierOrDept: 'Cutting Department',
    referenceDoc: '',
    orderId: '',
    notes: '',
    allowNegativeOverride: false,
  });

  const [trimForm, setTrimForm] = useState({
    itemName: '',
    trimType: 'Main Label',
    orderId: '',
    comments: '',
    status: 'Submitted',
    sampleImageUrl: '',
  });

  async function load() {
    const [invRes, ordRes, supRes, trRes] = await Promise.all([
      authFetch('/api/inventory'),
      authFetch('/api/orders'),
      authFetch('/api/suppliers'),
      authFetch('/api/trims-approvals'),
    ]);
    if (invRes.ok) {
      const json = await invRes.json();
      setItems(json.items ?? []);
      setTxns(json.transactions ?? []);
    }
    if (ordRes.ok) setOrders(await ordRes.json());
    if (supRes.ok) setSuppliers(await supRes.json());
    if (trRes.ok) setTrimsApprovals(await trRes.json());
  }

  useEffect(() => {
    void load();
  }, [mode]);

  const displayedItems = items.filter((it) => {
    if (mode === 'fabric') return it.category === 'Raw Fabric';
    if (mode === 'trims') return it.category === 'Trims' || it.category === 'Accessories' || it.category === 'Packing Materials';
    if (categoryFilter !== 'All') return it.category === categoryFilter;
    return true;
  });

  function openNewItem() {
    setEditingItemId(null);
    setError('');
    setNewItem({
      category: mode === 'trims' ? 'Trims' : 'Raw Fabric',
      subCategory: mode === 'trims' ? 'Main Label' : 'Single Jersey',
      unit: mode === 'trims' ? 'pcs' : 'kg',
      gsm: mode === 'trims' ? 0 : 180,
      minStockLevel: 200,
      initialQty: 0,
    });
    setItemModal(true);
  }

  function openEditItem(it: InventoryItem) {
    setEditingItemId(it.id);
    setError('');
    setNewItem({
      itemCode: it.itemCode,
      itemName: it.itemName,
      category: it.category,
      subCategory: it.subCategory,
      supplierId: it.supplierId ? String(it.supplierId) : '',
      composition: it.composition,
      gsm: it.gsm,
      colour: it.colour,
      lotNumber: it.lotNumber,
      rollNumber: it.rollNumber,
      unit: it.unit,
      unitRate: it.unitRate,
      minStockLevel: it.minStockLevel,
      reorderLevel: it.reorderLevel,
      location: it.location,
    });
    setItemModal(true);
  }

  async function handleSaveItem(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch(
      editingItemId ? `/api/inventory/items/${editingItemId}` : '/api/inventory/items',
      {
        method: editingItemId ? 'PUT' : 'POST',
        body: JSON.stringify(newItem),
      },
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Failed to save stock item.');
      return;
    }
    setItemModal(false);
    setEditingItemId(null);
    await load();
  }

  async function confirmDeleteItem(force = false) {
    if (!deleteItemTarget) return;
    setDeletingItem(true);
    setError('');
    try {
      const url = force
        ? `/api/inventory/items/${deleteItemTarget.id}?force=true`
        : `/api/inventory/items/${deleteItemTarget.id}`;
      const res = await authFetch(url, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.requiresForce && !force) {
        setDeleteItemWarning(
          json.error || 'This stock item has ledger transactions. Confirm below to remove them together.',
        );
        return;
      }
      if (!res.ok) {
        setError(json.error || 'Failed to delete stock item.');
        setDeleteItemTarget(null);
        setDeleteItemWarning('');
        return;
      }
      setDeleteItemTarget(null);
      setDeleteItemWarning('');
      await load();
    } finally {
      setDeletingItem(false);
    }
  }

  async function handlePostTxn(e: React.FormEvent) {
    e.preventDefault();
    if (!txnModal) return;
    setError('');
    const res = await authFetch('/api/inventory/transactions', {
      method: 'POST',
      body: JSON.stringify({
        itemId: txnModal.id,
        ...txnForm,
        qty: Number(txnForm.qty),
        orderId: txnForm.orderId ? Number(txnForm.orderId) : null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Stock movement rejected.');
      return;
    }
    setTxnModal(null);
    await load();
  }

  function openNewTrim() {
    setEditingTrimId(null);
    setTrimForm({
      itemName: '',
      trimType: 'Main Label',
      orderId: '',
      comments: '',
      status: 'Submitted',
      sampleImageUrl: '',
    });
    setTrimModal(true);
  }

  function openEditTrim(ta: TrimApproval) {
    setEditingTrimId(ta.id);
    setTrimForm({
      itemName: ta.itemName,
      trimType: ta.trimType,
      orderId: ta.orderId ? String(ta.orderId) : '',
      comments: ta.comments || '',
      status: ta.status,
      sampleImageUrl: ta.sampleImageUrl || '',
    });
    setTrimModal(true);
  }

  async function handleSaveTrimApproval(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch(
      editingTrimId ? `/api/trims-approvals/${editingTrimId}` : '/api/trims-approvals',
      {
        method: editingTrimId ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...trimForm,
          orderId: trimForm.orderId ? Number(trimForm.orderId) : null,
        }),
      },
    );
    if (res.ok) {
      setTrimModal(false);
      setEditingTrimId(null);
      await load();
    } else {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to save trim approval.');
    }
  }

  async function updateTrimStatus(id: number, status: string) {
    await authFetch(`/api/trims-approvals/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
    await load();
  }

  async function confirmDeleteTrim() {
    if (!deleteTrimTarget) return;
    setDeletingTrim(true);
    setError('');
    try {
      const res = await authFetch(`/api/trims-approvals/${deleteTrimTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete trim approval.');
        return;
      }
      setDeleteTrimTarget(null);
      await load();
    } finally {
      setDeletingTrim(false);
    }
  }

  const title =
    mode === 'fabric'
      ? 'Fabric Department & Roll Inventory'
      : mode === 'trims'
        ? 'Trims, Accessories & Approval Tracker'
        : 'Central Inventory & Transaction Ledger';

  const subtitle =
    mode === 'fabric'
      ? 'Track single jersey, pique, rib, interlock, fleece, and French terry by roll, lot, shade, kg/m with negative stock protection.'
      : mode === 'trims'
        ? 'Manage labels, hangtags, buttons, zippers, polybags, cartons, and buyer trim sample approvals.'
        : 'Immutable stock transaction ledger across all raw materials, trims, packing, WIP, and finished goods.';

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <>
            {mode === 'trims' && canCreate && (
              <button type="button" onClick={openNewTrim} className={btnSecondary}>
                <Plus className="w-3.5 h-3.5" /> Add trim approval
              </button>
            )}
            {canCreate && (
              <button type="button" onClick={openNewItem} className={btnPrimary}>
                <Plus className="w-3.5 h-3.5" /> Add {mode === 'fabric' ? 'fabric lot' : 'stock item'}
              </button>
            )}
          </>
        }
      />

      {mode === 'fabric' && (
        <div className="relative h-36 rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
          <img
            src="/src/assets/images/fabric_swatch_banner_1798079011468.jpg"
            alt="Knitted cotton single jersey, pique, interlock, and French terry fabric swatches"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0F223D]/80 via-[#0F223D]/35 to-transparent flex items-center px-6">
            <div className="text-white max-w-md">
              <div className="text-xs font-medium text-teal-300">Tiruppur Fabric Store</div>
              <div className="mt-1 font-display text-lg font-semibold">
                {displayedItems.length} active fabric lots · {formatNumber(displayedItems.reduce((s, i) => s + i.balanceQty, 0), 1)} kg on hand
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      {mode === 'inventory' && (
        <div className="flex items-center gap-3">
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={`${selectClass} w-56`}>
            <option value="All">All stock categories</option>
            {INVENTORY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
      )}

      {/* Stock Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Item / Code</th>
                <th className="px-4 py-2.5 text-left">Category & Spec</th>
                <th className="px-4 py-2.5 text-left">Lot / Roll / Bin</th>
                <th className="px-4 py-2.5 text-right">Received</th>
                <th className="px-4 py-2.5 text-right">Issued</th>
                <th className="px-4 py-2.5 text-right">Balance</th>
                <th className="px-4 py-2.5 text-right">Alert</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedItems.map((it) => {
                const isLow = it.balanceQty <= it.minStockLevel;
                return (
                  <tr key={it.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#0F223D]">{it.itemName}</div>
                      <div className="font-mono text-xs text-slate-500">{it.itemCode} · {it.supplierName}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{it.subCategory}</div>
                      <div>{it.composition} {it.gsm > 0 ? `· ${it.gsm} GSM` : ''} {it.colour ? `· ${it.colour}` : ''}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600">
                      <div>{it.lotNumber || '—'} {it.rollNumber ? `(${it.rollNumber})` : ''}</div>
                      <div className="text-slate-400 font-sans">{it.location}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs">{formatNumber(it.receivedTotal, it.unit === 'kg' ? 1 : 0)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-500">{formatNumber(it.issuedTotal, it.unit === 'kg' ? 1 : 0)}</td>
                    <td className={`px-4 py-3 text-right font-mono text-xs font-semibold ${isLow ? 'text-rose-700' : 'text-[#0F223D]'}`}>
                      {formatNumber(it.balanceQty, it.unit === 'kg' ? 1 : 0)} {it.unit}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isLow ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                          <AlertTriangle className="w-3.5 h-3.5" /> Reorder
                        </span>
                      ) : (
                        <span className="text-xs text-emerald-700 font-medium">OK</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <RowActionButtons
                        label={it.itemCode}
                        onView={() => setViewingItem(it)}
                        onEdit={canEdit ? () => openEditItem(it) : undefined}
                        onDelete={canDelete ? () => { setDeleteItemWarning(''); setDeleteItemTarget(it); } : undefined}
                        extra={
                          canCreate ? (
                            <button
                              type="button"
                              onClick={() => {
                                setTxnModal(it);
                                setTxnForm({
                                  txnType: 'Issue',
                                  qty: 0,
                                  supplierOrDept: mode === 'fabric' ? 'Cutting Department' : 'Production Floor',
                                  referenceDoc: '',
                                  orderId: '',
                                  notes: '',
                                  allowNegativeOverride: false,
                                });
                                setError('');
                              }}
                              className="px-2 py-1 mr-1 rounded-md border border-teal-200 text-xs font-semibold text-[#0F766E] hover:bg-teal-50 cursor-pointer"
                            >
                              Ledger
                            </button>
                          ) : undefined
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Trims Approval Tracker */}
      {mode === 'trims' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="font-display text-sm font-semibold text-[#0F223D]">
              Trims Sample Approval Tracker
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Trim Item</th>
                  <th className="px-4 py-2.5 text-left">Type</th>
                  <th className="px-4 py-2.5 text-left">Submitted</th>
                  <th className="px-4 py-2.5 text-left">Approved</th>
                  <th className="px-4 py-2.5 text-left">Comments</th>
                  <th className="px-4 py-2.5 text-left">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trimsApprovals.map((ta) => (
                  <tr key={ta.id}>
                    <td className="px-4 py-3 font-medium text-[#0F223D]">{ta.itemName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{ta.trimType}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{ta.submissionDate || '—'}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{ta.approvalDate || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">{ta.comments || '—'}</td>
                    <td className="px-4 py-3"><StatusText status={ta.status} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <RowActionButtons
                        label={ta.itemName}
                        onView={() => setViewingTrim(ta)}
                        onEdit={canEdit ? () => openEditTrim(ta) : undefined}
                        onDelete={canDelete ? () => setDeleteTrimTarget(ta) : undefined}
                        extra={
                          canApprove && ta.status !== 'Approved' ? (
                            <button
                              type="button"
                              onClick={() => updateTrimStatus(ta.id, 'Approved')}
                              title="Approve trim"
                              aria-label={`Approve ${ta.itemName}`}
                              className="p-1.5 rounded-md border border-slate-200 text-emerald-700 hover:bg-emerald-50 hover:border-emerald-300 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          ) : undefined
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Transaction Ledger */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-[#0F223D]">
            Recent Stock Ledger Transactions
          </h2>
          <span className="text-xs text-slate-500">Audit-safe movement log</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Txn ID / Date</th>
                <th className="px-4 py-2.5 text-left">Item</th>
                <th className="px-4 py-2.5 text-left">Type</th>
                <th className="px-4 py-2.5 text-left">Supplier / Dept</th>
                <th className="px-4 py-2.5 text-right">Inward</th>
                <th className="px-4 py-2.5 text-right">Outward</th>
                <th className="px-4 py-2.5 text-right">Balance After</th>
                <th className="px-4 py-2.5 text-left">Ref / User</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {txns.slice(0, 25).map((t) => (
                <tr key={t.id} className="text-xs">
                  <td className="px-4 py-2.5">
                    <div className="font-mono font-medium text-[#0F223D]">{t.txnCode}</div>
                    <div className="text-slate-500 font-mono">{t.txnDate}</div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-700">{t.itemCode}</td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-flex items-center gap-1 font-medium ${t.inwardQty > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {t.inwardQty > 0 ? <ArrowDownLeft className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                      {t.txnType}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{t.supplierOrDept}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-emerald-700">{t.inwardQty > 0 ? `+${t.inwardQty}` : '—'}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-amber-700">{t.outwardQty > 0 ? `-${t.outwardQty}` : '—'}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#0F223D]">{t.balanceAfter}</td>
                  <td className="px-4 py-2.5 text-slate-500">
                    <div className="font-mono">{t.referenceDoc || '—'}</div>
                    <div>{t.userName}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Item Modal */}
      <Modal
        open={itemModal}
        title={editingItemId ? `Edit Stock Item — ${newItem.itemCode ?? ''}` : 'Register Stock Item / Fabric Lot'}
        onClose={() => { setItemModal(false); setEditingItemId(null); }}
      >
        <form onSubmit={handleSaveItem} className="grid sm:grid-cols-2 gap-3.5">
          <FormField label="Item Code">
            <input className={inputClass} value={newItem.itemCode ?? ''} disabled={Boolean(editingItemId)} onChange={(e) => setNewItem({ ...newItem, itemCode: e.target.value })} placeholder="Auto-generated if blank" />
          </FormField>
          <FormField label="Item Name" required>
            <input className={inputClass} required value={newItem.itemName ?? ''} onChange={(e) => setNewItem({ ...newItem, itemName: e.target.value })} />
          </FormField>
          <FormField label="Category">
            <select className={selectClass} value={newItem.category ?? 'Raw Fabric'} onChange={(e) => setNewItem({ ...newItem, category: e.target.value })}>
              {INVENTORY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </FormField>
          <FormField label="Sub-Category">
            <select className={selectClass} value={newItem.subCategory ?? 'Single Jersey'} onChange={(e) => setNewItem({ ...newItem, subCategory: e.target.value })}>
              {(newItem.category === 'Raw Fabric' ? FABRIC_SUBCATEGORIES : TRIM_TYPES).map((c) => <option key={c}>{c}</option>)}
            </select>
          </FormField>
          <FormField label="Supplier">
            <select className={selectClass} value={newItem.supplierId ?? ''} onChange={(e) => setNewItem({ ...newItem, supplierId: e.target.value })}>
              <option value="">Select supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.companyName}</option>)}
            </select>
          </FormField>
          <FormField label="Composition">
            <input className={inputClass} value={newItem.composition ?? ''} onChange={(e) => setNewItem({ ...newItem, composition: e.target.value })} />
          </FormField>
          <FormField label="Colour">
            <input className={inputClass} value={newItem.colour ?? ''} onChange={(e) => setNewItem({ ...newItem, colour: e.target.value })} />
          </FormField>
          <FormField label="Lot / Roll Number">
            <input className={inputClass} value={newItem.lotNumber ?? ''} onChange={(e) => setNewItem({ ...newItem, lotNumber: e.target.value })} />
          </FormField>
          <FormField label="Unit">
            <select className={selectClass} value={newItem.unit ?? 'kg'} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })}>
              {['kg', 'm', 'pcs', 'cones', 'rolls', 'cartons'].map((u) => <option key={u}>{u}</option>)}
            </select>
          </FormField>
          {!editingItemId && (
            <FormField label="Opening Qty (posted to ledger)">
              <input type="number" step="0.1" className={inputClass} value={newItem.initialQty ?? 0} onChange={(e) => setNewItem({ ...newItem, initialQty: Number(e.target.value) })} />
            </FormField>
          )}
          <FormField label="Min Stock Alert Level">
            <input type="number" className={inputClass} value={newItem.minStockLevel ?? 0} onChange={(e) => setNewItem({ ...newItem, minStockLevel: Number(e.target.value) })} />
          </FormField>
          <FormField label="Storage Location / Rack">
            <input className={inputClass} value={newItem.location ?? ''} onChange={(e) => setNewItem({ ...newItem, location: e.target.value })} />
          </FormField>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setItemModal(false); setEditingItemId(null); }} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>{editingItemId ? 'Save changes' : 'Create stock item'}</button>
          </div>
        </form>
      </Modal>

      {/* Post Stock Transaction Modal */}
      <Modal open={!!txnModal} title={`Post Stock Ledger Entry — ${txnModal?.itemCode ?? ''}`} onClose={() => setTxnModal(null)}>
        {txnModal && (
          <form onSubmit={handlePostTxn} className="space-y-4">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs flex justify-between">
              <span className="font-medium text-slate-700">{txnModal.itemName}</span>
              <span className="font-mono font-semibold text-[#0F223D]">Current: {txnModal.balanceQty} {txnModal.unit}</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <FormField label="Movement Type">
                <select className={selectClass} value={txnForm.txnType} onChange={(e) => setTxnForm({ ...txnForm, txnType: e.target.value })}>
                  <option value="Inward">Inward (Receipt)</option>
                  <option value="Issue">Issue (Outward to Dept)</option>
                  <option value="Return">Return (Back to Store)</option>
                  <option value="Adjustment">Adjustment (Outward)</option>
                  <option value="Rejection">Rejection / Scrap</option>
                </select>
              </FormField>
              <FormField label={`Quantity (${txnModal.unit})`} required>
                <input type="number" step="0.1" min="0.1" required className={inputClass} value={txnForm.qty} onChange={(e) => setTxnForm({ ...txnForm, qty: Number(e.target.value) })} />
              </FormField>
              <FormField label="Supplier / Department">
                <input className={inputClass} value={txnForm.supplierOrDept} onChange={(e) => setTxnForm({ ...txnForm, supplierOrDept: e.target.value })} />
              </FormField>
              <FormField label="Reference Doc (GRN / Slip / PO)">
                <input className={inputClass} value={txnForm.referenceDoc} onChange={(e) => setTxnForm({ ...txnForm, referenceDoc: e.target.value })} />
              </FormField>
              <FormField label="Linked Order">
                <select className={selectClass} value={txnForm.orderId} onChange={(e) => setTxnForm({ ...txnForm, orderId: e.target.value })}>
                  <option value="">General / Unallocated</option>
                  {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo}</option>)}
                </select>
              </FormField>
              <FormField label="Notes">
                <input className={inputClass} value={txnForm.notes} onChange={(e) => setTxnForm({ ...txnForm, notes: e.target.value })} />
              </FormField>
            </div>
            {canApprove && (
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={txnForm.allowNegativeOverride}
                  onChange={(e) => setTxnForm({ ...txnForm, allowNegativeOverride: e.target.checked })}
                />
                Authorised negative stock override (logged for audit)
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTxnModal(null)} className={btnSecondary}>Cancel</button>
              <button type="submit" className={btnTeal}>Post transaction</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Add / Edit Trim Approval Modal */}
      <Modal
        open={trimModal}
        title={editingTrimId ? 'Edit Trim Approval' : 'Submit Trim Approval'}
        onClose={() => { setTrimModal(false); setEditingTrimId(null); }}
      >
        <form onSubmit={handleSaveTrimApproval} className="space-y-3.5">
          <FormField label="Trim Item Name" required>
            <input className={inputClass} required value={trimForm.itemName} onChange={(e) => setTrimForm({ ...trimForm, itemName: e.target.value })} />
          </FormField>
          <div className="grid sm:grid-cols-2 gap-3.5">
            <FormField label="Trim Type">
              <select className={selectClass} value={trimForm.trimType} onChange={(e) => setTrimForm({ ...trimForm, trimType: e.target.value })}>
                {TRIM_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </FormField>
            <FormField label="Order">
              <select className={selectClass} value={trimForm.orderId} onChange={(e) => setTrimForm({ ...trimForm, orderId: e.target.value })}>
                <option value="">Select order</option>
                {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo}</option>)}
              </select>
            </FormField>
          </div>
          {editingTrimId && (
            <FormField label="Status">
              <select className={selectClass} value={trimForm.status} onChange={(e) => setTrimForm({ ...trimForm, status: e.target.value })}>
                <option>Pending</option><option>Submitted</option><option>Approved</option><option>Rejected</option>
              </select>
            </FormField>
          )}
          <FormField label="Comments">
            <input className={inputClass} value={trimForm.comments} onChange={(e) => setTrimForm({ ...trimForm, comments: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setTrimModal(false); setEditingTrimId(null); }} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>{editingTrimId ? 'Save changes' : 'Submit'}</button>
          </div>
        </form>
      </Modal>

      {/* View Stock Item Modal */}
      <Modal
        open={Boolean(viewingItem)}
        title={viewingItem ? `Stock Details — ${viewingItem.itemCode}` : 'Stock Details'}
        onClose={() => setViewingItem(null)}
        maxWidth="max-w-xl"
      >
        {viewingItem && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Item Code', value: viewingItem.itemCode, mono: true },
                { label: 'Item Name', value: viewingItem.itemName },
                { label: 'Category', value: `${viewingItem.category} · ${viewingItem.subCategory}` },
                { label: 'Supplier', value: viewingItem.supplierName },
                { label: 'Composition', value: viewingItem.composition },
                { label: 'GSM / Colour', value: `${viewingItem.gsm > 0 ? `${viewingItem.gsm} GSM` : '—'} · ${viewingItem.colour || '—'}` },
                { label: 'Lot / Roll', value: `${viewingItem.lotNumber || '—'} ${viewingItem.rollNumber ? `(${viewingItem.rollNumber})` : ''}`, mono: true },
                { label: 'Location / Rack', value: viewingItem.location },
                { label: 'Received Total', value: `${formatNumber(viewingItem.receivedTotal, 1)} ${viewingItem.unit}`, mono: true },
                { label: 'Issued Total', value: `${formatNumber(viewingItem.issuedTotal, 1)} ${viewingItem.unit}`, mono: true },
                { label: 'Balance Qty', value: `${formatNumber(viewingItem.balanceQty, 1)} ${viewingItem.unit}`, mono: true },
                { label: 'Min Stock Alert', value: `${formatNumber(viewingItem.minStockLevel, 1)} ${viewingItem.unit}`, mono: true },
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const it = viewingItem;
                    setViewingItem(null);
                    openEditItem(it);
                  }}
                  className={btnPrimary}
                >
                  Edit item
                </button>
              )}
              <button type="button" onClick={() => setViewingItem(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      {/* View Trim Approval Modal */}
      <Modal
        open={Boolean(viewingTrim)}
        title={viewingTrim ? `Trim Approval — ${viewingTrim.itemName}` : 'Trim Approval'}
        onClose={() => setViewingTrim(null)}
        maxWidth="max-w-lg"
      >
        {viewingTrim && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Trim Item', value: viewingTrim.itemName },
                { label: 'Trim Type', value: viewingTrim.trimType },
                { label: 'Status', value: <StatusText status={viewingTrim.status} /> },
                { label: 'Submitted Date', value: viewingTrim.submissionDate, mono: true },
                { label: 'Approval Date', value: viewingTrim.approvalDate, mono: true },
                { label: 'Comments', value: viewingTrim.comments, span: true },
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const ta = viewingTrim;
                    setViewingTrim(null);
                    openEditTrim(ta);
                  }}
                  className={btnPrimary}
                >
                  Edit trim
                </button>
              )}
              <button type="button" onClick={() => setViewingTrim(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteItemTarget)}
        title="Delete Stock Item"
        entityLabel={
          <>
            stock item <span className="font-semibold text-[#0F223D]">{deleteItemTarget?.itemName}</span>{' '}
            (<span className="font-mono">{deleteItemTarget?.itemCode}</span>)
          </>
        }
        hint="If this item has stock ledger transactions, you will be asked to confirm removing them as well."
        linkedWarning={deleteItemWarning}
        buttonLabel="Delete item"
        forceButtonLabel="Delete item & ledger history"
        busy={deletingItem}
        onClose={() => { setDeleteItemTarget(null); setDeleteItemWarning(''); }}
        onConfirm={(force) => void confirmDeleteItem(force)}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteTrimTarget)}
        title="Delete Trim Approval"
        entityLabel={
          <>
            trim approval <span className="font-semibold text-[#0F223D]">{deleteTrimTarget?.itemName}</span>
          </>
        }
        buttonLabel="Delete trim"
        busy={deletingTrim}
        onClose={() => setDeleteTrimTarget(null)}
        onConfirm={() => void confirmDeleteTrim()}
      />
    </div>
  );
}
