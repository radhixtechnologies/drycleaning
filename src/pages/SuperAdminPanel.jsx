import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  ShieldAlert,
  Settings,
  Download,
  Upload,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Store,
  Users,
  Plus,
  KeyRound,
  Lock,
  Unlock,
  Edit3,
  Power,
  Trash2,
  Calendar,
  TrendingUp,
  PackageCheck,
  Clock,
  Shirt,
  IndianRupee,
  X,
  ChevronDown,
  SlidersHorizontal,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Ban,
  MessageSquare,
  Search,
  Database,
  LogOut,
  RefreshCw,
  Truck,
  BarChart3,
  WashingMachine,
  Wallet,
  Landmark,
  RotateCcw,
  Building2,
  Tags,
  MessageSquareHeart,
  ShieldCheck,
  Trophy,
  Activity,
  ArrowUpRight
} from 'lucide-react';
import { apiFetch, formatRupees, getToken, STAGE_LABELS, toLocalIso } from '../api';
import StoreAdminPanel from './StoreAdminPanel';
import BarcodeTagSheet from '../components/BarcodeTagSheet';
import DateDropdownGroup from '../components/DateDropdownGroup';
import CancellationRefundDrawer from '../components/CancellationRefundDrawer';
import FeedbackHub from '../components/FeedbackHub';

