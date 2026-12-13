import React, { useState, useEffect, useMemo, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from './supabaseClient';
import VehicleDocsSection from './VehicleDocsSection';
import VehicleMaintenanceSection from './VehicleMaintenanceSection';
import StaffSalarySection from './StaffSalarySection';

const FIXED_VEHICLES = [
  'WB37E2344',
  'WB37E5282',
  'WB37C8739',
  'WB37C8231',
  'WB37C7809',
];

const EXCEL_HEADERS = [
  'Date',
  'Van No',
  'OIL refill',
  'OIL_I_ LITRE',
  'OIL USED',
  'OIL LEFT',
  'Mileage',
  'Toll Recharge',
  'food',
  'Tea',
  'Maintenance',
  'Rashan',
  'Medicine',
  'Police Fine',
  'Travel',
  'Cash in Hand',
  'Start Km',
  'End Km',
  'Total km',
  'Earning',
  'Total Expenses',
  'Profit',
  'Profit without toll',
];

const MONEY_EXPENSE_FIELDS = [
  { key: 'oilRefill', label: 'OIL refill' },
  { key: 'tollRecharge', label: 'Toll Recharge' },
  { key: 'food', label: 'Food' },
  { key: 'tea', label: 'Tea' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'rashan', label: 'Rashan' },
  { key: 'medicine', label: 'Medicine' },
  { key: 'policeFine', label: 'Police Fine' },
  { key: 'travel', label: 'Travel' },
];

const DEFAULT_PAY_MODES = {
  oilRefill: 'UPI',
  tollRecharge: 'UPI',
  food: 'UPI',
  tea: 'UPI',
  maintenance: 'UPI',
  rashan: 'UPI',
  medicine: 'UPI',
  policeFine: 'UPI',
  travel: 'UPI',
};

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
  const abs = Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return n < 0 ? `-₹${abs}` : `₹${abs}`;
};

function fromDbRow(row) {
  return {
    id: row.id,
    date: row.date,
    vanNo: row.van_no,
    oilRefill: num(row.oil_refill),
    oilLitre: num(row.oil_litre),
    prevOilLeft: num(row.prev_oil_left),
    manualOilUsed: row.manual_oil_used === null ? '' : num(row.manual_oil_used),
    tollRecharge: num(row.toll_recharge),
    food: num(row.food),
    tea: num(row.tea),
    maintenance: num(row.maintenance),
    rashan: num(row.rashan),
    medicine: num(row.medicine),
    policeFine: num(row.police_fine),
    travel: num(row.travel),
    prevCashInHand: num(row.prev_cash_in_hand),
    openingCash: num(row.opening_cash),
    cashPaid: row.cash_paid || {},
    payModes: row.pay_modes || { ...DEFAULT_PAY_MODES },
    startKm: row.start_km === null ? '' : num(row.start_km),
    endKm: row.end_km === null ? '' : num(row.end_km),
    notes: row.notes || '',
    updatedAt: row.updated_at
      ? new Date(row.updated_at).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })
      : '',
  };
}

function toDbRow(rec) {
  return {
    id: rec.id,
    date: rec.date,
    van_no: rec.vanNo,
    oil_refill: num(rec.oilRefill),
    oil_litre: num(rec.oilLitre),
    prev_oil_left: num(rec.prevOilLeft),
    manual_oil_used:
      rec.manualOilUsed === '' || rec.manualOilUsed === undefined
        ? null
        : num(rec.manualOilUsed),
    toll_recharge: num(rec.tollRecharge),
    food: num(rec.food),
    tea: num(rec.tea),
    maintenance: num(rec.maintenance),
    rashan: num(rec.rashan),
    medicine: num(rec.medicine),
    police_fine: num(rec.policeFine),
    travel: num(rec.travel),
    prev_cash_in_hand: num(rec.prevCashInHand),
    opening_cash: num(rec.openingCash),
    cash_paid: rec.cashPaid || {},
    pay_modes: rec.payModes || { ...DEFAULT_PAY_MODES },
    start_km: rec.startKm === '' || rec.startKm === undefined ? null : num(rec.startKm),
    end_km: rec.endKm === '' || rec.endKm === undefined ? null : num(rec.endKm),
    notes: rec.notes || '',
    updated_at: new Date().toISOString(),
  };
}

function getCashPaidMap(rec) {
  const map = {};
  MONEY_EXPENSE_FIELDS.forEach(({ key }) => {
    if (rec.cashPaid && typeof rec.cashPaid[key] === 'number') {
      map[key] = rec.cashPaid[key];
    } else if (rec.payModes && rec.payModes[key] === 'CASH') {
      map[key] = num(rec[key]);
    } else {
      map[key] = 0;
    }
  });
  return map;
}

function computeMetrics(rec, ratePerKm, defaultMileage) {
  const startKm = num(rec.startKm);
  const endKm = num(rec.endKm);
  const totalKm = endKm > startKm ? +(endKm - startKm).toFixed(2) : 0;
  const earning = +(totalKm * num(ratePerKm)).toFixed(2);

  const oilRefill = num(rec.oilRefill);
  const oilLitre = num(rec.oilLitre);
  const prevOilLeft = num(rec.prevOilLeft);
  const tollRecharge = num(rec.tollRecharge);
  const food = num(rec.food);
  const tea = num(rec.tea);
  const maintenance = num(rec.maintenance);
  const rashan = num(rec.rashan);
  const medicine = num(rec.medicine);
  const policeFine = num(rec.policeFine);
  const travel = num(rec.travel);

  const totalExpenses = +(
    oilRefill +
    tollRecharge +
    food +
    tea +
    maintenance +
    rashan +
    medicine +
    policeFine +
    travel
  ).toFixed(2);

  const profit = +(earning - totalExpenses).toFixed(2);
  const profitWithoutToll = +(earning - (totalExpenses - tollRecharge)).toFixed(2);

  const mileage = num(defaultMileage) > 0 ? +num(defaultMileage).toFixed(2) : 17;

  let oilUsed = 0;
  if (
    rec.manualOilUsed !== '' &&
    rec.manualOilUsed !== undefined &&
    rec.manualOilUsed !== null
  ) {
    oilUsed = Math.max(0, +num(rec.manualOilUsed).toFixed(2));
  } else if (totalKm > 0 && mileage > 0) {
    oilUsed = +(totalKm / mileage).toFixed(2);
  }

  const oilLeft = Math.max(0, +(prevOilLeft + oilLitre - oilUsed).toFixed(2));

  const cashMap = getCashPaidMap(rec);
  const totalCashSpent = Object.values(cashMap).reduce((sum, v) => sum + num(v), 0);
  const cashInHand = +(
    num(rec.prevCashInHand) +
    num(rec.openingCash) -
    totalCashSpent
  ).toFixed(2);

  return {
    startKm,
    endKm,
    totalKm,
    earning,
    oilRefill,
    oilLitre,
    prevOilLeft,
    oilUsed,
    oilLeft,
    mileage,
    tollRecharge,
    food,
    tea,
    maintenance,
    rashan,
    medicine,
    policeFine,
    travel,
    cashInHand,
    totalCashSpent: +totalCashSpent.toFixed(2),
    totalExpenses,
    profit,
    profitWithoutToll,
  };
}

