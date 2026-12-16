(() => {
  "use strict";

  const STORAGE_KEY = "sampaguita_admin_system_v2";
  const LEGACY_KEY = "sampaguita_dashboard_v1";
  const SESSION_KEY = "sampaguita_admin_session_token";

  const $ = (selector, parent = document) => parent.querySelector(selector);
  const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

  const money = value =>
    new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP"
    }).format(Number(value) || 0);

  const esc = value =>
    String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[ch]);

  const makeId = () =>
    window.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(16).slice(2)}`;

  // Safe password hashing with fallback when crypto.subtle is unavailable (e.g. non-HTTPS / file://)
  async function hashPassword(plain) {
    const salted = `sampaguita_salt::${plain}`;
    try {
      if (window.crypto?.subtle && (window.isSecureContext || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
        const encoded = new TextEncoder().encode(salted);
        const digest = await window.crypto.subtle.digest("SHA-256", encoded);
        return [...new Uint8Array(digest)]
          .map(b => b.toString(16).padStart(2, "0"))
          .join("");
      }
    } catch {
      // Fall through to deterministic hash fallback
    }

    let h = 2166136261;
    for (let i = 0; i < salted.length; i++) {
      h ^= salted.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fnv1a_${(h >>> 0).toString(16)}`;
  }

  function safeGetStorage(store, key) {
    try {
      return store.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSetStorage(store, key, val) {
    try {
      store.setItem(key, val);
      return true;
    } catch {
      return false;
    }
  }

  function safeRemoveStorage(store, key) {
    try {
      store.removeItem(key);
    } catch {
      // Ignore storage access restrictions
    }
  }

  async function buildInitialState() {
    const defaultPassHash = await hashPassword("Sampaguita@2026");

    let legacy = null;
    try {
      legacy = JSON.parse(safeGetStorage(localStorage, LEGACY_KEY) || "null");
    } catch {
      legacy = null;
    }

    const baseRooms = [
      { id: "rm-101", number: "Room 101", category: "Solo Private", capacity: 1, rate: 5500, status: "Available", notes: "Private CR, Sub-meter M-101" },
      { id: "rm-102", number: "Room 102", category: "Twin Sharing", capacity: 2, rate: 3800, status: "Available", notes: "2 Single Beds, Sub-meter M-102" },
      { id: "rm-201", number: "Room 201", category: "4-Bed Dormitory", capacity: 4, rate: 2600, status: "Available", notes: "2 Double Decks, Sub-meter M-201" }
    ];

    const migratedTenants = Array.isArray(legacy?.tenants)
      ? legacy.tenants.map((t, idx) => ({
          id: t.id || makeId(),
          name: t.name || `Tenant ${idx + 1}`,
          phone: t.phone || "",
          email: "",
          emergencyContact: "On File",
          roomId: baseRooms[0].id,
          roomNumber: t.unit || baseRooms[0].number,
          bedLabel: t.unit || "",
          moveIn: t.moveIn || new Date().toISOString().slice(0, 10),
          moveOut: "",
          rent: Number(t.rent) || 0,
          deposit: t.deposit || "Pending",
          previousKwh: Number(t.previousKwh) || 0,
          currentKwh: Number(t.currentKwh) || 0,
          dueDate: new Date().toISOString().slice(0, 10),
          amountPaidThisCycle: t.paymentStatus === "Paid" ? (Number(t.rent) || 0) : 0,
          paymentStatus: t.paymentStatus === "Paid" ? "Paid" : "Pending",
          status: "Active",
          createdAt: t.createdAt || new Date().toISOString()
        }))
      : [];

    const migratedApps = Array.isArray(legacy?.inquiries)
      ? legacy.inquiries.map(inq => ({
          id: inq.id || makeId(),
          name: inq.name || "Applicant",
          phone: inq.phone || "",
          email: "",
          affiliation: inq.school || "N/A",
          preferredRoomId: baseRooms[0].id,
          preferredRoomLabel: inq.room || "Solo Private",
          applicationDate: (inq.createdAt || new Date().toISOString()).slice(0, 10),
          moveIn: inq.moveIn || "",
          status: ["Pending", "Under Review", "Approved", "Declined"].includes(inq.status) ? inq.status : "Pending",
          declineReason: "",
          internalNotes: inq.notes || "",
          history: [
            { timestamp: new Date().toLocaleString("en-PH"), action: "Migrated to Admin-Only Application Queue" }
          ]
        }))
      : [];

    return {
      admins: [
        {
          id: "admin-root",
          fullName: "Primary Administrator",
          username: "admin",
          email: "admin@sampaguita-bh.local",
          role: "Super Admin",
          passwordHash: defaultPassHash
        }
      ],
      settings: {
        propertyName: "Sampaguita Boarding House",
        kwhRate: Number(legacy?.kwhRate) || 12.5,
        dueDay: 5,
        address: "Davao del Norte, Philippines"
      },
      rules: {
        quietHours: legacy?.rules?.quietHours || "10:00 PM – 6:00 AM",
        visitorHours: legacy?.rules?.visitorHours || "8:00 AM – 8:00 PM",
        minimumStay: legacy?.rules?.minimumStay || "3 Months",
        meterDay: legacy?.rules?.meterDay || "Every 25th of the month",
        caretakerNotes: legacy?.rules?.caretakerNotes || "Verify IDs at the gate. Report plumbing/electrical issues immediately."
      },
      rooms: baseRooms,
      tenants: migratedTenants,
      applications: migratedApps,
      payments: [],
      rentalRecords: migratedTenants.map(t => ({
        id: `REC-${t.id.slice(0, 6).toUpperCase()}`,
        tenantId: t.id,
        tenantName: t.name,
        roomNumber: t.roomNumber,
        moveIn: t.moveIn,
        moveOut: t.moveOut || "—",
        monthlyRate: t.rent,
        deposit: t.deposit,
        status: "Active"
      })),
      announcements: [
        {
          id: makeId(),
          title: "Admin-Only Management Mode Active",
          priority: "Important",
          body: "Tenant self-login and public sign-up are disabled. All applications, rooms, and payment verifications are handled by authorized administrators.",
          createdAt: new Date().toLocaleString("en-PH")
        }
      ],
      notifications: [
        {
          id: makeId(),
          category: "System",
          title: "Admin Portal Ready",
          message: "Sign in with your administrator credentials to manage operations.",
          timestamp: new Date().toLocaleString("en-PH"),
          read: false
        }
      ]
    };
  }

  let state = null;
  let currentAdmin = null;
  let activeSection = "overview";
  let toastTimer = null;

  let appStatusFilter = "all";
  let tenantFilter = "Active";
  let roomStatusFilter = "all";
  let paymentStatusFilter = "all";
  let recordFilter = "all";
  let notifCategoryFilter = "all";

  function saveState() {
    if (!safeSetStorage(localStorage, STORAGE_KEY, JSON.stringify(state))) {
      showToast("Could not save to localStorage; changes stay active in memory.");
      return false;
    }
    return true;
  }

  function pushNotification(category, title, message) {
    state.notifications.unshift({
      id: makeId(),
      category,
      title,
      message,
      timestamp: new Date().toLocaleString("en-PH"),
      read: false
    });
    if (state.notifications.length > 100) {
      state.notifications.length = 100;
    }
  }

  function showToast(msg) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
  }

  // =========================================================
  // AUTHENTICATION & ACCESS CONTROL
  // =========================================================

  function requireAdminAuth() {
    const token = safeGetStorage(sessionStorage, SESSION_KEY);
    if (!token || !Array.isArray(state?.admins)) {
      currentAdmin = null;
      if ($("#authGate")) $("#authGate").hidden = false;
      if ($("#adminWorkspace")) $("#adminWorkspace").hidden = true;
      return false;
    }

    const admin = state.admins.find(a => a.id === token);
    if (!admin) {
      safeRemoveStorage(sessionStorage, SESSION_KEY);
      currentAdmin = null;
      if ($("#authGate")) $("#authGate").hidden = false;
      if ($("#adminWorkspace")) $("#adminWorkspace").hidden = true;
      return false;
    }

    currentAdmin = admin;
    if ($("#authGate")) $("#authGate").hidden = true;
    if ($("#adminWorkspace")) $("#adminWorkspace").hidden = false;
    if ($("#sidebarAdminName")) $("#sidebarAdminName").textContent = admin.fullName;
    if ($("#sidebarAdminRole")) $("#sidebarAdminRole").textContent = `Role: ${admin.role}`;
    return true;
  }

  function logoutAdmin() {
    safeRemoveStorage(sessionStorage, SESSION_KEY);
    currentAdmin = null;
    closeAllModals();
    $("#adminLoginForm")?.reset();
    if ($("#loginPassword")) $("#loginPassword").type = "password";
    $$("[data-toggle-pass]").forEach(btn => {
      btn.textContent = "Show";
      btn.setAttribute("aria-label", "Show password");
    });
    requireAdminAuth();
    showToast("Signed out of Admin Portal.");
  }

  // =========================================================
  // CALCULATIONS & ROOM CAPACITY
  // =========================================================

  function getRoomOccupancyCount(roomId) {
    return state.tenants.filter(t => t.status === "Active" && t.roomId === roomId).length;
  }

  function syncRoomStatuses() {
    state.rooms.forEach(room => {
      if (room.status === "Under Maintenance") return;
      const count = getRoomOccupancyCount(room.id);
      if (count >= room.capacity) {
        room.status = "Occupied";
      } else if (count === 0 && room.status === "Occupied") {
        room.status = "Available";
      }
    });
  }

  function calculateTenantBilling(tenant) {
    const prev = Number(tenant.previousKwh) || 0;
    const curr = Number(tenant.currentKwh) || 0;
    const usage = Math.max(0, curr - prev);
    const electric = usage * (Number(state.settings.kwhRate) || 0);
    const rent = Number(tenant.rent) || 0;
    const totalBilled = rent + electric;
    const paid = Number(tenant.amountPaidThisCycle) || 0;
    const balance = Math.max(0, totalBilled - paid);

    let status = tenant.paymentStatus || "Pending";
    const todayStr = new Date().toISOString().slice(0, 10);

    if (balance <= 0 && paid > 0 && status === "Paid") {
      status = "Paid";
    } else if (paid > 0 && balance > 0) {
      status = "Partially Paid";
    } else if (balance > 0 && tenant.dueDate && tenant.dueDate < todayStr) {
      status = "Overdue";
    } else if (status !== "Paid") {
      status = "Pending";
    }

    return { usage, electric, rent, totalBilled, paid, balance, status };
  }

  function scanDueAndOverdueNotifications() {
    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    const inThreeDays = new Date(today.getTime() + 3 * 86400000).toISOString().slice(0, 10);

    state.tenants
      .filter(t => t.status === "Active")
      .forEach(t => {
        const bill = calculateTenantBilling(t);
        if (bill.balance <= 0) return;

        if (t.dueDate && t.dueDate < todayStr) {
          const tag = `OVERDUE-${t.id}-${t.dueDate}`;
          if (!state.notifications.some(n => n.dedupKey === tag)) {
            state.notifications.unshift({
              id: makeId(),
              dedupKey: tag,
              category: "Payments",
              title: `Overdue Payment: ${t.name}`,
              message: `${t.roomNumber} has an overdue balance of ${money(bill.balance)} (Due: ${t.dueDate}).`,
              timestamp: new Date().toLocaleString("en-PH"),
              read: false
            });
          }
        } else if (t.dueDate && t.dueDate <= inThreeDays) {
          const tag = `UPCOMING-${t.id}-${t.dueDate}`;
          if (!state.notifications.some(n => n.dedupKey === tag)) {
            state.notifications.unshift({
              id: makeId(),
              dedupKey: tag,
              category: "Payments",
              title: `Upcoming Payment Due: ${t.name}`,
              message: `${t.roomNumber} payment of ${money(bill.balance)} is due on ${t.dueDate}.`,
              timestamp: new Date().toLocaleString("en-PH"),
              read: false
            });
          }
        }
      });
  }

  // =========================================================
  // NAVIGATION & MODALS
  // =========================================================

  function switchSection(sectionName) {
    if (!requireAdminAuth()) return;

    const titles = {
      overview: ["ADMIN-ONLY BOARDING HOUSE MANAGEMENT", "Dashboard Overview"],
      applications: ["APPLICANT VETTING & APPROVALS", "Tenant Applications"],
      tenants: ["RESIDENT DIRECTORY & ASSIGNMENTS", "Tenant Management"],
      rooms: ["CAPACITY & AVAILABILITY CONTROL", "Room Management"],
      payments: ["BILLING LEDGER & VERIFICATION", "Payment Management"],
      history: ["VERIFIED TRANSACTIONS & RECEIPTS", "Payment History"],
      records: ["OCCUPANCY & LEASE ARCHIVE", "Rental Records"],
      reports: ["FINANCIAL & OCCUPANCY INSIGHTS", "Reports & Analytics"],
      notifications: ["SYSTEM ALERTS & AUDIT TRAIL", "Notifications Center"],
      announcements: ["NOTICES & HOUSE POLICIES", "Announcements & Caretaker"],
      settings: ["PROPERTY & BILLING CONFIGURATION", "System Settings"],
      profile: ["AUTHENTICATION & ROLE ACCESS", "Admin Profile & Security"]
    };

    if (!titles[sectionName]) return;
    activeSection = sectionName;

    $$(".nav-item[data-section]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.section === sectionName);
    });

    $$(".panel-section").forEach(sec => {
      sec.classList.toggle("active", sec.id === `section-${sectionName}`);
    });

    if ($("#pageEyebrow")) $("#pageEyebrow").textContent = titles[sectionName][0];
    if ($("#pageTitle")) $("#pageTitle").textContent = titles[sectionName][1];
    $("#sidebar")?.classList.remove("open");
    if ($("#notifDropdown")) $("#notifDropdown").hidden = true;
    renderAll();
  }

  function openModal(id) {
    if (!requireAdminAuth()) return;
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.add("open");
    document.body.classList.add("modal-open");
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.remove("open");
    if (!$(".modal-backdrop.open")) {
      document.body.classList.remove("modal-open");
    }
  }

  function closeAllModals() {
    $$(".modal-backdrop.open").forEach(m => m.classList.remove("open"));
    document.body.classList.remove("modal-open");
  }

  // =========================================================
  // RENDERERS
  // =========================================================

  function renderBadgesAndNotifs() {
    const pendingApps = state.applications.filter(a => a.status === "Pending" || a.status === "Under Review").length;
    const activeTenants = state.tenants.filter(t => t.status === "Active").length;
    const availRooms = state.rooms.filter(r => r.status === "Available" && getRoomOccupancyCount(r.id) < r.capacity).length;
    const overdueCount = state.tenants.filter(t => t.status === "Active" && calculateTenantBilling(t).status === "Overdue").length;
    const unreadNotifs = state.notifications.filter(n => !n.read).length;

    if ($("#navPendingApps")) {
      $("#navPendingApps").hidden = pendingApps === 0;
      $("#navPendingApps").textContent = pendingApps;
    }
    if ($("#navActiveTenants")) $("#navActiveTenants").textContent = activeTenants;
    if ($("#navAvailRooms")) $("#navAvailRooms").textContent = availRooms;

    if ($("#navOverdueCount")) {
      $("#navOverdueCount").hidden = overdueCount === 0;
      $("#navOverdueCount").textContent = overdueCount;
    }
    if ($("#navUnreadNotifs")) {
      $("#navUnreadNotifs").hidden = unreadNotifs === 0;
      $("#navUnreadNotifs").textContent = unreadNotifs;
    }
    if ($("#headerNotifCount")) {
      $("#headerNotifCount").hidden = unreadNotifs === 0;
      $("#headerNotifCount").textContent = unreadNotifs;
    }
    if ($("#mobileNotifBadge")) {
      $("#mobileNotifBadge").hidden = unreadNotifs === 0;
      $("#mobileNotifBadge").textContent = unreadNotifs;
    }
    if ($("#billingPeriod")) {
      $("#billingPeriod").textContent = new Date().toLocaleDateString("en-PH", { month: "long", year: "numeric" });
    }

    const recentNotifs = state.notifications.slice(0, 6);
    if ($("#notifDropdownList")) {
      $("#notifDropdownList").innerHTML = recentNotifs.length
        ? recentNotifs.map(n => `
            <div class="notif-item ${n.read ? "" : "unread"}">
              <div>
                <div class="notif-item-meta">
                  <span class="status-badge">${esc(n.category)}</span>
                  <small>${esc(n.timestamp)}</small>
                </div>
                <strong>${esc(n.title)}</strong>
                <p>${esc(n.message)}</p>
              </div>
              ${n.read ? "" : `<button class="btn btn-xs btn-outline" data-read-notif="${n.id}">Read</button>`}
            </div>
          `).join("")
        : `<div style="padding:20px;text-align:center;color:var(--muted);font-size:12px;">No notifications.</div>`;
    }

    const filteredNotifs = state.notifications.filter(n =>
      notifCategoryFilter === "all" || n.category === notifCategoryFilter
    );

    if ($("#notificationsFullList")) {
      $("#notificationsFullList").innerHTML = filteredNotifs.length
        ? filteredNotifs.map(n => `
            <div class="notif-item ${n.read ? "" : "unread"}" style="border-radius:10px;border:1px solid var(--line);">
              <div>
                <div class="notif-item-meta">
                  <span class="status-badge">${esc(n.category)}</span>
                  <small>${esc(n.timestamp)}</small>
                </div>
                <strong>${esc(n.title)}</strong>
                <p>${esc(n.message)}</p>
              </div>
              <div class="table-actions">
                ${n.read ? `<span class="kpi-sub">Read</span>` : `<button class="btn btn-xs btn-outline" data-read-notif="${n.id}">Mark Read</button>`}
              </div>
            </div>
          `).join("")
        : `<div class="empty-state"><strong>No notifications in this category</strong></div>`;
    }
  }

  function renderOverview() {
    const activeTenants = state.tenants.filter(t => t.status === "Active");
    const archivedTenants = state.tenants.filter(t => t.status === "Archived");

    const totalCapacity = state.rooms.reduce((s, r) => s + (Number(r.capacity) || 0), 0);
    const totalOccupiedBeds = activeTenants.length;
    const occupancyPct = totalCapacity ? Math.round((totalOccupiedBeds / totalCapacity) * 100) : 0;

    const availRoomsCount = state.rooms.filter(r => r.status === "Available").length;
    const occupiedRoomsCount = state.rooms.filter(r => r.status === "Occupied").length;

    const totalCollected = state.payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const totalOutstanding = activeTenants.reduce((s, t) => s + calculateTenantBilling(t).balance, 0);

    const pendingApps = state.applications.filter(a => a.status === "Pending" || a.status === "Under Review").length;
    const approvedApps = state.applications.filter(a => a.status === "Approved").length;
    const declinedApps = state.applications.filter(a => a.status === "Declined").length;

    $("#kpiTotalTenants").textContent = activeTenants.length;
    $("#kpiTenantSub").textContent = `${archivedTenants.length} archived former tenant(s)`;

    $("#kpiOccupancyRate").textContent = `${occupancyPct}%`;
    $("#kpiRoomsSub").textContent = `${availRoomsCount} available · ${occupiedRoomsCount} full rooms`;

    $("#kpiCollected").textContent = money(totalCollected);
    $("#kpiOutstandingSub").textContent = `${money(totalOutstanding)} unpaid balance`;

    $("#kpiPendingApps").textContent = pendingApps;
    $("#kpiAppsSub").textContent = `${approvedApps} approved · ${declinedApps} declined`;

    const statuses = ["Available", "Occupied", "Reserved", "Under Maintenance"];
    $("#overviewRoomsList").innerHTML = statuses.map(st => {
      const count = state.rooms.filter(r => r.status === st).length;
      return `
        <div class="occupancy-row">
          <span>${esc(st)}</span>
          <strong>${count} room${count === 1 ? "" : "s"}</strong>
        </div>`;
    }).join("");

    const recentApps = state.applications.slice(0, 4);
    $("#overviewAppsList").innerHTML = recentApps.length
      ? recentApps.map(a => `
          <div class="record-row">
            <div>
              <strong>${esc(a.name)}</strong>
              <span class="kpi-sub" style="display:block;">${esc(a.preferredRoomLabel)} · Applied ${esc(a.applicationDate)}</span>
            </div>
            <span class="status-badge ${a.status.toLowerCase().replace(/\s+/g, "-")}">${esc(a.status)}</span>
          </div>`).join("")
      : `<div class="empty-state"><strong>No applications recorded</strong></div>`;

    const unpaidTenants = activeTenants
      .map(t => ({ tenant: t, bill: calculateTenantBilling(t) }))
      .filter(x => x.bill.balance > 0)
      .slice(0, 4);

    $("#overviewBalancesList").innerHTML = unpaidTenants.length
      ? unpaidTenants.map(({ tenant, bill }) => `
          <div class="record-row">
            <div>
              <strong>${esc(tenant.name)}</strong>
              <span class="kpi-sub" style="display:block;">${esc(tenant.roomNumber)} · Due ${esc(tenant.dueDate)}</span>
            </div>
            <div style="text-align:right;">
              <strong>${money(bill.balance)}</strong>
              <span class="status-badge ${bill.status.toLowerCase().replace(/\s+/g, "-")}" style="display:block;margin-top:2px;">${esc(bill.status)}</span>
            </div>
          </div>`).join("")
      : `<div class="empty-state"><strong>All active tenant balances settled</strong></div>`;

    const recentAnn = state.announcements.slice(0, 3);
    $("#overviewAnnouncementsList").innerHTML = recentAnn.length
      ? recentAnn.map(ann => `
          <div class="record-row" style="align-items:flex-start;">
            <div>
              <strong>${esc(ann.title)}</strong>
              <span class="kpi-sub" style="display:block;">${esc(ann.body)}</span>
            </div>
            <span class="status-badge">${esc(ann.priority)}</span>
          </div>`).join("")
      : `<div class="empty-state"><strong>No active announcements</strong></div>`;
  }

  function renderApplications() {
    const q = ($("#appSearchInput")?.value || "").trim().toLowerCase();
    const list = state.applications.filter(app => {
      const matchStatus = appStatusFilter === "all" || app.status === appStatusFilter;
      const hay = `${app.name} ${app.phone} ${app.preferredRoomLabel} ${app.affiliation}`.toLowerCase();
      return matchStatus && hay.includes(q);
    });

    const tbody = $("#applicationsTableBody");
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="table-empty">No matching tenant applications found.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(app => `
      <tr>
        <td>
          <strong>${esc(app.name)}</strong><br>
          <small>${esc(app.phone)} · ${esc(app.affiliation)}</small>
        </td>
        <td>${esc(app.preferredRoomLabel)}</td>
        <td>${esc(app.applicationDate)}</td>
        <td>${esc(app.moveIn || "—")}</td>
        <td>
          <span class="status-badge ${app.status.toLowerCase().replace(/\s+/g, "-")}">${esc(app.status)}</span>
          ${app.declineReason ? `<br><small style="color:var(--danger);">Reason: ${esc(app.declineReason)}</small>` : ""}
        </td>
        <td style="max-width:200px;white-space:normal;">${esc(app.internalNotes || "—")}</td>
        <td>
          <div class="table-actions">
            <button class="btn btn-outline btn-xs" data-review-app="${app.id}">Review / Status</button>
            ${app.status !== "Approved" ? `<button class="btn btn-primary btn-xs" data-quick-approve="${app.id}">Approve</button>` : ""}
            ${app.status === "Approved" ? `<button class="btn btn-outline btn-xs" data-onboard-app="${app.id}">Assign Room →</button>` : ""}
          </div>
        </td>
      </tr>
    `).join("");
  }

  function renderTenants() {
    const q = ($("#tenantSearchInput")?.value || "").trim().toLowerCase();
    const list = state.tenants.filter(t => {
      const matchFilter = tenantFilter === "all" || t.status === tenantFilter;
      const hay = `${t.name} ${t.phone} ${t.roomNumber} ${t.bedLabel}`.toLowerCase();
      return matchFilter && hay.includes(q);
    });

    const tbody = $("#tenantsTableBody");
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="table-empty">No tenant records match the current filter.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(t => {
      const bill = calculateTenantBilling(t);
      return `
        <tr>
          <td>
            <strong>${esc(t.name)}</strong><br>
            <small>${esc(t.phone)} ${t.email ? `· ${esc(t.email)}` : ""}</small>
          </td>
          <td><strong>${esc(t.roomNumber)}</strong>${t.bedLabel ? `<br><small>${esc(t.bedLabel)}</small>` : ""}</td>
          <td>In: ${esc(t.moveIn)}<br><small>Out: ${esc(t.moveOut || "Active")}</small></td>
          <td>${money(t.rent)}</td>
          <td><span class="status-badge ${t.status.toLowerCase()}">${esc(t.status)}</span></td>
          <td>
            <strong>${money(bill.balance)}</strong><br>
            <span class="status-badge ${bill.status.toLowerCase().replace(/\s+/g, "-")}">${esc(bill.status)}</span>
          </td>
          <td>
            <div class="table-actions">
              <button class="btn btn-outline btn-xs" data-edit-tenant="${t.id}">Edit</button>
              ${t.status === "Active" ? `<button class="btn btn-outline btn-xs" data-archive-tenant="${t.id}">Archive</button>` : ""}
              <button class="btn btn-danger-outline btn-xs" data-delete-tenant="${t.id}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }

  function renderRooms() {
    const q = ($("#roomSearchInput")?.value || "").trim().toLowerCase();
    const list = state.rooms.filter(r => {
      const matchStatus = roomStatusFilter === "all" || r.status === roomStatusFilter;
      const hay = `${r.number} ${r.category} ${r.notes}`.toLowerCase();
      return matchStatus && hay.includes(q);
    });

    const grid = $("#roomsAdminGrid");
    if (!list.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><strong>No rooms found</strong><p>Add a room or adjust your status filter.</p></div>`;
      return;
    }

    grid.innerHTML = list.map(room => {
      const occupants = state.tenants.filter(t => t.status === "Active" && t.roomId === room.id);
      const occupiedCount = occupants.length;
      const slotsLeft = Math.max(0, room.capacity - occupiedCount);
      const badgeCls = room.status.toLowerCase().replace(/\s+/g, "-");

      return `
        <article class="card">
          <div class="card-header">
            <div>
              <h3>${esc(room.number)}</h3>
              <p>${esc(room.category)} · ${money(room.rate)}/mo</p>
            </div>
            <span class="status-badge ${badgeCls}">${esc(room.status)}</span>
          </div>
          <div class="card-body stack-list">
            <div class="occupancy-row" style="padding:0;">
              <span>Capacity Utilization</span>
              <strong>${occupiedCount} / ${room.capacity} Occupied (${slotsLeft} open)</strong>
            </div>
            <div style="font-size:11.5px;color:var(--muted);">
              <strong>Assigned Tenants:</strong>
              ${occupants.length ? occupants.map(o => `${esc(o.name)} (${esc(o.bedLabel || "Slot")})`).join(", ") : "None"}
            </div>
            ${room.notes ? `<div style="font-size:11px;color:var(--muted);">${esc(room.notes)}</div>` : ""}
            <div class="table-actions" style="margin-top:4px;">
              <button class="btn btn-outline btn-xs" data-edit-room="${room.id}">Edit Room</button>
              ${slotsLeft > 0 && room.status !== "Under Maintenance"
                ? `<button class="btn btn-primary btn-xs" data-assign-to-room="${room.id}">+ Assign Tenant</button>`
                : ""}
              <button class="btn btn-danger-outline btn-xs" data-delete-room="${room.id}">Delete</button>
            </div>
          </div>
        </article>
      `;
    }).join("");
  }

  function renderPayments() {
    const q = ($("#paymentSearchInput")?.value || "").trim().toLowerCase();
    const dateFilter = $("#paymentDateFilter")?.value || "";

    const activeTenants = state.tenants
      .filter(t => t.status === "Active")
      .map(t => ({ tenant: t, bill: calculateTenantBilling(t) }))
      .filter(({ tenant, bill }) => {
        const matchStatus = paymentStatusFilter === "all" || bill.status === paymentStatusFilter;
        const matchText = `${tenant.name} ${tenant.roomNumber}`.toLowerCase().includes(q);
        const matchDate = !dateFilter || tenant.dueDate === dateFilter;
        return matchStatus && matchText && matchDate;
      });

    const tbody = $("#paymentsTableBody");
    if (!activeTenants.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="table-empty">No payment accounts match the selected filters.</td></tr>`;
      return;
    }

    tbody.innerHTML = activeTenants.map(({ tenant, bill }) => `
      <tr>
        <td><strong>${esc(tenant.name)}</strong><br><small>${esc(tenant.roomNumber)}</small></td>
        <td>Rent: ${money(bill.rent)}<br><small>Elec (${bill.usage} kWh): ${money(bill.electric)}</small></td>
        <td><strong>${money(bill.totalBilled)}</strong></td>
        <td>${money(bill.paid)}</td>
        <td><strong style="color:${bill.balance > 0 ? "var(--danger)" : "var(--forest)"};">${money(bill.balance)}</strong></td>
        <td>${esc(tenant.dueDate || "—")}</td>
        <td><span class="status-badge ${bill.status.toLowerCase().replace(/\s+/g, "-")}">${esc(bill.status)}</span></td>
        <td>
          <div class="table-actions">
            <button class="btn btn-primary btn-xs" data-record-pay-for="${tenant.id}">Record Payment</button>
          </div>
        </td>
      </tr>
    `).join("");
  }

  function renderPaymentHistory() {
    const q = ($("#historySearchInput")?.value || "").trim().toLowerCase();
    const from = $("#historyDateFrom")?.value || "";
    const to = $("#historyDateTo")?.value || "";

    const list = state.payments.filter(p => {
      const hay = `${p.receiptNo} ${p.tenantName} ${p.roomNumber} ${p.method} ${p.reference}`.toLowerCase();
      const matchText = hay.includes(q);
      const matchFrom = !from || p.paymentDate >= from;
      const matchTo = !to || p.paymentDate <= to;
      return matchText && matchFrom && matchTo;
    });

    const tbody = $("#historyTableBody");
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="table-empty">No verified payment transactions recorded yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(p => `
      <tr>
        <td><strong>${esc(p.receiptNo)}</strong></td>
        <td>${esc(p.paymentDate)}</td>
        <td><strong>${esc(p.tenantName)}</strong><br><small>${esc(p.roomNumber)}</small></td>
        <td><strong>${money(p.amount)}</strong></td>
        <td>${esc(p.method)}<br><small>Ref: ${esc(p.reference)}</small></td>
        <td>${esc(p.verifiedBy)}</td>
        <td><span class="status-badge ${p.status.toLowerCase().replace(/\s+/g, "-")}">${esc(p.status)}</span></td>
        <td><button class="btn btn-outline btn-xs" data-view-receipt="${p.id}">View Receipt</button></td>
      </tr>
    `).join("");
  }

  function renderRentalRecords() {
    const q = ($("#recordsSearchInput")?.value || "").trim().toLowerCase();
    const list = state.rentalRecords.filter(r => {
      const matchFilter = recordFilter === "all" || r.status === recordFilter;
      const hay = `${r.id} ${r.tenantName} ${r.roomNumber}`.toLowerCase();
      return matchFilter && hay.includes(q);
    });

    const tbody = $("#rentalRecordsTableBody");
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="table-empty">No rental records found.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map(r => `
      <tr>
        <td><strong>${esc(r.id)}</strong></td>
        <td>${esc(r.tenantName)}</td>
        <td>${esc(r.roomNumber)}</td>
        <td>${esc(r.moveIn)}</td>
        <td>${esc(r.moveOut || "—")}</td>
        <td>${money(r.monthlyRate)}</td>
        <td>${esc(r.deposit)}</td>
        <td><span class="status-badge ${r.status.toLowerCase()}">${esc(r.status)}</span></td>
      </tr>
    `).join("");
  }

  function renderReports() {
    const activeTenants = state.tenants.filter(t => t.status === "Active");
    const availRooms = state.rooms.filter(r => r.status === "Available").length;
    const occupiedRooms = state.rooms.filter(r => r.status === "Occupied").length;
    const pendingApps = state.applications.filter(a => a.status === "Pending" || a.status === "Under Review").length;
    const approvedApps = state.applications.filter(a => a.status === "Approved").length;
    const declinedApps = state.applications.filter(a => a.status === "Declined").length;
    const totalCollected = state.payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const outstandingBalances = activeTenants.reduce((s, t) => s + calculateTenantBilling(t).balance, 0);

    const metrics = [
      ["Total Active Tenants", activeTenants.length, "Verified residents"],
      ["Available Rooms", availRooms, "Ready for assignment"],
      ["Occupied Rooms", occupiedRooms, "At full capacity"],
      ["Pending Applications", pendingApps, "Pending / Under Review"],
      ["Approved Applications", approvedApps, "Cleared for onboarding"],
      ["Declined Applications", declinedApps, "Recorded rejections"],
      ["Total Payments Collected", money(totalCollected), `${state.payments.length} verified receipts`],
      ["Outstanding Balances", money(outstandingBalances), "Unpaid tenant balances"]
    ];

    $("#reportMetricsGrid").innerHTML = metrics.map(([label, val, sub]) => `
      <article class="kpi-card">
        <span class="kpi-label">${esc(label)}</span>
        <strong class="kpi-value">${esc(val)}</strong>
        <span class="kpi-sub">${esc(sub)}</span>
      </article>
    `).join("");

    const monthlyMap = {};
    state.payments.forEach(p => {
      const monthKey = (p.paymentDate || "").slice(0, 7) || "Unknown";
      if (!monthlyMap[monthKey]) monthlyMap[monthKey] = { count: 0, total: 0 };
      monthlyMap[monthKey].count += 1;
      monthlyMap[monthKey].total += Number(p.amount) || 0;
    });

    const months = Object.keys(monthlyMap).sort().reverse();
    $("#monthlyIncomeTableBody").innerHTML = months.length
      ? months.map(m => `
          <tr>
            <td><strong>${esc(m)}</strong></td>
            <td>${monthlyMap[m].count}</td>
            <td><strong>${money(monthlyMap[m].total)}</strong></td>
          </tr>
        `).join("")
      : `<tr><td colspan="3" class="table-empty">No monthly income data recorded yet.</td></tr>`;

    const totalBeds = state.rooms.reduce((s, r) => s + (Number(r.capacity) || 0), 0);
    const usedBeds = activeTenants.length;
    const rate = totalBeds ? ((usedBeds / totalBeds) * 100).toFixed(1) : "0.0";

    $("#occupancyStatsBody").innerHTML = `
      <div class="occupancy-row"><span>Total Rooms Configured</span><strong>${state.rooms.length}</strong></div>
      <div class="occupancy-row"><span>Total Bed Capacity</span><strong>${totalBeds} beds</strong></div>
      <div class="occupancy-row"><span>Occupied Beds</span><strong>${usedBeds} beds</strong></div>
      <div class="occupancy-row"><span>Available Bed Slots</span><strong>${Math.max(0, totalBeds - usedBeds)} beds</strong></div>
      <div class="occupancy-row"><span>Overall Occupancy Rate</span><strong>${rate}%</strong></div>
    `;
  }

  function renderAnnouncementsAndSettings() {
    $("#announcementsList").innerHTML = state.announcements.length
      ? state.announcements.map(ann => `
          <div class="info-box">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <strong>${esc(ann.title)}</strong>
              <span class="status-badge">${esc(ann.priority)}</span>
            </div>
            <p style="margin:0 0 6px;">${esc(ann.body)}</p>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <small style="color:var(--muted);">Posted: ${esc(ann.createdAt)}</small>
              <button class="btn btn-xs btn-danger-outline" data-delete-ann="${ann.id}">Delete</button>
            </div>
          </div>
        `).join("")
      : `<div class="empty-state"><strong>No announcements posted</strong></div>`;

    $("#quietHoursInput").value = state.rules.quietHours || "";
    $("#visitorHoursInput").value = state.rules.visitorHours || "";
    $("#minStayInput").value = state.rules.minimumStay || "";
    $("#meterDayInput").value = state.rules.meterDay || "";
    $("#caretakerNotesInput").value = state.rules.caretakerNotes || "";

    $("#settingPropertyName").value = state.settings.propertyName || "";
    $("#settingKwhRate").value = state.settings.kwhRate ?? 0;
    $("#settingDueDay").value = state.settings.dueDay ?? 5;
    $("#settingAddress").value = state.settings.address || "";

    if (currentAdmin) {
      $("#profileFullName").value = currentAdmin.fullName;
      $("#profileUsername").value = currentAdmin.username;
      $("#profileEmail").value = currentAdmin.email;
      $("#profileRole").value = currentAdmin.role;
    }

    $("#adminUsersTableBody").innerHTML = state.admins.map(a => `
      <tr>
        <td><strong>${esc(a.fullName)}</strong><br><small>@${esc(a.username)}</small></td>
        <td><span class="status-badge">${esc(a.role)}</span></td>
        <td>${a.role === "Super Admin" ? "Full System Control" : a.role === "Property Manager" ? "Rooms, Tenants, Billing" : "Payments & Reports"}</td>
        <td>
          ${a.id !== currentAdmin?.id && state.admins.length > 1
            ? `<button class="btn btn-xs btn-danger-outline" data-delete-admin="${a.id}">Remove</button>`
            : `<small>Active Session</small>`}
        </td>
      </tr>
    `).join("");
  }

  function renderAll() {
    if (!requireAdminAuth()) return;
    syncRoomStatuses();
    scanDueAndOverdueNotifications();
    renderBadgesAndNotifs();

    if (activeSection === "overview") renderOverview();
    if (activeSection === "applications") renderApplications();
    if (activeSection === "tenants") renderTenants();
    if (activeSection === "rooms") renderRooms();
    if (activeSection === "payments") renderPayments();
    if (activeSection === "history") renderPaymentHistory();
    if (activeSection === "records") renderRentalRecords();
    if (activeSection === "reports") renderReports();
    if (["announcements", "settings", "profile"].includes(activeSection)) {
      renderAnnouncementsAndSettings();
    }
  }

  // =========================================================
  // MODAL HELPERS
  // =========================================================

  function populateRoomSelect(selectEl, includeFull = false, selectedRoomId = "") {
    selectEl.innerHTML = `<option value="">-- Select Room --</option>` +
      state.rooms.map(r => {
        const occ = getRoomOccupancyCount(r.id);
        const open = r.capacity - occ;
        const disabled = !includeFull && (open <= 0 || r.status === "Under Maintenance");
        return `<option value="${r.id}" ${r.id === selectedRoomId ? "selected" : ""} ${disabled ? "disabled" : ""}>
          ${esc(r.number)} (${esc(r.category)}) — ${open}/${r.capacity} beds open · ${money(r.rate)}/mo [${r.status}]
        </option>`;
      }).join("");
  }

  function openTenantModal(tenant = null, presetRoomId = "", sourceApp = null) {
    $("#tenantForm").reset();
    $("#tenantIdInput").value = tenant ? tenant.id : "";
    $("#tenantSourceAppId").value = sourceApp ? sourceApp.id : "";
    $("#tenantModalTitle").textContent = tenant ? "Edit Tenant Record" : "Add New Tenant";

    populateRoomSelect($("#tenantRoomSelect"), Boolean(tenant), tenant?.roomId || presetRoomId || sourceApp?.preferredRoomId || "");

    const defaultDue = new Date();
    defaultDue.setDate(state.settings.dueDay || 5);
    if (defaultDue < new Date()) defaultDue.setMonth(defaultDue.getMonth() + 1);

    if (tenant) {
      $("#tenantNameInput").value = tenant.name;
      $("#tenantPhoneInput").value = tenant.phone;
      $("#tenantEmailInput").value = tenant.email || "";
      $("#tenantEmergencyInput").value = tenant.emergencyContact || "";
      $("#tenantBedLabelInput").value = tenant.bedLabel || "";
      $("#tenantMoveInInput").value = tenant.moveIn;
      $("#tenantMoveOutInput").value = tenant.moveOut || "";
      $("#tenantRentInput").value = tenant.rent;
      $("#tenantDepositInput").value = tenant.deposit;
      $("#tenantPrevKwhInput").value = tenant.previousKwh;
      $("#tenantCurrKwhInput").value = tenant.currentKwh;
      $("#tenantDueDateInput").value = tenant.dueDate || defaultDue.toISOString().slice(0, 10);
    } else if (sourceApp) {
      $("#tenantNameInput").value = sourceApp.name;
      $("#tenantPhoneInput").value = sourceApp.phone;
      $("#tenantEmailInput").value = sourceApp.email || "";
      $("#tenantMoveInInput").value = sourceApp.moveIn || new Date().toISOString().slice(0, 10);
      const rm = state.rooms.find(r => r.id === sourceApp.preferredRoomId);
      if (rm) $("#tenantRentInput").value = rm.rate;
      $("#tenantDueDateInput").value = defaultDue.toISOString().slice(0, 10);
    } else {
      $("#tenantMoveInInput").value = new Date().toISOString().slice(0, 10);
      $("#tenantDueDateInput").value = defaultDue.toISOString().slice(0, 10);
      if (presetRoomId) {
        const rm = state.rooms.find(r => r.id === presetRoomId);
        if (rm) $("#tenantRentInput").value = rm.rate;
      }
    }

    openModal("tenantModal");
  }

  function openRecordPaymentModal(presetTenantId = "") {
    $("#recordPaymentForm").reset();
    const activeTenants = state.tenants.filter(t => t.status === "Active");
    $("#payTenantSelect").innerHTML = `<option value="">-- Select Active Tenant --</option>` +
      activeTenants.map(t => {
        const bill = calculateTenantBilling(t);
        return `<option value="${t.id}" ${t.id === presetTenantId ? "selected" : ""}>
          ${esc(t.name)} (${esc(t.roomNumber)}) — Balance: ${money(bill.balance)}
        </option>`;
      }).join("");

    $("#payDateInput").value = new Date().toISOString().slice(0, 10);
    updatePaymentModalSummary();
    openModal("recordPaymentModal");
  }

  function updatePaymentModalSummary() {
    const tid = $("#payTenantSelect").value;
    const tenant = state.tenants.find(t => t.id === tid);
    if (!tenant) {
      $("#payTenantBalanceSummary").textContent = "Select a tenant to view current balance.";
      return;
    }
    const bill = calculateTenantBilling(tenant);
    $("#payTenantBalanceSummary").innerHTML = `
      <strong>${esc(tenant.name)} (${esc(tenant.roomNumber)})</strong><br>
      Monthly Rent: ${money(bill.rent)} + Electricity (${bill.usage} kWh): ${money(bill.electric)}<br>
      Total Billed: <strong>${money(bill.totalBilled)}</strong> · Already Paid: ${money(bill.paid)} ·
      Remaining Balance: <strong style="color:var(--danger);">${money(bill.balance)}</strong>
    `;
    if (bill.balance > 0) {
      $("#payAmountInput").value = bill.balance.toFixed(2);
    }
  }

  function showReceiptModal(paymentId) {
    const p = state.payments.find(x => x.id === paymentId);
    if (!p) return;

    $("#receiptModalBody").innerHTML = `
      <div class="info-box" style="background:#fff;">
        <h3 style="margin:0;color:var(--forest);">${esc(state.settings.propertyName)}</h3>
        <small>${esc(state.settings.address)}</small>
        <hr style="border:0;border-top:1px solid var(--line);margin:10px 0;">
        <p><strong>Official Receipt No.:</strong> ${esc(p.receiptNo)}</p>
        <p><strong>Payment Date:</strong> ${esc(p.paymentDate)}</p>
        <p><strong>Tenant Name:</strong> ${esc(p.tenantName)}</p>
        <p><strong>Room / Unit:</strong> ${esc(p.roomNumber)}</p>
        <p><strong>Payment Method:</strong> ${esc(p.method)} (Ref: ${esc(p.reference)})</p>
        <hr style="border:0;border-top:1px solid var(--line);margin:10px 0;">
        <h3 style="margin:0;color:var(--forest);">Verified Amount Paid: ${money(p.amount)}</h3>
        <p><strong>Payment Status:</strong> ${esc(p.status)}</p>
        <p><strong>Verified By Admin:</strong> ${esc(p.verifiedBy)}</p>
      </div>
    `;
    openModal("receiptModal");
  }

  // =========================================================
  // EVENT HANDLERS
  // =========================================================

  // Password Show / Hide toggle across login, profile, and staff modals
  document.addEventListener("click", e => {
    const toggleBtn = e.target.closest?.(".password-toggle, [data-toggle-pass]");
    if (!toggleBtn) return;

    const targetId = toggleBtn.getAttribute("data-toggle-pass");
    const input = targetId
      ? document.getElementById(targetId)
      : toggleBtn.closest(".password-field")?.querySelector("input");

    if (!input) return;

    const isHidden = input.type === "password";
    input.type = isHidden ? "text" : "password";
    toggleBtn.textContent = isHidden ? "Hide" : "Show";
    toggleBtn.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
  });

  $("#adminLoginForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    const username = ($("#loginUsername")?.value || "").trim();
    const password = $("#loginPassword")?.value || "";
    const errBox = $("#loginError");

    try {
      const passHash = await hashPassword(password);
      const admin = state.admins.find(
        a => a.username.toLowerCase() === username.toLowerCase() && a.passwordHash === passHash
      );

      if (!admin) {
        if (errBox) {
          errBox.textContent = "Invalid administrator username or password.";
          errBox.hidden = false;
        }
        return;
      }

      if (errBox) errBox.hidden = true;
      safeSetStorage(sessionStorage, SESSION_KEY, admin.id);
      requireAdminAuth();
      renderAll();
      showToast(`Signed in as ${admin.fullName}.`);
    } catch (err) {
      console.error("Login error:", err);
      if (errBox) {
        errBox.textContent = "Unable to process sign-in. Check browser console.";
        errBox.hidden = false;
      }
    }
  });

  $("#sidebarLogoutBtn")?.addEventListener("click", logoutAdmin);
  $("#headerLogoutBtn")?.addEventListener("click", logoutAdmin);

  $$(".nav-item[data-section]").forEach(btn => {
    btn.addEventListener("click", () => switchSection(btn.dataset.section));
  });

  $$("[data-jump]").forEach(btn => {
    btn.addEventListener("click", () => switchSection(btn.dataset.jump));
  });

  $("#mobileSidebarToggle")?.addEventListener("click", () => {
    const open = $("#sidebar")?.classList.toggle("open");
    $("#mobileSidebarToggle")?.setAttribute("aria-expanded", String(Boolean(open)));
  });

  $("#headerNotifBtn")?.addEventListener("click", e => {
    e.stopPropagation();
    const dd = $("#notifDropdown");
    if (dd) dd.hidden = !dd.hidden;
  });

  $("#mobileNotifToggle")?.addEventListener("click", () => switchSection("notifications"));

  document.addEventListener("click", e => {
    if (!e.target.closest?.(".notif-wrapper")) {
      const dd = $("#notifDropdown");
      if (dd) dd.hidden = true;
    }
  });

  $("#dropdownMarkAllReadBtn")?.addEventListener("click", () => {
    state.notifications.forEach(n => { n.read = true; });
    saveState();
    renderBadgesAndNotifs();
  });

  $("#markAllNotifsReadBtn")?.addEventListener("click", () => {
    state.notifications.forEach(n => { n.read = true; });
    saveState();
    renderBadgesAndNotifs();
    showToast("All notifications marked as read.");
  });

  $("#clearReadNotifsBtn")?.addEventListener("click", () => {
    state.notifications = state.notifications.filter(n => !n.read);
    saveState();
    renderBadgesAndNotifs();
    showToast("Cleared read notifications.");
  });

  $$("[data-close-modal]").forEach(btn => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  $$(".modal-backdrop").forEach(bg => {
    bg.addEventListener("click", e => {
      if (e.target === bg) closeModal(bg.id);
    });
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      const open = $(".modal-backdrop.open");
      if (open) closeModal(open.id);
      else $("#sidebar")?.classList.remove("open");
    }
  });

  $("#quickAddAppBtn")?.addEventListener("click", () => {
    $("#applicationForm").reset();
    populateRoomSelect($("#appRoomSelect"), true);
    openModal("applicationModal");
  });

  $("#openNewAppModalBtn")?.addEventListener("click", () => {
    $("#applicationForm").reset();
    populateRoomSelect($("#appRoomSelect"), true);
    openModal("applicationModal");
  });

  $("#quickAddTenantBtn")?.addEventListener("click", () => openTenantModal());
  $("#openAddTenantModalBtn")?.addEventListener("click", () => openTenantModal());

  $("#openAddRoomModalBtn")?.addEventListener("click", () => {
    $("#roomForm").reset();
    $("#roomIdInput").value = "";
    $("#roomModalTitle").textContent = "Add New Room";
    openModal("roomModal");
  });

  $("#openRecordPaymentModalBtn")?.addEventListener("click", () => openRecordPaymentModal());
  $("#openRecordPaymentHistoryBtn")?.addEventListener("click", () => openRecordPaymentModal());
  $("#payTenantSelect")?.addEventListener("change", updatePaymentModalSummary);

  $("#openNewAnnouncementModalBtn")?.addEventListener("click", () => {
    $("#announcementForm").reset();
    openModal("announcementModal");
  });

  $("#openAddStaffModalBtn")?.addEventListener("click", () => {
    if (currentAdmin?.role !== "Super Admin") {
      showToast("Only Super Admins can add administrator accounts.");
      return;
    }
    $("#addStaffForm").reset();
    openModal("addStaffModal");
  });

  $("#roomForm")?.addEventListener("submit", e => {
    e.preventDefault();
    const id = $("#roomIdInput").value;
    const number = $("#roomNumberInput").value.trim();
    const category = $("#roomCategoryInput").value;
    const capacity = Math.max(1, Number($("#roomCapacityInput").value) || 1);
    const rate = Math.max(0, Number($("#roomRateInput").value) || 0);
    const status = $("#roomStatusInput").value;
    const notes = $("#roomNotesInput").value.trim();

    if (id) {
      const room = state.rooms.find(r => r.id === id);
      if (!room) return;
      const currentOcc = getRoomOccupancyCount(id);
      if (capacity < currentOcc) {
        showToast(`Cannot reduce capacity below current active tenants (${currentOcc}).`);
        return;
      }
      Object.assign(room, { number, category, capacity, rate, status, notes });
      pushNotification("Rooms", `Room Updated: ${number}`, `Status set to ${status} (Capacity: ${capacity}).`);
      showToast("Room updated.");
    } else {
      state.rooms.push({ id: makeId(), number, category, capacity, rate, status, notes });
      pushNotification("Rooms", `New Room Added: ${number}`, `${category} with ${capacity} bed capacity added.`);
      showToast("New room added.");
    }

    saveState();
    closeModal("roomModal");
    renderAll();
  });

  $("#tenantForm")?.addEventListener("submit", e => {
    e.preventDefault();
    const id = $("#tenantIdInput").value;
    const sourceAppId = $("#tenantSourceAppId").value;
    const roomId = $("#tenantRoomSelect").value;
    const room = state.rooms.find(r => r.id === roomId);

    if (!room) {
      showToast("Please select a valid room.");
      return;
    }

    const existingTenant = id ? state.tenants.find(t => t.id === id) : null;
    const currentRoomOccupants = getRoomOccupancyCount(roomId);
    const isSameRoom = existingTenant && existingTenant.roomId === roomId && existingTenant.status === "Active";

    if (!isSameRoom && currentRoomOccupants >= room.capacity) {
      showToast(`Capacity reached! ${room.number} already has ${currentRoomOccupants}/${room.capacity} active tenants.`);
      return;
    }

    const prevKwh = Number($("#tenantPrevKwhInput").value) || 0;
    const currKwh = Number($("#tenantCurrKwhInput").value) || 0;
    if (currKwh < prevKwh) {
      showToast("Current meter reading cannot be less than previous reading.");
      return;
    }

    const moveOut = $("#tenantMoveOutInput").value;
    const payload = {
      name: $("#tenantNameInput").value.trim(),
      phone: $("#tenantPhoneInput").value.trim(),
      email: $("#tenantEmailInput").value.trim(),
      emergencyContact: $("#tenantEmergencyInput").value.trim(),
      roomId: room.id,
      roomNumber: room.number,
      bedLabel: $("#tenantBedLabelInput").value.trim(),
      moveIn: $("#tenantMoveInInput").value,
      moveOut,
      rent: Number($("#tenantRentInput").value) || 0,
      deposit: $("#tenantDepositInput").value,
      previousKwh: prevKwh,
      currentKwh: currKwh,
      dueDate: $("#tenantDueDateInput").value,
      status: moveOut ? "Archived" : "Active"
    };

    if (existingTenant) {
      Object.assign(existingTenant, payload);
      const rec = state.rentalRecords.find(r => r.tenantId === existingTenant.id);
      if (rec) {
        rec.roomNumber = payload.roomNumber;
        rec.moveIn = payload.moveIn;
        rec.moveOut = payload.moveOut || "—";
        rec.monthlyRate = payload.rent;
        rec.deposit = payload.deposit;
        rec.status = payload.status === "Archived" ? "Completed" : "Active";
      }
      showToast("Tenant record updated.");
    } else {
      const newTenant = {
        id: makeId(),
        ...payload,
        amountPaidThisCycle: 0,
        paymentStatus: "Pending",
        createdAt: new Date().toISOString()
      };
      state.tenants.push(newTenant);
      state.rentalRecords.unshift({
        id: `REC-${newTenant.id.slice(0, 6).toUpperCase()}`,
        tenantId: newTenant.id,
        tenantName: newTenant.name,
        roomNumber: newTenant.roomNumber,
        moveIn: newTenant.moveIn,
        moveOut: newTenant.moveOut || "—",
        monthlyRate: newTenant.rent,
        deposit: newTenant.deposit,
        status: "Active"
      });

      if (sourceAppId) {
        const app = state.applications.find(a => a.id === sourceAppId);
        if (app) {
          app.status = "Approved";
          app.history.push({
            timestamp: new Date().toLocaleString("en-PH"),
            action: `Assigned to ${room.number} and converted to Active Tenant by ${currentAdmin.fullName}`
          });
        }
      }

      pushNotification("Tenants", `New Tenant Registered: ${newTenant.name}`, `Assigned to ${room.number} (${room.category}).`);
      showToast("New tenant added and assigned to room.");
    }

    syncRoomStatuses();
    saveState();
    closeModal("tenantModal");
    renderAll();
  });

  $("#applicationForm")?.addEventListener("submit", e => {
    e.preventDefault();
    const roomId = $("#appRoomSelect").value;
    const room = state.rooms.find(r => r.id === roomId);
    const status = $("#appStatusSelect").value;

    const app = {
      id: makeId(),
      name: $("#appNameInput").value.trim(),
      phone: $("#appPhoneInput").value.trim(),
      email: $("#appEmailInput").value.trim(),
      affiliation: $("#appAffiliationInput").value.trim(),
      preferredRoomId: room ? room.id : "",
      preferredRoomLabel: room ? `${room.number} (${room.category})` : "Any Available Room",
      applicationDate: new Date().toISOString().slice(0, 10),
      moveIn: $("#appMoveInInput").value,
      status,
      declineReason: "",
      internalNotes: $("#appNotesInput").value.trim(),
      history: [
        {
          timestamp: new Date().toLocaleString("en-PH"),
          action: `Application logged (${status}) by ${currentAdmin.fullName}`
        }
      ]
    };

    state.applications.unshift(app);
    pushNotification("Applications", `New Tenant Application: ${app.name}`, `Preferred: ${app.preferredRoomLabel} · Status: ${status}.`);
    saveState();
    closeModal("applicationModal");
    renderAll();
    showToast("Tenant application recorded.");
  });

  $("#reviewAppStatusInput")?.addEventListener("change", e => {
    $("#declineReasonGroup").hidden = e.target.value !== "Declined";
    $("#reviewDeclineReasonInput").required = e.target.value === "Declined";
  });

  $("#reviewAppForm")?.addEventListener("submit", e => {
    e.preventDefault();
    const id = $("#reviewAppIdInput").value;
    const app = state.applications.find(a => a.id === id);
    if (!app) return;

    const newStatus = $("#reviewAppStatusInput").value;
    const reason = $("#reviewDeclineReasonInput").value.trim();
    const notes = $("#reviewInternalNotesInput").value.trim();

    if (newStatus === "Declined" && !reason) {
      showToast("Please provide a reason for declining the application.");
      return;
    }

    app.status = newStatus;
    app.declineReason = newStatus === "Declined" ? reason : "";
    app.internalNotes = notes;
    app.history.push({
      timestamp: new Date().toLocaleString("en-PH"),
      action: `Status changed to ${newStatus}${reason ? ` (Reason: ${reason})` : ""} by ${currentAdmin.fullName}`
    });

    if (newStatus === "Approved") {
      pushNotification("Applications", `Application Approved: ${app.name}`, `Approved by ${currentAdmin.fullName}. Ready for room assignment.`);
    } else if (newStatus === "Declined") {
      pushNotification("Applications", `Application Declined: ${app.name}`, `Reason: ${reason}`);
    }

    saveState();
    closeModal("reviewAppModal");
    renderAll();
    showToast(`Application updated to ${newStatus}.`);
  });

  $("#recordPaymentForm")?.addEventListener("submit", e => {
    e.preventDefault();
    if (!$("#payVerifyCheckbox").checked) {
      showToast("Administrator verification confirmation is required.");
      return;
    }

    const tenantId = $("#payTenantSelect").value;
    const tenant = state.tenants.find(t => t.id === tenantId);
    if (!tenant) return;

    const amount = Number($("#payAmountInput").value) || 0;
    if (amount <= 0) {
      showToast("Enter a valid payment amount.");
      return;
    }

    const paymentDate = $("#payDateInput").value;
    const method = $("#payMethodSelect").value;
    const reference = $("#payReferenceInput").value.trim();
    const statusChoice = $("#payStatusOverride").value;

    const billBefore = calculateTenantBilling(tenant);
    tenant.amountPaidThisCycle = (Number(tenant.amountPaidThisCycle) || 0) + amount;
    const remaining = Math.max(0, billBefore.totalBilled - tenant.amountPaidThisCycle);

    const finalStatus = remaining <= 0 && statusChoice === "Paid"
      ? "Paid"
      : remaining > 0
        ? "Partially Paid"
        : statusChoice;

    tenant.paymentStatus = finalStatus;

    const paymentRecord = {
      id: makeId(),
      receiptNo: `OR-${Date.now().toString().slice(-6)}`,
      tenantId: tenant.id,
      tenantName: tenant.name,
      roomNumber: tenant.roomNumber,
      amount,
      paymentDate,
      method,
      reference,
      status: finalStatus,
      verifiedBy: currentAdmin.fullName
    };

    state.payments.unshift(paymentRecord);
    pushNotification("Payments", `Payment Verified: ${tenant.name}`, `${money(amount)} via ${method} (${finalStatus}).`);

    saveState();
    closeModal("recordPaymentModal");
    renderAll();
    showToast(`Payment recorded (${paymentRecord.receiptNo}).`);
  });

  $("#printReceiptBtn")?.addEventListener("click", () => window.print());

  $("#announcementForm")?.addEventListener("submit", e => {
    e.preventDefault();
    const ann = {
      id: makeId(),
      title: $("#annTitleInput").value.trim(),
      priority: $("#annPrioritySelect").value,
      body: $("#annBodyInput").value.trim(),
      createdAt: new Date().toLocaleString("en-PH")
    };
    state.announcements.unshift(ann);
    pushNotification("System", `Announcement: ${ann.title}`, ann.body);
    saveState();
    closeModal("announcementModal");
    renderAll();
    showToast("Announcement published.");
  });

  $("#rulesSettingsForm")?.addEventListener("submit", e => {
    e.preventDefault();
    state.rules = {
      quietHours: $("#quietHoursInput").value.trim(),
      visitorHours: $("#visitorHoursInput").value.trim(),
      minimumStay: $("#minStayInput").value.trim(),
      meterDay: $("#meterDayInput").value.trim(),
      caretakerNotes: $("#caretakerNotesInput").value.trim()
    };
    saveState();
    showToast("House policies & caretaker notes saved.");
  });

  $("#systemSettingsForm")?.addEventListener("submit", e => {
    e.preventDefault();
    state.settings.propertyName = $("#settingPropertyName").value.trim();
    state.settings.kwhRate = Math.max(0, Number($("#settingKwhRate").value) || 0);
    state.settings.dueDay = Math.min(28, Math.max(1, Number($("#settingDueDay").value) || 5));
    state.settings.address = $("#settingAddress").value.trim();
    saveState();
    renderAll();
    showToast("System settings updated.");
  });

  $("#backupJsonBtn")?.addEventListener("click", () => {
    const safeClone = JSON.parse(JSON.stringify(state));
    safeClone.admins = safeClone.admins.map(({ passwordHash, ...rest }) => rest);
    const blob = new Blob([JSON.stringify(safeClone, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sampaguita-admin-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  $("#exportReportBtn")?.addEventListener("click", () => $("#backupJsonBtn")?.click());

  $("#resetDatabaseBtn")?.addEventListener("click", async () => {
    if (!confirm("Reset ALL boarding house records? This cannot be undone.")) return;
    safeRemoveStorage(localStorage, STORAGE_KEY);
    safeRemoveStorage(localStorage, LEGACY_KEY);
    state = await buildInitialState();
    saveState();
    renderAll();
    showToast("Database reset to clean initial state.");
  });

  $("#adminProfileForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    const newPass = $("#profileNewPassword").value;
    const confirmPass = $("#profileConfirmPassword").value;

    if (newPass && newPass !== confirmPass) {
      showToast("New passwords do not match.");
      return;
    }

    currentAdmin.fullName = $("#profileFullName").value.trim();
    currentAdmin.username = $("#profileUsername").value.trim();
    currentAdmin.email = $("#profileEmail").value.trim();

    if (newPass) {
      currentAdmin.passwordHash = await hashPassword(newPass);
      $("#profileNewPassword").value = "";
      $("#profileConfirmPassword").value = "";
    }

    saveState();
    requireAdminAuth();
    renderAll();
    showToast("Administrator profile updated.");
  });

  $("#addStaffForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    const username = $("#staffUsernameInput").value.trim();
    if (state.admins.some(a => a.username.toLowerCase() === username.toLowerCase())) {
      showToast("Username already exists.");
      return;
    }

    const passwordHash = await hashPassword($("#staffPasswordInput").value);
    state.admins.push({
      id: makeId(),
      fullName: $("#staffNameInput").value.trim(),
      username,
      email: `${username}@sampaguita-bh.local`,
      role: $("#staffRoleSelect").value,
      passwordHash
    });

    saveState();
    closeModal("addStaffModal");
    renderAll();
    showToast("New administrator account created.");
  });

  // =========================================================
  // DELEGATED TABLE & CARD ACTIONS
  // =========================================================

  document.addEventListener("click", e => {
    const t = e.target;
    if (!t || typeof t.closest !== "function") return;

    const readNotifBtn = t.closest("[data-read-notif]");
    if (readNotifBtn) {
      const n = state.notifications.find(x => x.id === readNotifBtn.dataset.readNotif);
      if (n) {
        n.read = true;
        saveState();
        renderBadgesAndNotifs();
      }
      return;
    }

    const reviewAppBtn = t.closest("[data-review-app]");
    if (reviewAppBtn) {
      const app = state.applications.find(a => a.id === reviewAppBtn.dataset.reviewApp);
      if (!app) return;
      $("#reviewAppIdInput").value = app.id;
      $("#reviewAppDetailsBox").innerHTML = `
        <strong>${esc(app.name)}</strong> (${esc(app.phone)})<br>
        Affiliation: ${esc(app.affiliation)} · Preferred: ${esc(app.preferredRoomLabel)}<br>
        Applied: ${esc(app.applicationDate)} · Target Move-In: ${esc(app.moveIn || "—")}
      `;
      $("#reviewAppStatusInput").value = app.status;
      $("#declineReasonGroup").hidden = app.status !== "Declined";
      $("#reviewDeclineReasonInput").value = app.declineReason || "";
      $("#reviewInternalNotesInput").value = app.internalNotes || "";
      $("#reviewAppHistoryList").innerHTML = app.history.map(h =>
        `<div style="padding:3px 0;border-bottom:1px solid #eef2ee;"><strong>${esc(h.timestamp)}:</strong> ${esc(h.action)}</div>`
      ).join("");
      openModal("reviewAppModal");
      return;
    }

    const quickApproveBtn = t.closest("[data-quick-approve]");
    if (quickApproveBtn) {
      const app = state.applications.find(a => a.id === quickApproveBtn.dataset.quickApprove);
      if (!app) return;
      app.status = "Approved";
      app.declineReason = "";
      app.history.push({
        timestamp: new Date().toLocaleString("en-PH"),
        action: `Approved by ${currentAdmin.fullName}`
      });
      pushNotification("Applications", `Application Approved: ${app.name}`, `Approved by ${currentAdmin.fullName}.`);
      saveState();
      renderAll();
      showToast(`${app.name}'s application approved.`);
      return;
    }

    const onboardBtn = t.closest("[data-onboard-app]");
    if (onboardBtn) {
      const app = state.applications.find(a => a.id === onboardBtn.dataset.onboardApp);
      if (!app) return;
      openTenantModal(null, app.preferredRoomId, app);
      return;
    }

    const editTenantBtn = t.closest("[data-edit-tenant]");
    if (editTenantBtn) {
      const tenant = state.tenants.find(x => x.id === editTenantBtn.dataset.editTenant);
      if (tenant) openTenantModal(tenant);
      return;
    }

    const archiveTenantBtn = t.closest("[data-archive-tenant]");
    if (archiveTenantBtn) {
      const tenant = state.tenants.find(x => x.id === archiveTenantBtn.dataset.archiveTenant);
      if (!tenant) return;
      if (!confirm(`Archive ${tenant.name} as a former tenant and release their bed slot?`)) return;
      tenant.status = "Archived";
      tenant.moveOut = new Date().toISOString().slice(0, 10);
      const rec = state.rentalRecords.find(r => r.tenantId === tenant.id);
      if (rec) {
        rec.moveOut = tenant.moveOut;
        rec.status = "Completed";
      }
      syncRoomStatuses();
      pushNotification("Tenants", `Tenant Archived: ${tenant.name}`, `Moved out of ${tenant.roomNumber}.`);
      saveState();
      renderAll();
      showToast("Tenant moved to archive.");
      return;
    }

    const deleteTenantBtn = t.closest("[data-delete-tenant]");
    if (deleteTenantBtn) {
      const tenant = state.tenants.find(x => x.id === deleteTenantBtn.dataset.deleteTenant);
      if (!tenant) return;
      if (!confirm(`Permanently delete tenant record for ${tenant.name}?`)) return;
      state.tenants = state.tenants.filter(x => x.id !== tenant.id);
      syncRoomStatuses();
      saveState();
      renderAll();
      showToast("Tenant record deleted.");
      return;
    }

    const editRoomBtn = t.closest("[data-edit-room]");
    if (editRoomBtn) {
      const room = state.rooms.find(r => r.id === editRoomBtn.dataset.editRoom);
      if (!room) return;
      $("#roomIdInput").value = room.id;
      $("#roomModalTitle").textContent = `Edit ${room.number}`;
      $("#roomNumberInput").value = room.number;
      $("#roomCategoryInput").value = room.category;
      $("#roomCapacityInput").value = room.capacity;
      $("#roomRateInput").value = room.rate;
      $("#roomStatusInput").value = room.status;
      $("#roomNotesInput").value = room.notes || "";
      openModal("roomModal");
      return;
    }

    const assignRoomBtn = t.closest("[data-assign-to-room]");
    if (assignRoomBtn) {
      openTenantModal(null, assignRoomBtn.dataset.assignToRoom);
      return;
    }

    const deleteRoomBtn = t.closest("[data-delete-room]");
    if (deleteRoomBtn) {
      const roomId = deleteRoomBtn.dataset.deleteRoom;
      if (getRoomOccupancyCount(roomId) > 0) {
        showToast("Cannot delete a room with active tenants assigned.");
        return;
      }
      if (!confirm("Delete this room from the property?")) return;
      state.rooms = state.rooms.filter(r => r.id !== roomId);
      saveState();
      renderAll();
      showToast("Room deleted.");
      return;
    }

    const recPayBtn = t.closest("[data-record-pay-for]");
    if (recPayBtn) {
      openRecordPaymentModal(recPayBtn.dataset.recordPayFor);
      return;
    }

    const viewRecBtn = t.closest("[data-view-receipt]");
    if (viewRecBtn) {
      showReceiptModal(viewRecBtn.dataset.viewReceipt);
      return;
    }

    const delAnnBtn = t.closest("[data-delete-ann]");
    if (delAnnBtn) {
      state.announcements = state.announcements.filter(a => a.id !== delAnnBtn.dataset.deleteAnn);
      saveState();
      renderAnnouncementsAndSettings();
      return;
    }

    const delAdminBtn = t.closest("[data-delete-admin]");
    if (delAdminBtn) {
      if (!confirm("Remove this administrator account?")) return;
      state.admins = state.admins.filter(a => a.id !== delAdminBtn.dataset.deleteAdmin);
      saveState();
      renderAnnouncementsAndSettings();
      showToast("Administrator removed.");
    }
  });

  function bindFilterGroup(containerId, attr, setter, renderFn) {
    $(containerId)?.addEventListener("click", e => {
      const chip = e.target.closest?.(`[${attr}]`);
      if (!chip) return;
      setter(chip.getAttribute(attr));
      $$(`${containerId} .filter-chip`).forEach(c => c.classList.toggle("active", c === chip));
      renderFn();
    });
  }

  bindFilterGroup("#appFilterTabs", "data-app-filter", v => { appStatusFilter = v; }, renderApplications);
  bindFilterGroup("#tenantFilterTabs", "data-tenant-filter", v => { tenantFilter = v; }, renderTenants);
  bindFilterGroup("#roomStatusFilterTabs", "data-room-status", v => { roomStatusFilter = v; }, renderRooms);
  bindFilterGroup("#paymentFilterTabs", "data-pay-filter", v => { paymentStatusFilter = v; }, renderPayments);
  bindFilterGroup("#recordsFilterTabs", "data-record-filter", v => { recordFilter = v; }, renderRentalRecords);
  bindFilterGroup("#notifCategoryTabs", "data-notif-cat", v => { notifCategoryFilter = v; }, renderBadgesAndNotifs);

  $("#appSearchInput")?.addEventListener("input", renderApplications);
  $("#tenantSearchInput")?.addEventListener("input", renderTenants);
  $("#roomSearchInput")?.addEventListener("input", renderRooms);
  $("#paymentSearchInput")?.addEventListener("input", renderPayments);
  $("#paymentDateFilter")?.addEventListener("change", renderPayments);
  $("#historySearchInput")?.addEventListener("input", renderPaymentHistory);
  $("#historyDateFrom")?.addEventListener("change", renderPaymentHistory);
  $("#historyDateTo")?.addEventListener("change", renderPaymentHistory);
  $("#recordsSearchInput")?.addEventListener("input", renderRentalRecords);

  $("#clearHistoryFilterBtn")?.addEventListener("click", () => {
    $("#historySearchInput").value = "";
    $("#historyDateFrom").value = "";
    $("#historyDateTo").value = "";
    renderPaymentHistory();
  });

  // =========================================================
  // BOOTSTRAP
  // =========================================================

  async function init() {
    try {
      const saved = JSON.parse(safeGetStorage(localStorage, STORAGE_KEY) || "null");
      if (saved && typeof saved === "object" && Array.isArray(saved.admins) && saved.admins.length) {
        state = saved;
      } else {
        state = await buildInitialState();
        saveState();
      }
    } catch {
      state = await buildInitialState();
      saveState();
    }

    if (requireAdminAuth()) {
      renderAll();
    }
  }

  init();
})();