import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from './supabaseClient';

const SERVICE_CATEGORIES = [
  'Mobil / Engine Oil Change',
  'Timing Belt / Engine Work',
  'Clutch / Gearbox',
  'Brake / Suspension',
  'Tyre / Wheel',
  'Battery / Electrical',
  'Road Breakdown / Towing',
  'Body / General Service',
];

const getTodayISO = () => new Date().toISOString().split('T')[0];

const formatDateDDMMYYYY = (isoDate) => {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
};

const num = (val) => {
  const parsed = parseFloat(val);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatINR = (val) => {
  const n = num(val);
  return `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

export default function VehicleMaintenanceSection({
  vehicles,
  records,
  showToast,
  setErrorMsg,
}) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [serviceDate, setServiceDate] = useState(getTodayISO());
  const [vehicleNumber, setVehicleNumber] = useState(vehicles[0] || '');
  const [category, setCategory] = useState(SERVICE_CATEGORIES[0]);
  const [workDone, setWorkDone] = useState('');
  const [odometerKm, setOdometerKm] = useState('');
  const [nextDueKm, setNextDueKm] = useState('');
  const [cost, setCost] = useState('');
  const [isBreakdown, setIsBreakdown] = useState(false);
  const [garageNotes, setGarageNotes] = useState('');

  const [filterVan, setFilterVan] = useState('ALL');
  const [filterBreakdownOnly, setFilterBreakdownOnly] = useState(false);

  const loadMaintenance = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('vehicle_maintenance')
      .select('*')
      .order('service_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      setErrorMsg(`Failed to load maintenance logs: ${error.message}`);
    } else {
      setLogs(data || []);
    }
    setLoading(false);
  }, [setErrorMsg]);

  useEffect(() => {
    loadMaintenance();
  }, [loadMaintenance]);

  // Latest known odometer per vehicle from daily fleet logs
  const latestOdometerByVan = useMemo(() => {
    const map = {};
    records.forEach((r) => {
      const km = Math.max(num(r.endKm), num(r.startKm));
      if (km > (map[r.vanNo] || 0)) {
        map[r.vanNo] = km;
      }
    });
    return map;
  }, [records]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!vehicleNumber || !workDone.trim()) return;

    setSaving(true);
    setErrorMsg('');

    try {
      const payload = {
        service_date: serviceDate,
        vehicle_number: vehicleNumber,
        category,
        work_done: workDone.trim(),
        odometer_km: odometerKm === '' ? null : num(odometerKm),
        next_due_km: nextDueKm === '' ? null : num(nextDueKm),
        cost: num(cost),
        is_breakdown: isBreakdown || category === 'Road Breakdown / Towing',
        garage_notes: garageNotes.trim(),
      };

      const { data, error } = await supabase
        .from('vehicle_maintenance')
        .insert(payload)
        .select()
        .single();

      if (error) throw error;

      setLogs((prev) => [data, ...prev]);
      setWorkDone('');
      setOdometerKm('');
      setNextDueKm('');
      setCost('');
      setIsBreakdown(false);
      setGarageNotes('');
      showToast(`Logged ${category} for ${vehicleNumber}`);
    } catch (err) {
      setErrorMsg(`Save failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this maintenance record?')) return;
    const { error } = await supabase
      .from('vehicle_maintenance')
      .delete()
      .eq('id', id);

    if (error) {
      setErrorMsg(`Delete failed: ${error.message}`);
      return;
    }
    setLogs((prev) => prev.filter((l) => l.id !== id));
    showToast('Maintenance record deleted');
  };

  // Per-vehicle health & cost summary to spot loss-making vehicles
  const vehicleHealth = useMemo(() => {
    return vehicles
      .map((van) => {
        const vanLogs = logs.filter((l) => l.vehicle_number === van);
        const totalSpend = vanLogs.reduce((s, l) => s + num(l.cost), 0);
        const breakdowns = vanLogs.filter((l) => l.is_breakdown).length;
        const lastMobil = vanLogs.find((l) =>
          l.category.toLowerCase().includes('mobil')
        );
        const currentKm = latestOdometerByVan[van] || 0;
        const mobilDueKm = lastMobil?.next_due_km ? num(lastMobil.next_due_km) : null;
        const kmRemaining =
          mobilDueKm && currentKm > 0 ? +(mobilDueKm - currentKm).toFixed(0) : null;

        return {
          van,
          totalSpend,
          serviceCount: vanLogs.length,
          breakdowns,
          lastMobil,
          currentKm,
          mobilDueKm,
          kmRemaining,
        };
      })
      .sort((a, b) => b.totalSpend - a.totalSpend);
  }, [vehicles, logs, latestOdometerByVan]);

  const filteredLogs = useMemo(() => {
    return logs
      .filter((l) => (filterVan === 'ALL' ? true : l.vehicle_number === filterVan))
      .filter((l) => (filterBreakdownOnly ? l.is_breakdown : true));
  }, [logs, filterVan, filterBreakdownOnly]);

  const totalMaintenanceSpend = useMemo(
    () => filteredLogs.reduce((s, l) => s + num(l.cost), 0),
    [filteredLogs]
  );

  return (
    <div className="space-y-5">
      {/* Vehicle Cost & Health Comparison Cards */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
              Fleet Health &amp; Loss Watch
            </span>
            <h2 className="text-base font-bold text-slate-900 mt-0.5">
              Maintenance spend &amp; last Mobil change by vehicle
            </h2>
          </div>
          <span className="text-xs font-semibold text-slate-500">
            Highest spend vehicle listed first
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {vehicleHealth.map((v, idx) => {
            const highLossAlert = idx === 0 && v.totalSpend > 0;
            const mobilOverdue = v.kmRemaining !== null && v.kmRemaining <= 500;

            return (
              <div
                key={v.van}
                className={`rounded-xl border p-4 space-y-2.5 ${
                  highLossAlert
                    ? 'border-rose-200 bg-rose-50/40'
                    : 'border-slate-200/90 bg-slate-50/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">{v.van}</span>
                  {highLossAlert && (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                      Highest Cost
                    </span>
                  )}
                </div>

                <div>
                  <span className="block text-[10px] uppercase text-slate-400 font-semibold">
                    Total Repair Spend
                  </span>
                  <p className="text-lg font-bold text-slate-900">
                    {formatINR(v.totalSpend)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {v.serviceCount} jobs ·{' '}
                    <span
                      className={
                        v.breakdowns > 0 ? 'text-rose-600 font-semibold' : ''
                      }
                    >
                      {v.breakdowns} {v.breakdowns === 1 ? 'breakdown' : 'breakdowns'}
                    </span>
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-200/70 text-[11px] space-y-1">
                  <div className="flex justify-between text-slate-500">
                    <span>Last Mobil:</span>
                    <span className="font-semibold text-slate-700">
                      {v.lastMobil
                        ? formatDateDDMMYYYY(v.lastMobil.service_date)
                        : 'Not logged'}
                    </span>
                  </div>
                  {v.lastMobil?.odometer_km && (
                    <div className="flex justify-between text-slate-500">
                      <span>At Km:</span>
                      <span className="font-semibold text-slate-700">
                        {num(v.lastMobil.odometer_km).toLocaleString('en-IN')} km
                      </span>
                    </div>
                  )}
                  {v.mobilDueKm && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Next Mobil Due:</span>
                      <span
                        className={`font-bold ${
                          mobilOverdue ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {v.mobilDueKm.toLocaleString('en-IN')} km
                        {v.kmRemaining !== null &&
                          ` (${v.kmRemaining < 0 ? 'Overdue' : `${v.kmRemaining} km left`})`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Add Service / Breakdown Entry */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-5 sm:p-6">
        <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
          Log Repair / Service
        </span>
        <h2 className="text-base font-bold text-slate-900 mt-0.5 mb-4">
          Record Mobil change, part replacement or breakdown
        </h2>

        <form
          onSubmit={handleSave}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Date
            </label>
            <input
              type="date"
              required
              value={serviceDate}
              onChange={(e) => setServiceDate(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-slate-400"
            />
          </div>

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
              Work Category
            </label>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                if (e.target.value === 'Road Breakdown / Towing') {
                  setIsBreakdown(true);
                }
              }}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-slate-400"
            >
              {SERVICE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Total Bill Cost (₹)
            </label>
            <input
              type="number"
              step="0.01"
              required
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              placeholder="0"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-slate-400"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Parts Replaced / Exact Work Done
            </label>
            <input
              type="text"
              required
              value={workDone}
              onChange={(e) => setWorkDone(e.target.value)}
              placeholder="e.g. Castrol Mobil 5L + Oil Filter, or Timing Belt + Tensioner"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-slate-400"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Odometer at Service (km)
            </label>
            <input
              type="number"
              step="1"
              value={odometerKm}
              onChange={(e) => setOdometerKm(e.target.value)}
              placeholder={
                latestOdometerByVan[vehicleNumber]
                  ? `Latest: ${latestOdometerByVan[vehicleNumber]}`
                  : 'e.g. 84500'
              }
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-slate-400"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Next Due Km (Optional)
            </label>
            <input
              type="number"
              step="1"
              value={nextDueKm}
              onChange={(e) => setNextDueKm(e.target.value)}
              placeholder="e.g. 94500 for next Mobil"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-slate-400"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Mechanic / Garage Notes (Optional)
            </label>
            <input
              type="text"
              value={garageNotes}
              onChange={(e) => setGarageNotes(e.target.value)}
              placeholder="Garage name, mechanic phone, warranty info..."
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-slate-400"
            />
          </div>

          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isBreakdown}
                onChange={(e) => setIsBreakdown(e.target.checked)}
                className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <span>Mark as Road Breakdown / Emergency Failure</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold px-5 py-2.5 rounded-xl transition cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Service Record'}
            </button>
          </div>
        </form>
      </section>

      {/* Maintenance History Table */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
              Maintenance History
            </span>
            <h2 className="text-base font-bold text-slate-900 mt-0.5">
              {filteredLogs.length} {filteredLogs.length === 1 ? 'record' : 'records'} · Total:{' '}
              <span className="text-amber-600">{formatINR(totalMaintenanceSpend)}</span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg px-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={filterBreakdownOnly}
                onChange={(e) => setFilterBreakdownOnly(e.target.checked)}
              />
              <span>Breakdowns only</span>
            </label>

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
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Vehicle</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Work / Parts</th>
                <th className="py-3 px-4">Odometer</th>
                <th className="py-3 px-4">Next Due</th>
                <th className="py-3 px-4">Cost</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    Loading maintenance records...
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    No maintenance logs found yet.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4 font-medium text-slate-600">
                      {formatDateDDMMYYYY(l.service_date)}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {l.vehicle_number}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          l.is_breakdown
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {l.is_breakdown ? 'Breakdown · ' : ''}
                        {l.category}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-800 font-medium max-w-[260px] truncate">
                      {l.work_done}
                      {l.garage_notes ? ` (${l.garage_notes})` : ''}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {l.odometer_km ? `${num(l.odometer_km).toLocaleString('en-IN')} km` : '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {l.next_due_km ? `${num(l.next_due_km).toLocaleString('en-IN')} km` : '—'}
                    </td>
                    <td className="py-3 px-4 font-bold text-amber-700">
                      {formatINR(l.cost)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(l.id)}
                        className="text-slate-400 hover:text-rose-600 font-medium cursor-pointer"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}