function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSignIn = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (signInError) {
      setError(signInError.message);
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-5">
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Amrit Enterprises
          </span>
          <h1 className="text-xl font-bold text-slate-900 mt-0.5">Fleet Log Sign In</h1>
          <p className="text-xs text-slate-400 mt-1">
            Sign in to access and sync daily vehicle logs.
          </p>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl px-3.5 py-2.5">
            {error}
          </div>
        )}

        <form onSubmit={handleSignIn} className="space-y-3.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-slate-400"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-slate-400"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold py-3 rounded-xl transition cursor-pointer"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [records, setRecords] = useState([]);
  const [extraVehicles, setExtraVehicles] = useState([]);
  const [ratePerKm, setRatePerKm] = useState(13);
  const [defaultMileage, setDefaultMileage] = useState(17);

  const [dataLoading, setDataLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [selectedDate, setSelectedDate] = useState(getTodayISO());
  const [selectedVan, setSelectedVan] = useState(FIXED_VEHICLES[0]);
  const [customVanInput, setCustomVanInput] = useState('');
  const [showCustomVanBox, setShowCustomVanBox] = useState(false);

  const [entryMode, setEntryMode] = useState('add');
  const [filterVan, setFilterVan] = useState('ALL');
  const [filterDate, setFilterDate] = useState('');
  const [toast, setToast] = useState('');
  const [activeTab, setActiveTab] = useState('logs');

  const [form, setForm] = useState({
    oilRefill: '',
    oilLitre: '',
    prevOilLeft: '',
    manualOilUsed: '',
    tollRecharge: '',
    food: '',
    tea: '',
    maintenance: '',
    rashan: '',
    medicine: '',
    policeFine: '',
    travel: '',
    prevCashInHand: '',
    openingCash: '',
    startKm: '',
    endKm: '',
    notes: '',
    payModes: { ...DEFAULT_PAY_MODES },
  });

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  // Auth Session Management
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: activeSession } }) => {
      setSession(activeSession);
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, activeSession) => {
      setSession(activeSession);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Load Fleet Logs & Settings from Supabase
  const loadCloudData = useCallback(async () => {
    if (!session) return;
    setDataLoading(true);
    setErrorMsg('');

    try {
      const [logsRes, settingsRes] = await Promise.all([
        supabase
          .from('fleet_logs')
          .select('*')
          .order('date', { ascending: false }),
        supabase.from('app_settings').select('*').eq('id', 1).maybeSingle(),
      ]);

      if (logsRes.error) throw logsRes.error;
      if (settingsRes.error) throw settingsRes.error;

      setRecords((logsRes.data || []).map(fromDbRow));

      if (settingsRes.data) {
        setRatePerKm(num(settingsRes.data.rate_per_km) || 13);
        setDefaultMileage(num(settingsRes.data.default_mileage) || 17);
        setExtraVehicles(
          Array.isArray(settingsRes.data.extra_vehicles)
            ? settingsRes.data.extra_vehicles
            : []
        );
      }
    } catch (err) {
      setErrorMsg(`Failed to load cloud data: ${err.message}`);
    } finally {
      setDataLoading(false);
    }
  }, [session]);

  useEffect(() => {
    if (session) {
      loadCloudData();
    }
  }, [session, loadCloudData]);

  const persistSettings = async (nextRate, nextMileage, nextExtraVehicles) => {
    const { error } = await supabase.from('app_settings').upsert({
      id: 1,
      rate_per_km: num(nextRate) || 13,
      default_mileage: num(nextMileage) || 17,
      extra_vehicles: nextExtraVehicles,
    });
    if (error) {
      setErrorMsg(`Could not save settings: ${error.message}`);
    }
  };

  const compositeId = `${selectedDate}__${selectedVan}`;

  const existingRecord = useMemo(
    () => records.find((r) => r.id === compositeId) || null,
    [records, compositeId]
  );

  const lastPriorRecord = useMemo(() => {
    return (
      records
        .filter((r) => r.vanNo === selectedVan && r.date < selectedDate)
        .sort((a, b) => b.date.localeCompare(a.date))[0] || null
    );
  }, [records, selectedVan, selectedDate]);

  useEffect(() => {
    if (existingRecord) {
      const existingModes = { ...DEFAULT_PAY_MODES, ...(existingRecord.payModes || {}) };
      if (entryMode === 'edit') {
        setForm({
          oilRefill: existingRecord.oilRefill || '',
          oilLitre: existingRecord.oilLitre || '',
          prevOilLeft: existingRecord.prevOilLeft ?? '',
          manualOilUsed: existingRecord.manualOilUsed ?? '',
          tollRecharge: existingRecord.tollRecharge || '',
          food: existingRecord.food || '',
          tea: existingRecord.tea || '',
          maintenance: existingRecord.maintenance || '',
          rashan: existingRecord.rashan || '',
          medicine: existingRecord.medicine || '',
          policeFine: existingRecord.policeFine || '',
          travel: existingRecord.travel || '',
          prevCashInHand: existingRecord.prevCashInHand ?? '',
          openingCash: existingRecord.openingCash || '',
          startKm: existingRecord.startKm ?? '',
          endKm: existingRecord.endKm ?? '',
          notes: existingRecord.notes || '',
          payModes: existingModes,
        });
      } else {
        setForm({
          oilRefill: '',
          oilLitre: '',
          prevOilLeft: existingRecord.prevOilLeft ?? '',
          manualOilUsed: existingRecord.manualOilUsed ?? '',
          tollRecharge: '',
          food: '',
          tea: '',
          maintenance: '',
          rashan: '',
          medicine: '',
          policeFine: '',
          travel: '',
          prevCashInHand: existingRecord.prevCashInHand ?? '',
          openingCash: '',
          startKm: existingRecord.startKm ?? '',
          endKm: existingRecord.endKm ?? '',
          notes: existingRecord.notes || '',
          payModes: { ...DEFAULT_PAY_MODES },
        });
      }
    } else {
      const priorMetrics = lastPriorRecord
        ? computeMetrics(lastPriorRecord, ratePerKm, defaultMileage)
        : null;

      setEntryMode('add');
      setForm({
        oilRefill: '',
        oilLitre: '',
        prevOilLeft: priorMetrics ? String(priorMetrics.oilLeft) : '',
        manualOilUsed: '',
        tollRecharge: '',
        food: '',
        tea: '',
        maintenance: '',
        rashan: '',
        medicine: '',
        policeFine: '',
        travel: '',
        prevCashInHand:
          priorMetrics && priorMetrics.cashInHand > 0
            ? String(priorMetrics.cashInHand)
            : '',
        openingCash: '',
        startKm: lastPriorRecord?.endKm ? String(lastPriorRecord.endKm) : '',
        endKm: '',
        notes: '',
        payModes: { ...DEFAULT_PAY_MODES },
      });
    }
  }, [existingRecord, entryMode, lastPriorRecord, ratePerKm, defaultMileage]);

  const setFieldPayMode = (fieldKey, mode) => {
    setForm((prev) => ({
      ...prev,
      payModes: {
        ...prev.payModes,
        [fieldKey]: mode,
      },
    }));
  };

  const handleAddCustomVehicle = async (e) => {
    e.preventDefault();
    const cleaned = customVanInput.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleaned) return;

    let nextList = extraVehicles;
    if (!FIXED_VEHICLES.includes(cleaned) && !extraVehicles.includes(cleaned)) {
      nextList = [...extraVehicles, cleaned];
      setExtraVehicles(nextList);
      await persistSettings(ratePerKm, defaultMileage, nextList);
    }

    setSelectedVan(cleaned);
    setCustomVanInput('');
    setShowCustomVanBox(false);
  };

  const handleSaveEntry = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (
      form.endKm !== '' &&
      form.startKm !== '' &&
      num(form.endKm) < num(form.startKm)
    ) {
      setErrorMsg('End Km cannot be less than Start Km.');
      return;
    }

    let updatedRecord;

    if (existingRecord && entryMode === 'add') {
      const existingCashMap = getCashPaidMap(existingRecord);
      const nextCashPaid = {};
      MONEY_EXPENSE_FIELDS.forEach(({ key }) => {
        const addedCash = form.payModes[key] === 'CASH' ? num(form[key]) : 0;
        nextCashPaid[key] = +(existingCashMap[key] + addedCash).toFixed(2);
      });

      updatedRecord = {
        ...existingRecord,
        oilRefill: +(num(existingRecord.oilRefill) + num(form.oilRefill)).toFixed(2),
        oilLitre: +(num(existingRecord.oilLitre) + num(form.oilLitre)).toFixed(2),
        prevOilLeft:
          form.prevOilLeft === '' ? existingRecord.prevOilLeft : num(form.prevOilLeft),
        manualOilUsed: form.manualOilUsed === '' ? '' : num(form.manualOilUsed),
        tollRecharge: +(num(existingRecord.tollRecharge) + num(form.tollRecharge)).toFixed(2),
        food: +(num(existingRecord.food) + num(form.food)).toFixed(2),
        tea: +(num(existingRecord.tea) + num(form.tea)).toFixed(2),
        maintenance: +(num(existingRecord.maintenance) + num(form.maintenance)).toFixed(2),
        rashan: +(num(existingRecord.rashan) + num(form.rashan)).toFixed(2),
        medicine: +(num(existingRecord.medicine) + num(form.medicine)).toFixed(2),
        policeFine: +(num(existingRecord.policeFine) + num(form.policeFine)).toFixed(2),
        travel: +(num(existingRecord.travel) + num(form.travel)).toFixed(2),
        prevCashInHand:
          form.prevCashInHand === ''
            ? num(existingRecord.prevCashInHand)
            : num(form.prevCashInHand),
        openingCash: +(num(existingRecord.openingCash) + num(form.openingCash)).toFixed(2),
        cashPaid: nextCashPaid,
        payModes: { ...form.payModes },
        startKm: form.startKm === '' ? '' : num(form.startKm),
        endKm: form.endKm === '' ? '' : num(form.endKm),
        notes: form.notes.trim(),
      };
    } else {
      const nextCashPaid = {};
      MONEY_EXPENSE_FIELDS.forEach(({ key }) => {
        nextCashPaid[key] = form.payModes[key] === 'CASH' ? num(form[key]) : 0;
      });

      updatedRecord = {
        id: compositeId,
        date: selectedDate,
        vanNo: selectedVan,
        oilRefill: num(form.oilRefill),
        oilLitre: num(form.oilLitre),
        prevOilLeft: form.prevOilLeft === '' ? 0 : num(form.prevOilLeft),
        manualOilUsed: form.manualOilUsed === '' ? '' : num(form.manualOilUsed),
        tollRecharge: num(form.tollRecharge),
        food: num(form.food),
        tea: num(form.tea),
        maintenance: num(form.maintenance),
        rashan: num(form.rashan),
        medicine: num(form.medicine),
        policeFine: num(form.policeFine),
        travel: num(form.travel),
        prevCashInHand: form.prevCashInHand === '' ? 0 : num(form.prevCashInHand),
        openingCash: num(form.openingCash),
        cashPaid: nextCashPaid,
        payModes: { ...form.payModes },
        startKm: form.startKm === '' ? '' : num(form.startKm),
        endKm: form.endKm === '' ? '' : num(form.endKm),
        notes: form.notes.trim(),
      };
    }

    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('fleet_logs')
        .upsert(toDbRow(updatedRecord))
        .select()
        .single();

      if (error) throw error;

      const savedRecord = fromDbRow(data);

      setRecords((prev) => {
        const idx = prev.findIndex((r) => r.id === compositeId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = savedRecord;
          return copy;
        }
        return [savedRecord, ...prev];
      });

      if (entryMode === 'add') {
        setForm((prev) => ({
          ...prev,
          oilRefill: '',
          oilLitre: '',
          tollRecharge: '',
          food: '',
          tea: '',
          maintenance: '',
          rashan: '',
          medicine: '',
          policeFine: '',
          travel: '',
          openingCash: '',
        }));
      }

      showToast(
        existingRecord
          ? `Synced update for ${selectedVan} (${formatDateDDMMYYYY(selectedDate)})`
          : `Saved ${selectedVan} to cloud`
      );
    } catch (err) {
      setErrorMsg(`Save failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRecord = async (id) => {
    if (!window.confirm('Delete this trip entry permanently?')) return;
    setErrorMsg('');

    const { error } = await supabase.from('fleet_logs').delete().eq('id', id);
    if (error) {
      setErrorMsg(`Delete failed: ${error.message}`);
      return;
    }

    setRecords((prev) => prev.filter((r) => r.id !== id));
    showToast('Entry deleted');
  };

  const filteredRecords = useMemo(() => {
    return records
      .filter((r) => (filterVan === 'ALL' ? true : r.vanNo === filterVan))
      .filter((r) => (filterDate ? r.date === filterDate : true))
      .sort((a, b) => b.date.localeCompare(a.date) || a.vanNo.localeCompare(b.vanNo));
  }, [records, filterVan, filterDate]);

  const summary = useMemo(() => {
    return filteredRecords.reduce(
      (acc, r) => {
        const m = computeMetrics(r, ratePerKm, defaultMileage);
        acc.totalKm += m.totalKm;
        acc.earning += m.earning;
        acc.expenses += m.totalExpenses;
        acc.toll += m.tollRecharge;
        acc.profit += m.profit;
        acc.profitWithoutToll += m.profitWithoutToll;
        return acc;
      },
      { totalKm: 0, earning: 0, expenses: 0, toll: 0, profit: 0, profitWithoutToll: 0 }
    );
  }, [filteredRecords, ratePerKm, defaultMileage]);

  const expenseRatio =
    summary.earning > 0 ? ((summary.expenses / summary.earning) * 100).toFixed(1) : '0.0';
  const profitMargin =
    summary.earning > 0 ? ((summary.profit / summary.earning) * 100).toFixed(1) : '0.0';

  const exportToExcel = () => {
    const rows = filteredRecords.map((r) => {
      const m = computeMetrics(r, ratePerKm, defaultMileage);
      return {
        Date: formatDateDDMMYYYY(r.date),
        'Van No': r.vanNo,
        'OIL refill': m.oilRefill,
        'OIL_I_ LITRE': m.oilLitre,
        'OIL USED': m.oilUsed,
        'OIL LEFT': m.oilLeft,
        Mileage: m.mileage,
        'Toll Recharge': m.tollRecharge,
        food: m.food,
        Tea: m.tea,
        Maintenance: m.maintenance,
        Rashan: m.rashan,
        Medicine: m.medicine,
        'Police Fine': m.policeFine,
        Travel: m.travel,
        'Cash in Hand': m.cashInHand,
        'Start Km': m.startKm,
        'End Km': m.endKm,
        'Total km': m.totalKm,
        Earning: m.earning,
        'Total Expenses': m.totalExpenses,
        Profit: m.profit,
        'Profit without toll': m.profitWithoutToll,
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(rows, { header: EXCEL_HEADERS });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Daily Fleet Log');
    const suffix = filterDate || getTodayISO();
    XLSX.writeFile(workbook, `Amrit_Enterprises_Fleet_${suffix}.xlsx`);
  };

  const previewRecord = useMemo(() => {
    if (existingRecord && entryMode === 'add') {
      const existingCashMap = getCashPaidMap(existingRecord);
      const nextCashPaid = {};
      MONEY_EXPENSE_FIELDS.forEach(({ key }) => {
        const addedCash = form.payModes[key] === 'CASH' ? num(form[key]) : 0;
        nextCashPaid[key] = +(existingCashMap[key] + addedCash).toFixed(2);
      });

      return {
        ...existingRecord,
        oilRefill: num(existingRecord.oilRefill) + num(form.oilRefill),
        oilLitre: num(existingRecord.oilLitre) + num(form.oilLitre),
        prevOilLeft:
          form.prevOilLeft === '' ? existingRecord.prevOilLeft : num(form.prevOilLeft),
        manualOilUsed: form.manualOilUsed,
        tollRecharge: num(existingRecord.tollRecharge) + num(form.tollRecharge),
        food: num(existingRecord.food) + num(form.food),
        tea: num(existingRecord.tea) + num(form.tea),
        maintenance: num(existingRecord.maintenance) + num(form.maintenance),
        rashan: num(existingRecord.rashan) + num(form.rashan),
        medicine: num(existingRecord.medicine) + num(form.medicine),
        policeFine: num(existingRecord.policeFine) + num(form.policeFine),
        travel: num(existingRecord.travel) + num(form.travel),
        prevCashInHand:
          form.prevCashInHand === ''
            ? num(existingRecord.prevCashInHand)
            : num(form.prevCashInHand),
        openingCash: num(existingRecord.openingCash) + num(form.openingCash),
        cashPaid: nextCashPaid,
        startKm: form.startKm,
        endKm: form.endKm,
      };
    }

    const nextCashPaid = {};
    MONEY_EXPENSE_FIELDS.forEach(({ key }) => {
      nextCashPaid[key] = form.payModes[key] === 'CASH' ? num(form[key]) : 0;
    });

    return {
      ...form,
      cashPaid: nextCashPaid,
    };
  }, [existingRecord, entryMode, form]);

  const livePreview = computeMetrics(previewRecord, ratePerKm, defaultMileage);
  const allVehicles = [...FIXED_VEHICLES, ...extraVehicles];
  const isAddModeActive = Boolean(existingRecord && entryMode === 'add');

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-xs font-medium text-slate-400">
        Loading workspace...
      </div>
    );
  }

  if (!session) {
    return <LoginScreen />;
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200/80 sticky top-0 z-30">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[15px] sm:text-base font-bold tracking-tight text-slate-900 truncate">
              Amrit Enterprises <span className="text-slate-300 font-normal mx-1">—</span> Fleet Log
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-400 truncate">
              {dataLoading ? 'Syncing cloud logs...' : 'Cloud synced · Daily operations & profit'}
            </p>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <label className="hidden md:flex items-center gap-1.5 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <span className="text-slate-400 font-medium">Rate/km</span>
              <span className="text-slate-400">₹</span>
              <input
                type="number"
                step="0.5"
                value={ratePerKm}
                onChange={(e) => setRatePerKm(num(e.target.value))}
                onBlur={() => persistSettings(ratePerKm, defaultMileage, extraVehicles)}
                className="w-9 text-right font-bold text-slate-900 focus:outline-none"
              />
            </label>

            <label className="hidden md:flex items-center gap-1.5 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <span className="text-slate-400 font-medium">Avg</span>
              <input
                type="number"
                step="0.5"
                value={defaultMileage}
                onChange={(e) => setDefaultMileage(num(e.target.value) || 17)}
                onBlur={() => persistSettings(ratePerKm, defaultMileage, extraVehicles)}
                className="w-8 text-right font-bold text-slate-900 focus:outline-none"
              />
              <span className="text-slate-400 font-medium">km/L</span>
            </label>

            <button
              type="button"
              onClick={exportToExcel}
              className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-2 rounded-lg shadow-xs transition cursor-pointer"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"
                />
              </svg>
              <span>Export</span>
              <span className="text-emerald-200 font-normal hidden sm:inline">.xlsx</span>
            </button>

            <button
              type="button"
              onClick={() => supabase.auth.signOut()}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 border border-slate-200 hover:border-slate-300 px-3 py-2 rounded-lg transition cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#0F172A] text-white text-xs font-medium px-4 py-2.5 rounded-xl shadow-lg border border-slate-700/60">
          {toast}
        </div>
      )}

      <main className="max-w-[1360px] mx-auto px-4 sm:px-6 py-6 space-y-5">
        {errorMsg && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl px-4 py-3 flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              className="font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeTab === 'logs'
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Daily Fleet Log
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('maintenance')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeTab === 'maintenance'
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Maintenance &amp; Repairs
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('salaries')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeTab === 'salaries'
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Salaries &amp; Advances
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('docs')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              activeTab === 'docs'
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Documents &amp; Imp Dates
          </button>
        </div>

        {activeTab === 'docs' ? (
          <VehicleDocsSection
            vehicles={allVehicles}
            showToast={showToast}
            setErrorMsg={setErrorMsg}
          />
        ) : activeTab === 'maintenance' ? (
          <VehicleMaintenanceSection
            vehicles={allVehicles}
            records={records}
            showToast={showToast}
            setErrorMsg={setErrorMsg}
          />
        ) : activeTab === 'salaries' ? (
          <StaffSalarySection
            vehicles={allVehicles}
            showToast={showToast}
            setErrorMsg={setErrorMsg}
          />
        ) : (
          <>
            {/* Mobile Rate & Avg Controls */}
            <div className="flex md:hidden items-center gap-2">
              <label className="flex-1 flex items-center justify-between text-xs bg-white border border-slate-200 rounded-lg px-3 py-2">
                <span className="text-slate-400">Rate/km ₹</span>
                <input
                  type="number"
                  step="0.5"
                  value={ratePerKm}
                  onChange={(e) => setRatePerKm(num(e.target.value))}
                  onBlur={() => persistSettings(ratePerKm, defaultMileage, extraVehicles)}
                  className="w-12 text-right font-bold text-slate-900 focus:outline-none"
                />
              </label>
              <label className="flex-1 flex items-center justify-between text-xs bg-white border border-slate-200 rounded-lg px-3 py-2">
                <span className="text-slate-400">Avg km/L</span>
                <input
                  type="number"
                  step="0.5"
                  value={defaultMileage}
                  onChange={(e) => setDefaultMileage(num(e.target.value) || 17)}
                  onBlur={() => persistSettings(ratePerKm, defaultMileage, extraVehicles)}
                  className="w-12 text-right font-bold text-slate-900 focus:outline-none"
                />
              </label>
            </div>

            {/* KPI Summary Row */}
            <section className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                    Total Distance
                  </span>
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                </div>
                <p className="text-2xl font-bold text-slate-900 mt-2 tracking-tight">
                  {summary.totalKm.toLocaleString('en-IN')}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">km</p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                    Total Earning
                  </span>
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                </div>
                <p className="text-2xl font-bold text-slate-900 mt-2 tracking-tight">
                  {formatINR(summary.earning)}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  {filteredRecords.length} {filteredRecords.length === 1 ? 'trip' : 'trips'} logged
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                    Total Expenses
                  </span>
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                </div>
                <p className="text-2xl font-bold text-amber-600 mt-2 tracking-tight">
                  {formatINR(summary.expenses)}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">{expenseRatio}% of earnings</p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                    Net Profit
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      summary.profit >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                  />
                </div>
                <p
                  className={`text-2xl font-bold mt-2 tracking-tight ${
                    summary.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {formatINR(summary.profit)}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">{profitMargin}% net margin</p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] col-span-2 lg:col-span-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                    Profit Without Toll
                  </span>
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                </div>
                <p
                  className={`text-2xl font-bold mt-2 tracking-tight ${
                    summary.profitWithoutToll >= 0 ? 'text-blue-600' : 'text-rose-600'
                  }`}
                >
                  {formatINR(summary.profitWithoutToll)}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Excludes {formatINR(summary.toll)} toll
                </p>
              </div>
            </section>

            {/* Daily Entry Main Card */}
            <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
              <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                    Daily Entry
                  </span>
                  <h2 className="text-base font-bold text-slate-900 mt-0.5">
                    Log vehicle activity
                  </h2>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400 mb-1">
                      Trip Date
                    </label>
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 bg-white focus:outline-none focus:border-slate-400"
                    />
                  </div>

                  <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70">
                    <button
                      type="button"
                      onClick={() => setEntryMode('add')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        entryMode === 'add'
                          ? 'bg-[#0F172A] text-white shadow-xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      + Add New Expense
                    </button>
                    <button
                      type="button"
                      onClick={() => setEntryMode('edit')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        entryMode === 'edit'
                          ? 'bg-[#0F172A] text-white shadow-xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Edit Full Totals
                    </button>
                  </div>
                </div>
              </div>

              {/* Vehicle Selector Strip */}
              <div className="px-5 sm:px-6 py-4 border-b border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                    Select Vehicle
                  </span>
                  {existingRecord?.updatedAt && (
                    <span className="text-[11px] text-slate-400">
                      Last saved {existingRecord.updatedAt}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {allVehicles.map((van) => {
                    const hasLogToday = records.some(
                      (r) => r.date === selectedDate && r.vanNo === van
                    );
                    const isSelected = selectedVan === van;
                    return (
                      <button
                        key={van}
                        type="button"
                        onClick={() => setSelectedVan(van)}
                        className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition flex items-center justify-center gap-2 cursor-pointer ${
                          isSelected
                            ? 'bg-[#0F172A] text-white border-[#0F172A] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
                        }`}
                      >
                        {hasLogToday && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isSelected ? 'bg-emerald-400' : 'bg-emerald-500'
                            }`}
                            title="Logged on selected date"
                          />
                        )}
                        <span className="tracking-wide">{van}</span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setShowCustomVanBox((v) => !v)}
                    className="px-3 py-2.5 rounded-xl text-xs font-medium border border-dashed border-slate-300 text-slate-500 hover:text-slate-800 hover:border-slate-400 hover:bg-slate-50 transition cursor-pointer"
                  >
                    + Additional Vehicle
                  </button>
                </div>

                {showCustomVanBox && (
                  <form
                    onSubmit={handleAddCustomVehicle}
                    className="pt-1 flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="text"
                      placeholder="Enter Vehicle No (e.g. WB37D1234)"
                      value={customVanInput}
                      onChange={(e) => setCustomVanInput(e.target.value)}
                      className="border border-slate-200 rounded-lg px-3 py-2 text-xs uppercase w-60 focus:outline-none focus:border-slate-400"
                    />
                    <button
                      type="submit"
                      className="bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
                    >
                      Add &amp; Select
                    </button>
                  </form>
                )}
              </div>

              <form onSubmit={handleSaveEntry}>
                {/* Section A: Odometer & Fuel */}
                <div className="px-5 sm:px-6 py-5 border-b border-slate-100 space-y-3.5">
                  <div className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-md bg-slate-100 border border-slate-200/80 text-slate-600 text-[11px] font-bold flex items-center justify-center shrink-0">
                      A
                    </span>
                    <div>
                      <h3 className="text-xs font-bold text-slate-800">Odometer &amp; fuel</h3>
                      <p className="text-[11px] text-slate-400">
                        Distance and fuel are calculated automatically ({defaultMileage} km/L avg)
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    <div className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 focus-within:border-slate-400 transition">
                      <label className="block text-[10px] font-medium text-slate-400 mb-1">
                        Start Km
                      </label>
                      <div className="flex items-baseline justify-between gap-1">
                        <input
                          type="number"
                          step="0.1"
                          value={form.startKm}
                          onChange={(e) => setForm({ ...form, startKm: e.target.value })}
                          placeholder="0"
                          className="w-full text-sm font-bold text-slate-900 focus:outline-none bg-transparent"
                        />
                        <span className="text-[11px] text-slate-400 shrink-0">km</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 focus-within:border-slate-400 transition">
                      <label className="block text-[10px] font-medium text-slate-400 mb-1">
                        End Km
                      </label>
                      <div className="flex items-baseline justify-between gap-1">
                        <input
                          type="number"
                          step="0.1"
                          value={form.endKm}
                          onChange={(e) => setForm({ ...form, endKm: e.target.value })}
                          placeholder="EOD"
                          className="w-full text-sm font-bold text-slate-900 focus:outline-none bg-transparent"
                        />
                        <span className="text-[11px] text-slate-400 shrink-0">km</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 focus-within:border-slate-400 transition">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[10px] font-medium text-slate-400">
                          OIL_I_ LITRE
                        </label>
                        {isAddModeActive && num(existingRecord.oilLitre) > 0 && (
                          <span className="text-[10px] font-medium text-slate-400">
                            +{existingRecord.oilLitre}L
                          </span>
                        )}
                      </div>
                      <div className="flex items-baseline justify-between gap-1">
                        <input
                          type="number"
                          step="0.01"
                          value={form.oilLitre}
                          onChange={(e) => setForm({ ...form, oilLitre: e.target.value })}
                          placeholder="0"
                          className="w-full text-sm font-bold text-slate-900 focus:outline-none bg-transparent"
                        />
                        <span className="text-[11px] text-slate-400 shrink-0">L</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 focus-within:border-slate-400 transition">
                      <label className="block text-[10px] font-medium text-slate-400 mb-1">
                        Prev OIL LEFT
                      </label>
                      <div className="flex items-baseline justify-between gap-1">
                        <input
                          type="number"
                          step="0.01"
                          value={form.prevOilLeft}
                          onChange={(e) => setForm({ ...form, prevOilLeft: e.target.value })}
                          placeholder="0"
                          className="w-full text-sm font-bold text-slate-900 focus:outline-none bg-transparent"
                        />
                        <span className="text-[11px] text-slate-400 shrink-0">L</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-[10px] font-semibold text-amber-800/80">
                          OIL USED (L)
                        </span>
                        <span className="text-[9px] font-semibold uppercase tracking-wide text-amber-600/70">
                          Auto-calculated
                        </span>
                      </div>
                      <p className="text-sm font-bold text-amber-700">{livePreview.oilUsed}</p>
                    </div>

                    <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-[10px] font-semibold text-blue-800/80">
                          OIL LEFT (L)
                        </span>
                        <span className="text-[9px] font-semibold uppercase tracking-wide text-blue-600/70">
                          Auto-calculated
                        </span>
                      </div>
                      <p className="text-sm font-bold text-blue-700">{livePreview.oilLeft}</p>
                    </div>
                  </div>
                </div>

                {/* Section B: Driver Cash */}
                <div className="px-5 sm:px-6 py-5 border-b border-slate-100 bg-slate-50/40">
                  <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                    <div className="flex items-center gap-3 lg:w-64 shrink-0">
                      <span className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-600 text-[11px] font-bold flex items-center justify-center shrink-0">
                        B
                      </span>
                      <div>
                        <h3 className="text-xs font-bold text-slate-800">Driver cash</h3>
                        <p className="text-[11px] text-slate-400">
                          Track cash issued and remaining
                        </p>
                      </div>
                    </div>

                    <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <div className="flex-1 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 focus-within:border-slate-400 transition">
                        <label className="block text-[10px] font-medium text-slate-400 mb-1">
                          Opening Cash (₹)
                        </label>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-xs text-slate-400">₹</span>
                          <input
                            type="number"
                            step="0.01"
                            value={form.prevCashInHand}
                            onChange={(e) =>
                              setForm({ ...form, prevCashInHand: e.target.value })
                            }
                            placeholder="0"
                            className="w-full text-sm font-bold text-slate-900 focus:outline-none bg-transparent"
                          />
                        </div>
                      </div>

                      <span className="hidden sm:flex items-center justify-center text-slate-300 font-semibold text-sm px-0.5">
                        +
                      </span>

                      <div className="flex-1 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 focus-within:border-slate-400 transition">
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] font-medium text-slate-400">
                            {isAddModeActive ? 'Add Cash Given Today (₹)' : 'Cash Given Today (₹)'}
                          </label>
                          {isAddModeActive && num(existingRecord.openingCash) > 0 && (
                            <span className="text-[10px] font-medium text-slate-400">
                              Given: ₹{existingRecord.openingCash}
                            </span>
                          )}
                        </div>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-xs text-slate-400">₹</span>
                          <input
                            type="number"
                            step="0.01"
                            value={form.openingCash}
                            onChange={(e) =>
                              setForm({ ...form, openingCash: e.target.value })
                            }
                            placeholder="0"
                            className="w-full text-sm font-bold text-slate-900 focus:outline-none bg-transparent"
                          />
                        </div>
                      </div>

                      <span className="hidden sm:flex items-center justify-center text-slate-300 font-semibold text-sm px-0.5">
                        =
                      </span>

                      <div
                        className={`flex-[1.2] rounded-xl border px-3.5 py-2.5 ${
                          livePreview.cashInHand < 0
                            ? 'border-rose-200/80 bg-rose-50/70'
                            : 'border-emerald-200/80 bg-emerald-50/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wider ${
                              livePreview.cashInHand < 0
                                ? 'text-rose-700/80'
                                : 'text-emerald-700/80'
                            }`}
                          >
                            Cash in Hand Remaining
                          </span>
                          <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                            Cash spent: {formatINR(livePreview.totalCashSpent)}
                          </span>
                        </div>
                        <p
                          className={`text-sm font-bold ${
                            livePreview.cashInHand < 0 ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {formatINR(livePreview.cashInHand)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section C: Expenses */}
                <div className="px-5 sm:px-6 py-5 space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-md bg-slate-100 border border-slate-200/80 text-slate-600 text-[11px] font-bold flex items-center justify-center shrink-0">
                      C
                    </span>
                    <div>
                      <h3 className="text-xs font-bold text-slate-800">Expenses</h3>
                      <p className="text-[11px] text-slate-400">
                        {isAddModeActive
                          ? 'Enter new spending to add onto today’s saved amounts'
                          : 'Record each expense and its payment mode'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                    {MONEY_EXPENSE_FIELDS.map(({ key, label }) => {
                      const savedVal = existingRecord ? num(existingRecord[key]) : 0;
                      const mode = form.payModes[key] || 'UPI';

                      return (
                        <div
                          key={key}
                          className="rounded-xl border border-slate-200/90 bg-white p-3.5 flex flex-col justify-between gap-3 focus-within:border-slate-400 focus-within:shadow-xs transition"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-semibold text-slate-800 truncate">
                              {label}
                            </label>

                            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200/60 shrink-0">
                              <button
                                type="button"
                                onClick={() => setFieldPayMode(key, 'CASH')}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition cursor-pointer ${
                                  mode === 'CASH'
                                    ? 'bg-amber-500/15 text-amber-700 ring-1 ring-amber-400/40'
                                    : 'text-slate-400 hover:text-slate-600'
                                }`}
                              >
                                Cash
                              </button>
                              <button
                                type="button"
                                onClick={() => setFieldPayMode(key, 'UPI')}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition cursor-pointer ${
                                  mode === 'UPI'
                                    ? 'bg-blue-500/15 text-blue-700 ring-1 ring-blue-400/40'
                                    : 'text-slate-400 hover:text-slate-600'
                                }`}
                              >
                                UPI
                              </button>
                            </div>
                          </div>

                          <div className="flex items-baseline gap-1.5">
                            <span className="text-xs font-medium text-slate-300">
                              {isAddModeActive ? '+ ₹' : '₹'}
                            </span>
                            <input
                              type="number"
                              step="0.01"
                              value={form[key]}
                              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                              placeholder="0"
                              className="w-full text-base font-bold text-slate-900 placeholder:text-slate-300 focus:outline-none bg-transparent"
                            />
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[10px]">
                            <span className="inline-flex items-center gap-1.5 text-slate-400 font-medium">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  mode === 'CASH' ? 'bg-amber-500' : 'bg-blue-500'
                                }`}
                              />
                              {mode === 'CASH' ? 'Cash payment' : 'UPI payment'}
                            </span>
                            <span className="text-slate-400 font-medium">
                              Saved: ₹{savedVal.toLocaleString('en-IN')}
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 flex flex-col justify-between gap-2 focus-within:border-slate-400 transition">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-800">Trip Notes</label>
                        <span className="text-[10px] text-slate-400">Optional</span>
                      </div>
                      <textarea
                        rows={3}
                        value={form.notes}
                        onChange={(e) => setForm({ ...form, notes: e.target.value })}
                        placeholder="Add route, delivery or expense details..."
                        className="w-full text-xs text-slate-700 placeholder:text-slate-300 resize-none focus:outline-none bg-transparent leading-relaxed"
                      />
                    </div>
                  </div>

                  {/* Dark Floating Live Summary & CTA Bar */}
                  <div className="bg-[#0F172A] text-white rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4 mt-2">
                    <div className="grid grid-cols-3 sm:grid-cols-7 gap-x-6 gap-y-3 flex-1">
                      <div>
                        <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                          Total Km
                        </span>
                        <span className="text-sm font-bold text-white mt-0.5 block">
                          {livePreview.totalKm} km
                        </span>
                      </div>

                      <div>
                        <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                          Oil Used / Left
                        </span>
                        <span className="text-sm font-bold text-white mt-0.5 block">
                          {livePreview.oilUsed} / {livePreview.oilLeft} L
                        </span>
                      </div>

                      <div>
                        <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                          Earning
                        </span>
                        <span className="text-sm font-bold text-white mt-0.5 block">
                          {formatINR(livePreview.earning)}
                        </span>
                      </div>

                      <div>
                        <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                          Expenses
                        </span>
                        <span className="text-sm font-bold text-amber-400 mt-0.5 block">
                          {formatINR(livePreview.totalExpenses)}
                        </span>
                      </div>

                      <div>
                        <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                          Profit
                        </span>
                        <span
                          className={`text-sm font-bold mt-0.5 block ${
                            livePreview.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {formatINR(livePreview.profit)}
                        </span>
                      </div>

                      <div>
                        <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                          Profit w/o Toll
                        </span>
                        <span
                          className={`text-sm font-bold mt-0.5 block ${
                            livePreview.profitWithoutToll >= 0
                              ? 'text-sky-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {formatINR(livePreview.profitWithoutToll)}
                        </span>
                      </div>

                      <div>
                        <span className="block text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                          Cash in Hand
                        </span>
                        <span
                          className={`text-sm font-bold mt-0.5 block ${
                            livePreview.cashInHand < 0 ? 'text-rose-400' : 'text-white'
                          }`}
                        >
                          {formatINR(livePreview.cashInHand)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs px-5 py-2.5 rounded-lg transition cursor-pointer shrink-0 shadow-xs"
                    >
                      <span>
                        {saving
                          ? 'Saving...'
                          : existingRecord
                            ? entryMode === 'add'
                              ? 'Add & Update Trip'
                              : 'Save Full Changes'
                            : 'Save Daily Entry'}
                      </span>
                      {!saving && (
                        <svg
                          className="w-3.5 h-3.5"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth="2.5"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            </section>

            {/* Bottom Table Card: Fleet History */}
            <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
              <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="block text-[10px] font-semibold tracking-wider uppercase text-slate-400">
                    Fleet History
                  </span>
                  <div className="flex items-baseline gap-2.5 mt-0.5">
                    <h2 className="text-base font-bold text-slate-900">
                      Daily vehicle records
                    </h2>
                    <span className="text-xs text-slate-400">
                      {filteredRecords.length}{' '}
                      {filteredRecords.length === 1 ? 'record' : 'records'} shown
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={loadCloudData}
                    className="border border-slate-200 hover:border-slate-300 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white cursor-pointer"
                  >
                    Refresh
                  </button>

                  <select
                    value={filterVan}
                    onChange={(e) => setFilterVan(e.target.value)}
                    className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 bg-white focus:outline-none focus:border-slate-400"
                  >
                    <option value="ALL">All vehicles</option>
                    {allVehicles.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>

                  <input
                    type="date"
                    value={filterDate}
                    onChange={(e) => setFilterDate(e.target.value)}
                    className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 bg-white focus:outline-none focus:border-slate-400"
                  />

                  {filterDate && (
                    <button
                      type="button"
                      onClick={() => setFilterDate('')}
                      className="text-xs font-medium text-slate-500 hover:text-slate-900 px-2 py-1 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4 sticky left-0 bg-slate-50 z-10">Actions</th>
                      {EXCEL_HEADERS.map((h) => (
                        <th key={h} className="py-3 px-3.5">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRecords.length === 0 ? (
                      <tr>
                        <td colSpan={24} className="py-10 text-center text-slate-400 text-xs">
                          {dataLoading
                            ? 'Loading records from cloud...'
                            : 'No logs found yet. Select a vehicle above to record today’s trip.'}
                        </td>
                      </tr>
                    ) : (
                      filteredRecords.map((r) => {
                        const m = computeMetrics(r, ratePerKm, defaultMileage);
                        return (
                          <tr key={r.id} className="group hover:bg-slate-50/80 transition">
                            <td className="py-3 px-4 sticky left-0 bg-white group-hover:bg-slate-50/80 z-10 border-r border-slate-100">
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedDate(r.date);
                                    setSelectedVan(r.vanNo);
                                    setEntryMode('add');
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  className="text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                                >
                                  Update
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRecord(r.id)}
                                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                            <td className="py-3 px-3.5 text-slate-600 font-medium">
                              {formatDateDDMMYYYY(r.date)}
                            </td>
                            <td className="py-3 px-3.5 font-bold text-slate-900">{r.vanNo}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.oilRefill}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.oilLitre}</td>
                            <td className="py-3 px-3.5 font-semibold text-amber-700">
                              {m.oilUsed}
                            </td>
                            <td className="py-3 px-3.5 font-semibold text-blue-700">
                              {m.oilLeft}
                            </td>
                            <td className="py-3 px-3.5 text-slate-500">{m.mileage}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.tollRecharge}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.food}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.tea}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.maintenance}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.rashan}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.medicine}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.policeFine}</td>
                            <td className="py-3 px-3.5 text-slate-700">{m.travel}</td>
                            <td
                              className={`py-3 px-3.5 font-semibold ${
                                m.cashInHand < 0 ? 'text-rose-600' : 'text-emerald-700'
                              }`}
                            >
                              {m.cashInHand}
                            </td>
                            <td className="py-3 px-3.5 text-slate-600">{m.startKm}</td>
                            <td className="py-3 px-3.5 text-slate-600">{m.endKm}</td>
                            <td className="py-3 px-3.5 font-bold text-slate-900">
                              {m.totalKm}
                            </td>
                            <td className="py-3 px-3.5 font-semibold text-slate-900">
                              {m.earning}
                            </td>
                            <td className="py-3 px-3.5 font-semibold text-amber-700">
                              {m.totalExpenses}
                            </td>
                            <td
                              className={`py-3 px-3.5 font-bold ${
                                m.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {m.profit}
                            </td>
                            <td
                              className={`py-3 px-3.5 font-bold ${
                                m.profitWithoutToll >= 0 ? 'text-blue-600' : 'text-rose-600'
                              }`}
                            >
                              {m.profitWithoutToll}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}