/*const STORAGE_KEY = 'sampaguita_admin_state_v1';

const DEFAULT_STATE = {
  kwhRate: 13,

  rooms: [
    {
      id: 'solo-ac',
      name: 'Sampaguita Solo Suite (AC)',
      category: 'solo',
      categoryLabel: 'Solo Private',
      rate: 6500,
      unitLabel: '/ month',
      totalSlots: 3,
      status: 'Few Slots Left',
      features: 'Inverter AC, orthopedic bed, study desk, free water & Wi-Fi',
      tenants: [
        {
          id: 't1',
          name: 'Angela Marie Dizon',
          unit: 'Suite 101',
          phone: '0917 312 8841',
          affiliation: 'CPA Reviewee (UMTC)',
          moveIn: '2026-08-15',
          deposit: 'Paid (Full)',
          prevKwh: 1420,
          currKwh: 1518,
          paid: true
        },
        {
          id: 't2',
          name: 'Joshua Ken Navarro',
          unit: 'Suite 102',
          phone: '0919 402 1190',
          affiliation: 'Remote Software Dev',
          moveIn: '2026-09-01',
          deposit: 'Paid (Full)',
          prevKwh: 2110,
          currKwh: 2235,
          paid: false
        }
      ]
    },
    {
      id: 'solo-fan',
      name: 'Sampaguita Solo Fan Room',
      category: 'solo',
      categoryLabel: 'Solo Private',
      rate: 4500,
      unitLabel: '/ month',
      totalSlots: 4,
      status: 'Few Slots Left',
      features: 'Jalousie windows, stand fan, study table',
      tenants: []
    },
    {
      id: 'twin-deluxe',
      name: 'Twin Sharing Deluxe',
      category: 'twin',
      categoryLabel: 'Twin Sharing',
      rate: 3500,
      unitLabel: '/ head',
      totalSlots: 4,
      status: 'Few Slots Left',
      features: 'Two single beds, bathroom, study desks',
      tenants: []
    },
    {
      id: 'quad-dorm',
      name: 'Student Quad Bedspace',
      category: 'dorm',
      categoryLabel: '4-Bed Dormitory',
      rate: 2400,
      unitLabel: '/ head',
      totalSlots: 4,
      status: 'Full / Waitlist',
      features: 'Double-deck beds, privacy curtains',
      tenants: []
    }
  ],

  inquiries: [],
  maintenance: [],

  policies: {
    quietHours: '10:00 PM – 6:00 AM',
    visitorHours: '8:00 AM – 8:00 PM',
    minStay: '6 Months',
    meterDay: 'Every 25th of the Month',
    announcement: '',
    caretakerNotes: ''
  }
};

// ============================================
// STORAGE
// ============================================

function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);

    return saved
      ? JSON.parse(saved)
      : structuredClone(DEFAULT_STATE);

  } catch (error) {
    console.error('Loading error:', error);
    return structuredClone(DEFAULT_STATE);
  }
}

let state = loadState();

function saveState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(state)
  );
}

// ============================================
// GLOBAL VARIABLES
// ============================================

let currentRoomFilter = 'all';
let currentInqFilter = 'all';
let currentInqSearch = '';
let currentBillFilter = 'all';

// ============================================
// HELPER FUNCTIONS
// ============================================

function showToast(message) {
  const toast = document.getElementById('toast');

  if (!toast) return;

  toast.textContent = message;
  toast.classList.add('show');

  clearTimeout(toast._timer);

  toast._timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2800);
}

function formatPeso(amount) {
  return '₱' + Number(amount || 0)
    .toLocaleString('en-PH');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ============================================
// NAVIGATION
// ============================================

const navItems = document.querySelectorAll('.nav-item');
const sections = document.querySelectorAll('.panel-section');

const pageTitle = document.getElementById('pageTitle');
const sidebar = document.getElementById('sidebar');

const SECTION_TITLES = {
  overview: 'Overview & Property Metrics',
  rooms: 'Room & Bedspace Inventory Manager',
  inquiries: 'Inquiries & Viewing Bookings Queue',
  billing: 'Monthly Billing & Sub-Meter Tracker',
  rules: 'House Rules & Caretaker Notes'
};

function switchSection(sectionKey) {

  navItems.forEach(button => {
    button.classList.toggle(
      'active',
      button.dataset.section === sectionKey
    );
  });

  sections.forEach(section => {
    section.classList.toggle(
      'active',
      section.id === `section-${sectionKey}`
    );
  });

  if (pageTitle) {
    pageTitle.textContent =
      SECTION_TITLES[sectionKey] || 'Dashboard';
  }

  sidebar?.classList.remove('open');
}

navItems.forEach(button => {
  button.addEventListener('click', () => {
    switchSection(button.dataset.section);
  });
});

document.querySelectorAll('[data-jump]').forEach(button => {
  button.addEventListener('click', () => {
    switchSection(button.dataset.jump);
  });
});

document.getElementById('mobileSidebarToggle')
  ?.addEventListener('click', () => {
    sidebar?.classList.toggle('open');
  });

// ============================================
// TENANT BILLING CALCULATIONS
// ============================================

function getAllTenantsWithBilling() {

  const tenants = [];

  state.rooms.forEach(room => {

    room.tenants.forEach(tenant => {

      const isDorm = room.id === 'quad-dorm';

      const kwhUsed = isDorm
        ? 0
        : Math.max(
            0,
            Number(tenant.currKwh) -
            Number(tenant.prevKwh)
          );

      const electricBill = isDorm
        ? 0
        : kwhUsed * state.kwhRate;

      const totalDue =
        room.rate + electricBill;

      tenants.push({
        ...tenant,
        roomId: room.id,
        roomName: room.name,
        baseRent: room.rate,
        isDorm,
        kwhUsed,
        electricBill,
        totalDue
      });

    });

  });

  return tenants;
}

// ============================================
// DASHBOARD OVERVIEW
// ============================================

function renderOverview() {

  const totalCapacity = state.rooms.reduce(
    (sum, room) => sum + room.totalSlots,
    0
  );

  const occupiedCount = state.rooms.reduce(
    (sum, room) => sum + room.tenants.length,
    0
  );

  const openSlots = Math.max(
    0,
    totalCapacity - occupiedCount
  );

  const occupancy = totalCapacity
    ? Math.round((occupiedCount / totalCapacity) * 100)
    : 0;

  const billing = getAllTenantsWithBilling();

  const totalExpected = billing.reduce(
    (sum, tenant) => sum + tenant.totalDue,
    0
  );

  const totalCollected = billing
    .filter(tenant => tenant.paid)
    .reduce((sum, tenant) => sum + tenant.totalDue, 0);

  const pendingInquiries = state.inquiries
    .filter(item => item.status === 'Pending')
    .length;

  const openInquiries = state.inquiries
    .filter(item =>
      ['Pending', 'Scheduled'].includes(item.status)
    ).length;

  const openMaintenance = state.maintenance
    .filter(item => !item.done).length;

  document.getElementById('navOpenSlots').textContent =
    `${openSlots} open`;

  document.getElementById('navPendingCount').textContent =
    pendingInquiries;

  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Occupancy Rate</div>
      <div class="kpi-value">${occupancy}%</div>
      <div class="kpi-sub">
        ${occupiedCount} / ${totalCapacity} occupied
      </div>
    </div>

    <div class="kpi-card">
      <div class="kpi-label">Monthly Collections</div>
      <div class="kpi-value">
        ${formatPeso(totalCollected)}
      </div>
      <div class="kpi-sub">
        Expected: ${formatPeso(totalExpected)}
      </div>
    </div>

    <div class="kpi-card">
      <div class="kpi-label">Viewing Inquiries</div>
      <div class="kpi-value">${openInquiries}</div>
      <div class="kpi-sub">
        ${pendingInquiries} pending
      </div>
    </div>

    <div class="kpi-card">
      <div class="kpi-label">Maintenance Tasks</div>
      <div class="kpi-value">${openMaintenance}</div>
      <div class="kpi-sub">
        Assigned to Ate Rosa
      </div>
    </div>
  `;

  document.getElementById('overviewOccupancyList').innerHTML =
    state.rooms.map(room => `
      <div class="list-row">
        <div>
          <strong>${escapeHtml(room.name)}</strong>
          <p>
            ${room.tenants.length} / ${room.totalSlots} occupied
          </p>
          <span>${formatPeso(room.rate)} ${room.unitLabel}</span>
        </div>
      </div>
    `).join('');

}

// ============================================
// ROOM MANAGEMENT
// ============================================

function renderRooms() {

  const grid = document.getElementById('roomsAdminGrid');

  if (!grid) return;

  const filtered = state.rooms.filter(room =>
    currentRoomFilter === 'all' ||
    room.category === currentRoomFilter
  );

  grid.innerHTML = filtered.map(room => {

    const occupied = room.tenants.length;

    const available = Math.max(
      0,
      room.totalSlots - occupied
    );

    return `
      <div class="room-admin-card">

        <div class="room-admin-banner">
          <h3>${escapeHtml(room.name)}</h3>

          <strong>
            ${formatPeso(room.rate)}
            ${room.unitLabel}
          </strong>
        </div>

        <div class="room-admin-body">

          <p>${escapeHtml(room.features)}</p>

          <p>
            Occupied: ${occupied}
            |
            Available: ${available}
          </p>

          <p>Status: ${escapeHtml(room.status)}</p>

          <div class="tenant-list">

            ${room.tenants.map(tenant => `
              <div class="tenant-chip">
                <strong>
                  ${escapeHtml(tenant.name)}
                </strong>

                <span>
                  ${escapeHtml(tenant.unit)}
                </span>

                <button
                  onclick="vacateTenant('${room.id}','${tenant.id}')">
                  Vacate
                </button>
              </div>
            `).join('')}

          </div>

          <button
            onclick="openAssignForRoom('${room.id}')">
            + Assign Tenant
          </button>

        </div>
      </div>
    `;

  }).join('');
}

window.vacateTenant = function(roomId, tenantId) {

  const room = state.rooms.find(r => r.id === roomId);

  if (!room) return;

  const tenant = room.tenants.find(
    t => t.id === tenantId
  );

  if (!tenant) return;

  if (!confirm(`Vacate ${tenant.name}?`)) return;

  room.tenants = room.tenants.filter(
    t => t.id !== tenantId
  );

  saveState();
  renderAll();

  showToast('Tenant successfully vacated.');
};

window.updateRoomStatus = function(roomId, status) {

  const room = state.rooms.find(r => r.id === roomId);

  if (!room) return;

  room.status = status;

  saveState();
  renderAll();

  showToast('Room status updated.');
};

window.adjustCapacity = function(roomId, amount) {

  const room = state.rooms.find(r => r.id === roomId);

  if (!room) return;

  const newCapacity = room.totalSlots + amount;

  if (newCapacity < room.tenants.length || newCapacity < 1) {
    showToast('Cannot reduce capacity below occupied slots.');
    return;
  }

  room.totalSlots = newCapacity;

  saveState();
  renderAll();
};

// ============================================
// MODAL FUNCTIONS
// ============================================

function openModal(id) {
  document.getElementById(id)?.classList.add('open');
}

function closeModal(id) {
  document.getElementById(id)?.classList.remove('open');
}

document.querySelectorAll('[data-close-modal]')
  .forEach(button => {
    button.addEventListener('click', () => {
      closeModal(button.dataset.closeModal);
    });
  });

document.querySelectorAll('.modal-backdrop')
  .forEach(backdrop => {
    backdrop.addEventListener('click', event => {
      if (event.target === backdrop) {
        backdrop.classList.remove('open');
      }
    });
  });


function renderAll() {

  const rateInput = document.getElementById('kwhRateInput');

  if (rateInput) {
    rateInput.value = state.kwhRate;
  }

  renderOverview();
  renderRooms();

}

renderAll();
*/