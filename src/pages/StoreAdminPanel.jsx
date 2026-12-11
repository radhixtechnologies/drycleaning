import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Search,
  UserPlus,
  Plus,
  Trash2,
  Camera,
  Receipt,
  ScanBarcode,
  TrendingUp,
  Ban,
  Send,
  PackageCheck,
  Truck,
  Users,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Star,
  Home,
  LayoutDashboard,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Calendar,
  Scissors,
  MessageSquare,
  IndianRupee
} from 'lucide-react';
import { apiFetch, formatRupees, STAGE_LABELS, calculateClientBillTax, toLocalIso } from '../api';
import BarcodeTagSheet from '../components/BarcodeTagSheet';
import QrCameraModal from '../components/QrCameraModal';
import DateDropdownGroup from '../components/DateDropdownGroup';
import FeedbackHub from '../components/FeedbackHub';
import UpiQrBox from '../components/UpiQrBox';

const COLOR_SWATCHES = [
  { name: 'White', hex: '#ffffff' },
  { name: 'Black', hex: '#18181b' },
  { name: 'Blue', hex: '#2563eb' },
  { name: 'Navy', hex: '#1e3a8a' },
  { name: 'Red', hex: '#dc2626' },
  { name: 'Maroon', hex: '#7f1d1d' },
  { name: 'Yellow', hex: '#eab308' },
  { name: 'Green', hex: '#16a34a' },
  { name: 'Grey', hex: '#71717a' },
  { name: 'Beige', hex: '#e7dfc6' },
  { name: 'Pink', hex: '#f472b6' },
  { name: 'Brown', hex: '#78350f' },
  { name: 'Multi', hex: 'linear-gradient(135deg,#ef4444,#eab308,#22c55e,#3b82f6)' }
];

const TOP_UP_OPTIONS = [
  { name: 'Hanger', price: 20 },
  { name: 'Hard Starch', price: 20 },
  { name: 'Special Packing', price: 30 }
];

const DEFECT_CHIPS = ['Curry stain', 'Ink mark', 'Collar stain', 'Button missing', 'Torn', 'Loose stitch', 'Faded'];

function computeClientDeliveryPreview(pickupTimeStr, items, services) {
  const pickup = pickupTimeStr ? new Date(pickupTimeStr) : new Date();
  let maxDays = 2;
  items.forEach((it) => {
    const srv = services.find((s) => s.id === Number(it.service_id));
    if (srv) maxDays = Math.max(maxDays, Number(srv.turnaround_days) || 2);
  });
  const hrs = pickup.getHours();
  const mins = pickup.getMinutes();
  const isLate = hrs > 16 || (hrs === 16 && mins > 0);
  const totalDays = maxDays + (isLate ? 1 : 0);
  const deliv = new Date(pickup);
  deliv.setDate(deliv.getDate() + totalDays);
  return {
    deliveryDate: toLocalIso(deliv),
    baseDays: maxDays,
    isLate,
    totalDays
  };
}

