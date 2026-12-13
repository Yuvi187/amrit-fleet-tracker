import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from './supabaseClient';

const getTodayISO = () => new Date().toISOString().split('T')[0];
const getCurrentMonthKey = () => new Date().toISOString().slice(0, 7); // YYYY-MM

const formatDateDDMMYYYY = (isoDate) => {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
};

const formatMonthLabel = (monthKey) => {
  if (!monthKey) return '';
  const [y, m] = monthKey.split('-');
  const dt = new Date(Number(y), Number(m) - 1, 1);
  return dt.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};

const num = (val) => {
  const parsed = parseFloat(val);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatINR = (val) => {
  const n = num(val);
  const abs = Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return n < 0 ? `-₹${abs}` : `₹${abs}`;
};

export default function StaffSalarySection({ vehicles, showToast, setErrorMsg }) {
  const [staffList, setStaffList] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthKey());

  // Add Staff Form
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [newVehicle, setNewVehicle] = useState(vehicles[0] || '');
  const [newRole, setNewRole] = useState('Driver');
  const [newPersonName, setNewPersonName] = useState('');
  const [newMonthlySalary, setNewMonthlySalary] = useState('');

  // Log Advance / Salary Payment Form
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [entryDate, setEntryDate] = useState(getTodayISO());
  const [entryType, setEntryType] = useState('ADVANCE');
  const [amount, setAmount] = useState('');
  const [payMode, setPayMode] = useState('UPI');
  const [notes, setNotes] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    const [staffRes, ledgerRes] = await Promise.all([
      supabase
        .from('staff_members')
        .select('*')
        .eq('active', true)
        .order('staff_label', { ascending: true }),
      supabase
        .from('salary_ledger')
        .select('*')
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);

    if (staffRes.error) {
      setErrorMsg(`Failed to load staff: ${staffRes.error.message}`);
    } else {
      const list = staffRes.data || [];
      setStaffList(list);
      if (list.length > 0 && !selectedStaffId) {
        setSelectedStaffId(list[0].id);
      }
    }

    if (ledgerRes.error) {
      setErrorMsg(`Failed to load salary ledger: ${ledgerRes.error.message}`);
    } else {
      setLedger(ledgerRes.data || []);
    }

    setLoading(false);
  }, [setErrorMsg, selectedStaffId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Quick-generate both Driver & Helper slots for all vehicles in 1 click
  const handleQuickCreateAllFleetStaff = async () => {
    setSaving(true);
    setErrorMsg('');

    try {
      const existingLabels = new Set(staffList.map((s) => s.staff_label.toUpperCase()));
      const toInsert = [];

      vehicles.forEach((van) => {
        ['Driver', 'Helper'].forEach((role) => {
          const label = `${van} ${role}`;
          if (!existingLabels.has(label.toUpperCase())) {
            toInsert.push({
              staff_label: label,
              person_name: '',
              role,
              assigned_vehicle: van,
              monthly_salary: 0,
            });
          }
        });
      });

      if (toInsert.length === 0) {
        showToast('All vehicle Driver & Helper slots already exist');
        setSaving(false);
        return;
      }

      const { data, error } = await supabase
        .from('staff_members')
        .insert(toInsert)
        .select();

      if (error) throw error;

      const merged = [...staffList, ...(data || [])].sort((a, b) =>
        a.staff_label.localeCompare(b.staff_label)
      );
      setStaffList(merged);
      if (!selectedStaffId && merged[0]) {
        setSelectedStaffId(merged[0].id);
      }
      showToast(`Created ${toInsert.length} Driver/Helper profiles`);
    } catch (err) {
      setErrorMsg(`Could not create profiles: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleAddStaff = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');

    const label = `${newVehicle} ${newRole}`.trim();

    try {
      const { data, error } = await supabase
        .from('staff_members')
        .insert({
          staff_label: label,
          person_name: newPersonName.trim(),
          role: newRole,
          assigned_vehicle: newVehicle,
          monthly_salary: num(newMonthlySalary),
        })
        .select()
        .single();

      if (error) throw error;

      setStaffList((prev) =>
        [...prev, data].sort((a, b) => a.staff_label.localeCompare(b.staff_label))
      );
      setSelectedStaffId(data.id);
      setNewPersonName('');
      setNewMonthlySalary('');
      setShowAddStaff(false);
      showToast(`Added ${label}`);
    } catch (err) {
      setErrorMsg(`Failed to add staff: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateBaseSalary = async (staffId, nextSalary) => {
    const val = num(nextSalary);
    setStaffList((prev) =>
      prev.map((s) => (s.id === staffId ? { ...s, monthly_salary: val } : s))
    );
    const { error } = await supabase
      .from('staff_members')
      .update({ monthly_salary: val })
      .eq('id', staffId);

    if (error) {
      setErrorMsg(`Could not update base salary: ${error.message}`);
    } else {
      showToast('Monthly salary updated');
    }
  };

  const handleUpdatePersonName = async (staffId, nextName) => {
    setStaffList((prev) =>
      prev.map((s) => (s.id === staffId ? { ...s, person_name: nextName } : s))
    );
    const { error } = await supabase
      .from('staff_members')
      .update({ person_name: nextName.trim() })
      .eq('id', staffId);

    if (error) {
      setErrorMsg(`Could not update name: ${error.message}`);
    }
  };

  const handleLogPayment = async (e) => {
    e.preventDefault();
    if (!selectedStaffId || num(amount) <= 0) return;

    setSaving(true);
    setErrorMsg('');

    try {
      const { data, error } = await supabase
        .from('salary_ledger')
        .insert({
          staff_id: selectedStaffId,
          month_key: selectedMonth,
          entry_date: entryDate,
          entry_type: entryType,
          amount: num(amount),
          pay_mode: payMode,
          notes: notes.trim(),
        })
        .select()
        .single();

      if (error) throw error;

      setLedger((prev) => [data, ...prev]);
      setAmount('');
      setNotes('');
      showToast(
        entryType === 'ADVANCE' ? 'Advance recorded' : 'Salary payment recorded'
      );
    } catch (err) {
      setErrorMsg(`Payment save failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  // One-click settle remaining dues for a staff member for the selected month
  const handleSettleDues = async (row) => {
    if (row.duesRemaining <= 0) return;
    if (
      !window.confirm(
        `Mark ${formatINR(row.duesRemaining)} paid & clear ${row.staff.staff_label} for ${formatMonthLabel(selectedMonth)}?`
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('salary_ledger')
        .insert({
          staff_id: row.staff.id,
          month_key: selectedMonth,
          entry_date: getTodayISO(),
          entry_type: 'SALARY_SETTLEMENT',
          amount: row.duesRemaining,
          pay_mode: 'UPI',
          notes: `Final salary clearance (${formatMonthLabel(selectedMonth)})`,
        })
        .select()
        .single();

      if (error) throw error;

      setLedger((prev) => [data, ...prev]);
      showToast(`Cleared salary for ${row.staff.staff_label}`);
    } catch (err) {
      setErrorMsg(`Settlement failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLedgerEntry = async (id) => {
    if (!window.confirm('Delete this advance/salary entry?')) return;
    const { error } = await supabase.from('salary_ledger').delete().eq('id', id);
    if (error) {
      setErrorMsg(`Delete failed: ${error.message}`);
      return;
    }
    setLedger((prev) => prev.filter((item) => item.id !== id));
    showToast('Entry deleted');
  };

  const monthLedger = useMemo(
    () => ledger.filter((item) => item.month_key === selectedMonth),
    [ledger, selectedMonth]
  );

  // Month-wise status sheet per Driver / Helper
  const monthlySummaryRows = useMemo(() => {
    return staffList.map((staff) => {
      const entries = monthLedger.filter((e) => e.staff_id === staff.id);
      const advancesTaken = entries
        .filter((e) => e.entry_type === 'ADVANCE')
        .reduce((s, e) => s + num(e.amount), 0);
      const salaryPaid = entries
        .filter((e) => e.entry_type === 'SALARY_SETTLEMENT')
        .reduce((s, e) => s + num(e.amount), 0);

      const baseSalary = num(staff.monthly_salary);
      const totalPaidOut = +(advancesTaken + salaryPaid).toFixed(2);
      const duesRemaining = +(baseSalary - totalPaidOut).toFixed(2);
      const isCleared = baseSalary > 0 && duesRemaining <= 0;

      return {
        staff,
        baseSalary,
        advancesTaken,
        salaryPaid,
        totalPaidOut,
        duesRemaining,
        isCleared,
      };
    });
  }, [staffList, monthLedger]);

  const totals = useMemo(() => {
    return monthlySummaryRows.reduce(
      (acc, r) => {
        acc.base += r.baseSalary;
        acc.advances += r.advancesTaken;
        acc.settled += r.salaryPaid;
        acc.dues += Math.max(0, r.duesRemaining);
        if (r.isCleared) acc.clearedCount += 1;
        return acc;
      },
      { base: 0, advances: 0, settled: 0, dues: 0, clearedCount: 0 }
    );
  }, [monthlySummaryRows]);

  const staffNameMap = useMemo(() => {
    const map = {};
    staffList.forEach((s) => {
      map[s.id] = s.person_name
        ? `${s.staff_label} (${s.person_name})`
        : s.staff_label;
    });
    return map;
  }, [staffList]);

  return (
    <div className="space-y-5">
      {/* Top Month Selector & KPI Summary */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div>
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Payroll &amp; Advances
          </span>
          <h2 className="text-base font-bold text-slate-900 mt-0.5">
            {formatMonthLabel(selectedMonth)} Salary Sheet
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Select Month
            </label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 bg-white focus:outline-none focus:border-slate-400"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowAddStaff((v) => !v)}
            className="bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold px-3.5 py-2 rounded-xl transition cursor-pointer self-end"
          >
            + Add Staff
          </button>

          {staffList.length === 0 && (
            <button
              type="button"
              onClick={handleQuickCreateAllFleetStaff}
              disabled={saving}
              className="bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold px-3.5 py-2 rounded-xl transition cursor-pointer self-end"
            >
              Auto-Create All Vehicle Drivers &amp; Helpers
            </button>
          )}
        </div>
      </div>

      {/* Add Individual Driver/Helper Form */}
      {showAddStaff && (
        <form
          onSubmit={handleAddStaff}
          className="bg-white rounded-2xl border border-slate-200/80 p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Vehicle
            </label>
            <select
              value={newVehicle}
              onChange={(e) => setNewVehicle(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 bg-white"
            >
              {vehicles.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
              <option value="EXTRA">Extra / Spare</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Role
            </label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 bg-white"
            >
              <option value="Driver">Driver</option>
              <option value="Helper">Helper</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Person Name (Optional)
            </label>
            <input
              type="text"
              value={newPersonName}
              onChange={(e) => setNewPersonName(e.target.value)}
              placeholder="e.g. Raju"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
              Monthly Base Salary (₹)
            </label>
            <input
              type="number"
              step="100"
              required
              value={newMonthlySalary}
              onChange={(e) => setNewMonthlySalary(e.target.value)}
              placeholder="e.g. 14000"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold px-4 py-2.5 rounded-xl cursor-pointer"
          >
            Save Staff Profile
          </button>
        </form>
      )}

      {/* KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Total Monthly Payroll
          </span>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            {formatINR(totals.base)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Advances Taken ({formatMonthLabel(selectedMonth)})
          </span>
          <p className="text-2xl font-bold text-amber-600 mt-1">
            {formatINR(totals.advances)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Net Dues Remaining
          </span>
          <p
            className={`text-2xl font-bold mt-1 ${
              totals.dues > 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          >
            {formatINR(totals.dues)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Salaries Cleared
          </span>
          <p className="text-2xl font-bold text-emerald-600 mt-1">
            {totals.clearedCount} / {staffList.length}
          </p>
        </div>
      </section>

      {/* Log Advance / Salary Payment Form */}
      {staffList.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-5 sm:p-6">
          <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
            Record Advance or Salary Payout
          </span>
          <h2 className="text-base font-bold text-slate-900 mt-0.5 mb-4">
            Add entry for {formatMonthLabel(selectedMonth)}
          </h2>

          <form
            onSubmit={handleLogPayment}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
          >
            <div className="lg:col-span-2">
              <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
                Driver / Helper
              </label>
              <select
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 bg-white"
              >
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.staff_label}
                    {s.person_name ? ` — ${s.person_name}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
                Entry Type
              </label>
              <select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value)}
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 bg-white"
              >
                <option value="ADVANCE">Advance Money Taken</option>
                <option value="SALARY_SETTLEMENT">Salary Payment</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
                Amount (₹)
              </label>
              <input
                type="number"
                step="1"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
                Date &amp; Mode
              </label>
              <div className="flex gap-1.5">
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-700"
                />
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value)}
                  className="border border-slate-200 rounded-xl px-2 py-2 text-xs font-semibold text-slate-700 bg-white"
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-400 mb-1">
                Note (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason / remark"
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-6 flex justify-end pt-1">
              <button
                type="submit"
                disabled={saving}
                className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold px-5 py-2.5 rounded-xl transition cursor-pointer"
              >
                {saving
                  ? 'Saving...'
                  : entryType === 'ADVANCE'
                    ? '+ Record Advance'
                    : '+ Record Salary Payment'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Month-Wise Clearance Table */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100">
          <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
            Month-Wise Status ({formatMonthLabel(selectedMonth)})
          </span>
          <h2 className="text-base font-bold text-slate-900 mt-0.5">
            Driver &amp; Helper Dues Breakdown
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Click Base Salary or Name anytime to edit directly.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3 px-4">Role / Vehicle</th>
                <th className="py-3 px-4">Person Name</th>
                <th className="py-3 px-4">Monthly Salary (₹)</th>
                <th className="py-3 px-4">Advance Taken</th>
                <th className="py-3 px-4">Salary Paid</th>
                <th className="py-3 px-4">Net Dues Left</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    Loading staff salary sheet...
                  </td>
                </tr>
              ) : monthlySummaryRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    No staff added yet. Click{' '}
                    <strong>Auto-Create All Vehicle Drivers &amp; Helpers</strong> above
                    to set up your entire fleet in one click.
                  </td>
                </tr>
              ) : (
                monthlySummaryRows.map((row) => (
                  <tr key={row.staff.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {row.staff.staff_label}
                    </td>
                    <td className="py-3 px-4">
                      <input
                        type="text"
                        defaultValue={row.staff.person_name || ''}
                        onBlur={(e) =>
                          handleUpdatePersonName(row.staff.id, e.target.value)
                        }
                        placeholder="Add name..."
                        className="border border-transparent hover:border-slate-200 focus:border-slate-400 rounded-lg px-2 py-1 text-xs text-slate-700 w-32 focus:outline-none bg-transparent"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <input
                        type="number"
                        step="100"
                        defaultValue={row.baseSalary || ''}
                        onBlur={(e) =>
                          handleUpdateBaseSalary(row.staff.id, e.target.value)
                        }
                        placeholder="0"
                        className="border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-900 w-24 focus:outline-none focus:border-slate-400"
                      />
                    </td>
                    <td className="py-3 px-4 font-semibold text-amber-700">
                      {formatINR(row.advancesTaken)}
                    </td>
                    <td className="py-3 px-4 font-semibold text-blue-700">
                      {formatINR(row.salaryPaid)}
                    </td>
                    <td
                      className={`py-3 px-4 font-bold ${
                        row.duesRemaining > 0
                          ? 'text-rose-600'
                          : row.duesRemaining < 0
                            ? 'text-amber-600'
                            : 'text-emerald-600'
                      }`}
                    >
                      {row.duesRemaining < 0
                        ? `Overpaid ${formatINR(Math.abs(row.duesRemaining))}`
                        : formatINR(row.duesRemaining)}
                    </td>
                    <td className="py-3 px-4">
                      {row.baseSalary === 0 ? (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500">
                          Set Salary
                        </span>
                      ) : row.isCleared ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Cleared
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                          Dues Pending
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {row.duesRemaining > 0 ? (
                        <button
                          type="button"
                          onClick={() => handleSettleDues(row)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer"
                        >
                          Clear {formatINR(row.duesRemaining)}
                        </button>
                      ) : (
                        <span className="text-slate-300 text-[11px]">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Advance & Salary Transaction History for Selected Month */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100">
          <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
            Transaction Log ({formatMonthLabel(selectedMonth)})
          </span>
          <h2 className="text-base font-bold text-slate-900 mt-0.5">
            All Advances &amp; Payouts ({monthLedger.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Staff</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4">Amount</th>
                <th className="py-3 px-4">Notes</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthLedger.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No advances or salary payments recorded for{' '}
                    {formatMonthLabel(selectedMonth)} yet.
                  </td>
                </tr>
              ) : (
                monthLedger.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4 font-medium text-slate-600">
                      {formatDateDDMMYYYY(item.entry_date)}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {staffNameMap[item.staff_id] || 'Staff'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          item.entry_type === 'ADVANCE'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}
                      >
                        {item.entry_type === 'ADVANCE'
                          ? 'Advance Taken'
                          : 'Salary Settlement'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{item.pay_mode || 'UPI'}</td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {formatINR(item.amount)}
                    </td>
                    <td className="py-3 px-4 text-slate-500">{item.notes || '—'}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteLedgerEntry(item.id)}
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