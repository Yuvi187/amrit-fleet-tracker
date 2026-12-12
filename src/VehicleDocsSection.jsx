import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from './supabaseClient';

const DOC_TYPES = [
  'Insurance',
  'Road Tax',
  'Fitness',
  'Pollution (PUC)',
  'Permit',
  'RC',
  'Other',
];

const formatDateDDMMYYYY = (isoDate) => {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
};

function getExpiryStatus(expiryDate) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(`${expiryDate}T00:00:00`);
  const days = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));

  if (days < 0) {
    return {
      key: 'EXPIRED',
      label: `Expired ${Math.abs(days)}d ago`,
      badge: 'bg-rose-50 text-rose-700 border-rose-200',
      dot: 'bg-rose-500',
    };
  }
  if (days <= 30) {
    return {
      key: 'SOON',
      label: days === 0 ? 'Expires today' : `Due in ${days}d`,
      badge: 'bg-amber-50 text-amber-700 border-amber-200',
      dot: 'bg-amber-500',
    };
  }
  return {
    key: 'VALID',
    label: `Valid (${days}d left)`,
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500',
  };
}

export default function VehicleDocsSection({ vehicles, showToast, setErrorMsg }) {
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const [vehicleNumber, setVehicleNumber] = useState(vehicles[0] || '');
  const [docType, setDocType] = useState(DOC_TYPES[0]);
  const [expiryDate, setExpiryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState(null);

  const [filterVan, setFilterVan] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');

  const loadDocs = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('vehicle_documents')
      .select('*')
      .order('expiry_date', { ascending: true });

    if (error) {
      setErrorMsg(`Failed to load documents: ${error.message}`);
    } else {
      setDocs(data || []);
    }
    setLoading(false);
  }, [setErrorMsg]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!vehicleNumber || !expiryDate) return;

    setUploading(true);
    setErrorMsg('');

    try {
      let filePath = null;
      let fileName = null;

      if (file) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        filePath = `${vehicleNumber}/${Date.now()}_${safeName}`;
        fileName = file.name;

        const { error: uploadError } = await supabase.storage
          .from('vehicle-docs')
          .upload(filePath, file);

        if (uploadError) throw uploadError;
      }

      const { data, error: dbError } = await supabase
        .from('vehicle_documents')
        .insert({
          vehicle_number: vehicleNumber,
          doc_type: docType,
          expiry_date: expiryDate,
          file_path: filePath,
          file_name: fileName,
          notes: notes.trim(),
        })
        .select()
        .single();

      if (dbError) throw dbError;

      setDocs((prev) =>
        [...prev, data].sort((a, b) => a.expiry_date.localeCompare(b.expiry_date))
      );
      setExpiryDate('');
      setNotes('');
      setFile(null);
      e.target.reset();
      showToast(`Saved ${docType} for ${vehicleNumber}`);
    } catch (err) {
      setErrorMsg(`Upload failed: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc) => {
    if (!doc.file_path) return;
    const { data, error } = await supabase.storage
      .from('vehicle-docs')
      .createSignedUrl(doc.file_path, 300);

    if (error) {
      setErrorMsg(`Could not open file: ${error.message}`);
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const handleDelete = async (doc) => {
    if (!window.confirm(`Delete ${doc.doc_type} for ${doc.vehicle_number}?`)) return;
    setErrorMsg('');

    try {
      if (doc.file_path) {
        const { error: storageErr } = await supabase.storage
          .from('vehicle-docs')
          .remove([doc.file_path]);
        if (storageErr) throw storageErr;
      }

      const { error: dbErr } = await supabase
        .from('vehicle_documents')
        .delete()
        .eq('id', doc.id);
      if (dbErr) throw dbErr;

      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
      showToast('Document deleted');
    } catch (err) {
      setErrorMsg(`Delete failed: ${err.message}`);
    }
  };

  const counts = useMemo(() => {
    return docs.reduce(
      (acc, d) => {
        const s = getExpiryStatus(d.expiry_date).key;
        acc[s] += 1;
        return acc;
      },
      { EXPIRED: 0, SOON: 0, VALID: 0 }
    );
  }, [docs]);

  const filteredDocs = useMemo(() => {
    return docs
      .filter((d) => (filterVan === 'ALL' ? true : d.vehicle_number === filterVan))
      .filter((d) =>
        filterStatus === 'ALL' ? true : getExpiryStatus(d.expiry_date).key === filterStatus
      );
  }, [docs, filterVan, filterStatus]);

  return (
    <div className="space-y-5">
      {/* Status Summary Cards */}
      <section className="grid grid-cols-3 gap-3.5">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Expired
          </span>
          <p className="text-2xl font-bold text-rose-600 mt-1">{counts.EXPIRED}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Due ≤ 30 Days
          </span>
          <p className="text-2xl font-bold text-amber-600 mt-1">{counts.SOON}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Valid
          </span>
          <p className="text-2xl font-bold text-emerald-600 mt-1">{counts.VALID}</p>
        </div>
      </section>

      {/* Upload Form */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-5 sm:p-6">
        <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
          Add Document / Expiry Date
        </span>
        <h2 className="text-base font-bold text-slate-900 mt-0.5 mb-4">
          Upload vehicle paperwork
        </h2>

        <form onSubmit={handleUpload} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Vehicle
            </label>
            <select
              value={vehicleNumber}
              onChange={(e) => setVehicleNumber(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-slate-400"
            >
              {vehicles.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Document Type
            </label>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-slate-400"
            >
              {DOC_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Expiry Date
            </label>
            <input
              type="date"
              required
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-slate-400"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              File (PDF / Photo)
            </label>
            <input
              type="file"
              accept=".pdf,image/*"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Policy no. / agent"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-slate-400"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-5 flex justify-end pt-1">
            <button
              type="submit"
              disabled={uploading}
              className="bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold px-5 py-2.5 rounded-xl transition cursor-pointer"
            >
              {uploading ? 'Uploading...' : 'Save Document'}
            </button>
          </div>
        </form>
      </section>

      {/* Documents List */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
              Saved Documents &amp; Dates
            </span>
            <h2 className="text-base font-bold text-slate-900 mt-0.5">
              {filteredDocs.length} {filteredDocs.length === 1 ? 'item' : 'items'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterVan}
              onChange={(e) => setFilterVan(e.target.value)}
              className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 bg-white"
            >
              <option value="ALL">All vehicles</option>
              {vehicles.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 bg-white"
            >
              <option value="ALL">All status</option>
              <option value="EXPIRED">Expired</option>
              <option value="SOON">Due ≤ 30 days</option>
              <option value="VALID">Valid</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3 px-4">Vehicle</th>
                <th className="py-3 px-4">Document</th>
                <th className="py-3 px-4">Expiry Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Notes</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Loading documents...
                  </td>
                </tr>
              ) : filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No documents added yet. Upload one above to start tracking expiry dates.
                  </td>
                </tr>
              ) : (
                filteredDocs.map((doc) => {
                  const status = getExpiryStatus(doc.expiry_date);
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3 px-4 font-bold text-slate-900">
                        {doc.vehicle_number}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-700">
                        {doc.doc_type}
                      </td>
                      <td className="py-3 px-4 text-slate-600 font-medium">
                        {formatDateDDMMYYYY(doc.expiry_date)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${status.badge}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} />
                          {status.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-500 max-w-[200px] truncate">
                        {doc.notes || '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-3">
                          {doc.file_path ? (
                            <button
                              type="button"
                              onClick={() => handleDownload(doc)}
                              className="text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                            >
                              View / Download
                            </button>
                          ) : (
                            <span className="text-slate-300">No file</span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDelete(doc)}
                            className="text-slate-400 hover:text-rose-600 font-medium cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}