function toLocalDateTimeInput(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getDraftStorageKey(user, overrideStoreId) {
  return `sdc_store_draft_${user?.id || 'anon'}_${overrideStoreId || user?.store_id || 'default'}`;
}

function readStoreDraft(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function StoreAdminPanel({ user, overrideStoreId = null, onWhatsAppTriggered }) {
  const draftKey = getDraftStorageKey(user, overrideStoreId);
  const initialDraft = useMemo(() => readStoreDraft(draftKey), []); // read once on mount

  const [tab, setTab] = useState(() => {
    const savedTab = initialDraft?.tab;
    if (savedTab === 'billing' && !initialDraft?.selectedCustomer && !initialDraft?.activeBillForTags) {
      return 'home';
    }
    return ['home', 'dashboard', 'billing', 'orders', 'customers', 'feedback'].includes(savedTab) ? savedTab : 'home';
  });
  const mainScrollRef = useRef(null);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
  }, [tab]);
  const [bootstrap, setBootstrap] = useState(null);
  const [toast, setToast] = useState(null);

  // QDC Home Search state
  const [homeSearchMode, setHomeSearchMode] = useState('customer'); // 'customer' | 'invoice'
  const [homeQuery, setHomeQuery] = useState('');
  const [homeCustResults, setHomeCustResults] = useState([]);
  const [newCustomerModalOpen, setNewCustomerModalOpen] = useState(false);

  // Customer state
  const [custQuery, setCustQuery] = useState('');
  const [custResults, setCustResults] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(() => initialDraft?.selectedCustomer || null);
  const [showNewCust, setShowNewCust] = useState(false);
  const [newCust, setNewCust] = useState({ name: '', phone: '', address: '' });
  const [duplicatePhoneMatch, setDuplicatePhoneMatch] = useState(null);

  const createEmptySpec = () => ({
    color: '',
    topUps: [],
    defects: '',
    brand: '',
    photoDataUrl: ''
  });

  // QDC POS garment picker & billing lines state
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [lines, setLines] = useState(() => (Array.isArray(initialDraft?.lines) ? initialDraft.lines : []));
  const [activeServiceId, setActiveServiceId] = useState(() => initialDraft?.activeServiceId || '');
  const [selectedGroups, setSelectedGroups] = useState(() =>
    Array.isArray(initialDraft?.selectedGroups) ? initialDraft.selectedGroups : []
  );
  const [discountPercent, setDiscountPercent] = useState(() => initialDraft?.discountPercent ?? 0);
  const [gstRatePercent, setGstRatePercent] = useState(() =>
    initialDraft?.gstRatePercent !== undefined ? initialDraft.gstRatePercent : null
  );
  const [gstInclusive, setGstInclusive] = useState(() =>
    initialDraft?.gstInclusive !== undefined ? initialDraft.gstInclusive : null
  );
  const [customerGstin, setCustomerGstin] = useState(() => initialDraft?.customerGstin || '');
  const [advancePaid, setAdvancePaid] = useState(() => initialDraft?.advancePaid ?? 0);
  const [paymentMode, setPaymentMode] = useState(() => initialDraft?.paymentMode || 'cash');
  const [pickupTime, setPickupTime] = useState(() => initialDraft?.pickupTime || toLocalDateTimeInput());

  // Tag gatekeeper state
  const [activeBillForTags, setActiveBillForTags] = useState(() => initialDraft?.activeBillForTags || null);
  const [gateScanInput, setGateScanInput] = useState('');

  // Orders & modals
  const [bills, setBills] = useState([]);
  const [billsPage, setBillsPage] = useState(1);
  const [billsPagination, setBillsPagination] = useState({ total: 0, page: 1, limit: 50, totalPages: 1 });
  const [billSearch, setBillSearch] = useState('');
  const [billStatusFilter, setBillStatusFilter] = useState('');
  const [priceModal, setPriceModal] = useState(null);
  const [cancelModal, setCancelModal] = useState(null);
  const [partialModal, setPartialModal] = useState(null);
  const [paymentModal, setPaymentModal] = useState(null); // { bill, amount, paymentMode, note }
  const [rescheduleModal, setRescheduleModal] = useState(null); // { bill, deliveryDate, remarks, reason }

  // Server-side Daily Dashboard analytics & Shift closing
  const [storeAnalytics, setStoreAnalytics] = useState(null);
  const [dashPage, setDashPage] = useState(1);
  const [shiftData, setShiftData] = useState(null);
  const [shiftDate, setShiftDate] = useState(toLocalIso());
  const [shiftCashInput, setShiftCashInput] = useState('');
  const [shiftNotes, setShiftNotes] = useState('');
  const [ridersList, setRidersList] = useState([]);
  const [newRiderForm, setNewRiderForm] = useState({ open: false, name: '', phone: '', vehicle_no: '' });

  // Daily Dashboard Date / Month / Year / Custom Filters
  const initDashIso = toLocalIso();
  const [dashFilterType, setDashFilterType] = useState('all');
  const [dashFilterDate, setDashFilterDate] = useState(initDashIso);
  const [dashFilterMonth, setDashFilterMonth] = useState(initDashIso.slice(0, 7));
  const [dashFilterYear, setDashFilterYear] = useState(initDashIso.slice(0, 4));
  const [dashFilterFrom, setDashFilterFrom] = useState(`${initDashIso.slice(0, 8)}01`);
  const [dashFilterTo, setDashFilterTo] = useState(initDashIso);

  // Previous Orders Daily / Date Filters
  const [ordersFilterType, setOrdersFilterType] = useState('all');
  const [ordersFilterDate, setOrdersFilterDate] = useState(initDashIso);
  const [ordersFilterMonth, setOrdersFilterMonth] = useState(initDashIso.slice(0, 7));
  const [ordersFilterYear, setOrdersFilterYear] = useState(initDashIso.slice(0, 4));
  const [ordersFilterFrom, setOrdersFilterFrom] = useState(`${initDashIso.slice(0, 8)}01`);
  const [ordersFilterTo, setOrdersFilterTo] = useState(initDashIso);

  // Store transfers scan & in-house delivery
  const [scanMode, setScanMode] = useState('sent_to_workshop');
  const [transferBarcode, setTransferBarcode] = useState('');
  const [deliveryPayAmt, setDeliveryPayAmt] = useState(0);
  const [deliveryPayMode, setDeliveryPayMode] = useState('cash');
  const [deliverBillPayMode, setDeliverBillPayMode] = useState({});

  // Customers tab detail modal
  const [customerHistoryModal, setCustomerHistoryModal] = useState(null);
  const [cameraTarget, setCameraTarget] = useState(null); // 'gatekeeper' | 'transfer' | null
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [feedbackPrefill, setFeedbackPrefill] = useState(null);

  const storeQuery = overrideStoreId ? `?storeId=${overrideStoreId}` : '';

  // Persist active tab, selected customer, added garments, and active bill across browser refreshes
  useEffect(() => {
    const payload = {
      tab,
      selectedCustomer,
      lines,
      activeServiceId,
      selectedGroups,
      discountPercent,
      gstRatePercent,
      gstInclusive,
      customerGstin,
      advancePaid,
      paymentMode,
      pickupTime,
      activeBillForTags
    };
    try {
      localStorage.setItem(draftKey, JSON.stringify(payload));
    } catch {
      try {
        const litePayload = {
          ...payload,
          lines: lines.map((l) => ({ ...l, photoDataUrl: '' })),
          selectedGroups: selectedGroups.map((g) => ({
            ...g,
            specs: (g.specs || []).map((s) => ({ ...s, photoDataUrl: '' }))
          }))
        };
        localStorage.setItem(draftKey, JSON.stringify(litePayload));
      } catch {
        // Ignore storage errors when quota unavailable
      }
    }
  }, [
    draftKey,
    tab,
    selectedCustomer,
    lines,
    activeServiceId,
    selectedGroups,
    discountPercent,
    gstRatePercent,
    gstInclusive,
    customerGstin,
    advancePaid,
    paymentMode,
    pickupTime,
    activeBillForTags
  ]);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  function resolveCatalogPrice(boot, garmentName, serviceId) {
    if (!boot) return 100;
    const srv = boot.services.find((s) => s.id === Number(serviceId));
    const cat = boot.catalog.find((c) => c.name === garmentName);
    if (boot.settings.price_list_mode === 'store_wise' && cat && srv) {
      const sp = boot.storePrices.find((p) => p.garment_catalog_id === cat.id && p.service_id === srv.id);
      if (sp) return Number(sp.price);
    }
    if (cat && srv) {
      const lower = srv.name.toLowerCase();
      if (lower.includes('dry')) return Number(cat.dry_clean_price);
      if (lower.includes('wash') && lower.includes('iron')) return Number(cat.wash_iron_price || Math.round(cat.wash_price * 1.2));
      if (lower.includes('iron')) return Number(cat.iron_price);
      return Number(cat.wash_price);
    }
    return Number(srv?.base_price || 100);
  }

  const loadBootstrap = async () => {
    const data = await apiFetch(`/api/store/bootstrap${storeQuery}`);
    setBootstrap(data);
    if (Array.isArray(data.riders)) setRidersList(data.riders);
    if (data.services.length > 0 && !activeServiceId) {
      setActiveServiceId(data.services[0].id);
    }
  };

  const loadRiders = async () => {
    const data = await apiFetch(`/api/store/riders${storeQuery}`);
    setRidersList(data.riders || []);
  };

  const loadStoreAnalytics = async (targetPage = dashPage) => {
    const params = new URLSearchParams({
      filterType: dashFilterType,
      date: dashFilterDate,
      month: dashFilterMonth,
      year: dashFilterYear,
      from: dashFilterFrom,
      to: dashFilterTo,
      page: String(targetPage),
      limit: '10'
    });
    if (overrideStoreId) params.set('storeId', overrideStoreId);
    const data = await apiFetch(`/api/store/analytics?${params.toString()}`);
    setStoreAnalytics(data);
  };

  const loadShiftClose = async (targetDate = shiftDate) => {
    const params = new URLSearchParams({ date: targetDate });
    if (overrideStoreId) params.set('storeId', overrideStoreId);
    const data = await apiFetch(`/api/store/shift-close?${params.toString()}`);
    setShiftData(data);
  };

  const loadBills = async (targetPage = billsPage) => {
    const params = new URLSearchParams({
      page: String(targetPage),
      limit: '50'
    });
    if (overrideStoreId) params.set('storeId', overrideStoreId);
    if (billStatusFilter) params.set('status', billStatusFilter);
    if (billSearch.trim()) params.set('q', billSearch.trim());
    if (ordersFilterType === 'today') {
      params.set('filterType', 'date');
      params.set('date', toLocalIso());
    } else if (ordersFilterType === 'yesterday') {
      params.set('filterType', 'date');
      params.set('date', toLocalIso(new Date(Date.now() - 86400000)));
    } else if (ordersFilterType !== 'all') {
      params.set('filterType', ordersFilterType);
      params.set('date', ordersFilterDate);
      params.set('month', ordersFilterMonth);
      params.set('year', ordersFilterYear);
      params.set('from', ordersFilterFrom);
      params.set('to', ordersFilterTo);
    }
    const data = await apiFetch(`/api/store/bills?${params.toString()}`);
    setBills(data.bills || []);
    if (data.pagination) setBillsPagination(data.pagination);
  };

  const searchCustomers = async (q = custQuery) => {
    const params = new URLSearchParams();
    if (overrideStoreId) params.set('storeId', overrideStoreId);
    if (q.trim()) params.set('q', q.trim());
    const data = await apiFetch(`/api/store/customers?${params.toString()}`);
    setCustResults(data.customers);
  };

  useEffect(() => {
    loadBootstrap().catch((e) => showToast(e.message, 'error'));
    loadBills(1).catch(() => {});
    loadRiders().catch(() => {});
    loadShiftClose().catch(() => {});
    searchCustomers('').catch(() => {});
  }, [overrideStoreId]);

  useEffect(() => {
    setBillsPage(1);
    loadBills(1).catch(() => {});
  }, [billStatusFilter, ordersFilterType, ordersFilterDate, ordersFilterMonth, ordersFilterYear, ordersFilterFrom, ordersFilterTo]);

  useEffect(() => {
    setDashPage(1);
    loadStoreAnalytics(1).catch(() => {});
  }, [overrideStoreId, dashFilterType, dashFilterDate, dashFilterMonth, dashFilterYear, dashFilterFrom, dashFilterTo]);

  useEffect(() => {
    loadShiftClose().catch(() => {});
  }, [overrideStoreId, shiftDate]);

  const handleServiceTabChange = (srvId) => {
    setActiveServiceId(srvId);
    setSelectedGroups((prev) =>
      prev.map((g) => ({
        ...g,
        service_id: srvId,
        price: bootstrap ? resolveCatalogPrice(bootstrap, g.garment_name, srvId) : g.price
      }))
    );
  };

  const toggleGarmentGroup = (garmentName) => {
    setSelectedGroups((prev) => {
      const exists = prev.some((g) => g.garment_name === garmentName);
      if (exists) {
        return prev.filter((g) => g.garment_name !== garmentName);
      }
      const srvId = activeServiceId || bootstrap?.services?.[0]?.id || '';
      const price = bootstrap ? resolveCatalogPrice(bootstrap, garmentName, srvId) : 80;
      return [
        ...prev,
        {
          id: Date.now() + Math.random(),
          garment_name: garmentName,
          service_id: srvId,
          price,
          qty: 1,
          specs: [createEmptySpec()]
        }
      ];
    });
  };

  const handleGroupChange = (groupId, field, value) => {
    setSelectedGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const next = { ...g, [field]: value };
        if (field === 'service_id' && bootstrap) {
          next.price = resolveCatalogPrice(bootstrap, next.garment_name, value);
        }
        return next;
      })
    );
  };

  const handleGroupQtyChange = (groupId, rawQty) => {
    const newQty = Math.max(1, Math.min(20, Number(rawQty) || 1));
    setSelectedGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const currentSpecs = g.specs || [createEmptySpec()];
        let nextSpecs;
        if (newQty > currentSpecs.length) {
          nextSpecs = [...currentSpecs];
          while (nextSpecs.length < newQty) {
            nextSpecs.push(createEmptySpec());
          }
        } else {
          nextSpecs = currentSpecs.slice(0, newQty);
        }
        return { ...g, qty: newQty, specs: nextSpecs };
      })
    );
  };

  const handleGroupSpecChange = (groupId, specIndex, field, value) => {
    setSelectedGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const nextSpecs = [...(g.specs || [])];
        nextSpecs[specIndex] = { ...(nextSpecs[specIndex] || createEmptySpec()), [field]: value };
        return { ...g, specs: nextSpecs };
      })
    );
  };

  const toggleGroupTopUp = (groupId, specIndex, name) => {
    setSelectedGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const nextSpecs = [...(g.specs || [])];
        const spec = nextSpecs[specIndex] || createEmptySpec();
        const exists = spec.topUps.includes(name);
        nextSpecs[specIndex] = {
          ...spec,
          topUps: exists ? spec.topUps.filter((t) => t !== name) : [...spec.topUps, name]
        };
        return { ...g, specs: nextSpecs };
      })
    );
  };

  const toggleGroupDefectChip = (groupId, specIndex, chip) => {
    setSelectedGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const nextSpecs = [...(g.specs || [])];
        const spec = nextSpecs[specIndex] || createEmptySpec();
        const parts = spec.defects
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const idx = parts.findIndex((p) => p.toLowerCase() === chip.toLowerCase());
        if (idx > -1) parts.splice(idx, 1);
        else parts.push(chip);
        nextSpecs[specIndex] = { ...spec, defects: parts.join(', ') };
        return { ...g, specs: nextSpecs };
      })
    );
  };

  const handleGroupPhotoUpload = (groupId, specIndex, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      if (!rawUrl.startsWith('data:image/')) {
        handleGroupSpecChange(groupId, specIndex, 'photoDataUrl', rawUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxSide = 800;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const compressed = canvas.toDataURL('image/jpeg', 0.78);
          handleGroupSpecChange(groupId, specIndex, 'photoDataUrl', compressed);
        } else {
          handleGroupSpecChange(groupId, specIndex, 'photoDataUrl', rawUrl);
        }
      };
      img.onerror = () => handleGroupSpecChange(groupId, specIndex, 'photoDataUrl', rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const copyGroupFirstSpecToAll = (groupId) => {
    setSelectedGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const first = g.specs?.[0] || createEmptySpec();
        const nextSpecs = (g.specs || []).map(() => ({
          ...first,
          topUps: [...first.topUps]
        }));
        return { ...g, specs: nextSpecs };
      })
    );
    showToast('Copied Piece #1 color & specifications to all pieces');
  };

  const addGarmentLine = () => {
    if (selectedGroups.length === 0) {
      return showToast('Select at least one cloth from above first', 'error');
    }

    const builtAll = [];
    for (const group of selectedGroups) {
      const qty = Math.max(1, Math.min(20, Number(group.qty) || 1));
      if (!group.garment_name.trim() || !group.service_id || !(Number(group.price) > 0)) {
        return showToast(`Enter valid service and positive price for ${group.garment_name}`, 'error');
      }
      const activeSpecs = (group.specs || []).slice(0, qty);
      const missingIdx = activeSpecs.findIndex((sp) => !sp?.color?.trim());
      if (missingIdx !== -1) {
        return showToast(
          qty > 1
            ? `Please select color for ${group.garment_name} (Piece #${missingIdx + 1})`
            : `Please select color for ${group.garment_name}`,
          'error'
        );
      }

      const srv = bootstrap?.services.find((s) => s.id === Number(group.service_id));
      activeSpecs.forEach((spec, i) => {
        const topUpSum = (spec.topUps || []).reduce(
          (acc, name) => acc + (TOP_UP_OPTIONS.find((t) => t.name === name)?.price || 0),
          0
        );
        builtAll.push({
          id: Date.now() + Math.random() + builtAll.length + i,
          garment_name: group.garment_name,
          color: spec.color.trim(),
          service_id: group.service_id,
          service_name: srv?.name || '',
          price: Number(group.price) + topUpSum,
          defects: (spec.defects || '').trim(),
          brand: (spec.brand || '').trim(),
          top_ups: (spec.topUps || []).join(', '),
          photoDataUrl: spec.photoDataUrl || ''
        });
      });
    }

    setLines((prev) => [...prev, ...builtAll]);
    setSelectedGroups([]);
    showToast(`Added ${builtAll.length} garment(s) to bill!`);
  };

  const checkPhoneDuplicate = async (phoneVal) => {
    setNewCust((p) => ({ ...p, phone: phoneVal }));
    const digits = String(phoneVal || '').replace(/\D/g, '');
    if (digits.length < 10) {
      setDuplicatePhoneMatch(null);
      return;
    }
    try {
      const data = await apiFetch(`/api/store/customers/check-phone?phone=${encodeURIComponent(digits)}`);
      setDuplicatePhoneMatch(data.exists ? data.customer : null);
    } catch {
      setDuplicatePhoneMatch(null);
    }
  };

  const handleHomeSearch = async (val) => {
    setHomeQuery(val);
    if (homeSearchMode === 'customer') {
      const params = new URLSearchParams();
      if (overrideStoreId) params.set('storeId', overrideStoreId);
      if (val.trim()) params.set('q', val.trim());
      const data = await apiFetch(`/api/store/customers?${params.toString()}`);
      setHomeCustResults(data.customers);
    }
  };

  const startFreshBillingForCustomer = (customer) => {
    setSelectedCustomer(customer);
    setActiveBillForTags(null);
    setLines([]);
    setSelectedGroups([]);
    setCategoryFilter('All');
    setDiscountPercent(0);
    setGstRatePercent(null);
    setGstInclusive(null);
    setCustomerGstin('');
    setAdvancePaid(0);
    setPaymentMode('cash');
    setPickupTime(toLocalDateTimeInput());
    setTab('billing');
  };

  const handleCreateCustomer = async (e) => {
    e.preventDefault();
    if (duplicatePhoneMatch) {
      return showToast(
        `Customer with this mobile number already exists (${duplicatePhoneMatch.customer_code} — ${duplicatePhoneMatch.name})`,
        'error'
      );
    }
    try {
      const data = await apiFetch('/api/store/customers', {
        method: 'POST',
        body: { ...newCust, storeId: overrideStoreId || user.store_id }
      });
      setShowNewCust(false);
      setNewCustomerModalOpen(false);
      setNewCust({ name: '', phone: '', address: '' });
      setDuplicatePhoneMatch(null);
      startFreshBillingForCustomer(data.customer);
      searchCustomers('');
      showToast(`Customer created: ${data.customer.customer_code}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const subtotal = useMemo(() => lines.reduce((sum, l) => sum + Number(l.price), 0), [lines]);
  const safeDiscount = Number(discountPercent) || 0;
  const effectiveGstRate =
    gstRatePercent !== null && gstRatePercent !== undefined
      ? Number(gstRatePercent)
      : Number(bootstrap?.settings?.gst_rate_percent ?? 18);
  const effectiveGstInclusive =
    gstInclusive !== null && gstInclusive !== undefined
      ? Boolean(gstInclusive)
      : bootstrap?.settings?.gst_inclusive ?? true;
  const taxCalc = useMemo(
    () =>
      calculateClientBillTax({
        subtotal,
        discountPercent: Math.max(0, safeDiscount),
        gstRatePercent: effectiveGstRate,
        gstInclusive: effectiveGstInclusive
      }),
    [subtotal, safeDiscount, effectiveGstRate, effectiveGstInclusive]
  );
  const discountAmount = taxCalc.discountAmount;
  const totalAmount = taxCalc.totalAmount;
  const deliveryPreview = useMemo(
    () => computeClientDeliveryPreview(pickupTime, lines, bootstrap?.services || []),
    [pickupTime, lines, bootstrap]
  );

  const handlePunchBill = async () => {
    if (!selectedCustomer) return showToast('Select or create a customer first', 'error');
    if (lines.length === 0) return showToast('Add at least one garment line', 'error');
    const maxDisc = bootstrap?.settings?.max_discount_percent ?? 15;
    if (safeDiscount < 0 || safeDiscount > maxDisc) {
      return showToast(`Discount must be between 0% and ${maxDisc}%`, 'error');
    }
    if (effectiveGstRate < 0 || effectiveGstRate > 28) {
      return showToast('GST rate must be between 0% and 28%', 'error');
    }
    const adv = Number(advancePaid) || 0;
    if (adv < 0 || adv > totalAmount) {
      return showToast(`Advance must be between ₹0 and ₹${totalAmount}`, 'error');
    }

    try {
      const data = await apiFetch('/api/store/bills', {
        method: 'POST',
        body: {
          storeId: overrideStoreId || user.store_id,
          customerId: selectedCustomer.id,
          items: lines,
          discountPercent: safeDiscount,
          gstRatePercent: effectiveGstRate,
          gstInclusive: effectiveGstInclusive,
          customerGstin,
          advancePaid: adv,
          paymentMode,
          pickupTime: new Date(pickupTime).toISOString()
        }
      });
      setActiveBillForTags(data.bill);
      setLines([]);
      setDiscountPercent(0);
      setGstRatePercent(null);
      setGstInclusive(null);
      setCustomerGstin('');
      setAdvancePaid(0);
      loadBills();
      loadStoreAnalytics();
      loadShiftClose();
      showToast(`Bill ${data.bill.bill_number} punched! Now print and scan all tags to close the bill.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleUpdateBillGst = async (billId, gstPayload) => {
    try {
      const data = await apiFetch(`/api/store/bills/${billId}/gst${storeQuery}`, {
        method: 'PATCH',
        body: gstPayload
      });
      if (data.bill) {
        setActiveBillForTags((prev) => (prev && prev.id === billId ? data.bill : prev));
      }
      await loadBills();
      await loadStoreAnalytics();
      await loadShiftClose();
      showToast(
        `Bill GST updated (${data.bill.gst_rate_percent}% ${data.bill.gst_inclusive ? 'Incl.' : 'Extra'})`
      );
      return true;
    } catch (err) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handlePrintTags = async (billId) => {
    try {
      const data = await apiFetch(`/api/store/bills/${billId}/print-tags${storeQuery}`, { method: 'POST' });
      setActiveBillForTags((prev) => (prev ? { ...prev, ...data.bill } : data.bill));
      loadBills();
      showToast('Tags marked as printed. Now scan every tag to unlock/close the bill.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleGatekeeperScan = async (barcodeValue) => {
    const code = (barcodeValue || gateScanInput).trim();
    if (!code || !activeBillForTags) return;
    try {
      const data = await apiFetch(`/api/store/bills/${activeBillForTags.id}/scan-tag${storeQuery}`, {
        method: 'POST',
        body: { barcode: code, storeId: overrideStoreId || user.store_id }
      });
      setActiveBillForTags((prev) => ({ ...prev, ...data.bill }));
      setGateScanInput('');
      loadBills();
      if (data.allScanned) {
        showToast('All tags scanned! Bill is closed & WhatsApp Pickup+Bill message queued.');
        onWhatsAppTriggered?.();
      } else {
        showToast(`Tag ${code} verified!`);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handlePriceIncrease = async (e) => {
    e.preventDefault();
    if (!priceModal) return;
    try {
      await apiFetch(`/api/store/items/${priceModal.item.id}/price${storeQuery}`, {
        method: 'PATCH',
        body: {
          storeId: overrideStoreId || user.store_id,
          newPrice: Number(priceModal.newPrice),
          reason: priceModal.reason
        }
      });
      setPriceModal(null);
      loadBills();
      showToast('Item price increased & recorded in audit log.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCancelRequest = async (e) => {
    e.preventDefault();
    if (!cancelModal) return;
    try {
      await apiFetch(`/api/store/bills/${cancelModal.bill.id}/cancellation-request${storeQuery}`, {
        method: 'POST',
        body: {
          storeId: overrideStoreId || user.store_id,
          requestType: cancelModal.requestType,
          reason: cancelModal.reason,
          refundAmount: Number(cancelModal.refundAmount) || 0
        }
      });
      setCancelModal(null);
      loadBills();
      showToast('Request submitted to Super Admin for approval.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleBillWorkshopStatus = async (bill, action) => {
    try {
      const data = await apiFetch(`/api/store/bills/${bill.id}/workshop-status${storeQuery}`, {
        method: 'POST',
        body: { action }
      });
      loadBills();
      if (data.whatsappMessage) {
        onWhatsAppTriggered?.();
      }
      showToast(
        action === 'sent_to_workshop'
          ? `Bill ${bill.bill_number} marked Sent to Workshop.`
          : `Bill ${bill.bill_number} marked Received from Workshop (Ready).`
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handlePartialSplit = async (e) => {
    e.preventDefault();
    if (!partialModal || partialModal.selectedIds.length === 0) {
      return showToast('Please select at least 1 garment for partial bill.', 'error');
    }
    setPartialModal((p) => (p ? { ...p, submitting: true } : null));
    try {
      const data = await apiFetch(`/api/store/bills/${partialModal.bill.id}/partial-split${storeQuery}`, {
        method: 'POST',
        body: { itemIds: partialModal.selectedIds, reason: partialModal.reason }
      });
      await loadBills();
      setPartialModal((p) =>
        p
          ? {
              ...p,
              submitting: false,
              result: { originalBill: data.originalBill, partialBill: data.partialBill }
            }
          : null
      );
      showToast(
        `Partial Bill Created: ${data.originalBill.bill_number} (${formatRupees(data.originalBill.total_amount)}) & ${data.partialBill.bill_number} (${formatRupees(data.partialBill.total_amount)})`
      );
    } catch (err) {
      setPartialModal((p) => (p ? { ...p, submitting: false } : null));
      showToast(err.message, 'error');
    }
  };

  const handleTransferScan = async (barcodeVal) => {
    const code = (barcodeVal || transferBarcode).trim();
    if (!code) return;
    try {
      const data = await apiFetch(`/api/store/scan${storeQuery}`, {
        method: 'POST',
        body: {
          storeId: overrideStoreId || user.store_id,
          barcode: code,
          action: scanMode,
          paymentAmount: scanMode === 'deliver' ? Number(deliveryPayAmt) || 0 : 0,
          paymentMode: deliveryPayMode
        }
      });
      setTransferBarcode('');
      setDeliveryPayAmt(0);
      loadBills();
      if (data.whatsappMessage) {
        onWhatsAppTriggered?.();
      }
      showToast(`Garment ${data.item.garment_id} -> ${STAGE_LABELS[data.item.workflow_stage]}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleAssignRider = async (billId, rider) => {
    try {
      await apiFetch(`/api/store/bills/${billId}/rider${storeQuery}`, {
        method: 'PATCH',
        body: { rider, storeId: overrideStoreId || user.store_id }
      });
      loadBills();
      showToast(rider ? `Assigned rider: ${rider}` : 'Rider cleared');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeliverWholeBill = async (bill) => {
    const balance = Math.max(0, Number(bill.total_amount) - Number(bill.paid_amount));
    const mode = deliverBillPayMode[bill.id] || 'cash';
    try {
      await apiFetch(`/api/store/bills/${bill.id}/deliver-all${storeQuery}`, {
        method: 'POST',
        body: {
          storeId: overrideStoreId || user.store_id,
          paymentAmount: balance,
          paymentMode: mode
        }
      });
      loadBills();
      loadStoreAnalytics();
      loadShiftClose();
      showToast(`Bill ${bill.bill_number} delivered${balance > 0 ? ` • Collected ${formatRupees(balance)} (${mode.toUpperCase()})` : ''}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCollectPayment = async (e) => {
    e.preventDefault();
    if (!paymentModal) return;
    try {
      await apiFetch(`/api/store/bills/${paymentModal.bill.id}/payment${storeQuery}`, {
        method: 'POST',
        body: {
          storeId: overrideStoreId || user.store_id,
          amount: Number(paymentModal.amount),
          paymentMode: paymentModal.paymentMode,
          note: paymentModal.note
        }
      });
      setPaymentModal(null);
      await loadBills();
      loadStoreAnalytics();
      loadShiftClose();
      showToast(`Payment collected for ${paymentModal.bill.bill_number}`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleRescheduleBill = async (e) => {
    e.preventDefault();
    if (!rescheduleModal) return;
    try {
      await apiFetch(`/api/store/bills/${rescheduleModal.bill.id}/reschedule${storeQuery}`, {
        method: 'PATCH',
        body: {
          storeId: overrideStoreId || user.store_id,
          deliveryDate: rescheduleModal.deliveryDate,
          remarks: rescheduleModal.remarks,
          reason: rescheduleModal.reason
        }
      });
      setRescheduleModal(null);
      await loadBills();
      loadStoreAnalytics();
      showToast(`Bill ${rescheduleModal.bill.bill_number} updated`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleAddRider = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/store/riders${storeQuery}`, {
        method: 'POST',
        body: {
          storeId: overrideStoreId || user.store_id,
          name: newRiderForm.name,
          phone: newRiderForm.phone,
          vehicle_no: newRiderForm.vehicle_no
        }
      });
      setNewRiderForm({ open: false, name: '', phone: '', vehicle_no: '' });
      await loadRiders();
      showToast('In-house rider added');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleShiftCloseSubmit = async (e) => {
    e.preventDefault();
    if (shiftCashInput === '') return;
    try {
      const res = await apiFetch(`/api/store/shift-close${storeQuery}`, {
        method: 'POST',
        body: {
          storeId: overrideStoreId || user.store_id,
          date: shiftDate,
          actualCash: Number(shiftCashInput),
          notes: shiftNotes
        }
      });
      setShiftCashInput('');
      setShiftNotes('');
      await loadShiftClose(shiftDate);
      showToast(
        `Shift closed for ${shiftDate} (Variance: ${formatRupees(res.closure.variance)})`
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const openCustomerHistory = async (custId) => {
    try {
      const data = await apiFetch(`/api/store/customers/${custId}${storeQuery}`);
      setCustomerHistoryModal(data);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleUpdateCustomer = async (e) => {
    e.preventDefault();
    const c = customerHistoryModal.customer;
    try {
      const data = await apiFetch(`/api/store/customers/${c.id}${storeQuery}`, {
        method: 'PATCH',
        body: { name: c.name, phone: c.phone, address: c.address, storeId: overrideStoreId || user.store_id }
      });
      setCustomerHistoryModal((prev) => ({ ...prev, customer: data.customer }));
      searchCustomers();
      showToast('Customer updated');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const categories = useMemo(() => {
    const cats = new Set((bootstrap?.catalog || []).map((c) => c.category || 'Men'));
    return ['All', ...Array.from(cats)];
  }, [bootstrap]);

  const filteredCatalog = useMemo(() => {
    const list = bootstrap?.catalog || [];
    if (categoryFilter === 'All') return list;
    return list.filter((c) => (c.category || 'Men') === categoryFilter);
  }, [bootstrap, categoryFilter]);

  const waitingForWorkshopBills = useMemo(
    () =>
      bills.filter(
        (b) => !['cancelled', 'refunded', 'tags_pending'].includes(b.status) && (b.items || []).some((i) => i.workflow_stage === 'billed')
      ).length,
    [bills]
  );

  const eveningDeliveryBills = useMemo(
    () =>
      bills.filter(
        (b) => !['cancelled', 'refunded', 'tags_pending', 'delivered'].includes(b.status) && (b.items || []).some((i) => i.workflow_stage !== 'delivered')
      ),
    [bills]
  );

  // Flatten items for transfer tab
  const allStoreItems = useMemo(
    () =>
      bills
        .filter((b) => !['cancelled', 'refunded', 'tags_pending'].includes(b.status))
        .flatMap((b) =>
          (b.items || []).map((it) => ({
            ...it,
            bill_number: b.bill_number,
            customer_name: b.customer_name,
            customer_code: b.customer_code,
            delivery_date: b.delivery_date,
            balance_due: Math.max(0, Number(b.total_amount) - Number(b.paid_amount))
          }))
        ),
    [bills]
  );

  const transferCandidates = useMemo(() => {
    if (scanMode === 'sent_to_workshop') return allStoreItems.filter((i) => i.workflow_stage === 'billed');
    if (scanMode === 'received_at_store')
      return allStoreItems.filter((i) => ['dispatched_to_store', 'finishing', 'quality_check'].includes(i.workflow_stage));
    return allStoreItems.filter((i) => i.workflow_stage === 'received_at_store');
  }, [allStoreItems, scanMode]);

  const todayIso = toLocalIso();

  return (
    <div className="space-y-4 lg:space-y-0 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col print:block print:h-auto">
      {toast && (
        <div
          className={`no-print fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-xl border text-sm font-medium flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-rose-950 text-rose-100 border-rose-500'
              : 'bg-zinc-900 text-amber-200 border-amber-500/50'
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
            {bootstrap?.store?.code || user.store_code}
          </span>
          <span className="font-bold text-sm text-zinc-900 truncate">
            {String(bootstrap?.store?.name || user.store_name || '').replace(/\s+Studio$/i, '')}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 text-amber-300 text-xs font-semibold cursor-pointer"
          aria-label="Toggle Store Menu"
        >
          {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          <span>{sidebarOpen ? 'Close' : 'Menu'}</span>
        </button>
      </div>

      {/* Store Workspace: Vertical Sidebar + Main Content */}
      <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 items-start lg:items-stretch relative lg:flex-1 lg:min-h-0 print:block">
        {sidebarOpen && (
          <div
            className="fixed inset-0 bg-black/40 z-30 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Left Vertical Sidebar */}
        <aside
          className={`no-print shrink-0 bg-white rounded-2xl border border-zinc-200 shadow-sm p-3.5 sm:p-4 space-y-4 transition-all duration-200 flex flex-col justify-between panel-scroll ${
            sidebarOpen
              ? 'fixed inset-y-3 left-3 z-40 w-72 overflow-y-auto lg:static'
              : 'hidden lg:flex'
          } ${sidebarCollapsed ? 'lg:w-20' : 'lg:w-72'} lg:h-full lg:max-h-full lg:overflow-y-auto lg:overscroll-contain`}
        >
          <div className="space-y-4">
            <div className="bg-zinc-950 text-zinc-100 rounded-xl p-3 border border-amber-500/30 space-y-1.5">
              <div className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between gap-2'}`}>
                {!sidebarCollapsed && (
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg bg-amber-400 text-zinc-950 shrink-0">
                      {bootstrap?.store?.code || user.store_code}
                    </span>
                    <div className="min-w-0">
                      <h1 className="text-sm font-bold text-white leading-tight truncate">
                        {String(bootstrap?.store?.name || user.store_name || '').replace(/\s+Studio$/i, '')}
                      </h1>
                      <div className="text-[10px] font-semibold text-amber-400 uppercase tracking-wider">Store Panel</div>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed((v) => !v)}
                  className="hidden lg:inline-flex p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-400 cursor-pointer shrink-0"
                  title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
                >
                  {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <nav className="flex flex-col gap-1.5" aria-label="Store Panel Navigation">
              {[
                { id: 'home', label: 'Home', icon: Home },
                { id: 'dashboard', label: 'Daily Dashboard', icon: LayoutDashboard },
                ...(tab === 'billing'
                  ? [{ id: 'billing', label: 'New Bill & Tags', icon: Receipt }]
                  : []),
                { id: 'orders', label: 'Previous Orders', icon: TrendingUp },
                { id: 'customers', label: 'Customers', icon: Users },
                { id: 'feedback', label: 'Feedback', icon: MessageSquare }
              ].map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => {
                      setTab(t.id);
                      setSidebarOpen(false);
                    }}
                    title={sidebarCollapsed ? t.label : undefined}
                    className={`w-full flex items-center ${
                      sidebarCollapsed ? 'justify-center px-2 py-3' : 'gap-3 px-3.5 py-3 text-left'
                    } rounded-xl text-[13px] font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-zinc-900 text-amber-300 shadow-md ring-1 ring-amber-500/30'
                        : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950'
                    }`}
                  >
                    <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-amber-400' : 'text-zinc-500'}`} />
                    {!sidebarCollapsed && <span className="leading-snug flex-1">{t.label}</span>}
                    {!sidebarCollapsed && active && <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />}
                  </button>
                );
              })}
            </nav>
          </div>

          {!sidebarCollapsed && (
            <div className="hidden lg:block pt-3 border-t border-zinc-100 text-[11px] text-zinc-400 px-1">
              Super Dry Cleaning Studio • POS
            </div>
          )}
        </aside>

        {/* Right Main Content */}
        <div
          ref={mainScrollRef}
          className="flex-1 min-w-0 w-full space-y-5 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:pr-1.5 panel-scroll print:h-auto print:overflow-visible"
        >

      {/* TAB 0: QDC-STYLE STORE HOME (Search Customer / Search Invoice + Add New Customer + Daily Dashboard) */}
      {tab === 'home' && (
        <div className="max-w-3xl w-full mx-auto py-6 lg:min-h-[calc(100vh-8rem)] flex flex-col justify-center space-y-5 no-print">
          <div className="bg-white rounded-2xl border border-zinc-200 p-6 sm:p-8 shadow-sm space-y-5">
            <div className="space-y-2 text-xs sm:text-sm">
              <label className="flex items-center gap-2.5 cursor-pointer font-medium text-zinc-900">
                <input
                  type="radio"
                  name="homeSearchMode"
                  checked={homeSearchMode === 'customer'}
                  onChange={() => {
                    setHomeSearchMode('customer');
                    setHomeQuery('');
                    setHomeCustResults([]);
                  }}
                  className="accent-zinc-900"
                />
                Search Customer (Name, Address, Mobile Number or Customer ID)
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer font-medium text-zinc-900">
                <input
                  type="radio"
                  name="homeSearchMode"
                  checked={homeSearchMode === 'invoice'}
                  onChange={() => {
                    setHomeSearchMode('invoice');
                    setHomeQuery('');
                    setHomeCustResults([]);
                  }}
                  className="accent-zinc-900"
                />
                Search Invoice (Bill Number)
              </label>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                value={homeQuery}
                onChange={(e) => handleHomeSearch(e.target.value)}
                placeholder={
                  homeSearchMode === 'customer'
                    ? 'Search customer by mobile number, name, address, or ID (e.g. CHA-000123)...'
                    : 'Search bill / invoice number (e.g. CHA-1202-00046)...'
                }
                className="w-full border-2 border-zinc-200 focus:border-amber-500 rounded-xl pl-10 pr-4 py-3 text-sm outline-none transition"
              />
            </div>

            {/* Live Search Results */}
            {homeQuery.trim() && homeSearchMode === 'customer' && (
              <div className="border border-zinc-200 rounded-xl divide-y divide-zinc-100 max-h-64 overflow-y-auto">
                {homeCustResults.length === 0 ? (
                  <div className="p-4 text-center text-xs text-zinc-500">
                    No matching customer found. Click <strong>Add New Customer</strong> below to register them.
                  </div>
                ) : (
                  homeCustResults.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-amber-50/70 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <strong className="text-sm text-zinc-900">{c.name}</strong>
                          <span className="font-mono text-[11px] font-bold bg-zinc-900 text-amber-300 px-2 py-0.5 rounded">
                            {c.customer_code}
                          </span>
                        </div>
                        <div className="text-zinc-600 mt-0.5">
                          {c.phone} • {c.address}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => openCustomerHistory(c.id)}
                          className="px-3 py-1.5 rounded-lg border border-zinc-300 hover:bg-zinc-100 font-semibold text-zinc-800 cursor-pointer"
                        >
                          Details
                        </button>
                        <button
                          onClick={() => startFreshBillingForCustomer(c)}
                          className="px-3 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                        >
                          + New Order
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {homeQuery.trim() && homeSearchMode === 'invoice' && (
              <div className="border border-zinc-200 rounded-xl divide-y divide-zinc-100 max-h-64 overflow-y-auto">
                {(() => {
                  const matched = bills.filter((b) =>
                    `${b.bill_number} ${b.customer_name} ${b.customer_phone} ${b.customer_code}`
                      .toLowerCase()
                      .includes(homeQuery.trim().toLowerCase())
                  );
                  if (matched.length === 0) {
                    return <div className="p-4 text-center text-xs text-zinc-500">No invoice found for &ldquo;{homeQuery}&rdquo;.</div>;
                  }
                  return matched.slice(0, 12).map((b) => (
                    <div
                      key={b.id}
                      onClick={() => {
                        setActiveBillForTags(b);
                        setTab('billing');
                      }}
                      className="p-3 flex items-center justify-between gap-2 hover:bg-amber-50/70 text-xs cursor-pointer"
                    >
                      <div>
                        <span className="font-mono font-bold text-sm text-zinc-900">{b.bill_number}</span>
                        <span className="ml-2 text-zinc-600">
                          {b.customer_name} ({b.customer_code})
                        </span>
                      </div>
                      <div className="text-right">
                        <strong className="text-zinc-900">{formatRupees(b.total_amount)}</strong>
                        <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold uppercase">
                          {b.status.replace('_', ' ')}
                        </span>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            )}

            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setDuplicatePhoneMatch(null);
                  setNewCust({ name: '', phone: '', address: '' });
                  setNewCustomerModalOpen(true);
                }}
                className="w-full inline-flex items-center justify-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-bold py-3.5 px-8 rounded-xl text-sm shadow cursor-pointer transition"
              >
                <UserPlus className="w-4 h-4" /> Add New Customer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB: STORE DAILY DASHBOARD */}
      {tab === 'dashboard' && (
        <div className="space-y-4 no-print">
          {/* Filter Controls: Date, Monthly, Yearly, Custom, All Time */}
          <div className="bg-zinc-950 text-zinc-100 rounded-2xl p-3.5 sm:p-4 border border-amber-500/30 shadow-md">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 text-zinc-400 font-semibold mr-1">
                <Calendar className="w-3.5 h-3.5 text-amber-400" /> Filter:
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
                  onClick={() => setDashFilterType(f.id)}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                    dashFilterType === f.id
                      ? 'bg-amber-400 text-zinc-950 shadow'
                      : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700'
                  }`}
                >
                  {f.label}
                </button>
              ))}

              <div className="flex flex-wrap items-center gap-2 ml-auto">
                {dashFilterType === 'date' && (
                  <DateDropdownGroup value={dashFilterDate} onChange={setDashFilterDate} showDay showMonth />
                )}
                {dashFilterType === 'month' && (
                  <DateDropdownGroup value={dashFilterMonth} onChange={setDashFilterMonth} showDay={false} showMonth />
                )}
                {dashFilterType === 'year' && (
                  <DateDropdownGroup value={dashFilterYear} onChange={setDashFilterYear} showDay={false} showMonth={false} />
                )}
                {dashFilterType === 'custom' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <DateDropdownGroup label="From:" value={dashFilterFrom} onChange={setDashFilterFrom} showDay showMonth />
                    <DateDropdownGroup label="To:" value={dashFilterTo} onChange={setDashFilterTo} showDay showMonth />
                  </div>
                )}
                {dashFilterType === 'all' && (
                  <span className="text-[11px] font-medium text-amber-300/90 bg-zinc-900 border border-zinc-700 px-2.5 py-1 rounded-lg">
                    Showing All-Time Records
                  </span>
                )}
              </div>
            </div>
          </div>

          {(() => {
            const matchesDashFilter = (rawDate) => {
              if (dashFilterType === 'all') return true;
              const iso = String(rawDate || '').slice(0, 10);
              if (!iso) return false;
              if (dashFilterType === 'date') return iso === dashFilterDate;
              if (dashFilterType === 'month') return iso.slice(0, 7) === dashFilterMonth;
              if (dashFilterType === 'year') return iso.slice(0, 4) === dashFilterYear;
              if (dashFilterType === 'custom') return iso >= dashFilterFrom && iso <= dashFilterTo;
              return true;
            };

            const summary = storeAnalytics?.summary || {
              totalBills: 0,
              cancelledBills: 0,
              pendingDeliveries: 0,
              readyBills: 0,
              todayOrders: 0,
              todayRevenue: 0,
              grossRevenue: 0,
              discountTotal: 0,
              netRevenue: 0,
              paidAmount: 0,
              refundTotal: 0,
              balanceDue: 0,
              totalGarments: 0,
              completedGarments: 0,
              deliveredCount: 0,
              readyAtStoreCount: 0,
              inProgressGarments: 0
            };
            const stageCounts = storeAnalytics?.stageCounts || {};
            const filteredCustomers =
              dashFilterType === 'all' ? custResults : custResults.filter((c) => matchesDashFilter(c.created_at));
            const inWorkshopPcs =
              (stageCounts.sent_to_workshop || 0) +
              (stageCounts.workshop_arrived || 0) +
              (stageCounts.washing || 0) +
              (stageCounts.finishing || 0) +
              (stageCounts.quality_check || 0) +
              (stageCounts.reprocess || 0);
            const last7Days = storeAnalytics?.last7DaysRevenue || [];
            const maxRev = Math.max(1, ...last7Days.map((d) => Number(d.revenue || 0)));
            const totalPcs = Number(summary.totalGarments || 0);
            const billedPcs = Number(stageCounts.billed || 0);
            const readyPcs = Number(summary.readyAtStoreCount || 0);
            const deliveredPcs = Number(summary.deliveredCount || 0);
            const donePct = totalPcs > 0 ? Math.round(((readyPcs + deliveredPcs) / totalPcs) * 100) : 0;
            const payTotals = storeAnalytics?.collection || { cash: 0, upi: 0, card: 0 };
            const totalPaid = Math.max(
              0,
              Number(payTotals.cash || 0) + Number(payTotals.upi || 0) + Number(payTotals.card || 0)
            );
            const recentBills = storeAnalytics?.recentBills || [];
            const analyticsPagination = storeAnalytics?.pagination || { total: 0, page: 1, limit: 10, totalPages: 1 };
            const shiftSummary = shiftData?.summary || {
              closureDate: shiftDate,
              expectedCash: 0,
              upiTotal: 0,
              cardTotal: 0,
              refundTotal: 0,
              netTotal: 0,
              billsCount: 0
            };
            const shiftClosures = shiftData?.closures || [];
            const previewVariance =
              shiftCashInput !== '' ? Number(shiftCashInput) - Number(shiftSummary.expectedCash || 0) : null;

            return (
              <>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                  {[
                    {
                      label: dashFilterType === 'all' ? 'Orders Today' : 'Filtered Orders',
                      val: dashFilterType === 'all' ? summary.todayOrders : summary.totalBills,
                      sub:
                        dashFilterType === 'all'
                          ? `Rev: ${formatRupees(summary.todayRevenue)}`
                          : `Rev: ${formatRupees(summary.netRevenue)}`
                    },
                    {
                      label: 'Total Store Revenue',
                      val: formatRupees(summary.netRevenue),
                      sub: `${summary.totalBills} active • ${formatRupees(summary.balanceDue)} due`
                    },
                    {
                      label: 'Pending Deliveries',
                      val: summary.pendingDeliveries,
                      sub: `${summary.readyBills} ready at store`
                    },
                    { label: 'In Workshop Pcs', val: inWorkshopPcs, sub: 'Currently processing' },
                    { label: 'At Counter (Billed)', val: billedPcs, sub: `${waitingForWorkshopBills} recent bills` },
                    {
                      label: 'Total Customers',
                      val: filteredCustomers.length,
                      sub: dashFilterType === 'all' ? 'Directory count' : 'In selected period'
                    }
                  ].map((k) => (
                    <div key={k.label} className="bg-white border border-zinc-200 rounded-2xl p-3.5 shadow-2xs">
                      <div className="text-[11px] font-medium text-zinc-500">{k.label}</div>
                      <div className="text-xl font-extrabold text-zinc-950 mt-1">{k.val}</div>
                      <div className="text-[11px] text-amber-800 font-medium mt-0.5">{k.sub}</div>
                    </div>
                  ))}
                </div>

                {/* Charts & Graphs: 7-Day Revenue + Garment Stage Progress + Payment Split */}
                <div className="space-y-4">
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {/* 7-Day Revenue Bar Chart */}
                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm text-zinc-900">Revenue Graph (Last 7 Days)</h3>
                        <span className="text-[11px] font-semibold text-amber-800">{formatRupees(summary.netRevenue)}</span>
                      </div>
                      <div className="flex items-end gap-2 h-40 pt-4">
                        {last7Days.map((d) => (
                          <div
                            key={d.date}
                            className="flex-1 flex flex-col items-center justify-end h-full gap-1"
                            title={`${d.date}: ${formatRupees(d.revenue)} (${d.orders} bills)`}
                          >
                            <span className="text-[10px] font-semibold text-zinc-600">
                              {d.revenue > 0 ? `${(d.revenue / 1000).toFixed(1)}k` : ''}
                            </span>
                            <div
                              className="w-full max-w-9 rounded-t-md bg-gradient-to-t from-zinc-900 to-amber-500 transition-all"
                              style={{ height: `${Math.max(5, Math.round((d.revenue / maxRev) * 100))}%` }}
                            />
                            <span className="text-[11px] font-medium text-zinc-500">{d.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Garment Progress Chart */}
                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm text-zinc-900">Garments Progress ({totalPcs} pcs)</h3>
                        <span className="text-xs font-bold text-emerald-700">{donePct}% Ready / Delivered</span>
                      </div>
                      <div className="w-full h-3 bg-zinc-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-emerald-500 to-emerald-600 transition-all"
                          style={{ width: `${donePct}%` }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-2.5">
                          <div className="text-[11px] text-zinc-500">At Counter</div>
                          <div className="text-base font-extrabold text-zinc-900">{billedPcs} pcs</div>
                        </div>
                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
                          <div className="text-[11px] text-amber-800">In Workshop</div>
                          <div className="text-base font-extrabold text-amber-950">{inWorkshopPcs} pcs</div>
                        </div>
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
                          <div className="text-[11px] text-emerald-800">Ready at Store</div>
                          <div className="text-base font-extrabold text-emerald-900">{readyPcs} pcs</div>
                        </div>
                        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-2.5">
                          <div className="text-[11px] text-blue-800">Delivered</div>
                          <div className="text-base font-extrabold text-blue-900">{deliveredPcs} pcs</div>
                        </div>
                      </div>
                    </div>

                    {/* Payment Collection Chart */}
                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm text-zinc-900">Net Collection Chart</h3>
                        <span className="text-xs font-bold text-zinc-900">{formatRupees(totalPaid)}</span>
                      </div>
                      <div className="space-y-3 pt-1 text-xs">
                        {[
                          { label: 'Cash', val: Math.max(0, Number(payTotals.cash || 0)), bar: 'bg-emerald-500' },
                          { label: 'UPI', val: Math.max(0, Number(payTotals.upi || 0)), bar: 'bg-blue-500' },
                          { label: 'Card', val: Math.max(0, Number(payTotals.card || 0)), bar: 'bg-amber-500' }
                        ].map((pm) => {
                          const pct = totalPaid > 0 ? Math.round((pm.val / totalPaid) * 100) : 0;
                          return (
                            <div key={pm.label} className="space-y-1">
                              <div className="flex justify-between font-semibold">
                                <span>{pm.label}</span>
                                <span>
                                  {formatRupees(pm.val)} ({pct}%)
                                </span>
                              </div>
                              <div className="w-full h-2.5 bg-zinc-100 rounded-full overflow-hidden">
                                <div className={`h-full ${pm.bar} transition-all`} style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                        {Number(summary.refundTotal || 0) > 0 && (
                          <div className="text-[11px] font-semibold text-rose-700 pt-1">
                            Refunds Deducted: {formatRupees(summary.refundTotal)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Recent Customer Entries + Paginated Recent Bill Entries */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm text-zinc-900">Recent Customer Entries ({filteredCustomers.length})</h3>
                        <button
                          type="button"
                          onClick={() => setTab('customers')}
                          className="text-xs font-semibold text-amber-800 hover:underline cursor-pointer"
                        >
                          All Customers →
                        </button>
                      </div>
                      {filteredCustomers.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4 text-center">No customer entries yet.</p>
                      ) : (
                        <table className="w-full text-xs">
                          <thead className="bg-zinc-100 text-zinc-600 text-left">
                            <tr>
                              <th className="p-2.5">Customer ID</th>
                              <th className="p-2.5">Name &amp; Phone</th>
                              <th className="p-2.5">Address</th>
                              <th className="p-2.5 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {filteredCustomers.slice(0, 8).map((c) => (
                              <tr key={c.id} className="hover:bg-zinc-50">
                                <td className="p-2.5 font-mono font-bold text-zinc-900">{c.customer_code}</td>
                                <td className="p-2.5">
                                  <div className="font-semibold text-zinc-900">{c.name}</div>
                                  <div className="text-[11px] text-zinc-500">{c.phone}</div>
                                </td>
                                <td className="p-2.5 text-zinc-600 max-w-[160px] truncate" title={c.address}>
                                  {c.address}
                                </td>
                                <td className="p-2.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => startFreshBillingForCustomer(c)}
                                    className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 text-[11px] font-semibold cursor-pointer"
                                  >
                                    New Bill →
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>

                    <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs overflow-x-auto space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold text-sm text-zinc-900">
                          Period Bill Entries ({analyticsPagination.total})
                        </h3>
                        <button
                          type="button"
                          onClick={() => setTab('orders')}
                          className="text-xs font-semibold text-amber-800 hover:underline cursor-pointer"
                        >
                          View All Orders →
                        </button>
                      </div>
                      {recentBills.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4 text-center">No bill entries recorded yet.</p>
                      ) : (
                        <>
                          <table className="w-full text-xs">
                            <thead className="bg-zinc-100 text-zinc-600 text-left">
                              <tr>
                                <th className="p-2.5">Bill #</th>
                                <th className="p-2.5">Customer</th>
                                <th className="p-2.5">Pcs</th>
                                <th className="p-2.5">Net</th>
                                <th className="p-2.5">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-100">
                              {recentBills.map((b) => (
                                <tr key={b.id} className="hover:bg-zinc-50">
                                  <td className="p-2.5 font-mono font-bold text-zinc-900">{b.bill_number}</td>
                                  <td className="p-2.5">
                                    <div className="font-semibold text-zinc-900">{b.customer_name}</div>
                                    <div className="text-[11px] text-zinc-500">{String(b.created_at || '').slice(0, 10)}</div>
                                  </td>
                                  <td className="p-2.5 font-semibold">{b.item_count}</td>
                                  <td className="p-2.5 font-bold text-zinc-950">{formatRupees(b.total_amount)}</td>
                                  <td className="p-2.5 uppercase font-semibold text-[11px]">{String(b.status).replace('_', ' ')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {analyticsPagination.totalPages > 1 && (
                            <div className="flex items-center justify-between pt-2 border-t border-zinc-100 text-xs">
                              <span className="text-zinc-500">
                                Page {analyticsPagination.page} of {analyticsPagination.totalPages}
                              </span>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={analyticsPagination.page <= 1}
                                  onClick={() => {
                                    const p = Math.max(1, analyticsPagination.page - 1);
                                    setDashPage(p);
                                    loadStoreAnalytics(p);
                                  }}
                                  className="px-2.5 py-1 rounded border border-zinc-300 disabled:opacity-40 cursor-pointer"
                                >
                                  Prev
                                </button>
                                <button
                                  type="button"
                                  disabled={analyticsPagination.page >= analyticsPagination.totalPages}
                                  onClick={() => {
                                    const p = Math.min(analyticsPagination.totalPages, analyticsPagination.page + 1);
                                    setDashPage(p);
                                    loadStoreAnalytics(p);
                                  }}
                                  className="px-2.5 py-1 rounded border border-zinc-300 disabled:opacity-40 cursor-pointer"
                                >
                                  Next
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Daily Counter Cash Closing (Z-Report) */}
                  <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                          <IndianRupee className="w-4 h-4 text-emerald-700" /> Daily Counter Cash Closing (Z-Report)
                        </h3>
                        <p className="text-[11px] text-zinc-500">
                          Reconcile physical counter cash against server payment logs ({shiftSummary.billsCount} active bills on {shiftDate})
                        </p>
                      </div>
                      <input
                        type="date"
                        max={todayIso}
                        value={shiftDate}
                        onChange={(e) => setShiftDate(e.target.value)}
                        className="text-xs border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-zinc-50"
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
                        <div className="text-[11px] text-emerald-800">Expected Cash</div>
                        <div className="text-base font-extrabold text-emerald-950">{formatRupees(shiftSummary.expectedCash)}</div>
                      </div>
                      <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-2.5">
                        <div className="text-[11px] text-blue-800">UPI Collected</div>
                        <div className="text-base font-extrabold text-blue-950">{formatRupees(shiftSummary.upiTotal)}</div>
                      </div>
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
                        <div className="text-[11px] text-amber-800">Card Collected</div>
                        <div className="text-base font-extrabold text-amber-950">{formatRupees(shiftSummary.cardTotal)}</div>
                      </div>
                      <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5">
                        <div className="text-[11px] text-rose-800">Refunds Paid</div>
                        <div className="text-base font-extrabold text-rose-900">{formatRupees(shiftSummary.refundTotal)}</div>
                      </div>
                      <div className="rounded-xl border border-zinc-300 bg-zinc-100 p-2.5">
                        <div className="text-[11px] text-zinc-600">Net Collection</div>
                        <div className="text-base font-extrabold text-zinc-950">{formatRupees(shiftSummary.netTotal)}</div>
                      </div>
                    </div>

                    <form onSubmit={handleShiftCloseSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-2.5 items-end text-xs bg-zinc-50 p-3 rounded-xl border border-zinc-200">
                      <div>
                        <label className="font-semibold text-zinc-700">Actual Cash in Drawer (₹) *</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          required
                          placeholder="Counted cash amount"
                          value={shiftCashInput}
                          onChange={(e) => setShiftCashInput(e.target.value)}
                          className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-1.5 bg-white font-bold"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="font-semibold text-zinc-700">Closing Notes / Variance Explanation</label>
                        <input
                          type="text"
                          placeholder="e.g. Verified evening counter cash drawer"
                          value={shiftNotes}
                          onChange={(e) => setShiftNotes(e.target.value)}
                          className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-1.5 bg-white"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        {previewVariance !== null && (
                          <div className={`text-[11px] font-bold ${previewVariance === 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            Variance: {previewVariance >= 0 ? `+${formatRupees(previewVariance)}` : `-${formatRupees(Math.abs(previewVariance))}`}
                          </div>
                        )}
                        <button
                          type="submit"
                          className="w-full py-2 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-bold cursor-pointer"
                        >
                          Close Shift &amp; Save Z-Report
                        </button>
                      </div>
                    </form>

                    {shiftClosures.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-zinc-100 text-zinc-600 text-left">
                            <tr>
                              <th className="p-2">Date</th>
                              <th className="p-2">Closed By</th>
                              <th className="p-2">Expected Cash</th>
                              <th className="p-2">Actual Cash</th>
                              <th className="p-2">Variance</th>
                              <th className="p-2">Notes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {shiftClosures.slice(0, 5).map((sc) => (
                              <tr key={sc.id}>
                                <td className="p-2 font-mono font-semibold">{sc.closure_date}</td>
                                <td className="p-2">{sc.closed_by_name}</td>
                                <td className="p-2">{formatRupees(sc.expected_cash)}</td>
                                <td className="p-2 font-bold">{formatRupees(sc.actual_cash)}</td>
                                <td className="p-2">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      Number(sc.variance) === 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                    }`}
                                  >
                                    {Number(sc.variance) >= 0 ? `+${formatRupees(sc.variance)}` : `-${formatRupees(Math.abs(sc.variance))}`}
                                  </span>
                                </td>
                                <td className="p-2 text-zinc-500">{sc.notes || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* TAB 1: BILL FIRST, TAGS AFTER (With QDC POS Garment Grid, Top-Ups & Colors) */}
      {tab === 'billing' && (
        <div className="space-y-6">
          {activeBillForTags ? (
            <div className="space-y-4">
              <BarcodeTagSheet
                bill={activeBillForTags}
                gstSettings={bootstrap?.settings}
                onPrintTags={handlePrintTags}
                onUpdateGst={handleUpdateBillGst}
                onStartNextBill={() => {
                  if (selectedCustomer) startFreshBillingForCustomer(selectedCustomer);
                  else setActiveBillForTags(null);
                }}
                onPartialBill={(b) => setPartialModal({ bill: b, selectedIds: [], reason: '', submitting: false })}
                onWhatsAppSent={() => {
                  onWhatsAppTriggered?.();
                  showToast('WhatsApp Bill sent!');
                }}
              />
            </div>
          ) : (
            <div className="no-print">
              {/* Full-Width Garment Picker, Colors, Specifications & Billing */}
              <div className="bg-white rounded-2xl border border-zinc-200 p-4 sm:p-5 space-y-4 shadow-2xs">
                {/* Compact Selected Customer Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50/70 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs">
                  {selectedCustomer ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold bg-zinc-900 text-amber-300 px-2 py-0.5 rounded">
                        {selectedCustomer.customer_code}
                      </span>
                      <strong className="text-zinc-950">{selectedCustomer.name}</strong>
                      <span className="text-zinc-600">• {selectedCustomer.phone}</span>
                      <span className="text-zinc-500 hidden sm:inline">• {selectedCustomer.address}</span>
                    </div>
                  ) : (
                    <span className="text-rose-700 font-semibold">
                      No customer selected — please select a customer from Home or Customers tab.
                    </span>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDuplicatePhoneMatch(null);
                        setNewCust({ name: '', phone: '', address: '' });
                        setNewCustomerModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                    >
                      <UserPlus className="w-3 h-3" /> New
                    </button>
                  </div>
                </div>

                {/* Service Tabs (Live Price Recalculation) */}
                <div className="flex flex-wrap gap-1.5">
                  {(bootstrap?.services || []).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleServiceTabChange(s.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                        Number(activeServiceId) === s.id
                          ? 'bg-zinc-900 text-amber-300 border-zinc-900'
                          : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                      }`}
                    >
                      {s.name} ({s.turnaround_days}d)
                    </button>
                  ))}
                </div>

                {/* Category Tabs + Multi-Select Quick Icon Garment Grid */}
                <div className="bg-zinc-50 p-3 rounded-xl border border-zinc-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-2">
                    <div className="flex flex-wrap gap-1.5">
                      {categories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            categoryFilter === cat ? 'bg-amber-500 text-zinc-950' : 'bg-white text-zinc-600 border border-zinc-200'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] font-medium text-zinc-500">
                      Tap multiple clothes ({selectedGroups.length} selected)
                    </span>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2 max-h-48 overflow-y-auto pr-1">
                    {filteredCatalog.map((item) => {
                      const livePrice = resolveCatalogPrice(bootstrap, item.name, activeServiceId);
                      const isSelected = selectedGroups.some((g) => g.garment_name === item.name);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleGarmentGroup(item.name)}
                          className={`relative flex flex-col items-center justify-center p-2 rounded-xl border text-center transition cursor-pointer ${
                            isSelected
                              ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-500'
                              : 'bg-white border-zinc-200 hover:border-amber-400'
                          }`}
                        >
                          {isSelected && (
                            <span className="absolute top-1 left-1 text-[10px] font-bold bg-emerald-600 text-white px-1.5 rounded">
                              ✓
                            </span>
                          )}
                          <span className="absolute top-1 right-1 text-[10px] font-bold bg-zinc-900 text-amber-300 px-1.5 rounded">
                            ₹{livePrice}
                          </span>
                          <span className="text-2xl mt-2">{item.icon || '👕'}</span>
                          <span className="text-[11px] font-semibold text-zinc-800 mt-1 leading-tight">{item.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* All Selected Clothes: Quantity + Color + Specifications */}
                {selectedGroups.length === 0 ? (
                  <div className="bg-zinc-50 border border-dashed border-zinc-300 rounded-xl p-5 text-center text-xs text-zinc-500">
                    Select one or more clothes above (e.g. Shirt, Trouser, Saree) — all selected clothes will appear here to set Color, Quantity &amp; Specifications together.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {selectedGroups.map((group) => (
                      <div key={group.id} className="space-y-3 bg-zinc-50 p-3.5 rounded-xl border border-amber-300/80 text-xs">
                        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-200 pb-3">
                          <div className="flex flex-wrap items-end gap-3">
                            <div>
                              <div className="font-bold text-sm text-zinc-950">{group.garment_name}</div>
                              <select
                                value={group.service_id}
                                onChange={(e) => handleGroupChange(group.id, 'service_id', e.target.value)}
                                className="mt-1 border border-zinc-300 rounded-lg px-2 py-1.5 bg-white text-xs font-medium"
                              >
                                {(bootstrap?.services || []).map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name} ({s.turnaround_days}d)
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="font-semibold text-zinc-700 block">Quantity</label>
                              <div className="flex items-center gap-1 mt-1">
                                <button
                                  type="button"
                                  onClick={() => handleGroupQtyChange(group.id, (Number(group.qty) || 1) - 1)}
                                  className="px-2.5 py-1.5 rounded-lg bg-white border border-zinc-300 font-bold cursor-pointer"
                                >
                                  −
                                </button>
                                <input
                                  type="number"
                                  min="1"
                                  max="20"
                                  value={group.qty}
                                  onChange={(e) => handleGroupQtyChange(group.id, e.target.value)}
                                  className="w-14 text-center border border-zinc-300 rounded-lg py-1.5 bg-white font-bold"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleGroupQtyChange(group.id, (Number(group.qty) || 1) + 1)}
                                  className="px-2.5 py-1.5 rounded-lg bg-white border border-zinc-300 font-bold cursor-pointer"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                            <div>
                              <label className="font-semibold text-zinc-700 block">Base Price (₹) *</label>
                              <input
                                type="number"
                                min="1"
                                value={group.price}
                                onChange={(e) => handleGroupChange(group.id, 'price', e.target.value)}
                                className="w-24 mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white font-bold"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {Number(group.qty) > 1 && (
                              <button
                                type="button"
                                onClick={() => copyGroupFirstSpecToAll(group.id)}
                                className="px-2.5 py-1.5 rounded-lg border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold cursor-pointer"
                              >
                                Copy Piece #1 to All
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleGarmentGroup(group.garment_name)}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold cursor-pointer"
                            >
                              × Remove
                            </button>
                          </div>
                        </div>

                        {/* Per-Piece Specification Cards */}
                        <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                          {(group.specs || []).slice(0, Math.max(1, Number(group.qty) || 1)).map((spec, idx) => (
                            <div key={idx} className="bg-white border border-zinc-200 rounded-xl p-3 space-y-2.5">
                              {Number(group.qty) > 1 && (
                                <div className="flex items-center justify-between border-b border-zinc-100 pb-1.5">
                                  <span className="font-bold text-zinc-900">
                                    {group.garment_name} — Piece #{idx + 1} of {group.qty}
                                  </span>
                                  {spec.color && (
                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                                      {spec.color}
                                    </span>
                                  )}
                                </div>
                              )}

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="space-y-2">
                                  <label className="font-semibold text-zinc-700 block">
                                    Color * {Number(group.qty) > 1 ? `(Piece #${idx + 1})` : '(Tap swatch or type)'}
                                  </label>
                                  <div className="flex flex-wrap gap-1.5">
                                    {COLOR_SWATCHES.map((sw) => (
                                      <button
                                        key={sw.name}
                                        type="button"
                                        onClick={() => handleGroupSpecChange(group.id, idx, 'color', sw.name)}
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] cursor-pointer ${
                                          (spec.color || '').toLowerCase() === sw.name.toLowerCase()
                                            ? 'bg-zinc-900 text-amber-300 border-zinc-900 font-semibold'
                                            : 'bg-white text-zinc-700 border-zinc-300'
                                        }`}
                                      >
                                        <span
                                          className="w-3 h-3 rounded-full border border-zinc-400 inline-block"
                                          style={{ background: sw.hex }}
                                        />
                                        {sw.name}
                                      </button>
                                    ))}
                                  </div>
                                  <input
                                    type="text"
                                    value={spec.color || ''}
                                    onChange={(e) => handleGroupSpecChange(group.id, idx, 'color', e.target.value)}
                                    placeholder="Selected or custom color *"
                                    className="w-full border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                                  />
                                </div>

                                <div className="space-y-2">
                                  <label className="font-semibold text-zinc-700 block">
                                    Top-Up Services (Optional)
                                  </label>
                                  <div className="flex flex-wrap gap-1.5">
                                    {TOP_UP_OPTIONS.map((t) => {
                                      const on = (spec.topUps || []).includes(t.name);
                                      return (
                                        <button
                                          key={t.name}
                                          type="button"
                                          onClick={() => toggleGroupTopUp(group.id, idx, t.name)}
                                          className={`px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                                            on ? 'bg-amber-500 text-zinc-950 border-amber-600 font-semibold' : 'bg-white text-zinc-700 border-zinc-300'
                                          }`}
                                        >
                                          {on ? '✓ ' : '+ '}
                                          {t.name} (+₹{t.price})
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>

                              {/* Defects Quick Chips + Brand + Photo */}
                              <div className="space-y-2 border-t border-zinc-100 pt-2">
                                <div className="flex flex-wrap gap-1.5 items-center">
                                  <span className="font-semibold text-zinc-700">Defects / Spec:</span>
                                  {DEFECT_CHIPS.map((chip) => {
                                    const active = (spec.defects || '').toLowerCase().includes(chip.toLowerCase());
                                    return (
                                      <button
                                        key={chip}
                                        type="button"
                                        onClick={() => toggleGroupDefectChip(group.id, idx, chip)}
                                        className={`px-2 py-0.5 rounded-full border text-[11px] cursor-pointer ${
                                          active ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-zinc-600 border-zinc-300'
                                        }`}
                                      >
                                        {chip}
                                      </button>
                                    );
                                  })}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                  <input
                                    type="text"
                                    value={spec.defects || ''}
                                    onChange={(e) => handleGroupSpecChange(group.id, idx, 'defects', e.target.value)}
                                    placeholder="Defects / Inspection remarks..."
                                    className="sm:col-span-2 border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                                  />
                                  <input
                                    type="text"
                                    value={spec.brand || ''}
                                    onChange={(e) => handleGroupSpecChange(group.id, idx, 'brand', e.target.value)}
                                    placeholder="Brand (e.g. Raymond)"
                                    className="border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                                  />
                                  <label className="inline-flex items-center justify-center gap-1 border border-zinc-300 bg-white hover:bg-zinc-100 rounded-lg px-2 py-1.5 cursor-pointer text-zinc-700">
                                    <Camera className="w-3.5 h-3.5" /> {spec.photoDataUrl ? 'Photo ✓' : 'Photo'}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => handleGroupPhotoUpload(group.id, idx, e)}
                                      className="hidden"
                                    />
                                  </label>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}

                    {/* Add to Garments Button at the bottom after all selected clothes */}
                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={addGarmentLine}
                        className="inline-flex items-center gap-1.5 bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold px-5 py-2.5 rounded-xl text-xs shadow cursor-pointer"
                      >
                        <Plus className="w-4 h-4" /> Add to Garments ({selectedGroups.reduce((s, g) => s + (Number(g.qty) || 1), 0)} pcs)
                      </button>
                    </div>
                  </div>
                )}

                {/* Added Garments Table */}
                <div className="border border-zinc-200 rounded-xl overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-100 text-zinc-600 text-left">
                      <tr>
                        <th className="p-2.5">#</th>
                        <th className="p-2.5">Garment &amp; Color</th>
                        <th className="p-2.5">Service &amp; Top-ups</th>
                        <th className="p-2.5">Inspection (Defects / Brand)</th>
                        <th className="p-2.5 text-right">Price</th>
                        <th className="p-2.5"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {lines.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-6 text-center text-zinc-400">
                            No garments added yet. Each garment gets its own line and unique Barcode/QR tag.
                          </td>
                        </tr>
                      ) : (
                        lines.map((it, idx) => (
                          <tr key={it.id} className="hover:bg-zinc-50">
                            <td className="p-2.5 font-mono text-zinc-500">{idx + 1}</td>
                            <td className="p-2.5 font-semibold text-zinc-900">
                              {it.garment_name} ({it.color})
                            </td>
                            <td className="p-2.5">
                              {it.service_name}
                              {it.top_ups && <span className="block text-[11px] text-amber-800">+ {it.top_ups}</span>}
                            </td>
                            <td className="p-2.5 text-zinc-700 space-y-0.5">
                              <div>
                                <span className="font-semibold text-zinc-900">Defects:</span> {it.defects || 'None'}
                              </div>
                              <div>
                                <span className="font-semibold text-zinc-900">Brand:</span> {it.brand || '—'}
                                {it.top_ups ? (
                                  <span className="ml-2 text-amber-800 font-medium">• Top-ups: {it.top_ups}</span>
                                ) : null}
                              </div>
                              {it.photoDataUrl && (
                                <img src={it.photoDataUrl} alt="item" className="w-8 h-8 mt-1 rounded object-cover border" />
                              )}
                            </td>
                            <td className="p-2.5 text-right font-bold">{formatRupees(it.price)}</td>
                            <td className="p-2.5 text-right">
                              <button
                                onClick={() => setLines((prev) => prev.filter((x) => x.id !== it.id))}
                                className="text-rose-600 hover:text-rose-800 cursor-pointer"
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

                {/* Step 3: Punch Bill & Delivery Date Calculation */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-zinc-900 text-zinc-100 p-4 rounded-xl">
                  <div className="space-y-2.5 text-xs">
                    <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                      <Clock className="w-4 h-4" /> Pickup &amp; Delivery Rule (2–3 Days + 4 PM Cutoff)
                    </div>
                    <div>
                      <label className="text-zinc-400 block mb-1">Pickup Time</label>
                      <input
                        type="datetime-local"
                        value={pickupTime}
                        onChange={(e) => setPickupTime(e.target.value)}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div className="bg-zinc-800/80 rounded-lg p-2.5 border border-zinc-700">
                      <div>
                        Expected Delivery: <strong className="text-amber-300">{deliveryPreview.deliveryDate} (Evening)</strong>
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        Base service: {deliveryPreview.baseDays} days{' '}
                        {deliveryPreview.isLate ? (
                          <span className="text-amber-400 font-semibold">• +1 extra day (pickup after 4:00 PM)</span>
                        ) : (
                          '• Before 4:00 PM cutoff'
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-zinc-400">Discount % (Max {bootstrap?.settings?.max_discount_percent ?? 15}%)</label>
                        <input
                          type="number"
                          min="0"
                          max={bootstrap?.settings?.max_discount_percent ?? 15}
                          value={discountPercent}
                          onChange={(e) => setDiscountPercent(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full mt-0.5 bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="text-zinc-400">Advance Paid (₹)</label>
                        <input
                          type="number"
                          min="0"
                          max={totalAmount}
                          value={advancePaid}
                          onChange={(e) => setAdvancePaid(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full mt-0.5 bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="text-zinc-400">Mode</label>
                        <select
                          value={paymentMode}
                          onChange={(e) => setPaymentMode(e.target.value)}
                          className="w-full mt-0.5 bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="cash">Cash</option>
                          <option value="upi">UPI</option>
                          <option value="card">Card</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 border-t border-zinc-800/80">
                      <div>
                        <label className="text-zinc-400">
                          GST Rate (%) • Default {bootstrap?.settings?.gst_rate_percent ?? 18}%
                        </label>
                        <div className="flex items-center gap-1 mt-0.5">
                          <input
                            type="number"
                            min="0"
                            max="28"
                            step="0.5"
                            value={effectiveGstRate}
                            onChange={(e) =>
                              setGstRatePercent(Math.max(0, Math.min(28, Number(e.target.value) || 0)))
                            }
                            className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                          />
                          {[0, 5, 12, 18].map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => setGstRatePercent(r)}
                              className={`px-2 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer border shrink-0 ${
                                Number(effectiveGstRate) === r
                                  ? 'bg-amber-400 text-zinc-950 border-amber-400'
                                  : 'bg-zinc-800 text-zinc-300 border-zinc-700 hover:bg-zinc-700'
                              }`}
                            >
                              {r}%
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="text-zinc-400">GST Mode</label>
                        <select
                          value={effectiveGstInclusive ? 'true' : 'false'}
                          onChange={(e) => setGstInclusive(e.target.value === 'true')}
                          className="w-full mt-0.5 bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="true">GST Included in MRP</option>
                          <option value="false">Add GST Extra on Bill</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-zinc-400">Customer GSTIN (Optional)</label>
                        <input
                          type="text"
                          maxLength={20}
                          value={customerGstin}
                          onChange={(e) => setCustomerGstin(e.target.value.toUpperCase())}
                          placeholder="e.g. 27AABCU9603R1ZM"
                          className="w-full mt-0.5 bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono placeholder:text-zinc-500"
                        />
                      </div>
                    </div>

                    {paymentMode === 'upi' &&
                      (Number(advancePaid) > 0 ? Number(advancePaid) : totalAmount) > 0 &&
                      bootstrap?.settings?.upi_id && (
                        <div className="pt-1">
                          <UpiQrBox
                            compact
                            upiId={bootstrap.settings.upi_id}
                            payeeName={bootstrap.settings.upi_payee_name || bootstrap.settings.business_name}
                            amount={Number(advancePaid) > 0 ? Number(advancePaid) : totalAmount}
                            note={`${selectedCustomer?.customer_code || 'Counter'} Advance`}
                            title={Number(advancePaid) > 0 ? 'Scan Advance via UPI QR' : 'Scan Full Bill via UPI QR'}
                          />
                        </div>
                      )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-zinc-800">
                      <div>
                        <div className="text-zinc-400">
                          Subtotal {formatRupees(subtotal)} − Discount {formatRupees(discountAmount)} • Taxable{' '}
                          {formatRupees(taxCalc.taxableAmount)}
                          {taxCalc.gstRatePercent > 0
                            ? ` • CGST ${formatRupees(taxCalc.cgstAmount)} + SGST ${formatRupees(taxCalc.sgstAmount)} (${taxCalc.gstRatePercent}% ${taxCalc.gstInclusive ? 'Incl.' : 'Extra'})`
                            : ' • GST 0%'}
                        </div>
                        <div className="text-base font-bold text-white">
                          Total: {formatRupees(totalAmount)}{' '}
                          <span className="text-xs font-normal text-amber-300">
                            (Balance: {formatRupees(Math.max(0, totalAmount - (Number(advancePaid) || 0)))})
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={handlePunchBill}
                        className="bg-gradient-to-r from-amber-500 to-yellow-600 hover:from-amber-400 hover:to-yellow-500 text-zinc-950 font-bold px-4 py-2.5 rounded-xl text-xs shadow cursor-pointer"
                      >
                        Punch Bill → Generate Tags
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PREVIOUS ORDERS & INCREASE-ONLY PRICE RULE */}
      {tab === 'orders' && (
        <div className="space-y-4 no-print">
          <div className="bg-white p-3 rounded-xl border border-zinc-200 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={billSearch}
                  onChange={(e) => setBillSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadBills()}
                  placeholder="Search bill number, customer name, phone..."
                  className="w-full border border-zinc-300 rounded-lg pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
              <select
                value={ordersFilterType}
                onChange={(e) => setOrdersFilterType(e.target.value)}
                className="border border-zinc-300 rounded-lg px-2.5 py-1.5 text-xs bg-white font-medium"
                aria-label="Daily Date Filter"
              >
                <option value="all">Daily: All Time</option>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="date">Specific Date</option>
                <option value="month">Monthly</option>
                <option value="year">Yearly</option>
                <option value="custom">Customize Range</option>
              </select>
              <button
                onClick={() => {
                  setBillsPage(1);
                  loadBills(1);
                }}
                className="bg-zinc-900 text-amber-300 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
              >
                Search
              </button>
            </div>
            {['date', 'month', 'year', 'custom'].includes(ordersFilterType) && (
              <div className="flex flex-wrap items-center gap-2 bg-zinc-950 text-zinc-100 rounded-lg px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                  <Calendar className="w-3.5 h-3.5" /> Select:
                </span>
                {ordersFilterType === 'date' && (
                  <DateDropdownGroup value={ordersFilterDate} onChange={setOrdersFilterDate} showDay showMonth />
                )}
                {ordersFilterType === 'month' && (
                  <DateDropdownGroup value={ordersFilterMonth} onChange={setOrdersFilterMonth} showDay={false} showMonth />
                )}
                {ordersFilterType === 'year' && (
                  <DateDropdownGroup value={ordersFilterYear} onChange={setOrdersFilterYear} showDay={false} showMonth={false} />
                )}
                {ordersFilterType === 'custom' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <DateDropdownGroup label="From:" value={ordersFilterFrom} onChange={setOrdersFilterFrom} showDay showMonth />
                    <DateDropdownGroup label="To:" value={ordersFilterTo} onChange={setOrdersFilterTo} showDay showMonth />
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-3">
            {(() => {
              if (bills.length === 0) {
                return (
                  <div className="bg-white border border-zinc-200 rounded-2xl p-6 text-center text-xs text-zinc-500">
                    No previous orders found for the selected filter.
                  </div>
                );
              }
              return bills.map((b) => {
              const isPartialSplit = String(b.cancel_reason || '').startsWith('PARTIAL_SPLIT:');
              return (
              <div key={b.id} className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-2.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-zinc-950">{b.bill_number}</span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full uppercase ${
                          isPartialSplit
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {isPartialSplit ? 'Partial Bill (Deducted)' : b.status.replace('_', ' ')}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 font-mono">
                        <Clock className="w-3 h-3 text-amber-700" /> {String(b.created_at || '').slice(0, 16).replace('T', ' ')}
                      </span>
                      {b.delivery_rider && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-900">
                          Rider: {b.delivery_rider}
                        </span>
                      )}
                      {b.cancellation_request && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                          {b.cancellation_request.request_type} {b.cancellation_request.status}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-600 mt-0.5">
                      {b.customer_name} ({b.customer_code}) • {b.customer_phone} • Delivery: <strong>{b.delivery_date}</strong>
                    </div>
                    {b.remarks && (
                      <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5 mt-1 inline-block">
                        Remark: {b.remarks}
                      </div>
                    )}
                    {isPartialSplit && (
                      <div className="text-[11px] text-rose-700 font-medium mt-0.5">
                        {String(b.cancel_reason || '').replace(/^PARTIAL_SPLIT:\s*/, '')}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-right text-xs mr-2">
                      <div className="font-bold text-zinc-900">
                        Total: {formatRupees(b.total_amount)}
                        {b.gst_rate_percent !== null && b.gst_rate_percent !== undefined && (
                          <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                            GST {b.gst_rate_percent}% {b.gst_inclusive ? 'Incl.' : 'Extra'}
                          </span>
                        )}
                      </div>
                      <div className="text-zinc-500">
                        Paid: {formatRupees(b.paid_amount)} • Bal: {formatRupees(Math.max(0, b.total_amount - b.paid_amount))}
                      </div>
                    </div>
                    {!['cancelled', 'refunded', 'delivered'].includes(b.status) && (b.items || []).length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPartialModal({ bill: b, selectedIds: [], reason: '', submitting: false })}
                        className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 font-semibold cursor-pointer"
                      >
                        <Scissors className="w-3.5 h-3.5" /> Partial Bill
                      </button>
                    )}
                    {!['cancelled', 'refunded', 'delivered'].includes(b.status) && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleBillWorkshopStatus(b, 'sent_to_workshop')}
                          className={`inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition ${
                            b.status === 'in_workshop'
                              ? 'bg-zinc-900 text-amber-300 shadow-2xs'
                              : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          }`}
                        >
                          <Send className="w-3.5 h-3.5" /> Sent to Workshop
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBillWorkshopStatus(b, 'received_at_store')}
                          className={`inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition ${
                            b.status === 'ready'
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          <PackageCheck className="w-3.5 h-3.5" /> Received from Workshop
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => {
                        setActiveBillForTags(b);
                        setTab('billing');
                      }}
                      className="text-xs px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 font-semibold text-zinc-800 cursor-pointer"
                    >
                      View / Print Bill &amp; Tags
                    </button>
                    {!['cancelled', 'refunded'].includes(b.status) &&
                      Math.max(0, Number(b.total_amount) - Number(b.paid_amount)) > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPaymentModal({
                              bill: b,
                              amount: Math.max(0, Number(b.total_amount) - Number(b.paid_amount)),
                              paymentMode: b.payment_mode || 'cash',
                              note: ''
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-semibold cursor-pointer"
                        >
                          <IndianRupee className="w-3.5 h-3.5" /> Collect Payment
                        </button>
                      )}
                    {!['cancelled', 'refunded', 'delivered'].includes(b.status) && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setRescheduleModal({
                              bill: b,
                              deliveryDate: b.delivery_date || todayIso,
                              remarks: b.remarks || '',
                              reason: ''
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-900 font-semibold cursor-pointer"
                        >
                          <Calendar className="w-3.5 h-3.5" /> Reschedule / Note
                        </button>
                        <select
                          value={b.delivery_rider || ''}
                          onChange={(e) => handleAssignRider(b.id, e.target.value)}
                          className="text-xs border border-zinc-300 rounded-lg px-2 py-1.5 bg-white font-medium text-zinc-800"
                        >
                          <option value="">Assign Rider</option>
                          {ridersList.map((r) => (
                            <option key={r.id || r.name} value={r.name}>
                              {r.name}
                            </option>
                          ))}
                          {b.delivery_rider && !ridersList.some((r) => r.name === b.delivery_rider) && (
                            <option value={b.delivery_rider}>{b.delivery_rider}</option>
                          )}
                        </select>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setFeedbackPrefill({
                          storeId: b.store_id,
                          billId: b.id,
                          customerId: b.customer_id,
                          feedbackType: 'customer_service'
                        });
                        setTab('feedback');
                      }}
                      className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 font-semibold cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" /> Feedback
                    </button>
                    {!['cancelled', 'refunded'].includes(b.status) && !b.cancellation_request && (
                      <button
                        onClick={() => setCancelModal({ bill: b, requestType: 'cancel', reason: '', refundAmount: b.paid_amount })}
                        className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 font-semibold cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" /> Request Cancel / Refund
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {(b.items || []).map((it) => (
                    <div key={it.id} className="flex items-center justify-between gap-2 bg-zinc-50 border border-zinc-200 rounded-xl p-2.5 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-mono font-bold text-zinc-900">{it.garment_id}</div>
                        <div className="font-medium text-zinc-800">
                          {it.garment_name} ({it.color}) — {it.service_name}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          Stage: <strong className="text-zinc-800">{STAGE_LABELS[it.workflow_stage] || it.workflow_stage}</strong>
                          {it.top_ups ? ` • ${it.top_ups}` : ''}
                          {it.defects ? ` • Defects: ${it.defects}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="font-bold text-sm text-zinc-950">{formatRupees(it.price)}</span>
                        {!['cancelled', 'refunded', 'delivered'].includes(b.status) && (
                          <button
                            onClick={() => setPriceModal({ item: it, newPrice: it.price + 20, reason: '' })}
                            className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-semibold cursor-pointer"
                          >
                            <TrendingUp className="w-3 h-3" /> Increase Price
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              );
              });
            })()}
          </div>
          {billsPagination.totalPages > 1 && (
            <div className="bg-white border border-zinc-200 rounded-2xl p-3 flex items-center justify-between text-xs shadow-2xs">
              <span className="text-zinc-600">
                Showing page <strong>{billsPagination.page}</strong> of <strong>{billsPagination.totalPages}</strong> ({billsPagination.total} total bills)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={billsPagination.page <= 1}
                  onClick={() => {
                    const p = Math.max(1, billsPagination.page - 1);
                    setBillsPage(p);
                    loadBills(p);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-zinc-300 font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={billsPagination.page >= billsPagination.totalPages}
                  onClick={() => {
                    const p = Math.min(billsPagination.totalPages, billsPagination.page + 1);
                    setBillsPage(p);
                    loadBills(p);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: WORKSHOP TRANSFERS & IN-HOUSE EVENING DELIVERY */}
      {tab === 'transfers' && (
        <div className="space-y-4 no-print">
          <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-4 shadow-2xs">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'sent_to_workshop', label: '1. Send to Workshop (Triggers In-Process WA)', icon: Send },
                { id: 'received_at_store', label: '2. Receive from Workshop (Triggers Ready WA)', icon: PackageCheck },
                { id: 'deliver', label: '3. Scan Individual Garment Delivery', icon: Truck }
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    onClick={() => setScanMode(m.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                      scanMode === m.id ? 'bg-zinc-900 text-amber-300' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {m.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-2 items-center bg-zinc-50 p-3 rounded-xl border border-zinc-200">
              <input
                type="text"
                value={transferBarcode}
                onChange={(e) => setTransferBarcode(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleTransferScan()}
                placeholder="Scan garment barcode / Garment ID..."
                className="flex-1 min-w-[220px] bg-white border border-zinc-300 rounded-lg px-3 py-2 text-sm font-mono"
              />
              {scanMode === 'deliver' && (
                <>
                  <input
                    type="number"
                    min="0"
                    value={deliveryPayAmt}
                    onChange={(e) => setDeliveryPayAmt(Math.max(0, Number(e.target.value) || 0))}
                    placeholder="Balance ₹"
                    className="w-28 bg-white border border-zinc-300 rounded-lg px-2.5 py-2 text-xs"
                  />
                  <select
                    value={deliveryPayMode}
                    onChange={(e) => setDeliveryPayMode(e.target.value)}
                    className="bg-white border border-zinc-300 rounded-lg px-2.5 py-2 text-xs"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                  </select>
                </>
              )}
              <button
                onClick={() => handleTransferScan()}
                className="bg-zinc-900 text-amber-300 font-semibold px-4 py-2 rounded-lg text-xs cursor-pointer"
              >
                Scan &amp; Update
              </button>
              <button
                type="button"
                onClick={() => setCameraTarget('transfer')}
                className="inline-flex items-center gap-1.5 bg-white border border-zinc-300 hover:bg-zinc-100 text-zinc-800 font-semibold px-3 py-2 rounded-lg text-xs cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" /> Camera QR
              </button>
            </div>

            <div>
              <div className="text-xs font-semibold text-zinc-600 mb-2">
                Pending Garments for &ldquo;{scanMode.replace(/_/g, ' ')}&rdquo; ({transferCandidates.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {transferCandidates.map((it) => (
                  <div key={it.id} className="border border-zinc-200 rounded-xl p-3 bg-white flex flex-col justify-between gap-2 text-xs">
                    <div>
                      <div className="flex justify-between font-mono font-bold text-zinc-900">
                        <span>{it.garment_id}</span>
                        <span className="text-amber-700">{it.bill_number}</span>
                      </div>
                      <div className="font-semibold mt-0.5">
                        {it.garment_name} ({it.color}) • {it.service_name}
                      </div>
                      <div className="text-zinc-500">
                        {it.customer_name} ({it.customer_code})
                      </div>
                      {scanMode === 'deliver' && it.balance_due > 0 && (
                        <div className="text-rose-700 font-bold mt-1">Bill Balance Due: {formatRupees(it.balance_due)}</div>
                      )}
                    </div>
                    <button
                      onClick={() => {
                        if (scanMode === 'deliver' && it.balance_due > 0 && deliveryPayAmt === 0) {
                          setDeliveryPayAmt(it.balance_due);
                        }
                        handleTransferScan(it.garment_id);
                      }}
                      className="w-full py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 font-semibold cursor-pointer"
                    >
                      Quick Scan → {scanMode.replace(/_/g, ' ')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* In-House Evening Deliveries & Rider Assignment */}
          <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                <Truck className="w-4 h-4 text-amber-600" /> Evening Deliveries &amp; In-House Rider Assignment
              </h2>
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-500">
                  {eveningDeliveryBills.length} open delivery bill(s) • {ridersList.length} rider(s)
                </span>
                <button
                  type="button"
                  onClick={() => setNewRiderForm((p) => ({ ...p, open: !p.open }))}
                  className="text-xs px-2.5 py-1 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                >
                  {newRiderForm.open ? 'Close' : '+ Add Rider'}
                </button>
              </div>
            </div>
            {newRiderForm.open && (
              <form
                onSubmit={handleAddRider}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-zinc-50 border border-zinc-200 rounded-xl p-3 text-xs items-end"
              >
                <div>
                  <label className="font-semibold text-zinc-700">Rider Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Suresh Patil"
                    value={newRiderForm.name}
                    onChange={(e) => setNewRiderForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-zinc-700">Mobile Phone</label>
                  <input
                    type="text"
                    placeholder="10-digit mobile"
                    value={newRiderForm.phone}
                    onChange={(e) => setNewRiderForm((p) => ({ ...p, phone: e.target.value }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-zinc-700">Vehicle No</label>
                  <input
                    type="text"
                    placeholder="MH-01-XX-1234"
                    value={newRiderForm.vehicle_no}
                    onChange={(e) => setNewRiderForm((p) => ({ ...p, vehicle_no: e.target.value }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                >
                  Save Rider
                </button>
              </form>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-zinc-100 text-left text-zinc-600">
                  <tr>
                    <th className="p-2.5">Bill</th>
                    <th className="p-2.5">Customer &amp; Address</th>
                    <th className="p-2.5">Due Date</th>
                    <th className="p-2.5">At Store</th>
                    <th className="p-2.5">Balance Due</th>
                    <th className="p-2.5">In-House Rider</th>
                    <th className="p-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {eveningDeliveryBills.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-5 text-center text-zinc-400">
                        All active store bills have been delivered.
                      </td>
                    </tr>
                  ) : (
                    eveningDeliveryBills.map((b) => {
                      const items = b.items || [];
                      const atStore = items.filter((i) => ['received_at_store', 'delivered'].includes(i.workflow_stage)).length;
                      const allReady = atStore === items.length && items.some((i) => i.workflow_stage === 'received_at_store');
                      const balance = Math.max(0, Number(b.total_amount) - Number(b.paid_amount));
                      const isLate = b.delivery_date < todayIso;
                      return (
                        <tr key={b.id} className="hover:bg-zinc-50">
                          <td className="p-2.5 font-mono font-bold">{b.bill_number}</td>
                          <td className="p-2.5">
                            <div className="font-semibold text-zinc-900">{b.customer_name}</div>
                            <div className="text-[11px] text-zinc-500">{b.customer_address}</div>
                          </td>
                          <td className="p-2.5">
                            <span>{b.delivery_date}</span>
                            {isLate && (
                              <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                                Late
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 font-mono font-semibold">
                            {atStore}/{items.length}
                          </td>
                          <td className="p-2.5 font-bold text-rose-700">{formatRupees(balance)}</td>
                          <td className="p-2.5">
                            <select
                              value={b.delivery_rider || ''}
                              onChange={(e) => handleAssignRider(b.id, e.target.value)}
                              className="border border-zinc-300 rounded-lg px-2 py-1 bg-white"
                            >
                              <option value="">Assign Rider</option>
                              {ridersList.map((r) => (
                                <option key={r.id || r.name} value={r.name}>
                                  {r.name}{r.vehicle_no ? ` (${r.vehicle_no})` : ''}
                                </option>
                              ))}
                              {b.delivery_rider && !ridersList.some((r) => r.name === b.delivery_rider) && (
                                <option value={b.delivery_rider}>{b.delivery_rider}</option>
                              )}
                            </select>
                          </td>
                          <td className="p-2.5 text-right">
                            {allReady ? (
                              <div className="inline-flex items-center gap-1.5">
                                {balance > 0 && (
                                  <select
                                    value={deliverBillPayMode[b.id] || 'cash'}
                                    onChange={(e) => setDeliverBillPayMode((p) => ({ ...p, [b.id]: e.target.value }))}
                                    className="border border-zinc-300 rounded-lg px-2 py-1 bg-white"
                                  >
                                    <option value="cash">Cash</option>
                                    <option value="upi">UPI</option>
                                    <option value="card">Card</option>
                                  </select>
                                )}
                                <button
                                  onClick={() => handleDeliverWholeBill(b)}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                                >
                                  {balance > 0 ? `Collect ${formatRupees(balance)} & Deliver` : 'Deliver'}
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-zinc-400">Waiting at workshop</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: CUSTOMERS DIRECTORY */}
      {tab === 'customers' && (
        <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-3 no-print">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={custQuery}
              onChange={(e) => {
                setCustQuery(e.target.value);
                searchCustomers(e.target.value);
              }}
              placeholder="Search customers by name, phone, address, or Customer ID..."
              className="flex-1 min-w-[220px] border border-zinc-300 rounded-lg px-3 py-2 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                setDuplicatePhoneMatch(null);
                setNewCust({ name: '', phone: '', address: '' });
                setNewCustomerModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 bg-zinc-900 text-amber-300 font-semibold px-3.5 py-2 rounded-lg text-xs cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" /> Add New Customer
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-zinc-100 text-left text-zinc-600">
                <tr>
                  <th className="p-2.5">Customer ID</th>
                  <th className="p-2.5">Name</th>
                  <th className="p-2.5">Phone</th>
                  <th className="p-2.5">Address</th>
                  <th className="p-2.5">Home Store</th>
                  <th className="p-2.5">Orders</th>
                  <th className="p-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {custResults.map((c) => (
                  <tr key={c.id} className="hover:bg-zinc-50">
                    <td className="p-2.5 font-mono font-bold">{c.customer_code}</td>
                    <td className="p-2.5 font-semibold">{c.name}</td>
                    <td className="p-2.5">{c.phone}</td>
                    <td className="p-2.5 text-zinc-600">{c.address}</td>
                    <td className="p-2.5">{c.home_store_code}</td>
                    <td className="p-2.5">{c.order_count || 0}</td>
                    <td className="p-2.5 text-right space-x-3">
                      <button
                        onClick={() => startFreshBillingForCustomer(c)}
                        className="text-zinc-800 font-semibold hover:underline cursor-pointer"
                      >
                        + New Bill
                      </button>
                      <button
                        onClick={() => openCustomerHistory(c.id)}
                        className="text-amber-800 font-semibold hover:underline cursor-pointer"
                      >
                        Summary &amp; Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: STORE FEEDBACK (Customer, Product, Garment & Delivery) */}
      {tab === 'feedback' && (
        <FeedbackHub
          mode="store_admin"
          storeId={overrideStoreId || user.store_id}
          customers={custResults}
          bills={bills}
          prefill={feedbackPrefill}
          onClearPrefill={() => setFeedbackPrefill(null)}
        />
      )}

      {/* INCREASE-ONLY PRICE MODAL */}
      {priceModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
          <form onSubmit={handlePriceIncrease} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl">
            <h3 className="font-bold text-sm text-zinc-900">Increase Garment Price ({priceModal.item.garment_id})</h3>
            <p className="text-xs text-zinc-600">
              Rule: Once a tag is created, price can <strong>only increase</strong> (current: {formatRupees(priceModal.item.price)}).
              Any reduction attempt is blocked and logged.
            </p>
            <div>
              <label className="text-xs font-medium text-zinc-700">New Price (₹)</label>
              <input
                type="number"
                value={priceModal.newPrice}
                onChange={(e) => setPriceModal((p) => ({ ...p, newPrice: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2 text-sm font-bold"
                required
              />
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-700">Mandatory Reason (e.g., extra stain treatment)</label>
              <input
                type="text"
                value={priceModal.reason}
                onChange={(e) => setPriceModal((p) => ({ ...p, reason: e.target.value }))}
                placeholder="Reason for price increase"
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2 text-xs"
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPriceModal(null)} className="px-3 py-1.5 text-xs rounded-lg border cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer">
                Apply Price Update
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CANCELLATION / REFUND REQUEST MODAL */}
      {cancelModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
          <form onSubmit={handleCancelRequest} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl">
            <h3 className="font-bold text-sm text-zinc-900">Request Cancellation / Refund ({cancelModal.bill.bill_number})</h3>
            <p className="text-xs text-zinc-600">
              Store admins cannot cancel bills or issue refunds directly. This request goes to the Super Admin for approval.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium text-zinc-700">Request Type</label>
                <select
                  value={cancelModal.requestType}
                  onChange={(e) => setCancelModal((p) => ({ ...p, requestType: e.target.value }))}
                  className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 text-xs"
                >
                  <option value="cancel">Cancel Bill</option>
                  <option value="refund">Refund Payment</option>
                </select>
              </div>
              {cancelModal.requestType === 'refund' && (
                <div>
                  <label className="text-xs font-medium text-zinc-700">Refund Amount (₹)</label>
                  <input
                    type="number"
                    min="0"
                    max={cancelModal.bill.paid_amount}
                    value={cancelModal.refundAmount}
                    onChange={(e) => setCancelModal((p) => ({ ...p, refundAmount: e.target.value }))}
                    className="w-full mt-1 border border-zinc-300 rounded-lg px-2.5 py-2 text-xs"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-700">Reason *</label>
              <textarea
                value={cancelModal.reason}
                onChange={(e) => setCancelModal((p) => ({ ...p, reason: e.target.value }))}
                placeholder="Explain the mistake or customer request..."
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2 text-xs"
                rows={3}
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCancelModal(null)} className="px-3 py-1.5 text-xs rounded-lg border cursor-pointer">
                Close
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs rounded-lg bg-rose-600 text-white font-semibold cursor-pointer">
                Submit for Super Admin Approval
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CUSTOMER ORDER SUMMARY, LOYALTY & EDIT MODAL */}
      {customerHistoryModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-2xl max-h-[88vh] overflow-y-auto">
            <div className="flex justify-between items-start gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-base text-zinc-900">{customerHistoryModal.customer.name}</h3>
                  <span className="font-mono text-xs bg-zinc-900 text-amber-300 px-2 py-0.5 rounded">
                    {customerHistoryModal.customer.customer_code}
                  </span>
                </div>
                <div className="flex items-center gap-1 mt-1 text-amber-500">
                  {Array.from({ length: customerHistoryModal.stats?.ratingStars || 1 }).map((_, idx) => (
                    <Star key={idx} className="w-3.5 h-3.5 fill-amber-400" />
                  ))}
                  <span className="text-xs text-zinc-500 ml-1">
                    Last Visit:{' '}
                    {customerHistoryModal.stats?.lastVisitDays !== null && customerHistoryModal.stats?.lastVisitDays !== undefined
                      ? `${customerHistoryModal.stats.lastVisitDays} Day(s) ago`
                      : 'No visits yet'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setSelectedCustomer(customerHistoryModal.customer);
                    setCustomerHistoryModal(null);
                    setTab('billing');
                  }}
                  className="text-xs px-3 py-1.5 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                >
                  + New Bill
                </button>
                <button onClick={() => setCustomerHistoryModal(null)} className="text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer">
                  Close
                </button>
              </div>
            </div>

            {customerHistoryModal.stats && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-2.5">
                  <div className="text-zinc-500">Pending Orders</div>
                  <div className="text-base font-bold">{customerHistoryModal.stats.pendingBills}</div>
                </div>
                <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-2.5">
                  <div className="text-zinc-500">Amount Due</div>
                  <div className="text-base font-bold text-rose-700">{formatRupees(customerHistoryModal.stats.amountDue)}</div>
                </div>
                <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-2.5">
                  <div className="text-zinc-500">Pcs Under Process</div>
                  <div className="text-base font-bold">{customerHistoryModal.stats.pcsUnderProcess}</div>
                </div>
                <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-2.5">
                  <div className="text-zinc-500">Pcs Ready</div>
                  <div className="text-base font-bold text-emerald-700">{customerHistoryModal.stats.pcsReady}</div>
                </div>
              </div>
            )}

            <form onSubmit={handleUpdateCustomer} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-zinc-50 p-3 rounded-xl border">
              <input
                type="text"
                value={customerHistoryModal.customer.name}
                onChange={(e) =>
                  setCustomerHistoryModal((p) => ({ ...p, customer: { ...p.customer, name: e.target.value } }))
                }
                className="border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                required
              />
              <input
                type="text"
                value={customerHistoryModal.customer.phone}
                onChange={(e) =>
                  setCustomerHistoryModal((p) => ({ ...p, customer: { ...p.customer, phone: e.target.value } }))
                }
                className="border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                required
              />
              <input
                type="text"
                value={customerHistoryModal.customer.address}
                onChange={(e) =>
                  setCustomerHistoryModal((p) => ({ ...p, customer: { ...p.customer, address: e.target.value } }))
                }
                className="sm:col-span-2 border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"
                required
              />
              <button type="submit" className="sm:col-span-2 bg-zinc-900 text-amber-300 py-2 rounded-lg font-semibold cursor-pointer">
                Update Customer Details
              </button>
            </form>

            <div className="space-y-2">
              <div className="text-xs font-bold text-zinc-700">Order History ({customerHistoryModal.bills.length})</div>
              {customerHistoryModal.bills.map((b) => (
                <div key={b.id} className="border border-zinc-200 rounded-lg p-2.5 text-xs flex justify-between items-center">
                  <div>
                    <div className="font-mono font-bold">{b.bill_number}</div>
                    <div className="text-zinc-500">
                      {b.store_name} • {String(b.created_at).slice(0, 10)} • Status: {b.status}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold">{formatRupees(b.total_amount)}</div>
                    <div className="text-[11px] text-zinc-500">Bal: {formatRupees(Math.max(0, b.total_amount - b.paid_amount))}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* PARTIAL BILL SPLIT MODAL (Remove/Return Selected Garments & Generate 2 Bills) */}
      {partialModal && (() => {
        const bill = partialModal.bill;
        const items = bill.items || [];
        const selectedSet = new Set(partialModal.selectedIds);
        const removedItems = items.filter((it) => selectedSet.has(it.id));
        const remainingItems = items.filter((it) => !selectedSet.has(it.id));
        const discPct = Number(bill.discount_percent || 0);
        const remSub = remainingItems.reduce((s, it) => s + Number(it.price || 0), 0);
        const splitSub = removedItems.reduce((s, it) => s + Number(it.price || 0), 0);
        const remTotal = Math.max(0, remSub - Math.round((remSub * discPct) / 100));
        const splitTotal = Math.max(0, splitSub - Math.round((splitSub * discPct) / 100));

        if (partialModal.result) {
          const { originalBill, partialBill } = partialModal.result;
          return (
            <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 no-print">
              <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl text-xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <h3 className="font-bold text-sm text-emerald-700 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" /> Partial Bill Generated (2 Separate Bills)
                  </h3>
                  <button type="button" onClick={() => setPartialModal(null)} className="text-zinc-500 hover:text-zinc-900 cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="border border-amber-300 bg-amber-50/70 rounded-xl p-3 space-y-2">
                    <div className="text-[11px] font-bold text-amber-900 uppercase">Bill 1: Remaining Bill</div>
                    <div className="font-mono font-bold text-zinc-950">{originalBill.bill_number}</div>
                    <div className="text-lg font-extrabold text-zinc-950">{formatRupees(originalBill.total_amount)}</div>
                    <div className="text-[11px] text-zinc-600">{(originalBill.items || []).length} garment(s) • Sr. No. 1–{(originalBill.items || []).length}</div>
                    <button
                      type="button"
                      onClick={() => {
                        setPartialModal(null);
                        setActiveBillForTags(originalBill);
                        setTab('billing');
                      }}
                      className="w-full py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold cursor-pointer"
                    >
                      View / Print Bill 1
                    </button>
                  </div>

                  <div className="border border-rose-300 bg-rose-50/70 rounded-xl p-3 space-y-2">
                    <div className="text-[11px] font-bold text-rose-800 uppercase">Bill 2: Deducted / Return</div>
                    <div className="font-mono font-bold text-zinc-950">{partialBill.bill_number}</div>
                    <div className="text-lg font-extrabold text-rose-700">{formatRupees(partialBill.total_amount)}</div>
                    <div className="text-[11px] text-zinc-600">{(partialBill.items || []).length} garment(s) removed</div>
                    <button
                      type="button"
                      onClick={() => {
                        setPartialModal(null);
                        setActiveBillForTags(partialBill);
                        setTab('billing');
                      }}
                      className="w-full py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold cursor-pointer"
                    >
                      View / Print Bill 2
                    </button>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button type="button" onClick={() => setPartialModal(null)} className="px-4 py-2 rounded-lg border font-semibold cursor-pointer">
                    Done
                  </button>
                </div>
              </div>
            </div>
          );
        }

        return (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 no-print">
            <form onSubmit={handlePartialSplit} className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl text-xs max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                <div>
                  <h3 className="font-bold text-sm text-zinc-950 flex items-center gap-2">
                    <Scissors className="w-4 h-4 text-amber-600" /> Partial Bill / Item Return ({bill.bill_number})
                  </h3>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Select garments to remove/return. 2 separate bills will be generated (Remaining Bill + Deducted Bill).
                  </p>
                </div>
                <button type="button" onClick={() => setPartialModal(null)} className="text-zinc-500 hover:text-zinc-900 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {items.map((it) => {
                  const checked = selectedSet.has(it.id);
                  return (
                    <label
                      key={it.id}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                        checked ? 'bg-rose-50 border-rose-300' : 'bg-zinc-50 border-zinc-200 hover:bg-zinc-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setPartialModal((prev) => {
                              if (!prev) return null;
                              const exists = prev.selectedIds.includes(it.id);
                              const nextIds = exists
                                ? prev.selectedIds.filter((x) => x !== it.id)
                                : [...prev.selectedIds, it.id];
                              return { ...prev, selectedIds: nextIds };
                            });
                          }}
                          className="rounded border-zinc-300"
                        />
                        <div>
                          <div className="font-semibold text-zinc-900">
                            {it.garment_name} ({it.color})
                          </div>
                          <div className="text-[11px] text-zinc-500 font-mono">
                            {it.garment_id} • {it.service_name}
                          </div>
                        </div>
                      </div>
                      <span className="font-bold text-zinc-950">{formatRupees(it.price)}</span>
                    </label>
                  );
                })}
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 mb-1">Reason (Optional)</label>
                <input
                  type="text"
                  value={partialModal.reason}
                  onChange={(e) => setPartialModal((p) => (p ? { ...p, reason: e.target.value } : null))}
                  placeholder="e.g. Customer took back 1 cloth"
                  className="w-full border border-zinc-300 rounded-lg px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 bg-zinc-950 text-zinc-100 rounded-xl p-3">
                <div>
                  <div className="text-[11px] text-amber-300 font-semibold">Bill 1: Remaining Bill</div>
                  <div className="text-base font-extrabold text-white">{formatRupees(remTotal)}</div>
                  <div className="text-[11px] text-zinc-400">{remainingItems.length} garment(s)</div>
                </div>
                <div className="border-l border-zinc-800 pl-3">
                  <div className="text-[11px] text-rose-300 font-semibold">Bill 2: Deducted / Return</div>
                  <div className="text-base font-extrabold text-rose-300">-{formatRupees(splitTotal)}</div>
                  <div className="text-[11px] text-zinc-400">{removedItems.length} garment(s)</div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setPartialModal(null)} className="px-3 py-2 rounded-lg border cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={partialModal.submitting || removedItems.length === 0 || remainingItems.length === 0}
                  className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 font-semibold cursor-pointer disabled:opacity-40"
                >
                  {partialModal.submitting ? 'Splitting...' : 'Confirm & Create 2 Bills'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* ADD NEW CUSTOMER MODAL (With Unique Customer ID + Duplicate Mobile Check) */}
      {newCustomerModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 no-print">
          <form onSubmit={handleCreateCustomer} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-amber-600" /> Add New Customer ({bootstrap?.store?.code || user.store_code})
              </h3>
              <button
                type="button"
                onClick={() => setNewCustomerModalOpen(false)}
                className="text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                Close
              </button>
            </div>
            <p className="text-[11px] text-zinc-500">
              A unique Customer ID (e.g. {bootstrap?.store?.code || user.store_code}-000125) is generated automatically. Duplicate mobile numbers are blocked.
            </p>
            <div>
              <label className="font-medium text-zinc-700">Customer Name *</label>
              <input
                type="text"
                placeholder="Full Name"
                value={newCust.name}
                onChange={(e) => setNewCust((p) => ({ ...p, name: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
                required
              />
            </div>
            <div>
              <label className="font-medium text-zinc-700">Mobile Number (WhatsApp — 10 digits) *</label>
              <input
                type="text"
                placeholder="10-digit mobile number"
                value={newCust.phone}
                onChange={(e) => checkPhoneDuplicate(e.target.value)}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
                required
              />
            </div>
            {duplicatePhoneMatch && (
              <div className="bg-rose-50 border border-rose-300 text-rose-900 rounded-xl p-3 space-y-2">
                <div className="font-bold">
                  Already Saved! {duplicatePhoneMatch.name} ({duplicatePhoneMatch.customer_code})
                </div>
                <div className="text-[11px] text-rose-700">
                  Phone: {duplicatePhoneMatch.phone} • Address: {duplicatePhoneMatch.address}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const existing = duplicatePhoneMatch;
                    setNewCustomerModalOpen(false);
                    setDuplicatePhoneMatch(null);
                    startFreshBillingForCustomer(existing);
                  }}
                  className="w-full py-2 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer"
                >
                  Select Existing Customer &amp; Start Bill →
                </button>
              </div>
            )}
            <div>
              <label className="font-medium text-zinc-700">Address (Mandatory) *</label>
              <textarea
                placeholder="House no, street, area..."
                value={newCust.address}
                onChange={(e) => setNewCust((p) => ({ ...p, address: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
                rows={2}
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setNewCustomerModalOpen(false)}
                className="px-3 py-2 rounded-lg border cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(duplicatePhoneMatch)}
                className="px-4 py-2 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer disabled:opacity-40"
              >
                Create Customer &amp; Continue
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Collect Counter Payment Modal */}
      {paymentModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCollectPayment} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs shadow-xl">
            <h3 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-emerald-700" /> Collect Payment — {paymentModal.bill.bill_number}
            </h3>
            <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-2.5 flex justify-between">
              <span>Total: {formatRupees(paymentModal.bill.total_amount)}</span>
              <span>Paid: {formatRupees(paymentModal.bill.paid_amount)}</span>
              <span className="font-bold text-rose-700">
                Balance: {formatRupees(Math.max(0, Number(paymentModal.bill.total_amount) - Number(paymentModal.bill.paid_amount)))}
              </span>
            </div>
            <div>
              <label className="font-semibold text-zinc-700">Amount to Collect (₹) *</label>
              <input
                type="number"
                min="1"
                step="1"
                max={Math.max(0, Number(paymentModal.bill.total_amount) - Number(paymentModal.bill.paid_amount))}
                value={paymentModal.amount}
                onChange={(e) => setPaymentModal((p) => ({ ...p, amount: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2 font-bold"
                required
              />
            </div>
            <div>
              <label className="font-semibold text-zinc-700">Payment Mode *</label>
              <select
                value={paymentModal.paymentMode}
                onChange={(e) => setPaymentModal((p) => ({ ...p, paymentMode: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
              </select>
            </div>
            {bootstrap?.settings?.upi_id && Number(paymentModal.amount || 0) > 0 && (
              <div className="space-y-1.5">
                {paymentModal.paymentMode !== 'upi' && (
                  <button
                    type="button"
                    onClick={() => setPaymentModal((p) => ({ ...p, paymentMode: 'upi' }))}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Switch to UPI &amp; Generate Payment QR ({formatRupees(paymentModal.amount)}) →
                  </button>
                )}
                {paymentModal.paymentMode === 'upi' && (
                  <UpiQrBox
                    compact
                    upiId={bootstrap.settings.upi_id}
                    payeeName={bootstrap.settings.upi_payee_name || bootstrap.settings.business_name}
                    amount={Number(paymentModal.amount || 0)}
                    note={`Bill ${paymentModal.bill.bill_number}`}
                    title="Customer Scan & Pay UPI QR"
                  />
                )}
              </div>
            )}
            <div>
              <label className="font-semibold text-zinc-700">Counter Note (Optional)</label>
              <input
                type="text"
                placeholder="e.g. Partial settlement via counter UPI"
                value={paymentModal.note}
                onChange={(e) => setPaymentModal((p) => ({ ...p, note: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setPaymentModal(null)} className="px-3 py-2 rounded-lg border cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer">
                Record Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reschedule Delivery Date / Update Remarks Modal */}
      {rescheduleModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleRescheduleBill} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 text-xs shadow-xl">
            <h3 className="font-bold text-sm text-zinc-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-700" /> Reschedule &amp; Remarks — {rescheduleModal.bill.bill_number}
            </h3>
            <div>
              <label className="font-semibold text-zinc-700">Promised Delivery Date *</label>
              <input
                type="date"
                value={rescheduleModal.deliveryDate}
                onChange={(e) => setRescheduleModal((p) => ({ ...p, deliveryDate: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2 font-medium"
                required
              />
            </div>
            <div>
              <label className="font-semibold text-zinc-700">Counter Remarks / Special Instruction</label>
              <textarea
                rows={2}
                placeholder="e.g. Customer requested evening slot after 6 PM"
                value={rescheduleModal.remarks}
                onChange={(e) => setRescheduleModal((p) => ({ ...p, remarks: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="font-semibold text-zinc-700">Audit Reason</label>
              <input
                type="text"
                placeholder="Why is delivery date / note updated?"
                value={rescheduleModal.reason}
                onChange={(e) => setRescheduleModal((p) => ({ ...p, reason: e.target.value }))}
                className="w-full mt-1 border border-zinc-300 rounded-lg px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setRescheduleModal(null)} className="px-3 py-2 rounded-lg border cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-zinc-900 text-amber-300 font-semibold cursor-pointer">
                Save Update
              </button>
            </div>
          </form>
        </div>
      )}

      <QrCameraModal
        open={Boolean(cameraTarget)}
        onClose={() => setCameraTarget(null)}
        title={cameraTarget === 'gatekeeper' ? 'Scan Tag QR to Verify Bill' : 'Scan Garment QR Tag'}
        onDetected={(code) => {
          if (cameraTarget === 'gatekeeper') handleGatekeeperScan(code);
          else if (cameraTarget === 'transfer') handleTransferScan(code);
        }}
      />
        </div>
      </div>
    </div>
  );
}