export default function SuperAdminPanel({ user, onWhatsAppTriggered, onOpenChangePassword, settingsSignal = 0 }) {
  const [tab, setTab] = useState('dashboard');
  const mainScrollRef = useRef(null);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  const openBillPreview = async (billId) => {
    try {
      const data = await apiFetch(`/api/admin/bills/${billId}`);
      setBillPreview(data.bill);
      setBillStatusDraft(data.bill?.status || '');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  useEffect(() => {
    if (settingsSignal > 0) {
      setTab('owner_settings');
    }
  }, [settingsSignal]);
  const [dashboard, setDashboard] = useState(null);
  const [showDeactivatedOnDash, setShowDeactivatedOnDash] = useState(false);
  const [reports, setReports] = useState(null);
  const [reportDate, setReportDate] = useState(toLocalIso());
  const [reportStoreId, setReportStoreId] = useState('');
  const [reportAllDates, setReportAllDates] = useState(false);
  const [cancellations, setCancellations] = useState([]);
  const [cancellationsData, setCancellationsData] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [securityLogs, setSecurityLogs] = useState({ loginActivity: [], resetRequests: [] });
  const [stores, setStores] = useState([]);
  const [usersList, setUsersList] = useState([]);
  const [settingsData, setSettingsData] = useState(null);
  const [inspectStoreId, setInspectStoreId] = useState(null);

  // Selected store owner analytics & date/month/year/custom filters
  const todayIso = toLocalIso();
  const [selectedStoreId, setSelectedStoreId] = useState('all'); // 'all' = All Stores (default), or single store.id
  const [dashStoreMenuOpen, setDashStoreMenuOpen] = useState(false);
  const dashStoreMenuRef = useRef(null);
  const [hoveredChartStore, setHoveredChartStore] = useState(null);
  const [hoveredDayIdx, setHoveredDayIdx] = useState(null);
  const [filterType, setFilterType] = useState('all'); // 'date' | 'month' | 'year' | 'custom' | 'all'
  const [filterDate, setFilterDate] = useState(todayIso);
  const [filterMonth, setFilterMonth] = useState(todayIso.slice(0, 7));
  const [filterYear, setFilterYear] = useState(todayIso.slice(0, 4));
  const [filterFrom, setFilterFrom] = useState(todayIso.slice(0, 7) + '-01');
  const [filterTo, setFilterTo] = useState(todayIso);
  const [analyticsPage, setAnalyticsPage] = useState(1);
  const [storeAnalytics, setStoreAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [showMgmtAddStore, setShowMgmtAddStore] = useState(false);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [billPreview, setBillPreview] = useState(null);
  const [billStatusDraft, setBillStatusDraft] = useState('');
  const [shiftClosures, setShiftClosures] = useState([]);
  const [customersList, setCustomersList] = useState([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerStoreFilter, setCustomerStoreFilter] = useState('');
  const [editCustomerModal, setEditCustomerModal] = useState(null);

  const [newStore, setNewStore] = useState({ code: '', name: '', loginUsername: '', loginPassword: '', address: '', phone: '' });
  const [csvStoreId, setCsvStoreId] = useState('');
  const [csvText, setCsvText] = useState('Name,Phone,Address\nAnanya Rao,9898112233,12 Park Street Chembur');
  const [newUser, setNewUser] = useState({ username: '', password: '', full_name: '', role: 'store_admin', store_id: '' });
  const [editUserModal, setEditUserModal] = useState(null);
  const [resetModal, setResetModal] = useState(null); // { user, mode: 'code'|'direct', newPassword: '', issuedCode: null }
  const [newGarment, setNewGarment] = useState({ name: '', category: 'Men', wash_price: 80, dry_clean_price: 150, iron_price: 40, wash_iron_price: 100 });
  const [newService, setNewService] = useState({ name: '', turnaround_days: 2, tag_material: 'fabric_heat_seal', base_price: 100 });
  const [systemStatus, setSystemStatus] = useState(null);
  const [reportSearch, setReportSearch] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [storePriceDraft, setStorePriceDraft] = useState({ store_id: '', garment_catalog_id: '', service_id: '', price: 120 });
  const [ridersList, setRidersList] = useState([]);
  const [newRider, setNewRider] = useState({ store_id: '', name: '', phone: '', vehicle_no: '' });
  const [expensesData, setExpensesData] = useState(null);
  const [expFilter, setExpFilter] = useState({
    storeId: 'all',
    category: '',
    filterType: 'month',
    date: todayIso,
    month: todayIso.slice(0, 7),
    year: todayIso.slice(0, 4),
    from: todayIso.slice(0, 7) + '-01',
    to: todayIso
  });
  const [newExpense, setNewExpense] = useState({
    storeId: '',
    category: 'chemical',
    title: '',
    amount: '',
    expenseDate: todayIso,
    paymentMode: 'cash',
    notes: ''
  });
  const [gstData, setGstData] = useState(null);
  const [gstFilter, setGstFilter] = useState({
    storeId: 'all',
    filterType: 'month',
    date: todayIso,
    month: todayIso.slice(0, 7),
    year: todayIso.slice(0, 4),
    from: todayIso.slice(0, 7) + '-01',
    to: todayIso
  });
  const [workshopOverview, setWorkshopOverview] = useState(null);
  const [workshopFilter, setWorkshopFilter] = useState({ storeId: 'all', stage: '' });
  const [restorePreview, setRestorePreview] = useState(null);
  const [restoring, setRestoring] = useState(false);
  const [lastLiveSync, setLastLiveSync] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const activeStores = useMemo(() => stores.filter((s) => s.is_active === 1), [stores]);

  const loadRiders = async () => {
    const res = await apiFetch('/api/admin/riders');
    setRidersList(res.riders || []);
  };

  const loadShiftClosures = async () => {
    const res = await apiFetch('/api/admin/shift-closures');
    setShiftClosures(res.closures || []);
  };

  const loadCustomers = async (storeFilter = customerStoreFilter, q = customerSearch) => {
    const params = new URLSearchParams();
    if (storeFilter) params.set('storeId', storeFilter);
    if (q.trim()) params.set('q', q.trim());
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await apiFetch(`/api/admin/customers${qs}`);
    setCustomersList(res.customers || []);
  };

  const loadExpenses = async (f = expFilter) => {
    const params = new URLSearchParams({
      filterType: f.filterType,
      date: f.date,
      month: f.month,
      year: f.year,
      from: f.from,
      to: f.to
    });
    if (f.storeId && f.storeId !== 'all') params.set('storeId', f.storeId);
    if (f.category) params.set('category', f.category);
    const data = await apiFetch(`/api/admin/expenses?${params.toString()}`);
    setExpensesData(data);
  };

  const loadGstReport = async (f = gstFilter) => {
    const params = new URLSearchParams({
      filterType: f.filterType,
      date: f.date,
      month: f.month,
      year: f.year,
      from: f.from,
      to: f.to
    });
    if (f.storeId && f.storeId !== 'all') params.set('storeId', f.storeId);
    const data = await apiFetch(`/api/admin/gst-report?${params.toString()}`);
    setGstData(data);
  };

  const loadWorkshopOverview = async (f = workshopFilter) => {
    const params = new URLSearchParams();
    if (f.storeId && f.storeId !== 'all') params.set('storeId', f.storeId);
    if (f.stage) params.set('stage', f.stage);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await apiFetch(`/api/admin/workshop-overview${qs}`);
    setWorkshopOverview(data);
  };

  const loadAll = async ({ silent = false } = {}) => {
    const [d, c, al, sec, st, us, sg, sys] = await Promise.all([
      apiFetch('/api/admin/dashboard'),
      apiFetch('/api/admin/cancellations'),
      apiFetch('/api/admin/audit-logs'),
      apiFetch('/api/admin/security-logs'),
      apiFetch('/api/admin/stores'),
      apiFetch('/api/admin/users'),
      apiFetch('/api/admin/settings'),
      apiFetch('/api/admin/system-status').catch(() => null)
    ]);
    setDashboard(d);
    setCancellationsData(c);
    setCancellations(c.requests || []);
    setAuditLogs(al.logs);
    setSecurityLogs(sec);
    setStores(st.stores);
    setUsersList(us.users);
    setSettingsData(sg);
    if (sys) setSystemStatus(sys);
    setLastLiveSync(new Date());

    const firstActive = st.stores.find((x) => x.is_active === 1);
    if (firstActive) {
      setCsvStoreId((prev) => prev || firstActive.id);
      setNewUser((prev) => (prev.store_id ? prev : { ...prev, store_id: firstActive.id }));
      setNewRider((prev) => (prev.store_id ? prev : { ...prev, store_id: String(firstActive.id) }));
      setStorePriceDraft((prev) => ({
        ...prev,
        store_id: prev.store_id || String(firstActive.id),
        garment_catalog_id: prev.garment_catalog_id || String(sg?.catalog?.[0]?.id || ''),
        service_id: prev.service_id || String(sg?.services?.[0]?.id || '')
      }));
    }
    if (!silent) {
      loadRiders().catch(() => {});
      loadShiftClosures().catch(() => {});
      loadCustomers().catch(() => {});
      loadWorkshopOverview().catch(() => {});
      loadExpenses().catch(() => {});
      loadGstReport().catch(() => {});
    }
  };

  const loadStoreAnalytics = async ({ silent = false, page = analyticsPage } = {}) => {
    if (!selectedStoreId) return;
    if (!silent) setAnalyticsLoading(true);
    try {
      const params = new URLSearchParams({
        filterType,
        date: filterDate,
        month: filterMonth,
        year: filterYear,
        from: filterFrom,
        to: filterTo,
        page: String(page),
        limit: '20'
      });
      if (selectedStoreId !== 'all') {
        params.set('storeId', selectedStoreId);
      }
      const data = await apiFetch(`/api/admin/store-analytics?${params.toString()}`);
      setStoreAnalytics(data);
      setLastLiveSync(new Date());
    } finally {
      if (!silent) setAnalyticsLoading(false);
    }
  };

  const loadReports = async () => {
    const params = new URLSearchParams({
      date: reportDate,
      showAllDates: reportAllDates ? 'true' : 'false'
    });
    if (reportStoreId) params.set('storeId', reportStoreId);
    if (reportSearch.trim()) params.set('q', reportSearch.trim());
    const r = await apiFetch(`/api/admin/reports?${params.toString()}`);
    setReports(r);
  };

  useEffect(() => {
    loadAll().catch((e) => showToast(e.message, 'error'));
  }, []);

  useEffect(() => {
    loadReports().catch(() => { });
  }, [reportDate, reportStoreId, reportSearch, reportAllDates]);

  useEffect(() => {
    loadCustomers(customerStoreFilter, customerSearch).catch(() => {});
  }, [customerStoreFilter, customerSearch]);

  useEffect(() => {
    if (selectedStoreId) {
      setAnalyticsPage(1);
      loadStoreAnalytics({ page: 1 }).catch(() => { });
    }
  }, [selectedStoreId, filterType, filterDate, filterMonth, filterYear, filterFrom, filterTo]);

  useEffect(() => {
    loadExpenses(expFilter).catch(() => {});
  }, [expFilter]);

  useEffect(() => {
    loadGstReport(gstFilter).catch(() => {});
  }, [gstFilter]);

  useEffect(() => {
    loadWorkshopOverview(workshopFilter).catch(() => {});
  }, [workshopFilter]);

  const liveRefreshRef = useRef(null);
  liveRefreshRef.current = () => {
    if (inspectStoreId || tab !== 'dashboard') return;
    loadAll({ silent: true }).catch(() => {});
    if (selectedStoreId) {
      loadStoreAnalytics({ silent: true }).catch(() => {});
    }
  };

  useEffect(() => {
    if (inspectStoreId || tab !== 'dashboard') return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        liveRefreshRef.current?.();
      }
    }, 8000);
    const onFocus = () => liveRefreshRef.current?.();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [inspectStoreId, tab]);

  useEffect(() => {
    if (!dashStoreMenuOpen) return;
    const onDown = (e) => {
      if (dashStoreMenuRef.current && !dashStoreMenuRef.current.contains(e.target)) {
        setDashStoreMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setDashStoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [dashStoreMenuOpen]);

  const handleReviewCancellation = async (id, decision, noteArg) => {
    const reviewNote =
      noteArg !== undefined ? String(noteArg) : (window.prompt(`Optional note for ${decision}:`, '') ?? '');
    try {
      await apiFetch(`/api/admin/cancellations/${id}/review`, {
        method: 'POST',
        body: { decision, reviewNote }
      });
      await loadAll();
      showToast(`Request ${decision}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCreateStore = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/stores', { method: 'POST', body: newStore });
      setNewStore({ code: '', name: '', loginUsername: '', loginPassword: '', address: '', phone: '' });
      loadAll();
      const loginInfo = res.createdUser?.username
        ? ` • Login ID: ${res.createdUser.username} (Pass: ${res.createdUser.defaultPasswordUsed ? 'store123' : 'custom'})`
        : '';
      showToast(`Store ${res.store.code} (${res.store.name}) created${loginInfo}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveStore = async (store) => {
    try {
      await apiFetch(`/api/admin/stores/${store.id}`, { method: 'PATCH', body: store });
      loadAll();
      showToast(`Store ${store.code} updated`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleToggleStoreActive = async (store) => {
    const nextState = store.is_active === 1 ? 0 : 1;
    try {
      await apiFetch(`/api/admin/stores/${store.id}`, {
        method: 'PATCH',
        body: { is_active: nextState }
      });
      loadAll();
      showToast(`Store ${store.code} ${nextState ? 'activated' : 'deactivated'}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteStore = async (store) => {
    if (!window.confirm(`Delete store ${store.code} (${store.name})?`)) return;
    try {
      await apiFetch(`/api/admin/stores/${store.id}`, { method: 'DELETE' });
      loadAll();
      showToast(`Store ${store.code} deleted`);
    } catch (err) {
      if (err.message.includes('Force Delete')) {
        if (window.confirm(`${err.message}\n\nProceed with Force Delete? This permanently removes this store's bills and unassigns its staff.`)) {
          try {
            await apiFetch(`/api/admin/stores/${store.id}?force=true`, { method: 'DELETE' });
            loadAll();
            showToast(`Store ${store.code} deleted permanently`);
          } catch (err2) {
            showToast(err2.message, 'error');
          }
        }
      } else {
        showToast(err.message, 'error');
      }
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', { method: 'PUT', body: settingsData.settings });
      loadAll();
      showToast('Global settings & WhatsApp templates saved');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveService = async (srv) => {
    try {
      await apiFetch(`/api/admin/services/${srv.id}`, { method: 'PATCH', body: srv });
      loadAll();
      showToast(`Service ${srv.name} updated`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/users', { method: 'POST', body: newUser });
      setNewUser({
        username: '',
        password: '',
        full_name: '',
        role: 'store_admin',
        store_id: activeStores[0]?.id || ''
      });
      loadAll();
      showToast('Employee account created');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleUpdateUser = async (e) => {
    e.preventDefault();
    if (!editUserModal) return;
    try {
      await apiFetch(`/api/admin/users/${editUserModal.id}`, {
        method: 'PATCH',
        body: {
          full_name: editUserModal.full_name,
          role: editUserModal.role,
          store_id: editUserModal.store_id,
          is_active: editUserModal.is_active,
          unlock: editUserModal.unlock
        }
      });
      setEditUserModal(null);
      loadAll();
      showToast('Employee account updated');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleResetUserPassword = async (e) => {
    e.preventDefault();
    if (!resetModal) return;
    try {
      const res = await apiFetch(`/api/admin/users/${resetModal.user.id}/reset-password`, {
        method: 'POST',
        body: {
          mode: resetModal.mode,
          newPassword: resetModal.newPassword
        }
      });
      if (res.mode === 'code') {
        setResetModal((prev) => ({ ...prev, issuedCode: res.resetCode }));
        loadAll();
        showToast(`One-time reset code generated for @${resetModal.user.username}`);
      } else {
        setResetModal(null);
        loadAll();
        showToast(`Password reset for @${resetModal.user.username}`);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleQuickIssueCode = async (userId, username) => {
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/reset-password`, {
        method: 'POST',
        body: { mode: 'code' }
      });
      setResetModal({
        user: { id: userId, username },
        mode: 'code',
        newPassword: '',
        issuedCode: res.resetCode
      });
      loadAll();
      showToast(`Reset code issued for @${username}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleAddGarment = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/catalog', { method: 'POST', body: newGarment });
      setNewGarment({ name: '', category: 'Men', wash_price: 80, dry_clean_price: 150, iron_price: 40, wash_iron_price: 100 });
      loadAll();
      showToast('Garment added to catalog');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveCatalogItem = async (item) => {
    try {
      await apiFetch(`/api/admin/catalog/${item.id}`, { method: 'PATCH', body: item });
      loadAll();
      showToast(`Catalog item ${item.name} updated`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteCatalogItem = async (item) => {
    if (!window.confirm(`Remove garment "${item.name}" from catalog?`)) return;
    try {
      await apiFetch(`/api/admin/catalog/${item.id}`, { method: 'DELETE' });
      loadAll();
      showToast(`Garment "${item.name}" removed`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCreateService = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/services', { method: 'POST', body: newService });
      setNewService({ name: '', turnaround_days: 2, tag_material: 'fabric_heat_seal', base_price: 100 });
      loadAll();
      showToast(`Service "${res.service.name}" created`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveStorePrice = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/store-prices', { method: 'PUT', body: storePriceDraft });
      loadAll();
      showToast('Store custom price saved');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteStorePrice = async (sp) => {
    if (!window.confirm(`Remove custom price for ${sp.garment_name} (${sp.service_name}) at ${sp.store_code}?`)) return;
    try {
      await apiFetch(`/api/admin/store-prices/${sp.id}`, { method: 'DELETE' });
      loadAll();
      showToast('Store custom price removed');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleUpdateBillStatus = async () => {
    if (!billPreview || !billStatusDraft) return;
    try {
      const res = await apiFetch(`/api/admin/bills/${billPreview.id}/status`, {
        method: 'PATCH',
        body: { status: billStatusDraft, reason: 'Updated by Super Admin from Bill Preview' }
      });
      setBillPreview((prev) => (prev ? { ...prev, ...res.bill } : prev));
      loadAll({ silent: true }).catch(() => {});
      loadReports().catch(() => {});
      loadStoreAnalytics({ silent: true }).catch(() => {});
      showToast(`Bill ${billPreview.bill_number} status updated to ${billStatusDraft.replace(/_/g, ' ')}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    if (!editCustomerModal) return;
    try {
      await apiFetch(`/api/admin/customers/${editCustomerModal.id}`, {
        method: 'PATCH',
        body: {
          name: editCustomerModal.name,
          phone: editCustomerModal.phone,
          address: editCustomerModal.address,
          home_store_id: editCustomerModal.home_store_id
        }
      });
      setEditCustomerModal(null);
      await loadCustomers(customerStoreFilter, customerSearch);
      loadReports().catch(() => {});
      showToast('Customer details updated');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDismissResetRequest = async (id) => {
    try {
      await apiFetch(`/api/admin/security-logs/reset-requests/${id}/dismiss`, { method: 'POST' });
      loadAll();
      showToast('Reset request dismissed');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleRevokeUserSessions = async (u) => {
    try {
      const res = await apiFetch(`/api/admin/users/${u.id}/revoke-sessions`, { method: 'POST' });
      showToast(`Signed out @${u.username} (${res.revokedCount} active session(s) revoked)`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteUser = async (u) => {
    if (!window.confirm(`Delete employee @${u.username} (${u.full_name})?`)) return;
    try {
      await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      loadAll();
      showToast(`Employee @${u.username} deleted`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleAdminDirectCancel = async (bill, mode) => {
    const reason = window.prompt(
      `${mode === 'refund' ? 'Refund & Cancel' : 'Cancel'} Bill ${bill.bill_number} — Enter reason:`,
      'Cancelled by Super Admin'
    );
    if (!reason || !reason.trim()) return;
    try {
      const res = await apiFetch(`/api/admin/bills/${bill.id}/cancel`, {
        method: 'POST',
        body: {
          mode,
          reason: reason.trim(),
          refundAmount: mode === 'refund' ? Number(bill.paid_amount || 0) : 0,
          refundMode: bill.payment_mode || 'cash'
        }
      });
      await loadAll();
      loadReports().catch(() => {});
      setBillPreview(res.bill ? { ...bill, ...res.bill } : null);
      showToast(`Bill ${bill.bill_number} ${mode === 'refund' ? 'refunded & cancelled' : 'cancelled'}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleImportCsv = async () => {
    try {
      const res = await apiFetch('/api/admin/import-customers', {
        method: 'POST',
        body: { storeId: csvStoreId, csvText }
      });
      setShowImportModal(false);
      loadAll().catch(() => {});
      showToast(`Imported ${res.imported} customers (${res.skipped} skipped)`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleExportCsv = async ({ allDates = reportAllDates, allStores = false } = {}) => {
    const params = new URLSearchParams();
    if (!allStores && reportStoreId) params.set('storeId', reportStoreId);
    if (!allDates && reportDate) params.set('date', reportDate);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await fetch(`/api/admin/export-csv${qs}`, {
      headers: { Authorization: `Bearer ${getToken()}` }
    });
    if (!res.ok) return showToast('Orders CSV export failed', 'error');
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `superdrycleaners-orders-${!allDates && reportDate ? reportDate : toLocalIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Orders CSV downloaded');
  };

  const handleExportBackup = async () => {
    const res = await fetch('/api/admin/backup', {
      headers: { Authorization: `Bearer ${getToken()}` }
    });
    if (!res.ok) return showToast('Backup download failed', 'error');
    const text = await res.text();
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `superdrycleaners-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Full database backup downloaded');
  };

  const handleSelectRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.stores) || !Array.isArray(parsed.bills) || !Array.isArray(parsed.users)) {
        return showToast('Invalid backup file format', 'error');
      }
      setRestorePreview({ fileName: file.name, snapshot: parsed });
    } catch {
      showToast('Failed to read backup file — invalid format', 'error');
    }
  };

  const handleConfirmRestore = async () => {
    if (!restorePreview?.snapshot) return;
    setRestoring(true);
    try {
      const res = await apiFetch('/api/admin/restore', {
        method: 'POST',
        body: { snapshot: restorePreview.snapshot }
      });
      setRestorePreview(null);
      await loadAll();
      showToast(
        `Backup restored: ${res.restored.stores} stores, ${res.restored.customers} customers, ${res.restored.bills} bills`
      );
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleAddRider = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/riders', { method: 'POST', body: newRider });
      setNewRider((p) => ({ ...p, name: '', phone: '', vehicle_no: '' }));
      loadRiders();
      showToast(`Rider "${res.rider.name}" added`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleToggleRiderActive = async (r) => {
    try {
      await apiFetch(`/api/admin/riders/${r.id}`, {
        method: 'PATCH',
        body: { is_active: r.is_active ? 0 : 1 }
      });
      loadRiders();
      showToast(`Rider "${r.name}" ${r.is_active ? 'deactivated' : 'activated'}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteRider = async (r) => {
    if (!window.confirm(`Delete delivery rider "${r.name}"?`)) return;
    try {
      await apiFetch(`/api/admin/riders/${r.id}`, { method: 'DELETE' });
      loadRiders();
      showToast(`Rider "${r.name}" removed`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleAddExpense = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/expenses', {
        method: 'POST',
        body: newExpense
      });
      setNewExpense((p) => ({ ...p, title: '', amount: '', notes: '' }));
      await loadExpenses(expFilter);
      loadAll();
      showToast(`Expense saved: ${res.expense.title} (${formatRupees(res.expense.amount)})`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteExpense = async (ex) => {
    if (!window.confirm(`Delete expense "${ex.title}" (${formatRupees(ex.amount)})?`)) return;
    try {
      await apiFetch(`/api/admin/expenses/${ex.id}`, { method: 'DELETE' });
      await loadExpenses(expFilter);
      showToast('Expense deleted');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleExportGstCsv = async () => {
    const params = new URLSearchParams({
      filterType: gstFilter.filterType,
      date: gstFilter.date,
      month: gstFilter.month,
      year: gstFilter.year,
      from: gstFilter.from,
      to: gstFilter.to,
      format: 'csv'
    });
    if (gstFilter.storeId && gstFilter.storeId !== 'all') params.set('storeId', gstFilter.storeId);
    const res = await fetch(`/api/admin/gst-report?${params.toString()}`, {
      headers: { Authorization: `Bearer ${getToken()}` }
    });
    if (!res.ok) return showToast('GST CSV export failed', 'error');
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `superdrycleaners-gst-${gstFilter.filterType === 'month' ? gstFilter.month : todayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('GST Tax Register CSV downloaded');
  };

  if (inspectStoreId) {
    const activeInspectStore = stores.find((x) => Number(x.id) === Number(inspectStoreId));
    return (
      <div className="space-y-3 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col print:block print:h-auto">
        <div className="no-print shrink-0 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-zinc-950 via-zinc-900 to-zinc-950 text-amber-200 px-4 py-2.5 rounded-2xl border border-amber-400/35 shadow-md">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="font-mono font-extrabold px-2 py-0.5 rounded bg-amber-400 text-zinc-950">
              {activeInspectStore?.code || `ST#${inspectStoreId}`}
            </span>
            <span className="font-semibold text-white">
              {activeInspectStore ? `${activeInspectStore.name} — Connected to Store Admin Panel` : `Store #${inspectStoreId}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={String(inspectStoreId)}
              onChange={(e) => setInspectStoreId(Number(e.target.value))}
              aria-label="Switch Connected Store Panel"
              className="text-xs bg-zinc-900 text-amber-200 border border-amber-400/40 rounded-lg px-2.5 py-1.5 font-semibold"
            >
              {activeStores.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                setInspectStoreId(null);
                loadAll();
                loadStoreAnalytics();
              }}
              className="text-xs px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-zinc-950 font-bold cursor-pointer shadow-xs"
            >
              ← Back to Super Admin
            </button>
          </div>
        </div>
        <StoreAdminPanel key={inspectStoreId} user={user} overrideStoreId={inspectStoreId} onWhatsAppTriggered={onWhatsAppTriggered} />
      </div>
    );
  }

  const visibleStoreMetrics = (dashboard?.storeMetrics || []).filter(
    (s) => showDeactivatedOnDash || s.is_active === 1
  );
  const periodStoreMetrics = (
    selectedStoreId === 'all' && Array.isArray(storeAnalytics?.storeBreakdown) && storeAnalytics.storeBreakdown.length > 0
      ? storeAnalytics.storeBreakdown
      : dashboard?.storeMetrics || []
  ).filter((s) => showDeactivatedOnDash || s.is_active === 1);
  const liveSyncTimeLabel = lastLiveSync
    ? lastLiveSync.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Live';

  return (
    <div className="space-y-5 lg:space-y-0 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col print:block print:h-auto">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-xl border text-sm font-medium flex items-center gap-2 ${toast.type === 'error' ? 'bg-rose-950 text-rose-100 border-rose-500' : 'bg-zinc-900 text-amber-200 border-amber-500/50'
            }`}
        >
          {toast.type === 'error' ? <AlertTriangle className="w-4 h-4 text-rose-400" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
          {toast.msg}
        </div>
      )}

      {/* Mobile Toggle Bar */}
      <div className="no-print lg:hidden flex items-center justify-between gap-2 bg-white border border-zinc-200 rounded-2xl px-3.5 py-2.5 shadow-2xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-400 text-zinc-950 shrink-0">
            OWNER
          </span>
          <span className="font-bold text-sm text-zinc-900 truncate">Super Admin Panel</span>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 text-amber-300 text-xs font-semibold cursor-pointer"
          aria-label="Toggle Menu"
        >
          {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          <span>{sidebarOpen ? 'Close' : 'Menu'}</span>
        </button>
      </div>

      {/* Super Admin Workspace: Vertical Sidebar + Main Content */}
      <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 items-start lg:items-stretch relative lg:flex-1 lg:min-h-0 print:block">
        {/* Mobile Backdrop */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 bg-black/40 z-30 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Left Vertical Sidebar */}
        <aside
          className={`no-print shrink-0 bg-gradient-to-b from-white via-[#FDFBF6] to-[#F7F3EA] rounded-2xl border border-amber-200/70 shadow-[0_10px_35px_-10px_rgba(24,24,27,0.08)] p-3.5 space-y-4 transition-all duration-200 flex flex-col justify-between panel-scroll ${sidebarOpen
              ? 'fixed inset-y-3 left-3 z-40 w-72 overflow-y-auto lg:static'
              : 'hidden lg:flex'
            } ${sidebarCollapsed ? 'lg:w-20' : 'lg:w-72'} lg:h-full lg:max-h-full lg:overflow-y-auto lg:overscroll-contain`}
        >
          <div className="space-y-4">
            {/* Owner Header Card + Desktop Toggle */}
            <div className="bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950 text-zinc-100 rounded-xl p-3 border border-amber-400/35 shadow-sm">
              <div className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between gap-2'}`}>
                {!sidebarCollapsed && (
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[10px] font-black px-2 py-1 rounded-lg bg-gradient-to-br from-amber-300 to-amber-500 text-zinc-950 shadow-xs shrink-0 tracking-wider">
                      OWNER
                    </span>
                    <div className="min-w-0">
                      <h1 className="text-[13px] font-bold text-white leading-tight truncate">Super Admin Panel</h1>
                      <div className="text-[10px] font-semibold text-amber-300/90 uppercase tracking-wider flex items-center gap-1.5 mt-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                        <span>{dashboard?.summary?.activeStoreCount ?? activeStores.length} Active Stores</span>
                      </div>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed((v) => !v)}
                  className="hidden lg:inline-flex p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-amber-300 border border-amber-400/20 cursor-pointer shrink-0 transition"
                  title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
                >
                  {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Vertical Grouped Navigation */}
            <nav className="flex flex-col gap-3" aria-label="Super Admin Navigation">
              {[
                {
                  group: 'Overview & Finance',
                  items: [
                    {
                      id: 'dashboard',
                      label: 'Multi-Store Dashboard',
                      icon: LayoutDashboard,
                      iconCls: 'bg-gradient-to-br from-amber-50 to-orange-100 text-amber-700 ring-amber-200/80'
                    },
                    {
                      id: 'reports',
                      label: 'Daily Reports & Import',
                      icon: BarChart3,
                      iconCls: 'bg-gradient-to-br from-emerald-50 to-teal-100 text-emerald-700 ring-emerald-200/80'
                    },
                    {
                      id: 'workshop_overview',
                      label: 'Workshop Live',
                      icon: WashingMachine,
                      iconCls: 'bg-gradient-to-br from-sky-50 to-cyan-100 text-sky-700 ring-sky-200/80'
                    },
                    {
                      id: 'expenses',
                      label: 'Expenses & Net Profit',
                      icon: Wallet,
                      iconCls: 'bg-gradient-to-br from-rose-50 to-pink-100 text-rose-700 ring-rose-200/80'
                    },
                    {
                      id: 'gst_report',
                      label: 'GST & Tax Report',
                      icon: Landmark,
                      iconCls: 'bg-gradient-to-br from-violet-50 to-purple-100 text-violet-700 ring-violet-200/80'
                    },
                    {
                      id: 'cancellations',
                      label: 'Cancellations & Refunds',
                      icon: RotateCcw,
                      iconCls: 'bg-gradient-to-br from-red-50 to-rose-100 text-red-600 ring-red-200/80',
                      badge: dashboard?.summary?.pendingApprovals || 0,
                      alertTone: 'rose'
                    }
                  ]
                },
                {
                  group: 'Stores & Setup',
                  items: [
                    {
                      id: 'stores_mgmt',
                      label: 'Stores Management',
                      icon: Building2,
                      iconCls: 'bg-gradient-to-br from-orange-50 to-amber-100 text-orange-700 ring-orange-200/80'
                    },
                    {
                      id: 'business_rules',
                      label: 'Business Rules & Templates',
                      icon: SlidersHorizontal,
                      iconCls: 'bg-gradient-to-br from-indigo-50 to-blue-100 text-indigo-700 ring-indigo-200/80'
                    },
                    {
                      id: 'service_turnaround',
                      label: 'Service Turnaround & Tag',
                      icon: Tags,
                      iconCls: 'bg-gradient-to-br from-teal-50 to-cyan-100 text-teal-700 ring-teal-200/80'
                    },
                    {
                      id: 'employees',
                      label: 'Employee Accounts',
                      icon: Users,
                      iconCls: 'bg-gradient-to-br from-blue-50 to-sky-100 text-blue-700 ring-blue-200/80'
                    }
                  ]
                },
                {
                  group: 'Feedback & System',
                  items: [
                    {
                      id: 'feedback',
                      label: 'Feedback',
                      icon: MessageSquareHeart,
                      iconCls: 'bg-gradient-to-br from-amber-50 to-yellow-100 text-amber-700 ring-amber-200/80',
                      badge: dashboard?.summary?.openFeedbacks || 0,
                      alertTone: 'amber'
                    },
                    {
                      id: 'json_backup',
                      label: 'Backup',
                      icon: Database,
                      iconCls: 'bg-gradient-to-br from-emerald-50 to-green-100 text-emerald-700 ring-emerald-200/80'
                    },
                    {
                      id: 'approvals',
                      label: 'Security & Audit',
                      icon: ShieldCheck,
                      iconCls: 'bg-gradient-to-br from-rose-50 to-orange-100 text-rose-700 ring-rose-200/80',
                      badge: dashboard?.summary?.pendingPasswordResets || 0,
                      alertTone: 'rose'
                    },
                    {
                      id: 'owner_settings',
                      label: 'Settings',
                      icon: Settings,
                      iconCls: 'bg-gradient-to-br from-zinc-100 to-stone-200 text-zinc-700 ring-zinc-300/80'
                    }
                  ]
                }
              ].map((sec) => (
                <div key={sec.group} className="space-y-1.5">
                  {!sidebarCollapsed && (
                    <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                      {sec.group}
                    </div>
                  )}
                  <div className="flex flex-col gap-1">
                    {sec.items.map((t) => {
                      const Icon = t.icon;
                      const active = tab === t.id;
                      const hasBadge = typeof t.badge === 'number';
                      const badgeCls = active
                        ? 'bg-amber-400 text-zinc-950 shadow-xs'
                        : t.badge > 0
                          ? t.alertTone === 'rose'
                            ? 'bg-rose-100 text-rose-700 ring-1 ring-rose-200'
                            : 'bg-amber-100 text-amber-800 ring-1 ring-amber-200'
                          : 'bg-zinc-100 text-zinc-500';
                      return (
                        <button
                          key={t.id}
                          onClick={() => {
                            if (t.id === 'dashboard') setSelectedStoreId('all');
                            setTab(t.id);
                            setSidebarOpen(false);
                          }}
                          title={sidebarCollapsed ? t.label : undefined}
                          className={`group w-full flex items-center ${sidebarCollapsed ? 'justify-center px-2 py-2' : 'gap-2.5 px-2.5 py-2 text-left'
                            } rounded-xl text-[12.5px] font-semibold transition-all duration-150 cursor-pointer ${active
                              ? 'bg-gradient-to-r from-zinc-950 via-zinc-900 to-zinc-800 text-amber-50 shadow-md ring-1 ring-amber-400/40'
                              : 'text-zinc-700 hover:bg-amber-50/90 hover:text-zinc-950 hover:translate-x-0.5'
                            }`}
                        >
                          <span
                            className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ring-1 transition-all duration-150 ${active
                                ? 'bg-gradient-to-br from-amber-300 via-amber-400 to-amber-500 text-zinc-950 ring-amber-200/80 shadow-[0_3px_12px_rgba(245,158,11,0.4)] scale-105'
                                : `${t.iconCls} shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_1px_2px_rgba(0,0,0,0.04)] group-hover:scale-105 group-hover:shadow-sm`
                              }`}
                          >
                            <Icon className="w-[16px] h-[16px]" strokeWidth={2} />
                          </span>
                          {!sidebarCollapsed && <span className="leading-snug flex-1 truncate">{t.label}</span>}
                          {!sidebarCollapsed && hasBadge && (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${badgeCls}`}>
                              {t.badge}
                            </span>
                          )}
                          {!sidebarCollapsed && !hasBadge && active && (
                            <span className="w-1.5 h-4 rounded-full bg-amber-400 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </div>

          <div className="hidden lg:block pt-3 border-t border-zinc-100 text-[11px] text-zinc-400 px-1">
            Super Dry Cleaning Studio • Owner
          </div>
        </aside>

        {/* Right Main Content */}
        <div
          ref={mainScrollRef}
          className="flex-1 min-w-0 w-full space-y-5 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:pr-1.5 panel-scroll print:h-auto print:overflow-visible"
        >

          {/* TAB 1: DASHBOARD */}
          {tab === 'dashboard' && dashboard && (
            <div className="space-y-5">
              {/* SELECTED STORE / ALL STORES OWNER ANALYTICS DASHBOARD */}
              {!storeAnalytics ? (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 animate-pulse">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div key={n} className="bg-white border border-zinc-200 rounded-2xl p-4 h-28 space-y-2.5">
                      <div className="h-3 w-20 bg-zinc-200 rounded" />
                      <div className="h-6 w-24 bg-zinc-200 rounded" />
                      <div className="h-3 w-16 bg-zinc-100 rounded" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Store Analytics Header & Date / Month / Year / Custom Filters */}
                  <div className="bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950 text-zinc-100 rounded-2xl p-4 sm:p-5 border border-amber-400/35 shadow-lg space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg bg-gradient-to-br from-amber-300 to-amber-500 text-zinc-950 shadow-xs">
                            {storeAnalytics.store ? storeAnalytics.store.code : 'ALL'}
                          </span>
                          <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                            {storeAnalytics.store
                              ? `${String(storeAnalytics.store.name || '').replace(/\s+Studio$/i, '')} — Store Dashboard`
                              : 'All Stores — Combined Owner Dashboard'}
                          </h2>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1">
                          {storeAnalytics.store?.address || 'Gross revenue, net revenue, garment completion & live collection analytics'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedStoreId !== 'all' && storeAnalytics.store?.is_active === 1 && (
                          <button
                            type="button"
                            onClick={() => setInspectStoreId(storeAnalytics.store.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-zinc-950 text-xs font-extrabold cursor-pointer shadow-sm transition"
                          >
                            <Store className="w-3.5 h-3.5" /> Open Store Admin Panel
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <div className="relative" ref={dashStoreMenuRef}>
                          <button
                            type="button"
                            onClick={() => setDashStoreMenuOpen((v) => !v)}
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white border border-amber-400/45 text-xs font-bold cursor-pointer shadow-xs transition"
                            aria-haspopup="listbox"
                            aria-expanded={dashStoreMenuOpen}
                          >
                            <span className="w-5 h-5 rounded-md bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
                              <Store className="w-3.5 h-3.5" />
                            </span>
                            <span className="truncate max-w-[140px]">
                              {selectedStoreId === 'all'
                                ? 'All Stores'
                                : storeAnalytics.store
                                  ? `${String(storeAnalytics.store.name || '').replace(/\s+Studio$/i, '')} (${storeAnalytics.store.code})`
                                  : 'All Stores'}
                            </span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-amber-300 shrink-0 transition-transform ${dashStoreMenuOpen ? 'rotate-180' : ''}`}
                            />
                          </button>

                          {dashStoreMenuOpen && (
                            <div
                              role="listbox"
                              className="absolute right-0 top-full mt-2 w-72 bg-white text-zinc-900 border border-amber-200 rounded-2xl shadow-2xl p-1.5 space-y-1 max-h-80 overflow-y-auto z-50"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedStoreId('all');
                                  setDashStoreMenuOpen(false);
                                }}
                                className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                                  selectedStoreId === 'all'
                                    ? 'bg-zinc-950 text-amber-300 font-bold'
                                    : 'hover:bg-amber-50 text-zinc-800'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                                      selectedStoreId === 'all' ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-900 text-amber-300'
                                    }`}
                                  >
                                    ALL
                                  </span>
                                  <span className="truncate font-semibold">All Stores ({visibleStoreMetrics.length})</span>
                                </div>
                                <span className={`text-[11px] font-bold shrink-0 ${selectedStoreId === 'all' ? 'text-amber-200' : 'text-zinc-500'}`}>
                                  {formatRupees(visibleStoreMetrics.reduce((s, r) => s + Number(r.total_revenue || 0), 0))}
                                </span>
                              </button>

                              <div className="border-t border-zinc-100 my-1" />

                              {visibleStoreMetrics.map((s) => {
                                const isSel = String(selectedStoreId) === String(s.id);
                                const shortName = String(s.name || '').replace(/\s+Studio$/i, '');
                                return (
                                  <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => {
                                      setSelectedStoreId(String(s.id));
                                      setDashStoreMenuOpen(false);
                                    }}
                                    className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                                      isSel
                                        ? 'bg-zinc-950 text-amber-300 font-bold'
                                        : 'hover:bg-amber-50 text-zinc-800'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span
                                        className={`font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                                          isSel ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-900 text-amber-300'
                                        }`}
                                      >
                                        {s.code}
                                      </span>
                                      <div className="min-w-0">
                                        <div className="truncate font-semibold">{shortName}</div>
                                        <div className={`text-[10px] ${isSel ? 'text-amber-200/80' : 'text-zinc-500'}`}>
                                          {s.total_orders} orders
                                        </div>
                                      </div>
                                    </div>
                                    <span className={`text-[11px] font-bold shrink-0 ${isSel ? 'text-amber-200' : 'text-zinc-700'}`}>
                                      {formatRupees(s.total_revenue)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          LIVE • {liveSyncTimeLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            loadAll();
                            loadStoreAnalytics();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 border border-amber-400/30 text-xs font-semibold cursor-pointer transition"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${analyticsLoading ? 'animate-spin' : ''}`} />
                          {analyticsLoading ? 'Syncing...' : 'Refresh Live'}
                        </button>
                      </div>
                    </div>

                    {/* Filter Controls: Date, Monthly, Yearly, Custom, All Time */}
                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-zinc-800/90 text-xs">
                      <span className="inline-flex items-center gap-1 text-zinc-400 font-semibold mr-1">
                        <Calendar className="w-3.5 h-3.5 text-amber-400" /> Period:
                      </span>
                      {[
                        { id: 'date', label: 'Date' },
                        { id: 'month', label: 'Monthly' },
                        { id: 'year', label: 'Yearly' },
                        { id: 'custom', label: 'Customize' },
                        { id: 'all', label: 'All Time' }
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFilterType(f.id)}
                          className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${filterType === f.id
                              ? 'bg-gradient-to-r from-amber-300 to-amber-500 text-zinc-950 shadow-sm'
                              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700'
                            }`}
                        >
                          {f.label}
                        </button>
                      ))}

                      <div className="flex flex-wrap items-center gap-2 ml-auto">
                        {filterType === 'date' && (
                          <DateDropdownGroup value={filterDate} onChange={setFilterDate} showDay showMonth />
                        )}
                        {filterType === 'month' && (
                          <DateDropdownGroup value={filterMonth} onChange={setFilterMonth} showDay={false} showMonth />
                        )}
                        {filterType === 'year' && (
                          <DateDropdownGroup value={filterYear} onChange={setFilterYear} showDay={false} showMonth={false} />
                        )}
                        {filterType === 'custom' && (
                          <div className="flex flex-wrap items-center gap-2">
                            <DateDropdownGroup label="From:" value={filterFrom} onChange={setFilterFrom} showDay showMonth />
                            <DateDropdownGroup label="To:" value={filterTo} onChange={setFilterTo} showDay showMonth />
                          </div>
                        )}
                        {filterType === 'all' ? (
                          <span className="text-[11px] font-medium text-amber-300/90 bg-zinc-900 border border-zinc-700 px-2.5 py-1 rounded-lg">
                            Showing All-Time Records
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setFilterType('all')}
                            className="text-[11px] font-semibold text-amber-300 bg-zinc-900 hover:bg-zinc-800 border border-amber-400/40 px-2.5 py-1 rounded-lg cursor-pointer transition"
                          >
                            Reset: All Time
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 6 Luxury Executive KPI Cards */}
                  <div className={`grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 transition-opacity ${analyticsLoading ? 'opacity-65' : 'opacity-100'}`}>
                    {[
                      {
                        label: 'Gross Revenue',
                        val: formatRupees(storeAnalytics.summary.grossRevenue),
                        sub: `${storeAnalytics.summary.totalBills} active bill(s)`,
                        subCls: 'text-zinc-500',
                        accent: 'from-amber-400 to-orange-500',
                        iconBg: 'bg-amber-50 text-amber-700 ring-amber-200',
                        Icon: IndianRupee,
                        cardCls: 'bg-white border-zinc-200'
                      },
                      {
                        label: 'Net Revenue',
                        val: formatRupees(storeAnalytics.summary.netRevenue),
                        sub: `Discount: ${formatRupees(storeAnalytics.summary.discountTotal)}`,
                        subCls: 'text-amber-800',
                        accent: 'from-emerald-400 to-teal-500',
                        iconBg: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
                        Icon: TrendingUp,
                        valCls: 'text-emerald-700',
                        cardCls: 'bg-white border-zinc-200'
                      },
                      {
                        label: 'Collected / Due',
                        val: formatRupees(storeAnalytics.summary.paidAmount),
                        sub: `Due: ${formatRupees(storeAnalytics.summary.balanceDue)}`,
                        subCls: 'text-rose-700 font-semibold',
                        accent: 'from-blue-400 to-indigo-500',
                        iconBg: 'bg-blue-50 text-blue-700 ring-blue-200',
                        Icon: Wallet,
                        cardCls: 'bg-white border-zinc-200'
                      },
                      {
                        label: 'Total Garments',
                        val: `${storeAnalytics.summary.totalGarments} pcs`,
                        sub: `${storeAnalytics.summary.cancelledBills} cancelled bills`,
                        subCls: 'text-zinc-500',
                        accent: 'from-sky-400 to-cyan-500',
                        iconBg: 'bg-sky-50 text-sky-700 ring-sky-200',
                        Icon: WashingMachine,
                        cardCls: 'bg-white border-zinc-200'
                      },
                      {
                        label: 'Garments Done',
                        val: `${storeAnalytics.summary.completedGarments} pcs`,
                        sub: `${storeAnalytics.summary.deliveredCount} deliv • ${storeAnalytics.summary.readyAtStoreCount} ready`,
                        subCls: 'text-emerald-800',
                        accent: 'from-emerald-500 to-green-600',
                        iconBg: 'bg-emerald-100 text-emerald-800 ring-emerald-300',
                        Icon: PackageCheck,
                        valCls: 'text-emerald-900',
                        cardCls: 'bg-gradient-to-b from-emerald-50/80 to-white border-emerald-200'
                      },
                      {
                        label: 'In Process',
                        val: `${storeAnalytics.summary.inProgressGarments} pcs`,
                        sub: 'Store / Workshop / QC',
                        subCls: 'text-amber-800',
                        accent: 'from-amber-500 to-yellow-500',
                        iconBg: 'bg-amber-100 text-amber-800 ring-amber-300',
                        Icon: Clock,
                        valCls: 'text-amber-950',
                        cardCls: 'bg-gradient-to-b from-amber-50/80 to-white border-amber-200'
                      }
                    ].map((card) => {
                      const CardIcon = card.Icon;
                      return (
                        <div
                          key={card.label}
                          className={`relative overflow-hidden border rounded-2xl p-4 shadow-2xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-150 ${card.cardCls}`}
                        >
                          <div className={`absolute top-0 left-0 right-0 h-1 bg-gradient-to-r ${card.accent}`} />
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="text-[11px] font-semibold text-zinc-500">{card.label}</span>
                            <span className={`w-7 h-7 rounded-lg ring-1 flex items-center justify-center shrink-0 ${card.iconBg}`}>
                              <CardIcon className="w-3.5 h-3.5" strokeWidth={2.2} />
                            </span>
                          </div>
                          <div className={`text-xl font-extrabold mt-2 tracking-tight ${card.valCls || 'text-zinc-950'}`}>
                            {card.val}
                          </div>
                          <div className={`text-[11px] mt-0.5 truncate ${card.subCls}`}>
                            {card.sub}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* All Stores Visual Analytics: Store Revenue Pie Chart + 7-Day Revenue Area/Bar Graph */}
                  {selectedStoreId === 'all' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                      {/* Interactive Store-Wise Revenue Pie Chart */}
                      <div className="lg:col-span-5 min-w-0 overflow-hidden bg-white border border-amber-200/70 rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col justify-between gap-3">
                        {(() => {
                          const piePalette = ['#d4af37', '#10b981', '#3b82f6', '#8b5cf6', '#f43f5e', '#14b8a6'];
                          const fmtPct = (v, tot) => {
                            if (tot <= 0 || v <= 0) return 0;
                            return Number(((v / tot) * 100).toFixed(1));
                          };
                          const storeSlices = periodStoreMetrics.map((s, idx) => ({
                            id: s.id,
                            code: s.code,
                            name: String(s.name || '').replace(/\s+Studio$/i, ''),
                            revenue: Math.max(0, Number(s.total_revenue || 0)),
                            orders: Number(s.total_orders || 0),
                            color: piePalette[idx % piePalette.length]
                          }));
                          const totalPieRev = storeSlices.reduce((sum, s) => sum + s.revenue, 0);
                          const enrichedSlices = storeSlices.map((s) => {
                            const pctVal = fmtPct(s.revenue, totalPieRev);
                            return { ...s, pctVal, pctLabel: `${pctVal}%` };
                          });
                          const activeSlice =
                            enrichedSlices.find((s) => s.id === hoveredChartStore) ||
                            enrichedSlices.reduce((best, s) => (!best || s.revenue > best.revenue ? s : best), null);

                          const cx = 120;
                          const cy = 110;
                          const outerR = 78;
                          const innerR = 30;
                          const labelR = (outerR + innerR) / 2;

                          let startAngle = -Math.PI / 2;
                          const positiveSlices = enrichedSlices.filter((s) => s.revenue > 0);
                          const piePaths = positiveSlices.map((s) => {
                            const frac = totalPieRev > 0 ? s.revenue / totalPieRev : 0;
                            const sweep = frac * Math.PI * 2;
                            const endAngle = startAngle + sweep;
                            const midAngle = startAngle + sweep / 2;
                            const x1 = cx + outerR * Math.cos(startAngle);
                            const y1 = cy + outerR * Math.sin(startAngle);
                            const x2 = cx + outerR * Math.cos(endAngle);
                            const y2 = cy + outerR * Math.sin(endAngle);
                            const lx = cx + labelR * Math.cos(midAngle);
                            const ly = cy + labelR * Math.sin(midAngle);
                            const ox1 = cx + (outerR + 2) * Math.cos(midAngle);
                            const oy1 = cy + (outerR + 2) * Math.sin(midAngle);
                            const ox2 = cx + (outerR + 14) * Math.cos(midAngle);
                            const oy2 = cy + (outerR + 14) * Math.sin(midAngle);
                            const tx = cx + (outerR + 18) * Math.cos(midAngle);
                            const ty = cy + (outerR + 18) * Math.sin(midAngle);
                            const largeArc = sweep > Math.PI ? 1 : 0;
                            const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
                            startAngle = endAngle;
                            return {
                              ...s,
                              frac,
                              midAngle,
                              d,
                              lx,
                              ly,
                              ox1,
                              oy1,
                              ox2,
                              oy2,
                              tx,
                              ty
                            };
                          });

                          return (
                            <>
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <h3 className="font-bold text-sm text-zinc-950">Store Revenue Share (Pie Chart)</h3>
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                      LIVE
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-zinc-500">Live % share per store • Hover or click to view</p>
                                </div>
                                <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900 shrink-0">
                                  {formatRupees(totalPieRev)}
                                </span>
                              </div>

                              <div className="flex flex-col items-center gap-3 w-full">
                                <div className="relative w-60 h-44 shrink-0 flex items-center justify-center mx-auto">
                                  <svg viewBox="-26 0 292 220" className="w-full h-full drop-shadow-xs">
                                    {totalPieRev <= 0 ? (
                                      <circle cx={cx} cy={cy} r={outerR} fill="#f4f4f5" stroke="#e4e4e7" strokeWidth="2" />
                                    ) : piePaths.length === 1 ? (
                                      <g
                                        className="cursor-pointer"
                                        onMouseEnter={() => setHoveredChartStore(piePaths[0].id)}
                                        onMouseLeave={() => setHoveredChartStore(null)}
                                        onClick={() => setSelectedStoreId(String(piePaths[0].id))}
                                      >
                                        <circle
                                          cx={cx}
                                          cy={cy}
                                          r={outerR}
                                          fill={piePaths[0].color}
                                          stroke="#ffffff"
                                          strokeWidth="2.5"
                                        />
                                        <text
                                          x={cx}
                                          y={cy - labelR + 1}
                                          textAnchor="middle"
                                          dominantBaseline="central"
                                          fill="#ffffff"
                                          fontSize="10"
                                          fontWeight="800"
                                          style={{ pointerEvents: 'none', textShadow: '0 1px 2px rgba(0,0,0,0.45)' }}
                                        >
                                          {piePaths[0].code} • 100%
                                        </text>
                                      </g>
                                    ) : (
                                      piePaths.map((sl) => {
                                        const isHot = hoveredChartStore === sl.id;
                                        const isSmallSlice = sl.pctVal < 9;
                                        return (
                                          <g
                                            key={sl.id}
                                            className="cursor-pointer transition-transform duration-150"
                                            style={{
                                              transform: isHot ? 'scale(1.04)' : 'scale(1)',
                                              transformOrigin: `${cx}px ${cy}px`
                                            }}
                                            onMouseEnter={() => setHoveredChartStore(sl.id)}
                                            onMouseLeave={() => setHoveredChartStore(null)}
                                            onClick={() => setSelectedStoreId(String(sl.id))}
                                          >
                                            <path
                                              d={sl.d}
                                              fill={sl.color}
                                              stroke="#ffffff"
                                              strokeWidth="2.5"
                                              opacity={hoveredChartStore && !isHot ? 0.72 : 1}
                                            />
                                            {!isSmallSlice ? (
                                              <g style={{ pointerEvents: 'none' }}>
                                                <text
                                                  x={sl.lx}
                                                  y={sl.ly - 5}
                                                  textAnchor="middle"
                                                  dominantBaseline="central"
                                                  fill="#ffffff"
                                                  fontSize="9.5"
                                                  fontWeight="800"
                                                  style={{ textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}
                                                >
                                                  {sl.code}
                                                </text>
                                                <text
                                                  x={sl.lx}
                                                  y={sl.ly + 6}
                                                  textAnchor="middle"
                                                  dominantBaseline="central"
                                                  fill="#ffffff"
                                                  fontSize="9"
                                                  fontWeight="800"
                                                  style={{ textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}
                                                >
                                                  {sl.pctLabel}
                                                </text>
                                              </g>
                                            ) : (
                                              <g style={{ pointerEvents: 'none' }}>
                                                <line
                                                  x1={sl.ox1}
                                                  y1={sl.oy1}
                                                  x2={sl.ox2}
                                                  y2={sl.oy2}
                                                  stroke={sl.color}
                                                  strokeWidth="1.5"
                                                />
                                                <text
                                                  x={sl.tx}
                                                  y={sl.ty}
                                                  textAnchor={Math.cos(sl.midAngle) >= 0 ? 'start' : 'end'}
                                                  dominantBaseline="central"
                                                  fill="#18181b"
                                                  fontSize="9"
                                                  fontWeight="800"
                                                >
                                                  {sl.code} {sl.pctLabel}
                                                </text>
                                              </g>
                                            )}
                                          </g>
                                        );
                                      })
                                    )}

                                    {/* Center Live Store % Hub */}
                                    <circle cx={cx} cy={cy} r={innerR} fill="#ffffff" stroke="#eedca5" strokeWidth="2" />
                                    {activeSlice && totalPieRev > 0 ? (
                                      <g style={{ pointerEvents: 'none' }}>
                                        <text
                                          x={cx}
                                          y={cy - 11}
                                          textAnchor="middle"
                                          fill="#047857"
                                          fontSize="7"
                                          fontWeight="800"
                                        >
                                          ● LIVE
                                        </text>
                                        <text
                                          x={cx}
                                          y={cy + 1}
                                          textAnchor="middle"
                                          fill="#18181b"
                                          fontSize="11"
                                          fontWeight="900"
                                        >
                                          {activeSlice.code}
                                        </text>
                                        <text
                                          x={cx}
                                          y={cy + 13}
                                          textAnchor="middle"
                                          fill="#a87f19"
                                          fontSize="9.5"
                                          fontWeight="800"
                                        >
                                          {activeSlice.pctLabel}
                                        </text>
                                      </g>
                                    ) : (
                                      <text x={cx} y={cy + 3} textAnchor="middle" fill="#71717a" fontSize="10" fontWeight="700">
                                        ₹0
                                      </text>
                                    )}
                                  </svg>
                                </div>

                                <div className="w-full space-y-2 text-xs">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-2 w-full">
                                    {enrichedSlices.map((s) => {
                                      const isHot = hoveredChartStore === s.id;
                                      return (
                                        <button
                                          key={s.id}
                                          type="button"
                                          onMouseEnter={() => setHoveredChartStore(s.id)}
                                          onMouseLeave={() => setHoveredChartStore(null)}
                                          onClick={() => setSelectedStoreId(String(s.id))}
                                          className={`w-full min-w-0 text-left px-2.5 py-2 rounded-xl border transition cursor-pointer space-y-1.5 ${
                                            isHot
                                              ? 'bg-amber-50 border-amber-300 shadow-2xs'
                                              : 'bg-zinc-50/80 border-zinc-200/80 hover:bg-amber-50/50'
                                          }`}
                                        >
                                          <div className="flex items-center justify-between gap-2 min-w-0">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <span
                                                className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white shadow-2xs"
                                                style={{ backgroundColor: s.color }}
                                              />
                                              <div className="min-w-0">
                                                <div className="font-bold text-zinc-900 truncate">
                                                  {s.name}{' '}
                                                  <span className="font-mono text-[10px] text-zinc-500">({s.code})</span>
                                                </div>
                                                <div className="text-[10px] text-zinc-500">{s.orders} order(s)</div>
                                              </div>
                                            </div>
                                            <div className="text-right shrink-0">
                                              <div className="font-extrabold text-zinc-950">{formatRupees(s.revenue)}</div>
                                              <span
                                                className="inline-block text-[10px] font-extrabold px-1.5 py-0.5 rounded-full text-white leading-none"
                                                style={{ backgroundColor: s.pctVal > 0 ? s.color : '#a1a1aa' }}
                                              >
                                                {s.pctLabel}
                                              </span>
                                            </div>
                                          </div>
                                          <div className="w-full h-1.5 bg-zinc-200/70 rounded-full overflow-hidden">
                                            <div
                                              className="h-full rounded-full transition-all duration-500"
                                              style={{ width: `${s.pctVal}%`, backgroundColor: s.color }}
                                            />
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                  {activeSlice && totalPieRev > 0 && (
                                    <div className="text-[11px] text-zinc-600 pt-0.5 truncate flex items-center gap-1.5">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                                      <span className="truncate">
                                        Live Share: <strong className="text-zinc-950">{activeSlice.name} ({activeSlice.code})</strong> —{' '}
                                        <strong className="text-amber-800">{activeSlice.pctLabel}</strong> ({formatRupees(activeSlice.revenue)})
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </>
                          );
                        })()}
                      </div>

                      {/* 4-Store Live 7-Day Revenue & Orders Stacked Bar + Multi-Line Graph */}
                      <div className="lg:col-span-7 min-w-0 overflow-hidden bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col justify-between gap-3">
                        {(() => {
                          const storePalette = ['#d4af37', '#10b981', '#3b82f6', '#8b5cf6', '#f43f5e', '#14b8a6'];
                          const days =
                            storeAnalytics?.last7DaysRevenue && storeAnalytics.last7DaysRevenue.length > 0
                              ? storeAnalytics.last7DaysRevenue
                              : dashboard.last7DaysRevenue || [];
                          const branchSeries = activeStores.map((st, idx) => ({
                            id: st.id,
                            code: st.code,
                            name: String(st.name || '').replace(/\s+Studio$/i, ''),
                            color: storePalette[idx % storePalette.length],
                            total7dRev: days.reduce((sum, d) => {
                              const hit = (d.byStore || []).find((x) => Number(x.store_id) === Number(st.id));
                              return sum + Number(hit?.revenue || 0);
                            }, 0),
                            total7dOrders: days.reduce((sum, d) => {
                              const hit = (d.byStore || []).find((x) => Number(x.store_id) === Number(st.id));
                              return sum + Number(hit?.orders || 0);
                            }, 0)
                          }));

                          const total7DayRev = days.reduce((sum, d) => sum + Number(d.revenue || 0), 0);
                          const total7DayOrders = days.reduce((sum, d) => sum + Number(d.orders || 0), 0);
                          const peakDay = days.reduce((best, d) => (!best || Number(d.revenue || 0) > Number(best.revenue || 0) ? d : best), null);
                          const dailyAvg = days.length > 0 ? Math.round(total7DayRev / days.length) : 0;
                          const maxRev = Math.max(100, ...days.map((d) => Number(d.revenue || 0)));
                          const padL = 52;
                          const padR = 16;
                          const padT = 28;
                          const padB = 30;
                          const w = 560;
                          const h = 216;
                          const plotW = w - padL - padR;
                          const plotH = h - padT - padB;
                          const slotW = days.length > 0 ? plotW / days.length : plotW;

                          const pts = days.map((d, i) => {
                            const rev = Math.max(0, Number(d.revenue || 0));
                            const x = padL + slotW * (i + 0.5);
                            const y = padT + plotH - (rev / maxRev) * plotH;
                            const storeVals = branchSeries.map((bs) => {
                              const hit = (d.byStore || []).find((x) => Number(x.store_id) === Number(bs.id));
                              const sRev = Math.max(0, Number(hit?.revenue || 0));
                              const sOrders = Number(hit?.orders || 0);
                              return {
                                ...bs,
                                rev: sRev,
                                orders: sOrders,
                                sy: padT + plotH - (sRev / maxRev) * plotH
                              };
                            });
                            return { ...d, rev, x, y, i, storeVals };
                          });

                          const hoveredDay = hoveredDayIdx !== null ? pts[hoveredDayIdx] : null;
                          const activeDaySummary = hoveredDay
                            ? hoveredDay.storeVals
                            : branchSeries.map((bs) => ({ ...bs, rev: bs.total7dRev, orders: bs.total7dOrders }));

                          return (
                            <>
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <h3 className="font-bold text-sm text-zinc-950">All-Stores 7-Day Revenue &amp; Booking Graph</h3>
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                      LIVE ({branchSeries.length} Stores)
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-zinc-500">
                                    {hoveredDay
                                      ? `${hoveredDay.date} (${hoveredDay.label}): ${formatRupees(hoveredDay.rev)} across ${hoveredDay.orders || 0} order(s)`
                                      : filterType === 'all'
                                        ? `Live 7-day performance across ${branchSeries.length} stores (${total7DayOrders} bills)`
                                        : `7-day window ending ${storeAnalytics?.filter?.anchorDate || filterDate} across ${branchSeries.length} stores (${total7DayOrders} bills)`}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
                                    {total7DayOrders} Orders
                                  </span>
                                  <span className="px-2.5 py-1 rounded-lg bg-zinc-950 text-amber-300 text-[11px] font-bold">
                                    {formatRupees(total7DayRev)}
                                  </span>
                                </div>
                              </div>

                              {/* 4-Store Interactive Color Legend Strip */}
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {branchSeries.map((bs) => {
                                  const isHot = hoveredChartStore === bs.id;
                                  return (
                                    <button
                                      key={bs.id}
                                      type="button"
                                      onMouseEnter={() => setHoveredChartStore(bs.id)}
                                      onMouseLeave={() => setHoveredChartStore(null)}
                                      onClick={() => setSelectedStoreId(String(bs.id))}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border cursor-pointer transition ${
                                        isHot
                                          ? 'bg-zinc-950 text-amber-200 border-zinc-900 shadow-2xs'
                                          : 'bg-zinc-50 hover:bg-amber-50/70 text-zinc-800 border-zinc-200'
                                      }`}
                                    >
                                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: bs.color }} />
                                      <span className="font-bold">{bs.code}</span>
                                      <span className={isHot ? 'text-zinc-300' : 'text-zinc-500'}>{bs.name}</span>
                                      <span className={`font-extrabold ${isHot ? 'text-amber-300' : 'text-zinc-950'}`}>
                                        {formatRupees(bs.total7dRev)}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="w-full">
                                <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-52">
                                  {[0, 0.5, 1].map((ratio) => {
                                    const gy = padT + plotH - ratio * plotH;
                                    const gVal = Math.round(maxRev * ratio);
                                    return (
                                      <g key={ratio}>
                                        <line
                                          x1={padL}
                                          y1={gy}
                                          x2={w - padR}
                                          y2={gy}
                                          stroke="#e4e4e7"
                                          strokeDasharray={ratio === 0 ? undefined : '4 4'}
                                          strokeWidth="1"
                                        />
                                        <text
                                          x={padL - 8}
                                          y={gy + 3}
                                          textAnchor="end"
                                          fontSize="10"
                                          fill="#71717a"
                                          fontWeight="600"
                                        >
                                          {gVal >= 1000 ? `₹${(gVal / 1000).toFixed(1)}k` : `₹${gVal}`}
                                        </text>
                                      </g>
                                    );
                                  })}

                                  {/* Stacked 4-Store Vertical Revenue Bars per Day */}
                                  {pts.map((p) => {
                                    const barW = Math.min(28, slotW * 0.44);
                                    const isHotDay = hoveredDayIdx === p.i;
                                    let currentBottom = padT + plotH;
                                    const positiveSegs = p.storeVals.filter((sv) => sv.rev > 0);
                                    return (
                                      <g
                                        key={p.date}
                                        className="cursor-pointer"
                                        onMouseEnter={() => setHoveredDayIdx(p.i)}
                                        onMouseLeave={() => setHoveredDayIdx(null)}
                                      >
                                        <rect
                                          x={p.x - slotW * 0.42}
                                          y={padT}
                                          width={slotW * 0.84}
                                          height={plotH}
                                          rx="8"
                                          fill={isHotDay ? '#fef3c7' : 'transparent'}
                                          opacity={isHotDay ? 0.35 : 0}
                                        />
                                        {positiveSegs.length === 0 ? (
                                          <rect
                                            x={p.x - barW / 2}
                                            y={padT + plotH - 3}
                                            width={barW}
                                            height={3}
                                            rx="1.5"
                                            fill="#e4e4e7"
                                          />
                                        ) : (
                                          positiveSegs.map((sv, sIdx) => {
                                            const segH = Math.max(3, (sv.rev / maxRev) * plotH);
                                            const segY = currentBottom - segH;
                                            currentBottom = segY;
                                            const isStoreHot = hoveredChartStore === sv.id;
                                            const barOp = hoveredChartStore
                                              ? isStoreHot
                                                ? 0.92
                                                : 0.18
                                              : isHotDay
                                                ? 0.85
                                                : 0.42;
                                            return (
                                              <rect
                                                key={`${p.date}-${sv.id}`}
                                                x={p.x - barW / 2}
                                                y={segY}
                                                width={barW}
                                                height={segH}
                                                rx={sIdx === positiveSegs.length - 1 ? 4 : 0}
                                                fill={sv.color}
                                                opacity={barOp}
                                              />
                                            );
                                          })
                                        )}
                                      </g>
                                    );
                                  })}

                                  {/* Individual Store Live Trend Lines (matching 4 store colors) */}
                                  {branchSeries.map((bs, sIdx) => {
                                    const isStoreHot = hoveredChartStore === bs.id;
                                    const dPath = pts
                                      .map((p, i) => {
                                        const sv = p.storeVals[sIdx];
                                        const sy = sv ? sv.sy : padT + plotH;
                                        return `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${sy.toFixed(1)}`;
                                      })
                                      .join(' ');
                                    const lineOp = hoveredChartStore ? (isStoreHot ? 1 : 0.16) : 0.88;
                                    return (
                                      <g key={`line-${bs.id}`} style={{ pointerEvents: 'none' }}>
                                        {pts.length >= 2 && (
                                          <path
                                            d={dPath}
                                            fill="none"
                                            stroke={bs.color}
                                            strokeWidth={isStoreHot ? 3 : 2}
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            opacity={lineOp}
                                          />
                                        )}
                                        {pts.map((p) => {
                                          const sv = p.storeVals[sIdx];
                                          if (!sv) return null;
                                          if (sv.rev <= 0 && !isStoreHot) return null;
                                          return (
                                            <circle
                                              key={`dot-${bs.id}-${p.date}`}
                                              cx={p.x}
                                              cy={sv.sy}
                                              r={isStoreHot || hoveredDayIdx === p.i ? 4.8 : 3.4}
                                              fill="#ffffff"
                                              stroke={bs.color}
                                              strokeWidth="2.2"
                                              opacity={lineOp}
                                            />
                                          );
                                        })}
                                      </g>
                                    );
                                  })}

                                  {/* Combined Day Value Labels + Day X-Axis */}
                                  {pts.map((p) => {
                                    const isHot = hoveredDayIdx === p.i;
                                    return (
                                      <g
                                        key={`lbl-${p.date}`}
                                        className="cursor-pointer"
                                        onMouseEnter={() => setHoveredDayIdx(p.i)}
                                        onMouseLeave={() => setHoveredDayIdx(null)}
                                      >
                                        {(p.rev > 0 || isHot) && (
                                          <text
                                            x={p.x}
                                            y={Math.max(12, p.y - 9)}
                                            textAnchor="middle"
                                            fontSize="9.5"
                                            fontWeight="800"
                                            fill={isHot ? '#18181b' : '#52525b'}
                                          >
                                            {p.rev >= 1000 ? `₹${(p.rev / 1000).toFixed(1)}k` : `₹${p.rev}`}
                                          </text>
                                        )}
                                        <text
                                          x={p.x}
                                          y={h - 8}
                                          textAnchor="middle"
                                          fontSize="11"
                                          fontWeight={isHot ? '800' : '600'}
                                          fill={isHot ? '#18181b' : '#52525b'}
                                        >
                                          {p.label}
                                        </text>
                                      </g>
                                    );
                                  })}
                                </svg>
                              </div>

                              {/* Live 4-Store Daily / 7-Day Breakdown Cards */}
                              <div className="space-y-2 pt-1.5 border-t border-zinc-100 text-xs">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  {activeDaySummary.map((st) => {
                                    const isHot = hoveredChartStore === st.id;
                                    return (
                                      <button
                                        key={st.id}
                                        type="button"
                                        onMouseEnter={() => setHoveredChartStore(st.id)}
                                        onMouseLeave={() => setHoveredChartStore(null)}
                                        onClick={() => setSelectedStoreId(String(st.id))}
                                        className={`text-left rounded-xl px-2.5 py-2 border cursor-pointer transition ${
                                          isHot
                                            ? 'bg-amber-50 border-amber-300 shadow-2xs'
                                            : 'bg-zinc-50 border-zinc-200/70 hover:bg-amber-50/40'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-1">
                                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-zinc-600 truncate">
                                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: st.color }} />
                                            {st.code}
                                          </span>
                                          <span className="text-[10px] text-zinc-400 shrink-0">{st.orders}b</span>
                                        </div>
                                        <div className="font-extrabold text-zinc-950 text-xs mt-0.5 truncate">
                                          {formatRupees(st.rev)}
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                                  <span>
                                    Peak Day:{' '}
                                    <strong className="text-zinc-900">
                                      {peakDay && Number(peakDay.revenue || 0) > 0
                                        ? `${peakDay.label} • ${formatRupees(peakDay.revenue)}`
                                        : '—'}
                                    </strong>
                                  </span>
                                  <span>
                                    Daily Average: <strong className="text-zinc-900">{formatRupees(dailyAvg)}</strong>
                                  </span>
                                  <span>
                                    Today:{' '}
                                    <strong className="text-amber-800">
                                      {formatRupees(days[days.length - 1]?.revenue || 0)}
                                    </strong>
                                  </span>
                                </div>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  )}

                  {/* Garment Progress & Stage Breakdown + Interactive SVG Payment Donut Chart */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <div className="lg:col-span-2 bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3.5">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="font-bold text-sm text-zinc-900">Garments Pipeline &amp; Stage Breakdown</h3>
                          <p className="text-[11px] text-zinc-500">Real-time completion velocity across studio &amp; workshop stages</p>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700">
                          {storeAnalytics.summary.totalGarments > 0
                            ? `${Math.round((storeAnalytics.summary.completedGarments / storeAnalytics.summary.totalGarments) * 100)}% Completed`
                            : '0% Completed'}
                        </span>
                      </div>
                      <div className="w-full h-3 bg-zinc-100 rounded-full overflow-hidden shadow-inner">
                        <div
                          className="h-full bg-gradient-to-r from-amber-400 via-emerald-500 to-emerald-600 transition-all duration-300"
                          style={{
                            width: `${storeAnalytics.summary.totalGarments > 0
                                ? Math.round((storeAnalytics.summary.completedGarments / storeAnalytics.summary.totalGarments) * 100)
                                : 0
                              }%`
                          }}
                        />
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
                        {Object.entries(STAGE_LABELS).map(([stageKey, label]) => {
                          const cnt = storeAnalytics.stageCounts?.[stageKey] || 0;
                          const isDone = stageKey === 'delivered' || stageKey === 'received_at_store';
                          const isReprocess = stageKey === 'reprocess';
                          return (
                            <div
                              key={stageKey}
                              className={`rounded-xl border p-2.5 text-xs transition ${isReprocess && cnt > 0
                                  ? 'bg-rose-50 border-rose-200'
                                  : isDone
                                    ? 'bg-emerald-50/70 border-emerald-200'
                                    : cnt > 0
                                      ? 'bg-amber-50/60 border-amber-200'
                                      : 'bg-zinc-50 border-zinc-200 opacity-70'
                                }`}
                            >
                              <div className="text-[10px] text-zinc-600 truncate" title={label}>
                                {label}
                              </div>
                              <div className="text-base font-extrabold text-zinc-950 mt-0.5">{cnt}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Interactive SVG Payment Collection Donut Chart */}
                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm text-zinc-900">Payment Collection Split</h3>
                        <span className="text-[11px] font-semibold text-zinc-500">Cash / UPI / Card</span>
                      </div>
                      {(() => {
                        const cashVal = Math.max(0, Number(storeAnalytics.collection.cash || 0));
                        const upiVal = Math.max(0, Number(storeAnalytics.collection.upi || 0));
                        const cardVal = Math.max(0, Number(storeAnalytics.collection.card || 0));
                        const totalColl = cashVal + upiVal + cardVal;
                        const radius = 50;
                        const circ = 2 * Math.PI * radius;
                        const cashLen = totalColl > 0 ? (cashVal / totalColl) * circ : 0;
                        const upiLen = totalColl > 0 ? (upiVal / totalColl) * circ : 0;
                        const cardLen = totalColl > 0 ? (cardVal / totalColl) * circ : 0;
                        return (
                          <div className="flex flex-col items-center gap-3">
                            <div className="relative w-36 h-36 flex items-center justify-center">
                              <svg viewBox="0 0 140 140" className="w-full h-full">
                                <circle cx="70" cy="70" r={radius} fill="none" stroke="#f4f4f5" strokeWidth="18" />
                                {totalColl > 0 && (
                                  <g transform="rotate(-90 70 70)">
                                    {cashLen > 0 && (
                                      <circle
                                        cx="70"
                                        cy="70"
                                        r={radius}
                                        fill="none"
                                        stroke="#10b981"
                                        strokeWidth="18"
                                        strokeDasharray={`${cashLen} ${circ}`}
                                        strokeDashoffset="0"
                                      />
                                    )}
                                    {upiLen > 0 && (
                                      <circle
                                        cx="70"
                                        cy="70"
                                        r={radius}
                                        fill="none"
                                        stroke="#3b82f6"
                                        strokeWidth="18"
                                        strokeDasharray={`${upiLen} ${circ}`}
                                        strokeDashoffset={-cashLen}
                                      />
                                    )}
                                    {cardLen > 0 && (
                                      <circle
                                        cx="70"
                                        cy="70"
                                        r={radius}
                                        fill="none"
                                        stroke="#d4af37"
                                        strokeWidth="18"
                                        strokeDasharray={`${cardLen} ${circ}`}
                                        strokeDashoffset={-(cashLen + upiLen)}
                                      />
                                    )}
                                  </g>
                                )}
                              </svg>
                              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Net Total</span>
                                <span className="text-sm font-extrabold text-zinc-950">{formatRupees(totalColl)}</span>
                              </div>
                            </div>

                            <div className="w-full space-y-2 text-xs">
                              {[
                                { label: 'Cash', val: cashVal, dot: 'bg-emerald-500', bar: 'bg-emerald-500' },
                                { label: 'UPI', val: upiVal, dot: 'bg-blue-500', bar: 'bg-blue-500' },
                                { label: 'Card', val: cardVal, dot: 'bg-amber-400', bar: 'bg-amber-400' }
                              ].map((pm) => {
                                const pct = totalColl > 0 ? Math.round((pm.val / totalColl) * 100) : 0;
                                return (
                                  <div key={pm.label} className="space-y-1">
                                    <div className="flex justify-between font-semibold items-center">
                                      <span className="inline-flex items-center gap-1.5">
                                        <span className={`w-2.5 h-2.5 rounded-full ${pm.dot}`} />
                                        {pm.label}
                                      </span>
                                      <span>
                                        {formatRupees(pm.val)} <span className="text-zinc-400">({pct}%)</span>
                                      </span>
                                    </div>
                                    <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                                      <div className={`h-full ${pm.bar} transition-all duration-300`} style={{ width: `${pct}%` }} />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Filtered Bills Table */}
                  <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-bold text-sm text-zinc-900">
                        Bills in Selected Period ({storeAnalytics.pagination?.total ?? storeAnalytics.recentBills.length})
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        {storeAnalytics.pagination && storeAnalytics.pagination.totalPages > 1 && (
                          <div className="inline-flex items-center gap-1.5 text-xs">
                            <button
                              type="button"
                              disabled={analyticsPage <= 1 || analyticsLoading}
                              onClick={() => {
                                const prevP = Math.max(1, analyticsPage - 1);
                                setAnalyticsPage(prevP);
                                loadStoreAnalytics({ page: prevP });
                              }}
                              className="px-2.5 py-1 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 disabled:opacity-40 cursor-pointer font-semibold"
                            >
                              ← Prev
                            </button>
                            <span className="font-mono text-zinc-600 px-1">
                              Page {analyticsPage}/{storeAnalytics.pagination.totalPages}
                            </span>
                            <button
                              type="button"
                              disabled={analyticsPage >= storeAnalytics.pagination.totalPages || analyticsLoading}
                              onClick={() => {
                                const nextP = Math.min(storeAnalytics.pagination.totalPages, analyticsPage + 1);
                                setAnalyticsPage(nextP);
                                loadStoreAnalytics({ page: nextP });
                              }}
                              className="px-2.5 py-1 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 disabled:opacity-40 cursor-pointer font-semibold"
                            >
                              Next →
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setTab('reports')}
                          className="text-xs font-semibold text-amber-800 hover:underline cursor-pointer"
                        >
                          Open Full Reports →
                        </button>
                      </div>
                    </div>
                    {storeAnalytics.recentBills.length === 0 ? (
                      <p className="text-xs text-zinc-500 py-4 text-center">No bills found for this store in the selected date filter.</p>
                    ) : (
                      <table className="w-full text-xs">
                        <thead className="bg-zinc-100/80 text-zinc-600 text-left">
                          <tr>
                            <th className="p-2.5">Bill #</th>
                            <th className="p-2.5">Date</th>
                            <th className="p-2.5">Store</th>
                            <th className="p-2.5">Customer</th>
                            <th className="p-2.5">Garments (Done)</th>
                            <th className="p-2.5">Gross</th>
                            <th className="p-2.5">Net</th>
                            <th className="p-2.5">Paid / Bal</th>
                            <th className="p-2.5">Status</th>
                            <th className="p-2.5 text-right">Bill &amp; Tags</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                          {storeAnalytics.recentBills.map((b) => (
                            <tr key={b.id} className="hover:bg-amber-50/40 transition-colors">
                              <td className="p-2.5 font-mono font-bold text-zinc-950">{b.bill_number}</td>
                              <td className="p-2.5 font-mono text-zinc-600">{String(b.created_at || '').slice(0, 10)}</td>
                              <td className="p-2.5 font-mono font-semibold">{b.store_code}</td>
                              <td className="p-2.5">
                                {b.customer_name} <span className="text-zinc-400">({b.customer_code})</span>
                              </td>
                              <td className="p-2.5">
                                <strong>{b.done_count}</strong> / {b.item_count} pcs
                              </td>
                              <td className="p-2.5">{formatRupees(b.subtotal)}</td>
                              <td className="p-2.5 font-bold text-zinc-950">{formatRupees(b.total_amount)}</td>
                              <td className="p-2.5">
                                <span className="text-emerald-700 font-semibold">{formatRupees(b.paid_amount)}</span> /{' '}
                                <span className="text-rose-700 font-semibold">
                                  {formatRupees(Math.max(0, b.total_amount - b.paid_amount))}
                                </span>
                              </td>
                              <td className="p-2.5 uppercase font-semibold text-[11px]">{String(b.status).replace('_', ' ')}</td>
                              <td className="p-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => openBillPreview(b.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 text-[11px] font-semibold cursor-pointer"
                                >
                                  <Receipt className="w-3 h-3" /> Generate Bill
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}

              {/* 3. MULTI-STORE LEADERBOARD, PERFORMANCE MATRIX & TRENDS */}
              {selectedStoreId === 'all' && (
                <>
                  {/* Top Performing Branches Leaderboard */}
                  <div className="bg-white border border-amber-200/70 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                        <Trophy className="w-4 h-4 text-amber-500" /> Branch Performance Leaderboard
                      </h2>
                      <span className="text-[11px] text-zinc-500">
                        {filterType === 'all' ? 'All-time total net revenue across stores' : 'Net revenue in selected period'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {(() => {
                        const ranked = [...periodStoreMetrics].sort((a, b) => Number(b.total_revenue || 0) - Number(a.total_revenue || 0));
                        const maxBranchRev = Math.max(1, ...ranked.map((r) => Number(r.total_revenue || 0)));
                        const totalAllRev = Math.max(1, ranked.reduce((s, r) => s + Number(r.total_revenue || 0), 0));
                        return ranked.map((s, idx) => {
                          const pctShare = Math.round((Number(s.total_revenue || 0) / totalAllRev) * 100);
                          const barPct = Math.max(6, Math.round((Number(s.total_revenue || 0) / maxBranchRev) * 100));
                          const rankColors =
                            idx === 0
                              ? 'bg-gradient-to-br from-amber-300 to-amber-500 text-zinc-950 shadow-xs'
                              : idx === 1
                                ? 'bg-zinc-200 text-zinc-800'
                                : 'bg-zinc-100 text-zinc-600';
                          return (
                            <div
                              key={s.id}
                              onClick={() => setSelectedStoreId(String(s.id))}
                              className={`border rounded-2xl p-3.5 cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-md space-y-2.5 ${idx === 0
                                  ? 'border-amber-300 bg-gradient-to-b from-amber-50/70 to-white'
                                  : 'border-zinc-200 bg-white'
                                }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className={`w-6 h-6 rounded-lg font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 ${rankColors}`}>
                                    #{idx + 1}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="font-bold text-xs text-zinc-950 truncate">
                                      {String(s.name || '').replace(/\s+Studio$/i, '')}
                                    </div>
                                    <div className="text-[10px] font-mono text-zinc-500">
                                      {s.code} • {s.total_orders} orders
                                    </div>
                                  </div>
                                </div>
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 shrink-0">
                                  {pctShare}%
                                </span>
                              </div>
                              <div className="text-lg font-extrabold text-zinc-950">{formatRupees(s.total_revenue)}</div>
                              <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full transition-all ${idx === 0 ? 'bg-gradient-to-r from-amber-400 to-amber-600' : 'bg-zinc-800'}`}
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-zinc-500">
                                <span>Today: {formatRupees(s.today_revenue)}</span>
                                {s.is_active === 1 ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setInspectStoreId(s.id);
                                    }}
                                    className="inline-flex items-center gap-1 font-bold text-amber-800 hover:text-amber-950 hover:underline cursor-pointer"
                                  >
                                    Open Panel <ArrowUpRight className="w-3 h-3" />
                                  </button>
                                ) : (
                                  <span className="font-semibold text-zinc-400">Deactivated</span>
                                )}
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-bold text-sm text-zinc-900">Store-Wise Performance &amp; Workshop Totals</h2>
                      <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showDeactivatedOnDash}
                          onChange={(e) => setShowDeactivatedOnDash(e.target.checked)}
                        />
                        Show Deactivated Stores (Historical)
                      </label>
                    </div>
                    <table className="w-full text-xs">
                      <thead className="bg-zinc-100 text-zinc-600 text-left">
                        <tr>
                          <th className="p-2.5">Store</th>
                          <th className="p-2.5">Orders (Today)</th>
                          <th className="p-2.5">Revenue</th>
                          <th className="p-2.5">Pending / Delayed</th>
                          <th className="p-2.5">
                            Workshop Sent / Dispatched / Recv ({filterType === 'all' ? 'Today' : 'Period'})
                          </th>
                          <th className="p-2.5">Cash / UPI / Card</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {periodStoreMetrics.map((s) => (
                          <tr key={s.id} className={`hover:bg-amber-50/40 ${s.is_active === 0 ? 'opacity-65 bg-zinc-50' : ''}`}>
                            <td className="p-2.5">
                              <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-zinc-900 text-amber-300 mr-1.5">{s.code}</span>
                              <span className="font-semibold text-zinc-900">{String(s.name || '').replace(/\s+Studio$/i, '')}</span>
                              {s.is_active === 0 && (
                                <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-zinc-200 text-zinc-700 font-semibold">
                                  Deactivated
                                </span>
                              )}
                            </td>
                            <td className="p-2.5">
                              <strong>{s.total_orders ?? 0}</strong> ({s.today_orders ?? 0} today)
                            </td>
                            <td className="p-2.5 font-bold text-zinc-950">{formatRupees(s.total_revenue)}</td>
                            <td className="p-2.5">
                              {s.pending_deliveries ?? 0}{' '}
                              {(s.delayed_deliveries ?? 0) > 0 && (
                                <span className="text-rose-700 font-bold">({s.delayed_deliveries} delayed)</span>
                              )}
                            </td>
                            <td className="p-2.5 font-mono">
                              Sent: <strong>{s.sent_to_workshop_today ?? 0}</strong> | Disp: <strong>{s.dispatched_back_today ?? 0}</strong> | Recv:{' '}
                              <strong>{s.received_at_store_today ?? 0}</strong>
                            </td>
                            <td className="p-2.5">
                              {formatRupees(s.collection?.cash)} / {formatRupees(s.collection?.upi)} / {formatRupees(s.collection?.card)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="font-bold text-sm text-zinc-900">Branch Revenue vs Collection Bar Graph</h2>
                          <p className="text-[11px] text-zinc-500">Booked revenue compared with Cash / UPI / Card collections</p>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] font-semibold">
                          <span className="inline-flex items-center gap-1.5 text-zinc-700">
                            <span className="w-2.5 h-2.5 rounded-xs bg-zinc-900" /> Revenue
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-emerald-700">
                            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" /> Collected
                          </span>
                        </div>
                      </div>
                      {(() => {
                        const bars = periodStoreMetrics.map((s) => {
                          const rev = Math.max(0, Number(s.total_revenue || 0));
                          const coll =
                            s.collected_amount !== undefined
                              ? Math.max(0, Number(s.collected_amount || 0))
                              : Math.max(
                                  0,
                                  Number(s.collection?.cash || 0) +
                                    Number(s.collection?.upi || 0) +
                                    Number(s.collection?.card || 0)
                                );
                          return {
                            id: s.id,
                            code: s.code,
                            name: String(s.name || '').replace(/\s+Studio$/i, ''),
                            rev,
                            coll,
                            orders: Number(s.total_orders || 0)
                          };
                        });
                        const maxVal = Math.max(1, ...bars.map((b) => Math.max(b.rev, b.coll)));
                        return (
                          <div className="space-y-3">
                            {bars.map((b) => {
                              const revPct = Math.max(b.rev > 0 ? 5 : 0, Math.round((b.rev / maxVal) * 100));
                              const collPct = Math.max(b.coll > 0 ? 5 : 0, Math.round((b.coll / maxVal) * 100));
                              const ratio = b.rev > 0 ? Math.min(100, Math.round((b.coll / b.rev) * 100)) : 0;
                              return (
                                <div
                                  key={b.id}
                                  onClick={() => setSelectedStoreId(String(b.id))}
                                  className="p-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 hover:bg-amber-50/40 cursor-pointer transition space-y-1.5 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 font-bold text-zinc-900">
                                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 text-amber-300">
                                        {b.code}
                                      </span>
                                      <span>{b.name}</span>
                                      <span className="text-[10px] font-normal text-zinc-500">({b.orders} bills)</span>
                                    </div>
                                    <div className="text-[11px] font-bold">
                                      <span className="text-zinc-950">{formatRupees(b.rev)}</span>
                                      <span className="text-zinc-400 mx-1">/</span>
                                      <span className="text-emerald-700">{formatRupees(b.coll)} ({ratio}%)</span>
                                    </div>
                                  </div>
                                  <div className="space-y-1">
                                    <div className="w-full h-2 bg-zinc-200/70 rounded-full overflow-hidden">
                                      <div
                                        className="h-full bg-gradient-to-r from-zinc-900 via-zinc-700 to-amber-500 rounded-full transition-all duration-300"
                                        style={{ width: `${revPct}%` }}
                                      />
                                    </div>
                                    <div className="w-full h-2 bg-zinc-200/70 rounded-full overflow-hidden">
                                      <div
                                        className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all duration-300"
                                        style={{ width: `${collPct}%` }}
                                      />
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="font-bold text-sm text-zinc-900">Top Counter &amp; Admin Performers</h2>
                        <span className="text-[11px] text-zinc-500">
                          {filterType === 'all' ? 'All-time revenue generated' : 'In selected period'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {(() => {
                          const staffList = storeAnalytics?.staffPerformance || dashboard.staffPerformance || [];
                          const maxEmpRev = Math.max(1, ...staffList.map((x) => Number(x.revenue_generated || 0)));
                          return staffList.slice(0, 6).map((st, idx) => (
                            <div key={st.id} className="border border-zinc-200 rounded-xl p-3 bg-zinc-50/70 hover:bg-amber-50/40 text-xs space-y-1.5 transition">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-zinc-900 truncate">{st.full_name}</span>
                                {idx === 0 && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">#1</span>
                                )}
                              </div>
                              <div className="text-[11px] text-zinc-500">{String(st.store_name || 'All Stores').replace(/\s+Studio$/i, '')}</div>
                              <div className="w-full h-1.5 bg-zinc-200/70 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-zinc-900 to-amber-500"
                                  style={{ width: `${Math.max(4, Math.round((Number(st.revenue_generated || 0) / maxEmpRev) * 100))}%` }}
                                />
                              </div>
                              <div className="flex justify-between font-semibold pt-0.5">
                                <span className="text-zinc-600">{st.bills_created} bills</span>
                                <span className="text-amber-800 font-bold">{formatRupees(st.revenue_generated)}</span>
                              </div>
                            </div>
                          ));
                        })()}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* 4. LIVE STORE & WORKSHOP ACTIVITY FEED */}
              {auditLogs.length > 0 && (
                <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                      <Activity className="w-4 h-4 text-emerald-600" /> Live Store &amp; Workshop Activity Feed
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('approvals')}
                      className="text-xs font-semibold text-amber-800 hover:underline cursor-pointer"
                    >
                      Full Security &amp; Audit Log →
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                    {(() => {
                      let seenBackupExport = false;
                      return auditLogs
                        .filter((al) => {
                          if (al.action_type === 'BACKUP_EXPORTED') {
                            if (seenBackupExport) return false;
                            seenBackupExport = true;
                          }
                          return true;
                        })
                        .slice(0, 6);
                    })().map((al) => (
                      <div key={al.id} className="border border-zinc-200/90 rounded-xl p-2.5 bg-zinc-50/50 flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            {al.store_code && (
                              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-900 text-amber-300">
                                {al.store_code}
                              </span>
                            )}
                            <span className="font-bold text-zinc-800 truncate">{String(al.action_type || '').replace(/_/g, ' ')}</span>
                          </div>
                          <div className="text-[11px] text-zinc-600 truncate">
                            {al.entity_id}{al.new_value ? ` — ${al.new_value}` : ''}
                          </div>
                          <div className="text-[10px] text-zinc-400">
                            {al.user_name || 'System'} • {String(al.created_at || '').slice(11, 16) || String(al.created_at || '').slice(0, 16)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: DAILY REPORTS & IMPORT/EXPORT */}
          {tab === 'reports' && (
            <div className="space-y-4">
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-sm text-zinc-900">Daily Store-Wise Collection &amp; Cash/UPI Reconciliation</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      max={todayIso}
                      value={reportDate}
                      onChange={(e) => setReportDate(e.target.value)}
                      disabled={reportAllDates}
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 text-xs disabled:opacity-50"
                    />
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 bg-zinc-50 border border-zinc-300 rounded-lg px-2.5 py-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={reportAllDates}
                        onChange={(e) => setReportAllDates(e.target.checked)}
                      />
                      All Dates
                    </label>
                    <select
                      value={reportStoreId}
                      onChange={(e) => setReportStoreId(e.target.value)}
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    >
                      <option value="">All Stores (Active &amp; Historical)</option>
                      {stores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name}{s.is_active === 0 ? ' (Deactivated)' : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowImportModal(true)}
                      className="inline-flex items-center gap-1.5 bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 font-semibold px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" /> Import CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportCsv()}
                      className="inline-flex items-center gap-1.5 bg-zinc-900 text-amber-300 font-semibold px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Export Orders CSV
                    </button>
                  </div>
                </div>

                {reports?.summary && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                      <div className="text-[11px] text-emerald-800 font-medium">Cash ({reportDate})</div>
                      <div className="font-bold text-emerald-950">{formatRupees(reports.summary.cashTotal)}</div>
                    </div>
                    <div className="bg-blue-50 border border-blue-200 rounded-xl p-2.5">
                      <div className="text-[11px] text-blue-800 font-medium">UPI ({reportDate})</div>
                      <div className="font-bold text-blue-950">{formatRupees(reports.summary.upiTotal)}</div>
                    </div>
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                      <div className="text-[11px] text-amber-900 font-medium">Card ({reportDate})</div>
                      <div className="font-bold text-zinc-950">{formatRupees(reports.summary.cardTotal)}</div>
                    </div>
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                      <div className="text-[11px] text-rose-800 font-medium">Refunded Out</div>
                      <div className="font-bold text-rose-700">{formatRupees(reports.summary.refundTotal)}</div>
                    </div>
                    <div className="bg-zinc-950 text-white rounded-xl p-2.5 border border-amber-500/30">
                      <div className="text-[11px] text-zinc-400 font-medium">Net Daily Total</div>
                      <div className="font-extrabold text-amber-300">{formatRupees(reports.summary.netCollection)}</div>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-left text-zinc-600">
                      <tr>
                        <th className="p-2">Time</th>
                        <th className="p-2">Store</th>
                        <th className="p-2">Bill</th>
                        <th className="p-2">Staff</th>
                        <th className="p-2">Type</th>
                        <th className="p-2">Mode</th>
                        <th className="p-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {(reports?.transactions || []).map((tx) => (
                        <tr key={tx.id}>
                          <td className="p-2 text-zinc-500">{tx.created_at}</td>
                          <td className="p-2 font-mono font-bold">{tx.store_code}</td>
                          <td className="p-2 font-mono">{tx.bill_number}</td>
                          <td className="p-2">{tx.user_name}</td>
                          <td className="p-2 uppercase">{tx.kind}</td>
                          <td className="p-2 uppercase font-semibold">{tx.mode}</td>
                          <td className={`p-2 text-right font-bold ${tx.kind === 'refund' ? 'text-rose-700' : 'text-zinc-900'}`}>
                            {tx.kind === 'refund' ? '-' : ''}
                            {formatRupees(tx.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Store-Wise Bills / Orders Explorer */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-sm text-zinc-900">
                    Store-Wise Orders ({(reports?.bills || []).length}) —{' '}
                    <span className="font-normal text-zinc-500">{reportAllDates ? 'All Dates' : reportDate}</span>
                  </h2>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={reportSearch}
                      onChange={(e) => setReportSearch(e.target.value)}
                      placeholder="Search bill #, customer, phone..."
                      className="border border-zinc-300 rounded-lg pl-7 pr-3 py-1.5 text-xs w-56"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto max-h-80 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-left text-zinc-600 sticky top-0">
                      <tr>
                        <th className="p-2">Bill</th>
                        <th className="p-2">Store</th>
                        <th className="p-2">Customer</th>
                        <th className="p-2">Delivery</th>
                        <th className="p-2">Status</th>
                        <th className="p-2 text-right">Total</th>
                        <th className="p-2 text-right">Paid</th>
                        <th className="p-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {(reports?.bills || []).map((b) => (
                        <tr key={b.id} className="hover:bg-zinc-50">
                          <td className="p-2 font-mono font-bold">{b.bill_number}</td>
                          <td className="p-2 font-mono">{b.store_code}</td>
                          <td className="p-2">
                            {b.customer_name} <span className="font-mono text-zinc-500">({b.customer_code})</span>
                          </td>
                          <td className="p-2">{b.delivery_date}</td>
                          <td className="p-2 uppercase font-semibold">{b.status}</td>
                          <td className="p-2 text-right font-bold">{formatRupees(b.total_amount)}</td>
                          <td className="p-2 text-right">{formatRupees(b.paid_amount)}</td>
                          <td className="p-2 text-right">
                            <button
                              type="button"
                              onClick={() => openBillPreview(b.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 text-amber-300 text-[11px] font-semibold cursor-pointer"
                            >
                              <Receipt className="w-3 h-3" /> View Bill
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Store Daily Counter Shift Closings History */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-sm text-zinc-900">
                      Store Daily Shift Cash Closings ({shiftClosures.length})
                    </h2>
                    <p className="text-[11px] text-zinc-500">End-of-day counter cash reconciliation submitted by Store Admins</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadShiftClosures().catch(() => {})}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" /> Refresh Closings
                  </button>
                </div>
                <div className="overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-left text-zinc-600 sticky top-0">
                      <tr>
                        <th className="p-2">Date</th>
                        <th className="p-2">Store</th>
                        <th className="p-2">Closed By</th>
                        <th className="p-2 text-right">Bills</th>
                        <th className="p-2 text-right">Expected Cash</th>
                        <th className="p-2 text-right">Actual Cash</th>
                        <th className="p-2 text-right">Variance</th>
                        <th className="p-2 text-right">UPI / Card</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {shiftClosures.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-4 text-center text-zinc-400">
                            No counter shift closures submitted yet.
                          </td>
                        </tr>
                      ) : (
                        shiftClosures.map((sc) => (
                          <tr key={sc.id} className="hover:bg-zinc-50">
                            <td className="p-2 font-mono">{sc.closure_date}</td>
                            <td className="p-2 font-mono font-bold">{sc.store_code}</td>
                            <td className="p-2">{sc.closed_by_name}</td>
                            <td className="p-2 text-right">{sc.bills_count}</td>
                            <td className="p-2 text-right">{formatRupees(sc.expected_cash)}</td>
                            <td className="p-2 text-right font-bold">{formatRupees(sc.actual_cash)}</td>
                            <td className={`p-2 text-right font-bold ${Number(sc.variance) === 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {Number(sc.variance) > 0 ? '+' : ''}
                              {formatRupees(sc.variance)}
                            </td>
                            <td className="p-2 text-right font-mono text-[11px]">
                              {formatRupees(sc.upi_total)} / {formatRupees(sc.card_total)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Multi-Store Customer Directory & Edit */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-sm text-zinc-900">
                      Multi-Store Customer Directory ({customersList.length})
                    </h2>
                    <p className="text-[11px] text-zinc-500">Search customers across branches and update phone/address/home store</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={customerStoreFilter}
                      onChange={(e) => setCustomerStoreFilter(e.target.value)}
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="">All Branches</option>
                      {stores.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2" />
                      <input
                        type="text"
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        placeholder="Search customer, phone, ID..."
                        className="border border-zinc-300 rounded-lg pl-7 pr-3 py-1.5 w-52"
                      />
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-left text-zinc-600 sticky top-0">
                      <tr>
                        <th className="p-2">Customer ID</th>
                        <th className="p-2">Home Store</th>
                        <th className="p-2">Name</th>
                        <th className="p-2">Phone</th>
                        <th className="p-2">Address</th>
                        <th className="p-2 text-right">Orders / Spend</th>
                        <th className="p-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {customersList.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-4 text-center text-zinc-400">
                            No customers match the search filter.
                          </td>
                        </tr>
                      ) : (
                        customersList.map((c) => (
                          <tr key={c.id} className="hover:bg-zinc-50">
                            <td className="p-2 font-mono font-bold text-zinc-900">{c.customer_code}</td>
                            <td className="p-2 font-mono">{c.home_store_code}</td>
                            <td className="p-2 font-semibold">{c.name}</td>
                            <td className="p-2 font-mono">{c.phone}</td>
                            <td className="p-2 text-zinc-600 max-w-xs truncate">{c.address}</td>
                            <td className="p-2 text-right">
                              <strong>{c.order_count}</strong> • {formatRupees(c.total_spend)}
                            </td>
                            <td className="p-2 text-right">
                              <button
                                type="button"
                                onClick={() => setEditCustomerModal({ ...c })}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-semibold cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" /> Edit
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2B: DEDICATED CANCELLATIONS, REFUNDS & PAYMENT LEDGER PAGE */}
          {/* TAB: WORKSHOP LIVE OVERVIEW (Pending, Delayed & Reprocess Summary) */}
          {tab === 'workshop_overview' && (
            <div className="space-y-4">
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                    <Shirt className="w-4 h-4 text-amber-600" /> Central Workshop Live Pipeline
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Real-time view of pending, overdue/delayed, and QC re-process garments across stores
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={workshopFilter.storeId}
                    onChange={(e) => setWorkshopFilter((p) => ({ ...p, storeId: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                  >
                    <option value="all">All Stores</option>
                    {stores.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={workshopFilter.stage}
                    onChange={(e) => setWorkshopFilter((p) => ({ ...p, stage: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                  >
                    <option value="">All Workshop Stages</option>
                    {['billed', 'sent_to_workshop', 'workshop_arrived', 'washing', 'finishing', 'quality_check', 'reprocess', 'dispatched_to_store'].map((st) => (
                      <option key={st} value={st}>
                        {STAGE_LABELS[st] || st}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => loadWorkshopOverview(workshopFilter)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                </div>
              </div>

              {workshopOverview && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {[
                      { label: 'In Workshop Now', val: workshopOverview.summary.totalActiveWorkshop, sub: 'Currently processing', cls: 'border-amber-200 bg-amber-50/70 text-amber-950' },
                      { label: 'Waiting at Counter', val: workshopOverview.summary.waitingAtStore, sub: 'Not yet dispatched', cls: 'border-zinc-200 bg-white text-zinc-950' },
                      { label: 'Active QC Reprocess', val: workshopOverview.summary.activeReprocess, sub: `${workshopOverview.summary.totalEverReprocessed} total flagged`, cls: 'border-rose-200 bg-rose-50/70 text-rose-900' },
                      { label: 'Overdue / Delayed', val: workshopOverview.summary.delayedCount, sub: `${workshopOverview.summary.dueTodayCount} due today`, cls: 'border-rose-300 bg-rose-50 text-rose-950' },
                      { label: 'Completed Today', val: workshopOverview.summary.completedToday, sub: 'Dispatched / Ready / Deliv', cls: 'border-emerald-200 bg-emerald-50/70 text-emerald-900' }
                    ].map((k) => (
                      <div key={k.label} className={`border rounded-2xl p-3.5 shadow-2xs ${k.cls}`}>
                        <div className="text-[11px] font-medium opacity-80">{k.label}</div>
                        <div className="text-2xl font-extrabold mt-1">{k.val}</div>
                        <div className="text-[11px] font-medium mt-0.5 opacity-80">{k.sub}</div>
                      </div>
                    ))}
                  </div>

                  {/* Store-wise Workshop Load Matrix */}
                  <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2.5">
                    <h3 className="font-bold text-sm text-zinc-900">Store-Wise Workshop Load</h3>
                    <table className="w-full text-xs">
                      <thead className="bg-zinc-100 text-zinc-600 text-left">
                        <tr>
                          <th className="p-2.5">Store</th>
                          <th className="p-2.5">Waiting Pickup</th>
                          <th className="p-2.5">In Processing</th>
                          <th className="p-2.5">Reprocess</th>
                          <th className="p-2.5">Ready / Transit</th>
                          <th className="p-2.5">Overdue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {(workshopOverview.storeWorkload || []).map((sw) => (
                          <tr key={sw.store_id}>
                            <td className="p-2.5 font-semibold">
                              <span className="font-mono font-bold text-xs bg-zinc-900 text-amber-300 px-1.5 py-0.5 rounded mr-1.5">{sw.store_code}</span>
                              {sw.store_name}
                            </td>
                            <td className="p-2.5 font-semibold">{sw.waiting_at_store || 0}</td>
                            <td className="p-2.5 font-semibold text-amber-800">{sw.processing || 0}</td>
                            <td className="p-2.5 font-bold text-rose-700">{sw.reprocess || 0}</td>
                            <td className="p-2.5 font-semibold text-emerald-700">{sw.ready_or_transit || 0}</td>
                            <td className="p-2.5">
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${(sw.delayed || 0) > 0 ? 'bg-rose-100 text-rose-800' : 'bg-zinc-100 text-zinc-600'}`}>
                                {sw.delayed || 0}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Overdue Garments + Reprocess Items */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2.5">
                      <h3 className="font-bold text-sm text-rose-800 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" /> Overdue / Delayed Garments ({workshopOverview.delayedItems.length})
                      </h3>
                      {workshopOverview.delayedItems.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4 text-center">No overdue garments — all schedules on track.</p>
                      ) : (
                        <table className="w-full text-xs">
                          <thead className="bg-rose-50 text-rose-900 text-left">
                            <tr>
                              <th className="p-2">Garment</th>
                              <th className="p-2">Store / Bill</th>
                              <th className="p-2">Stage</th>
                              <th className="p-2">Delay</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {workshopOverview.delayedItems.map((it) => (
                              <tr key={it.id}>
                                <td className="p-2">
                                  <div className="font-mono font-bold text-zinc-900">{it.garment_id}</div>
                                  <div className="text-[11px] text-zinc-600">{it.garment_name} ({it.color})</div>
                                </td>
                                <td className="p-2">
                                  <div className="font-semibold">{it.store_code} • {it.bill_number}</div>
                                  <div className="text-[11px] text-zinc-500">{it.customer_name}</div>
                                </td>
                                <td className="p-2 text-[11px] font-semibold">{STAGE_LABELS[it.workflow_stage] || it.workflow_stage}</td>
                                <td className="p-2">
                                  <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[11px]">
                                    +{it.days_overdue}d ({it.delivery_date})
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>

                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2.5">
                      <h3 className="font-bold text-sm text-amber-900 flex items-center gap-1.5">
                        <RefreshCw className="w-4 h-4" /> QC Re-Process Log ({workshopOverview.reprocessItems.length})
                      </h3>
                      {workshopOverview.reprocessItems.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4 text-center">No garments sent for QC re-process.</p>
                      ) : (
                        <table className="w-full text-xs">
                          <thead className="bg-amber-50 text-amber-950 text-left">
                            <tr>
                              <th className="p-2">Garment</th>
                              <th className="p-2">Count</th>
                              <th className="p-2">QC Rejection Note</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {workshopOverview.reprocessItems.map((it) => (
                              <tr key={it.id}>
                                <td className="p-2">
                                  <div className="font-mono font-bold">{it.garment_id}</div>
                                  <div className="text-[11px] text-zinc-500">{it.store_code} • {it.garment_name} • {STAGE_LABELS[it.workflow_stage] || it.workflow_stage}</div>
                                </td>
                                <td className="p-2 font-bold text-rose-700">{it.reprocess_count}x</td>
                                <td className="p-2 text-zinc-700">{it.last_qc_note || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>

                  {/* Filtered Garments Pipeline Table */}
                  <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-bold text-sm text-zinc-900">
                        Active Garments Pipeline ({(workshopOverview.pipelineItems || []).length}) —{' '}
                        <span className="text-amber-800">
                          {workshopFilter.stage ? STAGE_LABELS[workshopFilter.stage] || workshopFilter.stage : 'All Active Stages'}
                        </span>
                      </h3>
                    </div>
                    {(workshopOverview.pipelineItems || []).length === 0 ? (
                      <p className="text-xs text-zinc-500 py-4 text-center">
                        No active garments match the selected store &amp; workshop stage filter.
                      </p>
                    ) : (
                      <table className="w-full text-xs">
                        <thead className="bg-zinc-100 text-zinc-600 text-left">
                          <tr>
                            <th className="p-2">Garment ID</th>
                            <th className="p-2">Garment &amp; Service</th>
                            <th className="p-2">Store / Bill</th>
                            <th className="p-2">Customer</th>
                            <th className="p-2">Delivery</th>
                            <th className="p-2">Stage</th>
                            <th className="p-2 text-right">Bill</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                          {(workshopOverview.pipelineItems || []).map((it) => (
                            <tr key={it.id} className="hover:bg-zinc-50">
                              <td className="p-2 font-mono font-bold text-zinc-900">{it.garment_id}</td>
                              <td className="p-2">
                                <div className="font-semibold">{it.garment_name} ({it.color})</div>
                                <div className="text-[11px] text-zinc-500">{it.service_name}</div>
                              </td>
                              <td className="p-2 font-mono">
                                <span className="font-bold">{it.store_code}</span> • {it.bill_number}
                              </td>
                              <td className="p-2">{it.customer_name}</td>
                              <td className="p-2 font-mono">{it.delivery_date}</td>
                              <td className="p-2">
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 font-semibold text-[11px]">
                                  {STAGE_LABELS[it.workflow_stage] || it.workflow_stage}
                                </span>
                              </td>
                              <td className="p-2 text-right">
                                {it.bill_id && (
                                  <button
                                    type="button"
                                    onClick={() => openBillPreview(it.bill_id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-900 text-amber-300 text-[11px] font-semibold cursor-pointer"
                                  >
                                    <Receipt className="w-3 h-3" /> View
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB: OPERATING EXPENSES & NET PROFIT (P&L) */}
          {tab === 'expenses' && (
            <div className="space-y-4">
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-amber-600" /> Operating Expenses &amp; Net Profit (P&amp;L)
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Track chemicals, rent, rider petrol, staff salaries, utilities and calculate true Net Profit
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={expFilter.storeId}
                      onChange={(e) => setExpFilter((p) => ({ ...p, storeId: e.target.value }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="all">All Stores + HQ</option>
                      <option value="hq">Central HQ / Workshop Only</option>
                      {stores.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={expFilter.category}
                      onChange={(e) => setExpFilter((p) => ({ ...p, category: e.target.value }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white capitalize"
                    >
                      <option value="">All Categories</option>
                      {['chemical', 'rent', 'petrol', 'salary', 'utilities', 'maintenance', 'packaging', 'other'].map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <select
                      value={expFilter.filterType}
                      onChange={(e) => setExpFilter((p) => ({ ...p, filterType: e.target.value }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="all">All Time</option>
                      <option value="date">Date</option>
                      <option value="month">Monthly</option>
                      <option value="year">Yearly</option>
                      <option value="custom">Custom Range</option>
                    </select>
                    {expFilter.filterType === 'date' && (
                      <DateDropdownGroup value={expFilter.date} onChange={(v) => setExpFilter((p) => ({ ...p, date: v }))} showDay showMonth />
                    )}
                    {expFilter.filterType === 'month' && (
                      <DateDropdownGroup value={expFilter.month} onChange={(v) => setExpFilter((p) => ({ ...p, month: v }))} showDay={false} showMonth />
                    )}
                    {expFilter.filterType === 'year' && (
                      <DateDropdownGroup value={expFilter.year} onChange={(v) => setExpFilter((p) => ({ ...p, year: v }))} showDay={false} showMonth={false} />
                    )}
                    {expFilter.filterType === 'custom' && (
                      <div className="flex flex-wrap gap-1.5 items-center">
                        <DateDropdownGroup label="From:" value={expFilter.from} onChange={(v) => setExpFilter((p) => ({ ...p, from: v }))} showDay showMonth />
                        <DateDropdownGroup label="To:" value={expFilter.to} onChange={(v) => setExpFilter((p) => ({ ...p, to: v }))} showDay showMonth />
                      </div>
                    )}
                  </div>
                </div>

                {expensesData?.profitSummary && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                      <div className="text-[11px] text-zinc-500">Billed Sales Revenue</div>
                      <div className="text-lg font-extrabold text-zinc-950">{formatRupees(expensesData.profitSummary.billedRevenue)}</div>
                      <div className="text-[11px] text-zinc-500">{expensesData.profitSummary.billsCount} active bills</div>
                    </div>
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                      <div className="text-[11px] text-blue-800">Net Cash + UPI Collected</div>
                      <div className="text-lg font-extrabold text-blue-950">{formatRupees(expensesData.profitSummary.collectedRevenue)}</div>
                      <div className="text-[11px] text-blue-700">Refunds: {formatRupees(expensesData.profitSummary.refunds)}</div>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                      <div className="text-[11px] text-rose-800">Total Operating Expenses</div>
                      <div className="text-lg font-extrabold text-rose-900">{formatRupees(expensesData.profitSummary.totalExpenses)}</div>
                      <div className="text-[11px] text-rose-700">
                        {expensesData.profitSummary.filteredCategory
                          ? `${expensesData.profitSummary.filteredCategory}: ${formatRupees(expensesData.profitSummary.filteredExpenses)} (${(expensesData.expenses || []).length})`
                          : `${(expensesData.expenses || []).length} vouchers`}
                      </div>
                    </div>
                    <div className={`rounded-xl border p-3 ${expensesData.profitSummary.netProfitBilled >= 0 ? 'border-emerald-300 bg-emerald-50 text-emerald-950' : 'border-rose-300 bg-rose-50 text-rose-950'}`}>
                      <div className="text-[11px] font-medium">Net Profit (Accrual)</div>
                      <div className="text-lg font-extrabold">{formatRupees(expensesData.profitSummary.netProfitBilled)}</div>
                      <div className="text-[11px] font-semibold">Margin: {expensesData.profitSummary.profitMarginPercent}%</div>
                    </div>
                    <div className="rounded-xl border border-amber-500/40 bg-zinc-950 text-white p-3">
                      <div className="text-[11px] text-zinc-400">Net Cash Surplus</div>
                      <div className="text-lg font-extrabold text-amber-300">{formatRupees(expensesData.profitSummary.netProfitCash)}</div>
                      <div className="text-[11px] text-zinc-400">Collected - Expenses</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Add Expense Form + Category Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <form onSubmit={handleAddExpense} className="lg:col-span-2 bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3 text-xs">
                  <h3 className="font-bold text-sm text-zinc-900">Record New Expense Voucher</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="font-semibold text-zinc-700">Branch / Center</label>
                      <select
                        value={newExpense.storeId}
                        onChange={(e) => setNewExpense((p) => ({ ...p, storeId: e.target.value }))}
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                      >
                        <option value="">Central HQ / Workshop</option>
                        {activeStores.map((s) => (
                          <option key={s.id} value={String(s.id)}>
                            {s.code} — {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-700">Category *</label>
                      <select
                        value={newExpense.category}
                        onChange={(e) => setNewExpense((p) => ({ ...p, category: e.target.value }))}
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white capitalize"
                      >
                        {['chemical', 'rent', 'petrol', 'salary', 'utilities', 'maintenance', 'packaging', 'other'].map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-700">Expense Date *</label>
                      <input
                        type="date"
                        required
                        max={todayIso}
                        value={newExpense.expenseDate}
                        onChange={(e) => setNewExpense((p) => ({ ...p, expenseDate: e.target.value }))}
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="font-semibold text-zinc-700">Expense Title / Particulars *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Perchloroethylene drum 50L / Shop Rent / Delivery bike petrol"
                        value={newExpense.title}
                        onChange={(e) => setNewExpense((p) => ({ ...p, title: e.target.value }))}
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-700">Amount (₹) *</label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        placeholder="e.g. 2500"
                        value={newExpense.amount}
                        onChange={(e) => setNewExpense((p) => ({ ...p, amount: e.target.value }))}
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 font-bold"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-700">Payment Mode</label>
                      <select
                        value={newExpense.paymentMode}
                        onChange={(e) => setNewExpense((p) => ({ ...p, paymentMode: e.target.value }))}
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                      >
                        <option value="cash">Cash</option>
                        <option value="upi">UPI</option>
                        <option value="bank_transfer">Bank Transfer</option>
                        <option value="card">Card</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2 flex items-end gap-2">
                      <div className="flex-1">
                        <label className="font-semibold text-zinc-700">Notes (Optional)</label>
                        <input
                          type="text"
                          placeholder="Invoice / Vendor name"
                          value={newExpense.notes}
                          onChange={(e) => setNewExpense((p) => ({ ...p, notes: e.target.value }))}
                          className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-bold cursor-pointer shrink-0"
                      >
                        + Add Expense
                      </button>
                    </div>
                  </div>
                </form>

                <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-2.5 text-xs">
                  <h3 className="font-bold text-sm text-zinc-900">Category Split</h3>
                  {(expensesData?.categoryBreakdown || []).length === 0 ? (
                    <p className="text-zinc-500 py-4 text-center">No expenses recorded in this period.</p>
                  ) : (
                    <div className="space-y-2">
                      {expensesData.categoryBreakdown.map((cb) => {
                        const pct =
                          expensesData.profitSummary.totalExpenses > 0
                            ? Math.round((cb.total / expensesData.profitSummary.totalExpenses) * 100)
                            : 0;
                        return (
                          <div key={cb.category} className="space-y-1">
                            <div className="flex justify-between font-semibold capitalize">
                              <span>
                                {cb.category} ({cb.count})
                              </span>
                              <span>
                                {formatRupees(cb.total)} ({pct}%)
                              </span>
                            </div>
                            <div className="w-full h-2 bg-zinc-100 rounded-full overflow-hidden">
                              <div className="h-full bg-rose-500" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Expense Vouchers List */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2.5">
                <h3 className="font-bold text-sm text-zinc-900">Expense Vouchers ({(expensesData?.expenses || []).length})</h3>
                <table className="w-full text-xs">
                  <thead className="bg-zinc-100 text-zinc-600 text-left">
                    <tr>
                      <th className="p-2.5">Date</th>
                      <th className="p-2.5">Store / HQ</th>
                      <th className="p-2.5">Category</th>
                      <th className="p-2.5">Particulars</th>
                      <th className="p-2.5">Mode</th>
                      <th className="p-2.5 text-right">Amount</th>
                      <th className="p-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {(expensesData?.expenses || []).length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-5 text-center text-zinc-400">
                          No expense entries match the selected filter.
                        </td>
                      </tr>
                    ) : (
                      expensesData.expenses.map((ex) => (
                        <tr key={ex.id} className="hover:bg-zinc-50">
                          <td className="p-2.5 font-mono">{ex.expense_date}</td>
                          <td className="p-2.5 font-semibold">{ex.store_code || 'Central HQ'}</td>
                          <td className="p-2.5">
                            <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-800 uppercase text-[10px] font-bold">
                              {ex.category}
                            </span>
                          </td>
                          <td className="p-2.5">
                            <div className="font-semibold text-zinc-900">{ex.title}</div>
                            {ex.notes && <div className="text-[11px] text-zinc-500">{ex.notes}</div>}
                          </td>
                          <td className="p-2.5 uppercase font-mono text-[11px]">{ex.payment_mode}</td>
                          <td className="p-2.5 text-right font-bold text-rose-700">{formatRupees(ex.amount)}</td>
                          <td className="p-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteExpense(ex)}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                              title="Delete Expense"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB: GST & TAX REGISTER REPORT */}
          {tab === 'gst_report' && (
            <div className="space-y-4">
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                      <IndianRupee className="w-4 h-4 text-amber-600" /> Monthly GST Register &amp; Tax Breakup
                    </h2>
                    {gstData?.config && (
                      <div className="text-xs text-zinc-600 mt-0.5 flex flex-wrap items-center gap-2">
                        <span>
                          <strong>{gstData.config.businessName}</strong>
                        </span>
                        <span>•</span>
                        <span>
                          GSTIN: <strong className="font-mono text-zinc-900">{gstData.config.gstin || 'Not Set'}</strong>
                        </span>
                        <span>•</span>
                        <span>
                          Rate: <strong>{gstData.config.gstRatePercent}%</strong> ({gstData.config.gstInclusive ? 'Tax Inclusive' : 'Tax Exclusive'})
                        </span>
                        <button
                          type="button"
                          onClick={() => setTab('business_rules')}
                          className="text-amber-800 font-semibold hover:underline cursor-pointer"
                        >
                          Edit GSTIN / Rate →
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={gstFilter.storeId}
                      onChange={(e) => setGstFilter((p) => ({ ...p, storeId: e.target.value }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="all">All Stores</option>
                      {stores.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={gstFilter.filterType}
                      onChange={(e) => setGstFilter((p) => ({ ...p, filterType: e.target.value }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="month">Monthly</option>
                      <option value="date">Date</option>
                      <option value="year">Yearly</option>
                      <option value="custom">Custom Range</option>
                      <option value="all">All Time</option>
                    </select>
                    {gstFilter.filterType === 'date' && (
                      <DateDropdownGroup value={gstFilter.date} onChange={(v) => setGstFilter((p) => ({ ...p, date: v }))} showDay showMonth />
                    )}
                    {gstFilter.filterType === 'month' && (
                      <DateDropdownGroup value={gstFilter.month} onChange={(v) => setGstFilter((p) => ({ ...p, month: v }))} showDay={false} showMonth />
                    )}
                    {gstFilter.filterType === 'year' && (
                      <DateDropdownGroup value={gstFilter.year} onChange={(v) => setGstFilter((p) => ({ ...p, year: v }))} showDay={false} showMonth={false} />
                    )}
                    {gstFilter.filterType === 'custom' && (
                      <div className="flex flex-wrap gap-1.5 items-center">
                        <DateDropdownGroup label="From:" value={gstFilter.from} onChange={(v) => setGstFilter((p) => ({ ...p, from: v }))} showDay showMonth />
                        <DateDropdownGroup label="To:" value={gstFilter.to} onChange={(v) => setGstFilter((p) => ({ ...p, to: v }))} showDay showMonth />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleExportGstCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Download GST CSV
                    </button>
                  </div>
                </div>

                {gstData?.summary && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                      <div className="text-[11px] text-zinc-500">Taxable Value ({gstData.summary.invoiceCount} Bills)</div>
                      <div className="text-lg font-extrabold text-zinc-950">{formatRupees(gstData.summary.taxableValue)}</div>
                    </div>
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                      <div className="text-[11px] text-blue-800">CGST ({gstData.config.gstRatePercent / 2}%)</div>
                      <div className="text-lg font-extrabold text-blue-950">{formatRupees(gstData.summary.cgstTotal)}</div>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                      <div className="text-[11px] text-emerald-800">SGST ({gstData.config.gstRatePercent / 2}%)</div>
                      <div className="text-lg font-extrabold text-emerald-950">{formatRupees(gstData.summary.sgstTotal)}</div>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                      <div className="text-[11px] text-amber-900">Total GST Output</div>
                      <div className="text-lg font-extrabold text-zinc-950">{formatRupees(gstData.summary.totalGst)}</div>
                    </div>
                    <div className="rounded-xl border border-amber-500/40 bg-zinc-950 text-white p-3">
                      <div className="text-[11px] text-zinc-400">Invoice Gross Total</div>
                      <div className="text-lg font-extrabold text-amber-300">{formatRupees(gstData.summary.invoiceValue)}</div>
                      <div className="text-[10px] text-zinc-400">
                        Cancelled/Credit Notes: {gstData.summary.creditNotesCount} ({formatRupees(gstData.summary.creditNotesValue)})
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {gstData && (
                <>
                  <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2.5">
                    <h3 className="font-bold text-sm text-zinc-900">Store-Wise GST Summary</h3>
                    <table className="w-full text-xs">
                      <thead className="bg-zinc-100 text-zinc-600 text-left">
                        <tr>
                          <th className="p-2.5">Store</th>
                          <th className="p-2.5">Invoices</th>
                          <th className="p-2.5 text-right">Taxable Value</th>
                          <th className="p-2.5 text-right">CGST</th>
                          <th className="p-2.5 text-right">SGST</th>
                          <th className="p-2.5 text-right">Total GST</th>
                          <th className="p-2.5 text-right">Invoice Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {(gstData.storeBreakdown || []).length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-4 text-center text-zinc-400">
                              No taxable invoices in this period.
                            </td>
                          </tr>
                        ) : (
                          gstData.storeBreakdown.map((sb) => (
                            <tr key={sb.store_id}>
                              <td className="p-2.5 font-semibold">
                                <span className="font-mono font-bold text-xs bg-zinc-900 text-amber-300 px-1.5 py-0.5 rounded mr-1.5">{sb.store_code}</span>
                                {sb.store_name}
                              </td>
                              <td className="p-2.5">{sb.invoices}</td>
                              <td className="p-2.5 text-right">{formatRupees(sb.taxableValue)}</td>
                              <td className="p-2.5 text-right">{formatRupees(sb.cgst)}</td>
                              <td className="p-2.5 text-right">{formatRupees(sb.sgst)}</td>
                              <td className="p-2.5 text-right font-bold text-amber-900">{formatRupees(sb.totalGst)}</td>
                              <td className="p-2.5 text-right font-bold">{formatRupees(sb.invoiceValue)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2.5">
                    <h3 className="font-bold text-sm text-zinc-900">Invoice Tax Register ({gstData.invoices.length})</h3>
                    <table className="w-full text-xs">
                      <thead className="bg-zinc-100 text-zinc-600 text-left">
                        <tr>
                          <th className="p-2">Date</th>
                          <th className="p-2">Bill #</th>
                          <th className="p-2">Store</th>
                          <th className="p-2">Customer</th>
                          <th className="p-2 text-right">Taxable</th>
                          <th className="p-2 text-right">CGST</th>
                          <th className="p-2 text-right">SGST</th>
                          <th className="p-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {gstData.invoices.slice(0, 100).map((inv) => (
                          <tr key={inv.id} className="hover:bg-zinc-50">
                            <td className="p-2 font-mono">{inv.invoice_date}</td>
                            <td className="p-2 font-mono font-bold">{inv.bill_number}</td>
                            <td className="p-2 font-mono">{inv.store_code}</td>
                            <td className="p-2">{inv.customer_name}</td>
                            <td className="p-2 text-right">{formatRupees(inv.taxable_value)}</td>
                            <td className="p-2 text-right">{formatRupees(inv.cgst_amount)}</td>
                            <td className="p-2 text-right">{formatRupees(inv.sgst_amount)}</td>
                            <td className="p-2 text-right font-bold">{formatRupees(inv.invoice_total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'cancellations' && (
            <CancellationRefundDrawer
              open
              asPage
              data={cancellationsData}
              onReview={handleReviewCancellation}
              onPreviewBill={openBillPreview}
            />
          )}

          {/* TAB 3: SECURITY & AUDIT LOG */}
          {tab === 'approvals' && (
            <div className="space-y-4">
              {/* Password Reset Queue */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs">
                <h2 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-600" /> Employee Password Reset Requests
                </h2>
                {securityLogs.resetRequests.length === 0 ? (
                  <p className="text-xs text-zinc-500">No password reset requests.</p>
                ) : (
                  <div className="space-y-2">
                    {securityLogs.resetRequests.map((pr) => (
                      <div key={pr.id} className="border border-zinc-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold">{pr.full_name}</span>
                            <span className="font-mono text-zinc-500">@{pr.username}</span>
                            <span className="px-2 py-0.5 rounded bg-zinc-100 font-mono">{pr.role}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full font-semibold ${pr.status === 'pending'
                                  ? 'bg-amber-100 text-amber-900'
                                  : pr.status === 'issued'
                                    ? 'bg-blue-100 text-blue-900'
                                    : 'bg-zinc-200 text-zinc-700'
                                }`}
                            >
                              {pr.status}
                            </span>
                          </div>
                          <div className="text-zinc-500 mt-0.5">
                            Requested: {pr.created_at} {pr.requested_note ? `• Note: ${pr.requested_note}` : ''}
                          </div>
                        </div>
                        {(pr.status === 'pending' || pr.status === 'issued') && (
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => handleQuickIssueCode(pr.user_id, pr.username)}
                              className="px-3 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                            >
                              Issue One-Time Reset Code
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDismissResetRequest(pr.id)}
                              className="px-2.5 py-1.5 rounded-lg border border-zinc-300 text-zinc-700 hover:bg-zinc-100 font-semibold cursor-pointer"
                            >
                              Dismiss
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Login & Security Activity */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs">
                <h2 className="font-bold text-sm text-zinc-900">Login Activity &amp; Failed Attempt Monitoring</h2>
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-left text-zinc-600 sticky top-0">
                      <tr>
                        <th className="p-2">Time</th>
                        <th className="p-2">Username</th>
                        <th className="p-2">Event</th>
                        <th className="p-2">Detail</th>
                        <th className="p-2">IP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {securityLogs.loginActivity.map((la) => (
                        <tr key={la.id}>
                          <td className="p-2 text-zinc-500">{la.created_at}</td>
                          <td className="p-2 font-mono font-semibold">{la.username}</td>
                          <td className="p-2">
                            <span
                              className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold ${la.event_type === 'login_success'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : la.event_type === 'login_locked' || la.event_type === 'login_failed'
                                    ? 'bg-rose-100 text-rose-900'
                                    : 'bg-zinc-100 text-zinc-700'
                                }`}
                            >
                              {la.event_type}
                            </span>
                          </td>
                          <td className="p-2 text-zinc-700">{la.detail}</td>
                          <td className="p-2 font-mono text-zinc-500">{la.ip_address || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Operational Audit Log */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-sm text-zinc-900">Full Operational Audit Log</h2>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter logs by action, entity, user..."
                      className="border border-zinc-300 rounded-lg pl-7 pr-3 py-1.5 text-xs w-60"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto max-h-80 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-left text-zinc-600 sticky top-0">
                      <tr>
                        <th className="p-2">Time</th>
                        <th className="p-2">Store</th>
                        <th className="p-2">User</th>
                        <th className="p-2">Action</th>
                        <th className="p-2">Entity</th>
                        <th className="p-2">Change</th>
                        <th className="p-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {auditLogs
                        .filter((al) => {
                          const q = auditSearch.trim().toLowerCase();
                          if (!q) return true;
                          return [al.store_code, al.user_name, al.action_type, al.entity_id, al.new_value, al.reason].some((v) =>
                            String(v || '').toLowerCase().includes(q)
                          );
                        })
                        .map((al) => (
                        <tr key={al.id}>
                          <td className="p-2 text-zinc-500">{al.created_at}</td>
                          <td className="p-2 font-mono">{al.store_code || 'GLOBAL'}</td>
                          <td className="p-2">{al.user_name || 'System'}</td>
                          <td className="p-2 font-mono font-semibold text-amber-900">{al.action_type}</td>
                          <td className="p-2 font-mono">{al.entity_id}</td>
                          <td className="p-2">
                            {al.old_value ? `${al.old_value} → ` : ''}
                            <strong>{al.new_value}</strong>
                          </td>
                          <td className="p-2 text-zinc-600">{al.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4E: FEEDBACK CENTER (Customer, Product, Garment, Delivery & Workshop) */}
          {tab === 'feedback' && (
            <FeedbackHub
              mode="super_admin"
              stores={stores}
              onDataChanged={loadAll}
              onPreviewBill={openBillPreview}
            />
          )}

          {/* TAB: BACKUP & RESTORE */}
          {tab === 'json_backup' && (
            <div className="max-w-4xl space-y-4">
              <div className="bg-white border border-zinc-200 rounded-2xl p-5 shadow-2xs space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-zinc-950 text-amber-400 flex items-center justify-center">
                      <Database className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="font-bold text-base text-zinc-950">Backup &amp; Database Restore</h2>
                      <p className="text-zinc-500">
                        Download complete multi-store data snapshot or restore from a saved backup file
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={loadAll}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh Counts
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 space-y-3">
                    <div className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                      <Download className="w-4 h-4 text-amber-700" /> Export Full Backup
                    </div>
                    <p className="text-zinc-600 leading-relaxed">
                      Saves all stores, customers, bills, garment tags, payments, riders, shift closures, expenses, feedbacks, and settings into one portable backup file.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleExportBackup}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-bold cursor-pointer shadow-xs"
                      >
                        <Database className="w-4 h-4" /> Download Full Backup
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportCsv({ allDates: true, allStores: true })}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-800 font-semibold cursor-pointer"
                      >
                        <FileSpreadsheet className="w-4 h-4" /> Export Orders CSV
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
                    <div className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                      <Upload className="w-4 h-4 text-emerald-700" /> Restore From Backup
                    </div>
                    <p className="text-zinc-600 leading-relaxed">
                      Upload a previously exported backup file to restore all store records atomically. Your active login session and passwords stay preserved.
                    </p>
                    <div className="pt-1">
                      <label className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer shadow-xs">
                        <Upload className="w-4 h-4" /> Choose Backup File
                        <input type="file" accept=".json,application/json" onChange={handleSelectRestoreFile} className="hidden" />
                      </label>
                    </div>
                  </div>
                </div>

                {systemStatus?.counts && (
                  <div className="space-y-2 pt-1">
                    <div className="font-bold text-zinc-800">
                      Current Database Snapshot ({systemStatus.runtime || 'local-node-sqlite'})
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                      {[
                        ['Active Stores', `${systemStatus.counts.activeStores}/${systemStatus.counts.stores}`],
                        ['Employees', systemStatus.counts.users],
                        ['Customers', systemStatus.counts.customers],
                        ['Bills / Orders', systemStatus.counts.bills],
                        ['Garments', systemStatus.counts.garmentItems],
                        ['Expenses', systemStatus.counts.expenses ?? 0],
                        ['Active Riders', systemStatus.counts.riders ?? ridersList.filter((r) => r.is_active).length],
                        ['Shift Closures', systemStatus.counts.shiftClosures ?? 0],
                        ['Services', systemStatus.counts.services],
                        ['Catalog Items', systemStatus.counts.catalogItems],
                        ['Feedbacks', systemStatus.counts.feedbacks],
                        ['Audit Events', systemStatus.counts.auditLogs]
                      ].map(([lbl, val]) => (
                        <div key={lbl} className="bg-zinc-50 border border-zinc-200 rounded-xl p-2.5">
                          <div className="text-[11px] text-zinc-500">{lbl}</div>
                          <div className="text-base font-extrabold text-zinc-950">{val}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: SETTINGS (Owner Account, Security & Roles/Permissions) */}
          {tab === 'owner_settings' && (
            <div className="max-w-4xl space-y-4">
              <div className="bg-white border border-zinc-200 rounded-2xl p-5 shadow-2xs space-y-4">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-zinc-950 text-amber-400 flex items-center justify-center">
                      <Settings className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="font-bold text-base text-zinc-950">{user.full_name}</h2>
                      <div className="text-xs font-mono uppercase text-amber-700 font-semibold">
                        {user.role.replace('_', ' ')} • {user.username}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                    Active Owner
                  </span>
                </div>

                <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3.5 space-y-2 text-xs">
                  <div className="font-bold text-zinc-900 flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-amber-600" /> Account Security
                  </div>
                  <p className="text-zinc-600">Update your Super Admin login password.</p>
                  {onOpenChangePassword && (
                    <button
                      type="button"
                      onClick={onOpenChangePassword}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" /> Change Password
                    </button>
                  )}
                </div>
              </div>

              {/* Backend Health & System Status Diagnostics */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-5 shadow-2xs space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                      <Database className="w-4 h-4 text-amber-600" /> Backend &amp; Database Status
                    </h3>
                    <p className="text-zinc-500 mt-0.5">
                      Runtime: <strong className="font-mono text-zinc-800">{systemStatus?.runtime || 'local-node-sqlite'}</strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={loadAll}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 font-semibold cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Refresh Status
                    </button>
                    <button
                      type="button"
                      onClick={handleExportBackup}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                    >
                      <Database className="w-3.5 h-3.5" /> Download Full Backup
                    </button>
                    <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer">
                      <Upload className="w-3.5 h-3.5" /> Restore Backup
                      <input type="file" accept=".json,application/json" onChange={handleSelectRestoreFile} className="hidden" />
                    </label>
                  </div>
                </div>
                {systemStatus?.counts && (
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                    {[
                      ['Active Stores', `${systemStatus.counts.activeStores}/${systemStatus.counts.stores}`],
                      ['Employees', systemStatus.counts.users],
                      ['Active Sessions', systemStatus.counts.activeSessions],
                      ['Customers', systemStatus.counts.customers],
                      ['Bills / Orders', systemStatus.counts.bills],
                      ['Garments', systemStatus.counts.garmentItems],
                      ['Services', systemStatus.counts.services],
                      ['Catalog Items', systemStatus.counts.catalogItems],
                      ['Active Riders', systemStatus.counts.riders ?? ridersList.filter((r) => r.is_active).length],
                      ['Expenses', systemStatus.counts.expenses ?? 0],
                      ['Feedbacks', systemStatus.counts.feedbacks],
                      ['Audit Events', systemStatus.counts.auditLogs]
                    ].map(([lbl, val]) => (
                      <div key={lbl} className="bg-zinc-50 border border-zinc-200 rounded-xl p-2.5">
                        <div className="text-[11px] text-zinc-500">{lbl}</div>
                        <div className="text-base font-extrabold text-zinc-950">{val}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Roles & Permissions */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-5 shadow-2xs space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
                  <div>
                    <h3 className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-600" /> Roles &amp; Permissions
                    </h3>
                    <p className="text-zinc-500 mt-0.5">
                      Role-based access control enforced across Owner, Store Counter, and Workshop workspaces.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('employees')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" /> Manage Employee Roles →
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    {
                      role: 'super_admin',
                      title: 'Super Admin (Owner)',
                      badge: 'bg-zinc-950 text-amber-300',
                      count: usersList.filter((u) => u.role === 'super_admin' && u.is_active === 1).length,
                      perms: [
                        'All-Stores & Store-Wise Analytics (Gross, Net, Garments)',
                        'Create / Edit / Deactivate Stores & Employee Accounts',
                        'Approve / Reject Bill Cancellations & Refunds',
                        'Reset Employee Passwords & View Security/Audit Logs',
                        'Configure Discount Limits, Pricing & WhatsApp Templates'
                      ]
                    },
                    {
                      role: 'store_admin',
                      title: 'Store Admin',
                      badge: 'bg-amber-100 text-amber-950',
                      count: usersList.filter((u) => u.role === 'store_admin' && u.is_active === 1).length,
                      perms: [
                        'Customer Intake & Mandatory Address Registration',
                        'Billing, Tag Printing & Mandatory Tag Gatekeeper Scan',
                        `Apply Discount (Up to ${settingsData?.settings?.max_discount_percent || 15}% limit)`,
                        'Increase-Only Price Rule (Decreases blocked & logged)',
                        'Workshop Dispatch, Store Receive & Evening Delivery'
                      ]
                    },
                    {
                      role: 'workshop',
                      title: 'Workshop Staff',
                      badge: 'bg-blue-100 text-blue-900',
                      count: usersList.filter((u) => u.role === 'workshop' && u.is_active === 1).length,
                      perms: [
                        'Scan Incoming Garment QR Tags from All Stores',
                        'Update Stages: Arrived, Washing, Finishing, QC',
                        'Mark Stain / QC Re-process',
                        'Dispatch Finished Garments Back to Origin Store',
                        'Restricted from Store Billing & Financial Reports'
                      ]
                    }
                  ].map((r) => (
                    <div key={r.role} className="border border-zinc-200 rounded-xl p-3.5 bg-zinc-50/70 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-bold px-2.5 py-1 rounded-lg text-[11px] ${r.badge}`}>{r.title}</span>
                        <span className="text-[11px] font-semibold text-zinc-500">{r.count} active</span>
                      </div>
                      <ul className="space-y-1.5 text-[11px] text-zinc-700">
                        {r.perms.map((p) => (
                          <li key={p} className="flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{p}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>

              {/* Delivery Riders Shortcut (Managed inside Stores Management) */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-amber-600 shrink-0" />
                  <div>
                    <div className="font-bold text-zinc-900">
                      In-House Delivery Riders ({ridersList.filter((r) => r.is_active).length} Active / {ridersList.length} Total)
                    </div>
                    <div className="text-zinc-500">Add, activate/deactivate, or remove riders branch-wise</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('stores_mgmt')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold cursor-pointer"
                >
                  <Truck className="w-3.5 h-3.5" /> Manage Riders in Stores →
                </button>
              </div>
            </div>
          )}

          {/* TAB 4A: STORES MANAGEMENT */}
          {tab === 'stores_mgmt' && settingsData && (
            <div className="max-w-5xl">
              {/* Dynamic Stores Management (Unlimited Stores + Linked Store Login ID) */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs text-xs">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                    <Store className="w-4 h-4 text-amber-600" /> Stores Management ({activeStores.length} Active / {stores.length} Total)
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowMgmtAddStore((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold cursor-pointer"
                  >
                    {showMgmtAddStore ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    {showMgmtAddStore ? 'Cancel' : 'Add Store'}
                  </button>
                </div>

                {showMgmtAddStore && (
                  <form
                    onSubmit={async (e) => {
                      await handleCreateStore(e);
                      setShowMgmtAddStore(false);
                    }}
                    className="grid grid-cols-12 gap-2 bg-zinc-50 p-3 rounded-xl border border-zinc-200"
                  >
                    <input
                      type="text"
                      placeholder="Code (e.g. MUM) *"
                      value={newStore.code}
                      onChange={(e) => setNewStore((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                      className="col-span-4 sm:col-span-2 font-mono font-bold uppercase border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                      required
                    />
                    <input
                      type="text"
                      placeholder="Store Name *"
                      value={newStore.name}
                      onChange={(e) => setNewStore((p) => ({ ...p, name: e.target.value }))}
                      className="col-span-8 sm:col-span-3 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                      required
                    />
                    <input
                      type="text"
                      placeholder="Login ID (Auto e.g. mum105)"
                      value={newStore.loginUsername}
                      onChange={(e) =>
                        setNewStore((p) => ({
                          ...p,
                          loginUsername: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '')
                        }))
                      }
                      title="Leave blank to auto-create Login ID, or enter custom ID"
                      className="col-span-6 sm:col-span-3 font-mono border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Address"
                      value={newStore.address}
                      onChange={(e) => setNewStore((p) => ({ ...p, address: e.target.value }))}
                      className="col-span-6 sm:col-span-4 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Phone"
                      value={newStore.phone}
                      onChange={(e) => setNewStore((p) => ({ ...p, phone: e.target.value }))}
                      className="col-span-6 sm:col-span-4 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Password (Default: store123)"
                      value={newStore.loginPassword}
                      onChange={(e) => setNewStore((p) => ({ ...p, loginPassword: e.target.value }))}
                      className="col-span-6 sm:col-span-5 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                    />
                    <button
                      type="submit"
                      className="col-span-12 sm:col-span-3 inline-flex items-center justify-center gap-1 bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-bold rounded-lg py-1.5 cursor-pointer"
                    >
                      Save Store &amp; ID
                    </button>
                  </form>
                )}

                <div className="hidden sm:grid grid-cols-12 gap-2 px-2.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                  <div className="col-span-1">Code</div>
                  <div className="col-span-2">Store Name</div>
                  <div className="col-span-2">Store Login ID</div>
                  <div className="col-span-3">Address</div>
                  <div className="col-span-2">Phone</div>
                  <div className="col-span-2 text-right">Actions</div>
                </div>

                <div className="space-y-2.5">
                  {stores.map((s) => (
                    <div
                      key={s.id}
                      className={`grid grid-cols-12 gap-2 items-center border rounded-xl p-2.5 ${s.is_active ? 'border-zinc-200 bg-white' : 'border-zinc-200 bg-zinc-100 opacity-75'
                        }`}
                    >
                      <input
                        type="text"
                        value={s.code}
                        onChange={(e) => setStores((prev) => prev.map((x) => (x.id === s.id ? { ...x, code: e.target.value } : x)))}
                        placeholder="Code"
                        className="col-span-3 sm:col-span-1 font-mono font-bold border border-zinc-300 rounded-lg px-2 py-1.5 uppercase bg-white"
                      />
                      <input
                        type="text"
                        value={s.name}
                        onChange={(e) => setStores((prev) => prev.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))}
                        placeholder="Store Name"
                        className="col-span-9 sm:col-span-2 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white font-semibold"
                      />
                      <input
                        type="text"
                        value={s.store_username || ''}
                        onChange={(e) =>
                          setStores((prev) =>
                            prev.map((x) =>
                              x.id === s.id
                                ? { ...x, store_username: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '') }
                                : x
                            )
                          )
                        }
                        placeholder="Store Login ID"
                        title="Store Login Username (editable — auto-created or custom)"
                        className="col-span-6 sm:col-span-2 font-mono font-semibold text-amber-900 border border-amber-300 bg-amber-50/40 rounded-lg px-2 py-1.5"
                      />
                      <input
                        type="text"
                        value={s.address || ''}
                        onChange={(e) => setStores((prev) => prev.map((x) => (x.id === s.id ? { ...x, address: e.target.value } : x)))}
                        placeholder="Address"
                        className="col-span-6 sm:col-span-3 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                      />
                      <input
                        type="text"
                        value={s.phone || ''}
                        onChange={(e) => setStores((prev) => prev.map((x) => (x.id === s.id ? { ...x, phone: e.target.value } : x)))}
                        placeholder="Phone"
                        className="col-span-6 sm:col-span-2 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white font-mono"
                      />
                      <div className="col-span-6 sm:col-span-2 flex items-center justify-end gap-1.5">
                        {s.is_active === 1 && (
                          <button
                            type="button"
                            onClick={() => setInspectStoreId(s.id)}
                            title={`Open ${s.name} Store Counter Panel`}
                            className="px-2 inline-flex items-center gap-0.5 bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 font-semibold py-1.5 rounded-lg cursor-pointer"
                          >
                            Panel <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          onClick={() => handleSaveStore(s)}
                          className="px-2.5 bg-zinc-900 text-amber-300 font-semibold py-1.5 rounded-lg cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          onClick={() => handleToggleStoreActive(s)}
                          className={`px-2.5 inline-flex items-center justify-center gap-1 font-semibold py-1.5 rounded-lg cursor-pointer ${s.is_active
                              ? 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                            }`}
                          title={s.is_active ? 'Deactivate' : 'Activate'}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteStore(s)}
                          title={`Delete ${s.code}`}
                          className="px-2.5 inline-flex items-center justify-center bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 py-1.5 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Delivery Riders Management across Stores */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs text-xs mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                    <Truck className="w-4 h-4 text-amber-600" /> In-House Delivery Riders ({ridersList.filter((r) => r.is_active).length} Active / {ridersList.length} Total)
                  </h2>
                </div>
                <form onSubmit={handleAddRider} className="grid grid-cols-1 sm:grid-cols-5 gap-2 bg-zinc-50 p-2.5 rounded-xl border border-zinc-200 items-end">
                  <div>
                    <label className="font-semibold text-zinc-700">Assigned Store *</label>
                    <select
                      value={newRider.store_id}
                      onChange={(e) => setNewRider((p) => ({ ...p, store_id: e.target.value }))}
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                      required
                    >
                      {activeStores.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold text-zinc-700">Rider Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="Full name"
                      value={newRider.name}
                      onChange={(e) => setNewRider((p) => ({ ...p, name: e.target.value }))}
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-zinc-700">Phone</label>
                    <input
                      type="text"
                      placeholder="10-digit mobile"
                      value={newRider.phone}
                      onChange={(e) => setNewRider((p) => ({ ...p, phone: e.target.value }))}
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-zinc-700">Vehicle No</label>
                    <input
                      type="text"
                      placeholder="MH-01-XX-1234"
                      value={newRider.vehicle_no}
                      onChange={(e) => setNewRider((p) => ({ ...p, vehicle_no: e.target.value }))}
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold rounded-lg py-2 px-3 cursor-pointer"
                  >
                    + Add Rider
                  </button>
                </form>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-zinc-600 text-left">
                      <tr>
                        <th className="p-2">Store</th>
                        <th className="p-2">Rider Name</th>
                        <th className="p-2">Phone</th>
                        <th className="p-2">Vehicle No</th>
                        <th className="p-2">Status</th>
                        <th className="p-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {ridersList.map((r) => (
                        <tr key={r.id} className={r.is_active ? '' : 'opacity-60'}>
                          <td className="p-2 font-mono font-bold">{r.store_code}</td>
                          <td className="p-2 font-semibold">{r.name}</td>
                          <td className="p-2 font-mono">{r.phone || '—'}</td>
                          <td className="p-2 font-mono">{r.vehicle_no || '—'}</td>
                          <td className="p-2">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-zinc-200 text-zinc-700'}`}>
                              {r.is_active ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td className="p-2 text-right space-x-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleRiderActive(r)}
                              className="px-2 py-1 rounded border border-zinc-300 hover:bg-zinc-100 font-semibold cursor-pointer"
                            >
                              {r.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRider(r)}
                              className="p-1.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                              title="Delete Rider"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4B: BUSINESS RULES, SESSION SECURITY & WHATSAPP TEMPLATES */}
          {tab === 'business_rules' && settingsData && (
            <div className="max-w-3xl">
              {/* Global Rules, Session Timeout & WhatsApp Templates */}
              <form onSubmit={handleSaveSettings} className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs text-xs">
                <h2 className="font-bold text-sm text-zinc-900">Business Rules, Session Security &amp; WhatsApp Templates</h2>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-zinc-600 font-medium">Max Store Admin Discount %</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={settingsData.settings.max_discount_percent || '15'}
                      onChange={(e) =>
                        setSettingsData((p) => ({ ...p, settings: { ...p.settings, max_discount_percent: e.target.value } }))
                      }
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="text-zinc-600 font-medium">Inactivity Auto-Logout (Minutes)</label>
                    <input
                      type="number"
                      min="5"
                      max="480"
                      value={settingsData.settings.session_timeout_minutes || '30'}
                      onChange={(e) =>
                        setSettingsData((p) => ({ ...p, settings: { ...p.settings, session_timeout_minutes: e.target.value } }))
                      }
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="text-zinc-600 font-medium">Price List Mode</label>
                    <select
                      value={settingsData.settings.price_list_mode || 'common'}
                      onChange={(e) =>
                        setSettingsData((p) => ({ ...p, settings: { ...p.settings, price_list_mode: e.target.value } }))
                      }
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="common">Common Price List (All Stores)</option>
                      <option value="store_wise">Store-Wise Custom Price List</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-zinc-600 font-medium">Cross-Store Customer Lookup</label>
                    <select
                      value={settingsData.settings.cross_store_customers || 'true'}
                      onChange={(e) =>
                        setSettingsData((p) => ({ ...p, settings: { ...p.settings, cross_store_customers: e.target.value } }))
                      }
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="true">Allowed across all active stores</option>
                      <option value="false">Restricted to registered store only</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-zinc-600 font-medium">WhatsApp Webhook URL (Optional)</label>
                  <input
                    type="text"
                    value={settingsData.settings.wa_webhook_url || ''}
                    onChange={(e) =>
                      setSettingsData((p) => ({ ...p, settings: { ...p.settings, wa_webhook_url: e.target.value } }))
                    }
                    placeholder="https://your-wa-api/send"
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="text-zinc-600 font-medium">Pickup &amp; Bill WhatsApp Message</label>
                  <textarea
                    rows={8}
                    value={settingsData.settings.wa_template_pickup_bill || ''}
                    onChange={(e) =>
                      setSettingsData((p) => ({ ...p, settings: { ...p.settings, wa_template_pickup_bill: e.target.value } }))
                    }
                    className="w-full mt-1 border border-zinc-300 rounded-lg p-3 text-xs leading-relaxed text-zinc-800 bg-zinc-50/40"
                  />
                  <p className="text-[11px] text-zinc-500 mt-1">
                    Keep bracket placeholders like <span className="font-semibold text-zinc-700">[Customer Name]</span>, <span className="font-semibold text-zinc-700">[Store Name]</span>, <span className="font-semibold text-zinc-700">[Bill Number]</span>, <span className="font-semibold text-zinc-700">[Total Amount]</span>, <span className="font-semibold text-zinc-700">[Paid Amount]</span>, <span className="font-semibold text-zinc-700">[Balance Due]</span>, <span className="font-semibold text-zinc-700">[Delivery Date]</span>, <span className="font-semibold text-zinc-700">[Total Clothes]</span>, and <span className="font-semibold text-zinc-700">[Clothes Details]</span>.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-zinc-600 font-medium">In-Process / Cleaning WhatsApp Message</label>
                    <textarea
                      rows={4}
                      value={settingsData.settings.wa_template_in_process || ''}
                      onChange={(e) =>
                        setSettingsData((p) => ({ ...p, settings: { ...p.settings, wa_template_in_process: e.target.value } }))
                      }
                      className="w-full mt-1 border border-zinc-300 rounded-lg p-2.5 text-xs leading-relaxed text-zinc-800 bg-zinc-50/40"
                    />
                  </div>
                  <div>
                    <label className="text-zinc-600 font-medium">Ready for Delivery WhatsApp Message</label>
                    <textarea
                      rows={4}
                      value={settingsData.settings.wa_template_ready || ''}
                      onChange={(e) =>
                        setSettingsData((p) => ({ ...p, settings: { ...p.settings, wa_template_ready: e.target.value } }))
                      }
                      className="w-full mt-1 border border-zinc-300 rounded-lg p-2.5 text-xs leading-relaxed text-zinc-800 bg-zinc-50/40"
                    />
                  </div>
                </div>
                <div className="pt-2 border-t border-zinc-100 space-y-2.5">
                  <div className="font-bold text-zinc-900">GST &amp; Company Billing Details</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-zinc-600 font-medium">Business Legal Name</label>
                      <input
                        type="text"
                        value={settingsData.settings.business_name || 'Super Dry Cleaning Studio'}
                        onChange={(e) =>
                          setSettingsData((p) => ({ ...p, settings: { ...p.settings, business_name: e.target.value } }))
                        }
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="text-zinc-600 font-medium">Company GSTIN</label>
                      <input
                        type="text"
                        value={settingsData.settings.gstin || ''}
                        onChange={(e) =>
                          setSettingsData((p) => ({ ...p, settings: { ...p.settings, gstin: e.target.value.toUpperCase() } }))
                        }
                        placeholder="27AABCS1429B1Z5"
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5 font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label className="text-zinc-600 font-medium">GST Tax Rate (%)</label>
                      <input
                        type="number"
                        min="0"
                        max="28"
                        step="0.5"
                        value={settingsData.settings.gst_rate_percent ?? '18'}
                        onChange={(e) =>
                          setSettingsData((p) => ({ ...p, settings: { ...p.settings, gst_rate_percent: e.target.value } }))
                        }
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="text-zinc-600 font-medium">Tax Calculation Mode</label>
                      <select
                        value={settingsData.settings.gst_inclusive ?? 'true'}
                        onChange={(e) =>
                          setSettingsData((p) => ({ ...p, settings: { ...p.settings, gst_inclusive: e.target.value } }))
                        }
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                      >
                        <option value="true">GST Included in Garment Price (MRP)</option>
                        <option value="false">GST Added on Top of Sub-Total</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="text-zinc-600 font-medium">Registered Business Address</label>
                    <input
                      type="text"
                      value={settingsData.settings.business_address || ''}
                      onChange={(e) =>
                        setSettingsData((p) => ({ ...p, settings: { ...p.settings, business_address: e.target.value } }))
                      }
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label className="text-zinc-600 font-medium">Studio UPI ID (VPA for Bill &amp; Counter QR)</label>
                      <input
                        type="text"
                        value={settingsData.settings.upi_id ?? 'superdrycleaners@upi'}
                        onChange={(e) =>
                          setSettingsData((p) => ({ ...p, settings: { ...p.settings, upi_id: e.target.value.trim() } }))
                        }
                        placeholder="e.g. yourshop@okaxis"
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-zinc-600 font-medium">UPI Payee Name</label>
                      <input
                        type="text"
                        value={settingsData.settings.upi_payee_name ?? 'Super Dry Cleaning Studio'}
                        onChange={(e) =>
                          setSettingsData((p) => ({
                            ...p,
                            settings: { ...p.settings, upi_payee_name: e.target.value }
                          }))
                        }
                        placeholder="Super Dry Cleaning Studio"
                        className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                </div>
                <button type="submit" className="bg-zinc-900 text-amber-300 font-semibold px-4 py-2 rounded-lg cursor-pointer">
                  Save Global Settings
                </button>
              </form>
            </div>
          )}

          {/* TAB 4C: SERVICE TURNAROUND, GARMENT CATALOG & STORE PRICING */}
          {tab === 'service_turnaround' && settingsData && (
            <div className="space-y-4">
              {/* Services (2-day vs 3-day turnaround & Tag Material) */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs text-xs">
                <h2 className="font-bold text-sm text-zinc-900">Service Turnaround (2 vs 3 Days) &amp; Tag Material</h2>
                <div className="space-y-2">
                  {settingsData.services.map((srv) => (
                    <div key={srv.id} className="grid grid-cols-12 gap-2 items-center border border-zinc-200 rounded-xl p-2.5">
                      <div className="col-span-12 sm:col-span-4 font-semibold text-zinc-900">{srv.name}</div>
                      <select
                        value={srv.turnaround_days}
                        onChange={(e) =>
                          setSettingsData((p) => ({
                            ...p,
                            services: p.services.map((x) => (x.id === srv.id ? { ...x, turnaround_days: Number(e.target.value) } : x))
                          }))
                        }
                        className="col-span-4 sm:col-span-2 border border-zinc-300 rounded-lg px-2 py-1.5"
                      >
                        <option value={2}>2 Days</option>
                        <option value={3}>3 Days</option>
                      </select>
                      <select
                        value={srv.tag_material}
                        onChange={(e) =>
                          setSettingsData((p) => ({
                            ...p,
                            services: p.services.map((x) => (x.id === srv.id ? { ...x, tag_material: e.target.value } : x))
                          }))
                        }
                        className="col-span-5 sm:col-span-3 border border-zinc-300 rounded-lg px-2 py-1.5"
                      >
                        <option value="fabric_heat_seal">Fabric/Heat-Seal</option>
                        <option value="paper_counter">Paper Counter</option>
                      </select>
                      <input
                        type="number"
                        min="1"
                        value={srv.base_price ?? 100}
                        onChange={(e) =>
                          setSettingsData((p) => ({
                            ...p,
                            services: p.services.map((x) => (x.id === srv.id ? { ...x, base_price: Number(e.target.value) } : x))
                          }))
                        }
                        title="Base Price (₹)"
                        placeholder="Base ₹"
                        className="col-span-3 sm:col-span-1 border border-zinc-300 rounded-lg px-2 py-1.5 font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveService(srv)}
                        className="col-span-12 sm:col-span-2 bg-zinc-900 text-amber-300 py-1.5 rounded-lg font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleCreateService} className="pt-3 border-t border-zinc-200 grid grid-cols-2 sm:grid-cols-6 gap-2">
                  <input
                    type="text"
                    placeholder="Add New Service *"
                    value={newService.name}
                    onChange={(e) => setNewService((p) => ({ ...p, name: e.target.value }))}
                    className="col-span-2 border border-zinc-300 rounded-lg px-2.5 py-1.5"
                    required
                  />
                  <select
                    value={newService.turnaround_days}
                    onChange={(e) => setNewService((p) => ({ ...p, turnaround_days: Number(e.target.value) }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  >
                    <option value={2}>2 Days</option>
                    <option value={3}>3 Days</option>
                  </select>
                  <select
                    value={newService.tag_material}
                    onChange={(e) => setNewService((p) => ({ ...p, tag_material: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  >
                    <option value="fabric_heat_seal">Fabric/Heat-Seal</option>
                    <option value="paper_counter">Paper Counter</option>
                  </select>
                  <input
                    type="number"
                    min="1"
                    placeholder="Base ₹"
                    value={newService.base_price}
                    onChange={(e) => setNewService((p) => ({ ...p, base_price: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                    required
                  />
                  <button type="submit" className="bg-zinc-900 text-amber-300 font-semibold rounded-lg py-1.5 cursor-pointer">
                    + Add Service
                  </button>
                </form>
              </div>

              {/* Garment Catalog Pricing (Edit All Prices & Add Items) */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs text-xs">
                <h2 className="font-bold text-sm text-zinc-900">Garment Catalog &amp; Base Pricing ({settingsData.catalog.length})</h2>
                <form onSubmit={handleAddGarment} className="grid grid-cols-2 sm:grid-cols-8 gap-2 bg-zinc-50 p-3 rounded-xl border border-zinc-200">
                  <input
                    type="text"
                    placeholder="New Garment *"
                    value={newGarment.name}
                    onChange={(e) => setNewGarment((p) => ({ ...p, name: e.target.value }))}
                    className="col-span-2 border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    required
                  />
                  <select
                    value={newGarment.category}
                    onChange={(e) => setNewGarment((p) => ({ ...p, category: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  >
                    <option value="Men">Men</option>
                    <option value="Women">Women</option>
                    <option value="Kids">Kids</option>
                    <option value="Household">Household</option>
                  </select>
                  <input
                    type="number"
                    min="1"
                    placeholder="Wash ₹"
                    value={newGarment.wash_price}
                    onChange={(e) => setNewGarment((p) => ({ ...p, wash_price: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  />
                  <input
                    type="number"
                    min="1"
                    placeholder="Dry Clean ₹"
                    value={newGarment.dry_clean_price}
                    onChange={(e) => setNewGarment((p) => ({ ...p, dry_clean_price: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  />
                  <input
                    type="number"
                    min="1"
                    placeholder="Iron ₹"
                    value={newGarment.iron_price}
                    onChange={(e) => setNewGarment((p) => ({ ...p, iron_price: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  />
                  <input
                    type="number"
                    min="1"
                    placeholder="Wash & Iron ₹"
                    value={newGarment.wash_iron_price}
                    onChange={(e) => setNewGarment((p) => ({ ...p, wash_iron_price: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  />
                  <button type="submit" className="bg-amber-500 text-zinc-950 font-bold rounded-lg py-1.5 cursor-pointer">
                    + Add Garment
                  </button>
                </form>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-left text-zinc-600">
                      <tr>
                        <th className="p-2.5">Garment</th>
                        <th className="p-2.5">Category</th>
                        <th className="p-2.5">Wash (₹)</th>
                        <th className="p-2.5">Dry Clean (₹)</th>
                        <th className="p-2.5">Iron (₹)</th>
                        <th className="p-2.5">Wash &amp; Iron (₹)</th>
                        <th className="p-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {settingsData.catalog.map((cat) => (
                        <tr key={cat.id} className="hover:bg-zinc-50">
                          <td className="p-2 font-semibold">
                            <input
                              type="text"
                              value={cat.name}
                              onChange={(e) =>
                                setSettingsData((p) => ({
                                  ...p,
                                  catalog: p.catalog.map((x) => (x.id === cat.id ? { ...x, name: e.target.value } : x))
                                }))
                              }
                              className="border border-zinc-300 rounded-lg px-2 py-1 bg-white w-36"
                            />
                          </td>
                          <td className="p-2">{cat.category}</td>
                          <td className="p-2">
                            <input
                              type="number"
                              value={cat.wash_price}
                              onChange={(e) =>
                                setSettingsData((p) => ({
                                  ...p,
                                  catalog: p.catalog.map((x) => (x.id === cat.id ? { ...x, wash_price: Number(e.target.value) } : x))
                                }))
                              }
                              className="border border-zinc-300 rounded-lg px-2 py-1 bg-white w-20"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              value={cat.dry_clean_price}
                              onChange={(e) =>
                                setSettingsData((p) => ({
                                  ...p,
                                  catalog: p.catalog.map((x) => (x.id === cat.id ? { ...x, dry_clean_price: Number(e.target.value) } : x))
                                }))
                              }
                              className="border border-zinc-300 rounded-lg px-2 py-1 bg-white w-20"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              value={cat.iron_price}
                              onChange={(e) =>
                                setSettingsData((p) => ({
                                  ...p,
                                  catalog: p.catalog.map((x) => (x.id === cat.id ? { ...x, iron_price: Number(e.target.value) } : x))
                                }))
                              }
                              className="border border-zinc-300 rounded-lg px-2 py-1 bg-white w-20"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              value={cat.wash_iron_price || 100}
                              onChange={(e) =>
                                setSettingsData((p) => ({
                                  ...p,
                                  catalog: p.catalog.map((x) => (x.id === cat.id ? { ...x, wash_iron_price: Number(e.target.value) } : x))
                                }))
                              }
                              className="border border-zinc-300 rounded-lg px-2 py-1 bg-white w-20"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSaveCatalogItem(cat)}
                                className="px-2.5 py-1 rounded bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCatalogItem(cat)}
                                className="p-1.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer"
                                title="Delete Item"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Store-Wise Custom Price Overrides */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3 shadow-2xs text-xs">
                <h2 className="font-bold text-sm text-zinc-900">
                  Store-Wise Custom Price Override (Active when Price List Mode = &ldquo;Store-Wise&rdquo;)
                </h2>
                <form onSubmit={handleSaveStorePrice} className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <select
                    value={storePriceDraft.store_id}
                    onChange={(e) => setStorePriceDraft((p) => ({ ...p, store_id: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  >
                    {activeStores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={storePriceDraft.garment_catalog_id}
                    onChange={(e) => setStorePriceDraft((p) => ({ ...p, garment_catalog_id: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  >
                    {settingsData.catalog.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={storePriceDraft.service_id}
                    onChange={(e) => setStorePriceDraft((p) => ({ ...p, service_id: e.target.value }))}
                    className="border border-zinc-300 rounded-lg px-2 py-1.5 bg-white"
                  >
                    {settingsData.services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="1"
                    value={storePriceDraft.price}
                    onChange={(e) => setStorePriceDraft((p) => ({ ...p, price: e.target.value }))}
                    placeholder="Price ₹"
                    className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    required
                  />
                  <button type="submit" className="bg-zinc-900 text-amber-300 font-semibold rounded-lg py-1.5 cursor-pointer">
                    Set Store Price
                  </button>
                </form>

                {(settingsData.storePrices || []).length > 0 && (
                  <div className="overflow-x-auto pt-2 border-t border-zinc-100">
                    <table className="w-full text-xs">
                      <thead className="bg-zinc-100 text-left text-zinc-600">
                        <tr>
                          <th className="p-2">Store</th>
                          <th className="p-2">Garment</th>
                          <th className="p-2">Service</th>
                          <th className="p-2 text-right">Custom Price</th>
                          <th className="p-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {settingsData.storePrices.map((sp) => {
                          const storeObj = stores.find((st) => st.id === sp.store_id);
                          const catObj = settingsData.catalog.find((c) => c.id === sp.garment_catalog_id);
                          const srvObj = settingsData.services.find((sv) => sv.id === sp.service_id);
                          return (
                            <tr key={sp.id} className="hover:bg-zinc-50">
                              <td className="p-2 font-mono font-bold">
                                {sp.store_code || storeObj?.code || sp.store_id} — {sp.store_name || storeObj?.name || ''}
                              </td>
                              <td className="p-2 font-semibold">{sp.garment_name || catObj?.name || sp.garment_catalog_id}</td>
                              <td className="p-2">{sp.service_name || srvObj?.name || sp.service_id}</td>
                              <td className="p-2 text-right font-bold text-amber-900">{formatRupees(sp.price)}</td>
                              <td className="p-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStorePrice({ ...sp, store_code: sp.store_code || storeObj?.code, garment_name: sp.garment_name || catObj?.name, service_name: sp.service_name || srvObj?.name })}
                                  className="p-1.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                                  title="Remove Custom Store Price"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4D: EMPLOYEE ACCOUNTS & STORE ASSIGNMENT */}
          {tab === 'employees' && settingsData && (
            <div className="space-y-4">
              {/* Employee & Role Management */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-2xs text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                      <Users className="w-4 h-4 text-amber-600" /> Employee Accounts &amp; Store Assignment ({usersList.length})
                    </h2>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      Complete staff directory, assigned stores, account status &amp; password management
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddEmployee((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold cursor-pointer"
                  >
                    {showAddEmployee ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    {showAddEmployee ? 'Cancel' : 'Add Employee'}
                  </button>
                </div>

                {showAddEmployee && (
                  <form
                    onSubmit={async (e) => {
                      await handleCreateUser(e);
                      setShowAddEmployee(false);
                    }}
                    className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-zinc-50 p-3 rounded-xl border border-zinc-200"
                  >
                    <input
                      type="text"
                      placeholder="Full Name *"
                      value={newUser.full_name}
                      onChange={(e) => setNewUser((p) => ({ ...p, full_name: e.target.value }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                      required
                    />
                    <input
                      type="text"
                      placeholder="Unique Username *"
                      value={newUser.username}
                      onChange={(e) => setNewUser((p) => ({ ...p, username: e.target.value }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                      required
                    />
                    <input
                      type="password"
                      placeholder="Password (min 6) *"
                      value={newUser.password}
                      onChange={(e) => setNewUser((p) => ({ ...p, password: e.target.value }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                      required
                    />
                    <select
                      value={newUser.role}
                      onChange={(e) => setNewUser((p) => ({ ...p, role: e.target.value }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                    >
                      <option value="store_admin">Store Admin</option>
                      <option value="workshop">Workshop Staff</option>
                      <option value="super_admin">Super Admin</option>
                    </select>
                    <select
                      value={newUser.store_id || ''}
                      onChange={(e) => setNewUser((p) => ({ ...p, store_id: Number(e.target.value) }))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                      disabled={newUser.role === 'super_admin' || newUser.role === 'workshop'}
                    >
                      {activeStores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className="bg-zinc-900 text-amber-300 font-semibold rounded-lg py-2 cursor-pointer">
                      Save Employee
                    </button>
                  </form>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-left text-zinc-600">
                      <tr>
                        <th className="p-3 rounded-l-lg">Employee Name</th>
                        <th className="p-3">Username</th>
                        <th className="p-3">Role</th>
                        <th className="p-3">Assigned Store</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Last Login</th>
                        <th className="p-3 rounded-r-lg text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {usersList.map((u) => {
                        const isLocked = u.locked_until && Number(u.locked_until) > Date.now();
                        const roleBadge =
                          u.role === 'super_admin'
                            ? 'bg-zinc-900 text-amber-300'
                            : u.role === 'workshop'
                              ? 'bg-blue-100 text-blue-900'
                              : 'bg-amber-100 text-amber-950';
                        return (
                          <tr key={u.id} className={`hover:bg-zinc-50/80 ${!u.is_active ? 'opacity-60 bg-zinc-50' : ''}`}>
                            <td className="p-3 font-bold text-zinc-900">{u.full_name}</td>
                            <td className="p-3 font-mono text-zinc-600">@{u.username}</td>
                            <td className="p-3">
                              <span className={`px-2 py-0.5 rounded-md font-mono font-semibold text-[11px] ${roleBadge}`}>
                                {u.role}
                              </span>
                            </td>
                            <td className="p-3 text-zinc-700">
                              {u.store_code ? (
                                <span>
                                  <span className="font-mono font-bold text-zinc-900">{u.store_code}</span> — {u.store_name}
                                </span>
                              ) : (
                                <span className="text-zinc-500">Central / Global</span>
                              )}
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                                    u.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {u.is_active ? 'Active' : 'Inactive'}
                                </span>
                                {isLocked && (
                                  <span className="inline-flex items-center gap-0.5 text-[11px] px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-semibold">
                                    <Lock className="w-2.5 h-2.5" /> Locked
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-3 font-mono text-[11px] text-zinc-500">
                              {u.last_login_at ? String(u.last_login_at).slice(0, 16).replace('T', ' ') : '—'}
                            </td>
                            <td className="p-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditUserModal({
                                      id: u.id,
                                      username: u.username,
                                      full_name: u.full_name,
                                      role: u.role,
                                      store_id: u.store_id || activeStores[0]?.id || '',
                                      is_active: u.is_active === 1,
                                      unlock: Boolean(isLocked)
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-semibold cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setResetModal({ user: u, mode: 'code', newPassword: '', issuedCode: null })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 font-semibold cursor-pointer"
                                >
                                  <KeyRound className="w-3 h-3" /> Reset Password
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRevokeUserSessions(u)}
                                  title="Force Sign Out Active Sessions"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-700 font-semibold cursor-pointer"
                                >
                                  <LogOut className="w-3 h-3" /> Sign Out
                                </button>
                                {u.id !== user.id && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteUser(u)}
                                    title="Delete Employee"
                                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* EDIT EMPLOYEE MODAL */}
          {editUserModal && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <form onSubmit={handleUpdateUser} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl text-xs">
                <h3 className="font-bold text-sm text-zinc-900">Edit Employee (@{editUserModal.username})</h3>
                <div>
                  <label className="font-medium text-zinc-700">Full Name</label>
                  <input
                    type="text"
                    value={editUserModal.full_name}
                    onChange={(e) => setEditUserModal((p) => ({ ...p, full_name: e.target.value }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-medium text-zinc-700">Role</label>
                    <select
                      value={editUserModal.role}
                      onChange={(e) => setEditUserModal((p) => ({ ...p, role: e.target.value }))}
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                    >
                      <option value="store_admin">Store Admin</option>
                      <option value="workshop">Workshop Staff</option>
                      <option value="super_admin">Super Admin</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-medium text-zinc-700">Assigned Store</label>
                    <select
                      value={editUserModal.store_id || ''}
                      onChange={(e) => setEditUserModal((p) => ({ ...p, store_id: Number(e.target.value) }))}
                      disabled={editUserModal.role === 'super_admin' || editUserModal.role === 'workshop'}
                      className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white disabled:opacity-50"
                    >
                      {activeStores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editUserModal.is_active}
                      onChange={(e) => setEditUserModal((p) => ({ ...p, is_active: e.target.checked }))}
                    />
                    Account Active
                  </label>
                  <label className="inline-flex items-center gap-2 font-medium text-emerald-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editUserModal.unlock}
                      onChange={(e) => setEditUserModal((p) => ({ ...p, unlock: e.target.checked }))}
                    />
                    <Unlock className="w-3.5 h-3.5" /> Clear Lockout
                  </label>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setEditUserModal(null)} className="px-3 py-1.5 border border-zinc-300 rounded-lg cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" className="px-4 py-1.5 bg-zinc-900 text-amber-300 font-semibold rounded-lg cursor-pointer">
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* PASSWORD RESET MODAL */}
          {resetModal && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <form onSubmit={handleResetUserPassword} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl text-xs">
                <h3 className="font-bold text-sm text-zinc-900">Reset Password — @{resetModal.user.username}</h3>
                {resetModal.issuedCode ? (
                  <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-4 text-center space-y-2">
                    <div className="text-emerald-900 font-semibold">One-Time Reset Code (Valid 30 Minutes)</div>
                    <div className="text-2xl font-mono font-extrabold tracking-widest text-zinc-950 select-all">
                      {resetModal.issuedCode}
                    </div>
                    <p className="text-[11px] text-emerald-800">
                      Share this code privately with the employee. They can enter it under &ldquo;Forgot Password → Enter Reset Code&rdquo; on the login page.
                    </p>
                    <button
                      type="button"
                      onClick={() => setResetModal(null)}
                      className="mt-2 px-4 py-1.5 bg-zinc-900 text-amber-300 font-semibold rounded-lg cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setResetModal((p) => ({ ...p, mode: 'code' }))}
                        className={`py-2 rounded-lg font-semibold border cursor-pointer ${resetModal.mode === 'code' ? 'bg-zinc-900 text-amber-300 border-zinc-900' : 'bg-zinc-50 text-zinc-700 border-zinc-200'
                          }`}
                      >
                        One-Time Reset Code
                      </button>
                      <button
                        type="button"
                        onClick={() => setResetModal((p) => ({ ...p, mode: 'direct' }))}
                        className={`py-2 rounded-lg font-semibold border cursor-pointer ${resetModal.mode === 'direct' ? 'bg-zinc-900 text-amber-300 border-zinc-900' : 'bg-zinc-50 text-zinc-700 border-zinc-200'
                          }`}
                      >
                        Set Temporary Password
                      </button>
                    </div>

                    {resetModal.mode === 'direct' ? (
                      <div>
                        <label className="font-medium text-zinc-700">Temporary Password (min 6 chars)</label>
                        <input
                          type="password"
                          value={resetModal.newPassword}
                          onChange={(e) => setResetModal((p) => ({ ...p, newPassword: e.target.value }))}
                          className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
                          required
                        />
                      </div>
                    ) : (
                      <p className="text-zinc-600">
                        Generates a single-use 8-character reset code valid for 30 minutes and clears any failed-login lockout.
                      </p>
                    )}

                    <div className="flex justify-end gap-2 pt-2">
                      <button type="button" onClick={() => setResetModal(null)} className="px-3 py-1.5 border border-zinc-300 rounded-lg cursor-pointer">
                        Cancel
                      </button>
                      <button type="submit" className="px-4 py-1.5 bg-zinc-900 text-amber-300 font-semibold rounded-lg cursor-pointer">
                        {resetModal.mode === 'code' ? 'Generate Code' : 'Reset Password'}
                      </button>
                    </div>
                  </>
                )}
              </form>
            </div>
          )}

          {/* Bill & Tags Preview Modal (Owner Dashboard) */}
          {billPreview && (
            <div className="fixed inset-0 z-[60] bg-black/60 flex items-start justify-center p-3 sm:p-6 overflow-y-auto">
              <div className="bg-[#F6F5F1] rounded-2xl max-w-5xl w-full p-4 sm:p-5 space-y-3 shadow-2xl my-auto">
                <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-2.5">
                  <h3 className="font-bold text-sm text-zinc-950">
                    Bill &amp; Tags — {billPreview.bill_number}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    {!['cancelled', 'refunded'].includes(billPreview.status) && (
                      <>
                        <div className="inline-flex items-center gap-1 bg-white border border-zinc-300 rounded-lg px-2 py-0.5 text-xs">
                          <select
                            value={billStatusDraft}
                            onChange={(e) => setBillStatusDraft(e.target.value)}
                            aria-label="Override Bill Status"
                            className="bg-transparent font-semibold text-zinc-800 outline-none py-0.5"
                          >
                            {['tags_pending', 'active', 'in_workshop', 'ready', 'delivered'].map((st) => (
                              <option key={st} value={st}>
                                {st.replace('_', ' ')}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={handleUpdateBillStatus}
                            className="px-2 py-0.5 rounded bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                          >
                            Set Status
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAdminDirectCancel(billPreview, 'cancel')}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-semibold cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" /> Cancel Bill
                        </button>
                        {Number(billPreview.paid_amount || 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => handleAdminDirectCancel(billPreview, 'refund')}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" /> Issue Full Refund ({formatRupees(billPreview.paid_amount)})
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setBillPreview(null)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-zinc-900 text-amber-300 text-xs font-semibold cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" /> Close
                    </button>
                  </div>
                </div>
                <BarcodeTagSheet bill={billPreview} gstSettings={settingsData?.settings} />
              </div>
            </div>
          )}

          {/* Edit Customer Modal (Super Admin Directory) */}
          {editCustomerModal && (
            <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4">
              <form onSubmit={handleSaveCustomer} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs shadow-2xl">
                <h3 className="font-bold text-sm text-zinc-900">
                  Edit Customer ({editCustomerModal.customer_code})
                </h3>
                <div>
                  <label className="font-medium text-zinc-700">Customer Name *</label>
                  <input
                    type="text"
                    required
                    value={editCustomerModal.name}
                    onChange={(e) => setEditCustomerModal((p) => ({ ...p, name: e.target.value }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-medium text-zinc-700">10-Digit Mobile *</label>
                  <input
                    type="text"
                    required
                    value={editCustomerModal.phone}
                    onChange={(e) => setEditCustomerModal((p) => ({ ...p, phone: e.target.value }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="font-medium text-zinc-700">Address *</label>
                  <input
                    type="text"
                    required
                    value={editCustomerModal.address}
                    onChange={(e) => setEditCustomerModal((p) => ({ ...p, address: e.target.value }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="font-medium text-zinc-700">Home Branch</label>
                  <select
                    value={editCustomerModal.home_store_id}
                    onChange={(e) => setEditCustomerModal((p) => ({ ...p, home_store_id: Number(e.target.value) }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {activeStores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditCustomerModal(null)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                  >
                    Save Customer
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Import Old Customer Data Modal */}
          {showImportModal && (
            <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 text-xs shadow-2xl">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5">
                  <h3 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                    <Upload className="w-4 h-4 text-amber-600" /> Import Old Customer Data (CSV / Excel Export)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowImportModal(false)}
                    className="p-1 text-zinc-500 hover:text-zinc-900 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-600 font-medium">Target Store:</span>
                    <select
                      value={csvStoreId}
                      onChange={(e) => setCsvStoreId(Number(e.target.value))}
                      className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      {activeStores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> Load .CSV File
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) setCsvText(await f.text());
                      }}
                    />
                  </label>
                </div>

                <textarea
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  rows={6}
                  className="w-full border border-zinc-300 rounded-xl p-3 font-mono text-xs"
                  placeholder="Name,Phone,Address"
                />

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowImportModal(false)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleImportCsv}
                    className="bg-zinc-900 text-amber-300 font-semibold px-4 py-1.5 rounded-lg cursor-pointer"
                  >
                    Import Customers
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Confirm Backup Restore Modal */}
          {restorePreview && (
            <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs shadow-2xl">
                <h3 className="font-bold text-sm text-rose-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" /> Confirm Database Restore
                </h3>
                <p className="text-zinc-600">
                  Restoring <strong>{restorePreview.fileName}</strong> will replace all current stores, customers, bills, garments, expenses, and settings with the backup snapshot.
                </p>
                <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3 space-y-1">
                  <div>Exported At: <strong>{restorePreview.snapshot.exportedAt || 'Unknown'}</strong></div>
                  <div>Stores: <strong>{restorePreview.snapshot.stores.length}</strong> • Users: <strong>{restorePreview.snapshot.users.length}</strong></div>
                  <div>Customers: <strong>{restorePreview.snapshot.customers.length}</strong> • Bills: <strong>{restorePreview.snapshot.bills.length}</strong></div>
                  <div>Expenses: <strong>{(restorePreview.snapshot.expenses || []).length}</strong> • Riders: <strong>{(restorePreview.snapshot.riders || []).length}</strong></div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => setRestorePreview(null)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={handleConfirmRestore}
                    className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {restoring ? 'Restoring...' : 'Restore Now'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
