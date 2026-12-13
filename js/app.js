// ============================================
// FREEDOM-MULTI - APP.JS FINAL v2.0
// Semua fitur terintegrasi + security fixes
// ============================================

const DEBUG = false;
const LOG = DEBUG ? (m, d) => console.log(`[APP] ${m}`, d || '') : () => {};

// ============ PROTOCOL CHECK ============
if (location.protocol === 'file:') {
    document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#ef4444;">⚠️ Buka via HTTP Server</h2>
        <p>Aplikasi butuh HTTP/HTTPS. Gunakan:</p>
        <pre style="background:#f3f4f6;padding:15px;border-radius:8px;margin:15px 0;">python -m http.server 8000</pre>
        <p>Lalu buka <code>http://localhost:8000</code></p>
        <p style="margin-top:15px;font-size:13px;color:#6b7280;">Atau pakai VS Code → Live Server</p>
    </div>`;
    throw new Error('ES Modules require http/https');
}

// ============ XSS PREVENTION ============
const escapeHTML = (s) => {
    if (s === null || s === undefined) return '';
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

// ============ SAFE ERROR ============
const safeError = (err) => {
    console.error('[INTERNAL]', err);
    if (!err) return 'Terjadi kesalahan';
    const c = err.code;
    if (c === '23505') return 'Data sudah ada';
    if (c === '23503') return 'Data terkait tidak ditemukan';
    if (c === '23502') return 'Field wajib belum diisi';
    if (c === '42501') return 'Akses ditolak';
    if (c === 'PGRST116') return 'Data tidak ditemukan';
    if (c === 'PGRST301') return 'Sesi habis, login ulang';
    const m = (err.message || '').toLowerCase();
    if (m.includes('jwt') || m.includes('auth')) return 'Sesi habis, login ulang';
    if (m.includes('unauthorized')) return 'Akses ditolak';
    if (m.includes('duplicate')) return 'Data sudah ada';
    if (m.includes('timeout')) return 'Koneksi lambat';
    if (m.includes('network') || m.includes('fetch')) return 'Koneksi bermasalah';
    return err.message || 'Terjadi kesalahan';
};

// ============ UUID VALIDATOR ============
const isUUID = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// ============ WATCHDOG ============
let watchdogActive = true;
setTimeout(() => {
    if (watchdogActive && !window.__APP_INITIALIZED__) {
        document.body.insertAdjacentHTML('beforeend', `
            <div style="position:fixed;bottom:0;left:0;right:0;background:#ef4444;color:#fff;padding:16px;z-index:99999;font-family:monospace;font-size:13px;">
                ⚠️ Gagal inisialisasi. Buka DevTools (F12) → Console untuk detail error.
            </div>`);
    }
}, 8000);

// ============================================
// MAIN INIT
// ============================================
async function initApp() {
    LOG('Starting boot...');

    // Load db module
    let db;
    try {
        db = await import('./db.js');
    } catch (err) {
        console.error('db.js load error:', err);
        document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;max-width:600px;margin:0 auto;">
            <h2 style="color:#ef4444;">Gagal load aplikasi</h2>
            <p>Kemungkinan: CDN down, cache lama, atau syntax error.</p>
            <pre style="background:#f3f4f6;padding:15px;border-radius:8px;overflow:auto;font-size:12px;">${escapeHTML(err.message)}</pre>
        </div>`;
        return;
    }

    const {
        SUPABASE_URL, SUPABASE_ANON_KEY, supabase,
        signOut, getSession, getMyRole,
        fetchDashboardData, fetchMonthlyRevenue,
        fetchUnpaidCommissions, countUnpaidCommissions, fetchRecentActivity,
        fetchHotels, createHotel, getDefaultOrganization,
        fetchRoomTypes, fetchRoomTypesByHotel, createRoomType, deleteRoomType,
        fetchChannelPerformance, calculateKPI,
        fetchStaff, createStaff, deleteStaff,
        fetchFinancialReport, updateCommission, fetchChannels, toggleChannel,
        fetchArrivalsToday, fetchInHouse, fetchDeparturesToday,
        checkInReservation, checkOutReservation, fetchFolioTotal,
        fetchRooms, updateRoomStatus, fetchMaintenanceLogs, createRoom,
        fetchActiveReservations, addFolioCharge, fetchFolioCharges,
        fetchOtaConnections, upsertOtaConnection, toggleOtaConnection,
        subscribeToReservations, subscribeToHotels, subscribeToRooms
    } = db;

    // ============ CONFIG CHECK ============
    if (!SUPABASE_URL || SUPABASE_URL.includes('YOUR-PROJECT') || !SUPABASE_ANON_KEY || SUPABASE_ANON_KEY.length < 20) {
        document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;max-width:600px;margin:0 auto;">
            <h2 style="color:#ef4444;">⚠️ Setup Config</h2>
            <p>Isi <code>js/config.js</code> dengan URL & Key Supabase.</p>
            <p style="margin-top:15px;"><a href="https://supabase.com/dashboard" target="_blank" style="color:#6366f1;">Buka Supabase Dashboard →</a></p>
        </div>`;
        return;
    }

    // ============ AUTH CHECK ============
    const session = await getSession();
    if (!session) {
        window.location.href = './login.html';
        return;
    }

    const myRole = await getMyRole();
    if (!myRole || myRole.role === 'pending') {
        await signOut();
        window.location.href = './login.html?reason=pending';
        return;
    }

    // Show user email
    const emailEl = document.getElementById('current-user-email');
    if (emailEl) emailEl.textContent = session.user.email;

    window.__APP_INITIALIZED__ = true;
    watchdogActive = false;
    LOG('✅ Auth OK, role:', myRole.role);

    // ============ HELPERS ============
    const fmt = (n) => new Intl.NumberFormat('id-ID', { 
        style: 'currency', currency: 'IDR', minimumFractionDigits: 0 
    }).format(n || 0);

    const fdate = (s) => !s ? '-' : new Date(s).toLocaleDateString('id-ID', { 
        day: 'numeric', month: 'short', year: 'numeric' 
    });

    const toast = (msg, type = 'success') => {
        const c = document.getElementById('toast-container'); 
        if (!c) return;
        const t = document.createElement('div'); 
        t.className = `toast ${type}`;
        const i = document.createElement('i');
        i.className = `fa-solid ${type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-circle-exclamation' : 'fa-info-circle'}`;
        t.appendChild(i);
        t.appendChild(document.createTextNode(' ' + msg));
        c.appendChild(t);
        setTimeout(() => { 
            t.style.opacity = '0'; 
            setTimeout(() => t.remove(), 300); 
        }, 3000);
    };

    const setBtn = (btn, ld, txt = 'Loading...') => {
        if (!btn) return;
        if (ld) { 
            btn.disabled = true; 
            btn.dataset.orig = btn.innerHTML; 
            btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${escapeHTML(txt)}`; 
        } else { 
            btn.disabled = false; 
            if (btn.dataset.orig) btn.innerHTML = btn.dataset.orig; 
        }
    };

    const withTimeout = (promise, ms = 8000, label = 'op') => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
        promise.then(
            v => { clearTimeout(timer); resolve(v); },
            e => { clearTimeout(timer); reject(e); }
        );
    });

    const openM = (id) => document.getElementById(id)?.classList.add('active');
    const closeM = (id) => document.getElementById(id)?.classList.remove('active');

    // ============ LOGOUT ============
    document.getElementById('btn-logout')?.addEventListener('click', async () => {
        if (!confirm('Logout dari aplikasi?')) return;
        await signOut();
        window.location.href = './login.html';
    });

    // ============ ROUTER ============
    async function navigateTo(target) {
        document.querySelectorAll('.menu-item').forEach(m => m.classList.remove('active'));
        document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
        
        const menu = document.querySelector(`.menu-item[data-target="${target}"]`);
        const view = document.getElementById(`view-${target}`);
        
        if (menu) menu.classList.add('active');
        if (view) view.classList.add('active');
        
        LOG('Navigate:', target);
        
        try {
            if (target === 'dashboard') { await loadDashboard(); await initChart(); }
            else if (target === 'frontdesk') await loadFrontDesk();
            else if (target === 'hotels') await loadHotels();
            else if (target === 'roomtypes') await loadRoomTypes();
            else if (target === 'housekeeping') await loadHousekeeping();
            else if (target === 'pos') await loadPos();
            else if (target === 'analytics') await loadAnalytics();
            else if (target === 'teams') await loadTeams();
            else if (target === 'reports') { await populateReportFilters(); await loadReports(); }
            else if (target === 'settings') { await loadSettings(); await loadOtaConnections(); }
        } catch (e) { 
            console.error('Navigate error:', e); 
            toast(safeError(e), 'error'); 
        }
    }

    function initRouter() {
        document.querySelectorAll('.menu-item').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const target = item.getAttribute('data-target');
                if (target) navigateTo(target);
            });
        });
    }

    // ============ MODALS ============
    function initModals() {
        document.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', (e) => { 
                e.preventDefault(); 
                closeM(btn.getAttribute('data-close')); 
            });
        });
        document.querySelectorAll('.modal').forEach(m => {
            m.addEventListener('click', (e) => { 
                if (e.target === m) m.classList.remove('active'); 
            });
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                document.querySelectorAll('.modal.active').forEach(m => m.classList.remove('active'));
            }
        });
    }

    // ============ CHART ============
    let dashChart = null, channelChart = null;
    
    async function initChart() {
        const canvas = document.getElementById('revenueChart');
        if (!canvas || typeof Chart === 'undefined') return;
        try {
            const monthly = await withTimeout(fetchMonthlyRevenue(), 5000, 'chart');
            const ctx = canvas.getContext('2d');
            const grad = ctx.createLinearGradient(0, 0, 0, 250);
            grad.addColorStop(0, 'rgba(99,102,241,0.5)');
            grad.addColorStop(1, 'rgba(99,102,241,0)');
            
            if (dashChart) dashChart.destroy();
            dashChart = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: monthly.length ? monthly.map(m => m.label) : ['Jan','Feb','Mar','Apr','May','Jun'],
                    datasets: [{
                        label: 'Revenue',
                        data: monthly.length ? monthly.map(m => m.value) : [0,0,0,0,0,0],
                        borderColor: '#6366f1',
                        backgroundColor: grad,
                        borderWidth: 3,
                        tension: 0.4,
                        fill: true,
                        pointBackgroundColor: '#fff',
                        pointBorderColor: '#6366f1',
                        pointBorderWidth: 2,
                        pointRadius: 4
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { grid: { display: false } },
                        y: { grid: { color: 'rgba(0,0,0,0.05)' } }
                    }
                }
            });
        } catch (e) { console.error('Chart:', e); }
    }

    // ============ DASHBOARD ============
    async function loadDashboard() {
        try {
            const s = await withTimeout(fetchDashboardData(), 5000, 'dash');
            document.getElementById('total-hotels').textContent = s.hotelCount;
            document.getElementById('total-bookings').textContent = s.totalBookings;
            document.getElementById('total-revenue').textContent = fmt(s.totalRevenue);
        } catch (e) { console.error(e); }

        try {
            const c = await withTimeout(countUnpaidCommissions(), 5000, 'badge');
            const b = document.getElementById('notif-badge');
            if (b) {
                if (c > 0) { b.textContent = c; b.classList.remove('hidden'); }
                else b.classList.add('hidden');
            }
        } catch (e) {}

        try {
            const list = document.getElementById('unpaid-list');
            const data = await withTimeout(fetchUnpaidCommissions(3), 5000, 'unpaid');
            if (list) {
                if (data.length === 0) {
                    list.innerHTML = '<p class="text-gray text-center" style="font-size:12px;padding:20px 0;">Tidak ada tagihan 🎉</p>';
                } else {
                    list.innerHTML = data.map(i => `<div class="list-item">
                        <div class="list-icon" style="background:#ef4444;"></div>
                        <div class="list-details">
                            <h4>${escapeHTML(i.hotels?.name || 'Unknown')}</h4>
                            <p>${escapeHTML(i.guest_name)} • ${escapeHTML(fdate(i.created_at))}</p>
                        </div>
                        <span class="tag red">${escapeHTML(fmt(i.commission_amount))}</span>
                    </div>`).join('');
                }
            }
        } catch (e) {}

        try {
            const list = document.getElementById('recent-activity');
            const data = await withTimeout(fetchRecentActivity(), 5000, 'act');
            if (list) {
                if (data.length === 0) {
                    list.innerHTML = '<p class="text-gray text-center" style="font-size:12px;padding:20px 0;">Belum ada aktivitas</p>';
                } else {
                    const colors = ['blue','purple','orange'];
                    list.innerHTML = data.map((i, idx) => {
                        const mins = Math.floor((new Date() - new Date(i.created_at)) / 60000);
                        const tt = mins < 1 ? 'Baru saja' : mins < 60 ? `${mins}m lalu` : `${Math.floor(mins/60)}j lalu`;
                        return `<div class="activity-item">
                            <div class="activity-icon ${colors[idx % 3]}"><i class="fa-solid fa-check"></i></div>
                            <p class="activity-text">Booking <b>${escapeHTML(i.guest_name)}</b> (${escapeHTML(i.room_types?.name || 'Room')}).</p>
                            <span class="activity-time">${escapeHTML(tt)}</span>
                        </div>`;
                    }).join('');
                }
            }
        } catch (e) {}
    }

    // ============ FRONT DESK ============
    async function loadFrontDesk() {
        try {
            const [arrivals, inhouse, departures] = await Promise.all([
                fetchArrivalsToday(), fetchInHouse(), fetchDeparturesToday()
            ]);
            
            document.getElementById('fd-arrivals').textContent = arrivals.length;
            document.getElementById('fd-inhouse').textContent = inhouse.length;
            document.getElementById('fd-departures').textContent = departures.length;

            const ab = document.getElementById('fd-arrivals-body');
            if (ab) {
                ab.innerHTML = arrivals.length === 0
                    ? '<tr><td colspan="5" class="text-center text-gray" style="padding:20px;">Tidak ada arrival hari ini</td></tr>'
                    : arrivals.map(r => `<tr>
                        <td><b>${escapeHTML(r.guest_name)}</b></td>
                        <td>${escapeHTML(r.room_types?.name || '-')}</td>
                        <td>${escapeHTML(fdate(r.check_out))}</td>
                        <td>${escapeHTML(fmt(r.total_price))}</td>
                        <td><button class="btn-primary" style="width:auto;padding:6px 14px;font-size:12px;" data-action="checkin" data-id="${escapeHTML(r.id)}">Check-In</button></td>
                    </tr>`).join('');
            }

            const ib = document.getElementById('fd-inhouse-body');
            if (ib) {
                if (inhouse.length === 0) {
                    ib.innerHTML = '<tr><td colspan="5" class="text-center text-gray" style="padding:20px;">Tidak ada tamu in-house</td></tr>';
                } else {
                    const rows = await Promise.all(inhouse.map(async r => {
                        let folio = { balance: 0 };
                        try { folio = await fetchFolioTotal(r.id); } catch (e) {}
                        return `<tr>
                            <td><b>${escapeHTML(r.guest_name)}</b></td>
                            <td>${escapeHTML(r.rooms?.room_number || '-')}</td>
                            <td>${escapeHTML(fdate(r.check_out))}</td>
                            <td><b style="color:${folio.balance > 0 ? '#ef4444' : '#10b981'};">${escapeHTML(fmt(folio.balance))}</b></td>
                            <td><button class="btn-secondary" style="padding:6px 14px;font-size:12px;" data-action="checkout" data-id="${escapeHTML(r.id)}">Check-Out</button></td>
                        </tr>`;
                    }));
                    ib.innerHTML = rows.join('');
                }
            }

            const db2 = document.getElementById('fd-departures-body');
            if (db2) {
                if (departures.length === 0) {
                    db2.innerHTML = '<tr><td colspan="4" class="text-center text-gray" style="padding:20px;">Tidak ada departure hari ini</td></tr>';
                } else {
                    const rows = await Promise.all(departures.map(async r => {
                        let folio = { balance: 0 };
                        try { folio = await fetchFolioTotal(r.id); } catch (e) {}
                        return `<tr>
                            <td><b>${escapeHTML(r.guest_name)}</b></td>
                            <td>${escapeHTML(r.rooms?.room_number || '-')}</td>
                            <td><b>${escapeHTML(fmt(folio.balance))}</b></td>
                            <td><button class="btn-primary" style="width:auto;padding:6px 14px;font-size:12px;" data-action="checkout" data-id="${escapeHTML(r.id)}">Check-Out</button></td>
                        </tr>`;
                    }));
                    db2.innerHTML = rows.join('');
                }
            }
        } catch (e) { console.error(e); }
    }

    // ============ EVENT DELEGATION (global) ============
    document.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id } = btn.dataset;
        if (!id || !isUUID(id)) return;

        if (action === 'checkin') {
            if (!confirm('Proses check-in untuk reservasi ini?')) return;
            try {
                await checkInReservation(id);
                toast('Check-in berhasil', 'success');
                await loadFrontDesk();
            } catch (err) { toast(safeError(err), 'error'); }
        }
        
        if (action === 'checkout') {
            if (!confirm('Proses check-out?')) return;
            try {
                await checkOutReservation(id);
                toast('Check-out berhasil', 'success');
                await loadFrontDesk();
            } catch (err) { toast(safeError(err), 'error'); }
        }
        
        if (action === 'delete-staff') {
            if (!confirm('Hapus staff ini?')) return;
            try {
                await deleteStaff(id);
                toast('Staff dihapus', 'success');
                await loadTeams();
            } catch (err) { toast(safeError(err), 'error'); }
        }
        
        if (action === 'delete-roomtype') {
            if (!confirm('Hapus room type? Kamar terkait akan kehilangan tipe.')) return;
            try {
                await deleteRoomType(id);
                toast('Room Type dihapus', 'success');
                await loadRoomTypes();
            } catch (err) { toast(safeError(err), 'error'); }
        }
        
        if (action === 'toggle-room') {
            try {
                const rooms = await fetchRooms();
                const room = rooms.find(r => r.id === id);
                if (!room) return;
                const cycle = ['clean', 'dirty', 'inspected', 'out_of_order'];
                const next = cycle[(cycle.indexOf(room.status) + 1) % cycle.length];
                await updateRoomStatus(id, next);
                toast(`Kamar ${room.room_number} → ${next}`, 'success');
                await loadHousekeeping();
            } catch (err) { toast(safeError(err), 'error'); }
        }
    });

    // ============ HOTELS ============
    async function loadHotels() {
        const tbody = document.getElementById('hotels-table-body');
        if (!tbody) return;
        
        tbody.innerHTML = `<tr><td colspan="4" class="text-center"><div class="skeleton-loading" style="height:20px;"></div></td></tr>`;
        
        try {
            const hotels = await withTimeout(fetchHotels(), 5000, 'hotels');
            if (hotels.length === 0) {
                tbody.innerHTML = `<tr><td colspan="4" class="text-center text-gray" style="padding:40px;">Belum ada hotel. Klik "Add Hotel".</td></tr>`;
                return;
            }
            tbody.innerHTML = hotels.map(h => `<tr>
                <td><b>${escapeHTML(h.name)}</b></td>
                <td>${escapeHTML(h.owner_phone || '-')}</td>
                <td>${escapeHTML(h.address || '-')}</td>
                <td><span class="tag green">Active</span></td>
            </tr>`).join('');
        } catch (e) {
            tbody.innerHTML = `<tr><td colspan="4" class="text-center" style="color:#ef4444;">${escapeHTML(safeError(e))}</td></tr>`;
        }
    }

    function initAddHotelForm() {
        const btn = document.getElementById('btn-add-hotel');
        const form = document.getElementById('form-add-hotel');
        
        if (btn) btn.addEventListener('click', () => {
            form?.reset();
            openM('modal-add-hotel');
        });
        
        if (form) form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const sb = document.getElementById('btn-submit-hotel');
            setBtn(sb, true);
            try {
                const fd = new FormData(form);
                await withTimeout(createHotel({
                    name: fd.get('name'),
                    owner_phone: fd.get('owner_phone'),
                    address: fd.get('address')
                }), 10000, 'create');
                toast('Hotel berhasil ditambahkan!', 'success');
                closeM('modal-add-hotel');
                await loadHotels();
                await loadDashboard();
            } catch (err) {
                toast('Gagal: ' + safeError(err), 'error');
            } finally {
                setBtn(sb, false);
            }
        });
    }

    // ============ ROOM TYPES ============
    async function loadRoomTypes() {
        const tbody = document.getElementById('roomtypes-table-body');
        if (!tbody) return;
        
        tbody.innerHTML = `<tr><td colspan="6" class="text-center"><div class="skeleton-loading" style="height:20px;"></div></td></tr>`;
        
        try {
            const types = await withTimeout(fetchRoomTypes(), 8000, 'roomtypes');
            if (types.length === 0) {
                tbody.innerHTML = `<tr><td colspan="6" class="text-center text-gray" style="padding:40px;">Belum ada room type. Klik "Add Room Type" untuk menambahkan.</td></tr>`;
                return;
            }
            tbody.innerHTML = types.map(rt => `<tr>
                <td>${escapeHTML(rt.hotels?.name || '-')}</td>
                <td><b>${escapeHTML(rt.name)}</b></td>
                <td>${rt.total_rooms} kamar</td>
                <td>${escapeHTML(fmt(rt.base_price))}</td>
                <td><span class="tag green">Active</span></td>
                <td>
                    <button class="btn-icon-danger" data-action="delete-roomtype" data-id="${escapeHTML(rt.id)}" title="Hapus">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </td>
            </tr>`).join('');
        } catch (e) {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center" style="color:#ef4444;">${escapeHTML(safeError(e))}</td></tr>`;
        }
    }

    function initRoomTypeForm() {
        const btn = document.getElementById('btn-add-roomtype');
        const form = document.getElementById('form-add-roomtype');
        
        if (btn) btn.addEventListener('click', async () => {
            form?.reset();
            try {
                const hotels = await fetchHotels();
                const sel = document.getElementById('rt-hotel-select');
                if (sel) {
                    if (hotels.length === 0) {
                        sel.innerHTML = '<option value="">⚠️ Belum ada hotel — tambahkan hotel dulu</option>';
                        toast('Tambahkan hotel terlebih dahulu', 'error');
                    } else {
                        sel.innerHTML = hotels.map(h => 
                            `<option value="${escapeHTML(h.id)}">${escapeHTML(h.name)}</option>`
                        ).join('');
                    }
                }
            } catch (e) { console.error(e); }
            openM('modal-add-roomtype');
        });
        
        if (form) form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const sb = document.getElementById('btn-submit-roomtype');
            setBtn(sb, true);
            
            try {
                const fd = new FormData(form);
                await withTimeout(createRoomType({
                    hotel_id: fd.get('hotel_id'),
                    name: fd.get('name'),
                    total_rooms: parseInt(fd.get('total_rooms')),
                    base_price: parseFloat(fd.get('base_price'))
                }), 10000, 'createRoomType');
                
                toast('Room Type berhasil ditambahkan!', 'success');
                closeM('modal-add-roomtype');
                await loadRoomTypes();
            } catch (err) {
                let msg = safeError(err);
                if (err.code === '23505') msg = 'Nama room type sudah ada di hotel ini';
                toast('Gagal: ' + msg, 'error');
            } finally {
                setBtn(sb, false);
            }
        });
    }

    // ============ ADD ROOM ============
    function initAddRoomForm() {
        const btn = document.getElementById('btn-add-room');
        const form = document.getElementById('form-add-room');
        
        if (!btn) return;
        
        btn.addEventListener('click', async () => {
            form?.reset();
            
            const hs = document.getElementById('room-hotel-select');
            const rs = document.getElementById('room-type-select');
            
            if (hs) hs.innerHTML = '<option value="">Memuat...</option>';
            if (rs) rs.innerHTML = '<option value="">- Pilih Hotel dulu -</option>';
            
            try {
                const hotels = await withTimeout(fetchHotels(), 5000, 'hotels');
                
                if (!hotels || hotels.length === 0) {
                    openM('modal-add-room');
                    if (hs) hs.innerHTML = '<option value="">⚠️ Belum ada hotel</option>';
                    setTimeout(() => {
                        toast('Tambahkan hotel terlebih dahulu', 'error');
                        if (confirm('Belum ada hotel terdaftar. Tambah hotel sekarang?')) {
                            closeM('modal-add-room');
                            document.getElementById('form-add-hotel')?.reset();
                            openM('modal-add-hotel');
                        }
                    }, 100);
                    return;
                }
                
                if (hs) {
                    hs.innerHTML = '<option value="">- Pilih Hotel -</option>' +
                        hotels.map(h => `<option value="${escapeHTML(h.id)}">${escapeHTML(h.name)}</option>`).join('');
                }
                
                if (hs && rs) {
                    hs.onchange = async () => {
                        const hotelId = hs.value;
                        if (!hotelId) {
                            rs.innerHTML = '<option value="">- Pilih Hotel dulu -</option>';
                            return;
                        }
                        
                        rs.innerHTML = '<option value="">Memuat...</option>';
                        
                        try {
                            const types = await fetchRoomTypesByHotel(hotelId);
                            if (types && types.length > 0) {
                                rs.innerHTML = '<option value="">- Tanpa Tipe -</option>' +
                                    types.map(t => `<option value="${escapeHTML(t.id)}">${escapeHTML(t.name)} (${t.total_rooms} kamar)</option>`).join('');
                            } else {
                                rs.innerHTML = '<option value="">⚠️ Belum ada room type</option>';
                                setTimeout(() => {
                                    if (confirm('Hotel ini belum punya room type. Tambah sekarang?')) {
                                        closeM('modal-add-room');
                                        const rtSel = document.getElementById('rt-hotel-select');
                                        if (rtSel) rtSel.value = hotelId;
                                        document.getElementById('btn-add-roomtype')?.click();
                                    }
                                }, 100);
                            }
                        } catch (e) {
                            rs.innerHTML = '<option value="">- Error load -</option>';
                            console.error(e);
                        }
                    };
                    
                    if (hs.value) hs.onchange();
                }
                
                openM('modal-add-room');
            } catch (e) {
                toast('Gagal: ' + safeError(e), 'error');
            }
        });
        
        if (form) form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const sb = document.getElementById('btn-submit-room');
            setBtn(sb, true);
            
            try {
                const fd = new FormData(form);
                const hotel_id = fd.get('hotel_id');
                const room_number = (fd.get('room_number') || '').trim();
                const room_type_id = fd.get('room_type_id') || null;
                const floor = parseInt(fd.get('floor') || 1);
                
                if (!hotel_id) throw new Error('Pilih hotel terlebih dahulu');
                if (!room_number) throw new Error('Room number wajib diisi');
                if (room_number.length > 20) throw new Error('Room number maksimal 20 karakter');
                if (floor < 1 || floor > 100) throw new Error('Floor harus 1-100');
                
                await withTimeout(createRoom({
                    hotel_id, room_type_id, room_number, floor
                }), 10000, 'createRoom');
                
                toast(`Kamar ${room_number} berhasil ditambahkan!`, 'success');
                closeM('modal-add-room');
                
                if (document.getElementById('view-housekeeping')?.classList.contains('active')) {
                    await loadHousekeeping();
                }
            } catch (err) {
                let msg = safeError(err);
                if (err.code === '23505') msg = 'Nomor kamar sudah ada di hotel ini';
                toast('Gagal: ' + msg, 'error');
            } finally {
                setBtn(sb, false);
            }
        });
    }

    // ============ UNPAID MODAL ============
    async function openUnpaid() {
        openM('modal-unpaid');
        const tb = document.getElementById('all-unpaid-body');
        if (!tb) return;
        
        tb.innerHTML = `<tr><td colspan="4" class="text-center"><div class="skeleton-loading" style="height:20px;"></div></td></tr>`;
        
        try {
            const d = await withTimeout(fetchUnpaidCommissions(null), 5000, 'unpaid');
            if (d.length === 0) {
                tb.innerHTML = `<tr><td colspan="4" class="text-center text-gray" style="padding:30px;">Tidak ada tunggakan 🎉</td></tr>`;
            } else {
                tb.innerHTML = d.map(r => `<tr>
                    <td><b>${escapeHTML(r.hotels?.name || '-')}</b></td>
                    <td>${escapeHTML(r.guest_name)}</td>
                    <td>${escapeHTML(fdate(r.created_at))}</td>
                    <td><span class="tag red">${escapeHTML(fmt(r.commission_amount))}</span></td>
                </tr>`).join('');
            }
        } catch (e) {
            tb.innerHTML = `<tr><td colspan="4" class="text-center" style="color:#ef4444;">${escapeHTML(safeError(e))}</td></tr>`;
        }
    }

    // ============ HOUSEKEEPING ============
    async function loadHousekeeping() {
        try {
            const rooms = await fetchRooms();
            const grid = document.getElementById('hk-rooms-grid');
            
            if (grid) {
                if (rooms.length === 0) {
                    grid.innerHTML = '<p class="text-gray" style="grid-column:1/-1;text-align:center;padding:40px;">Belum ada kamar. Tambahkan di menu Hotels → Add Room.</p>';
                } else {
                    const colors = {
                        clean: '#d1fae5',
                        dirty: '#fee2e2',
                        inspected: '#dbeafe',
                        out_of_order: '#fef3c7',
                        blocked: '#e5e7eb'
                    };
                    grid.innerHTML = rooms.map(r => `
                        <div class="card" style="padding:15px;background:${colors[r.status] || '#f3f4f6'};cursor:pointer;" data-action="toggle-room" data-id="${escapeHTML(r.id)}">
                            <div style="font-size:20px;font-weight:700;color:#1f2937;">${escapeHTML(r.room_number)}</div>
                            <div style="font-size:11px;color:#6b7280;margin-top:5px;">${escapeHTML(r.room_types?.name || '-')}</div>
                            <div style="font-size:10px;font-weight:700;margin-top:8px;text-transform:uppercase;">
                                ${escapeHTML((r.status || 'clean').replace('_', ' '))}
                            </div>
                        </div>
                    `).join('');
                }
            }
            
            const maint = await fetchMaintenanceLogs();
            const mt = document.getElementById('hk-maintenance-body');
            if (mt) {
                mt.innerHTML = maint.length === 0
                    ? '<tr><td colspan="5" class="text-center text-gray" style="padding:20px;">Belum ada log maintenance</td></tr>'
                    : maint.map(m => `<tr>
                        <td><b>${escapeHTML(m.rooms?.room_number || '-')}</b></td>
                        <td>${escapeHTML(m.title)}</td>
                        <td><span class="tag ${m.priority === 'urgent' || m.priority === 'high' ? 'red' : 'green'}">${escapeHTML(m.priority || 'normal')}</span></td>
                        <td>${escapeHTML(m.status || 'open')}</td>
                        <td>${escapeHTML(fdate(m.created_at))}</td>
                    </tr>`).join('');
            }
        } catch (e) { console.error(e); }
    }

    // ============ POS ============
    let currentPosReservation = null;
    
    async function loadPos() {
        try {
            const reservations = await fetchActiveReservations();
            const sel = document.getElementById('pos-reservation');
            
            if (sel) {
                sel.innerHTML = '<option value="">- Pilih Tamu -</option>' +
                    reservations.map(r => `<option value="${escapeHTML(r.id)}">${escapeHTML(r.guest_name)} (${escapeHTML(r.room_types?.name || '-')})</option>`).join('');
            }
            
            const loadBtn = document.getElementById('btn-pos-load');
            if (loadBtn) {
                loadBtn.onclick = async () => {
                    const id = sel.value;
                    if (!id || !isUUID(id)) { 
                        toast('Pilih reservasi dulu', 'error'); 
                        return; 
                    }
                    currentPosReservation = id;
                    await renderFolio(id);
                    document.getElementById('btn-pos-submit').disabled = false;
                };
            }
            
            const form = document.getElementById('form-pos-charge');
            if (form) {
                form.onsubmit = async (e) => {
                    e.preventDefault();
                    if (!currentPosReservation) { 
                        toast('Pilih reservasi dulu', 'error'); 
                        return; 
                    }
                    
                    const b = document.getElementById('btn-pos-submit');
                    setBtn(b, true);
                    
                    try {
                        const qty = parseInt(document.getElementById('pos-qty').value);
                        const price = parseFloat(document.getElementById('pos-price').value);
                        
                        if (qty < 1 || qty > 1000) throw new Error('Qty tidak valid');
                        if (price < 0 || price > 1000000000) throw new Error('Harga tidak valid');
                        
                        await addFolioCharge({
                            reservation_id: currentPosReservation,
                            category: document.getElementById('pos-category').value,
                            description: document.getElementById('pos-description').value.slice(0, 255),
                            quantity: qty,
                            unit_price: price
                        });
                        
                        toast('Charge ditambahkan!', 'success');
                        form.reset();
                        document.getElementById('pos-qty').value = '1';
                        await renderFolio(currentPosReservation);
                    } catch (err) {
                        toast(safeError(err), 'error');
                    } finally {
                        setBtn(b, false);
                    }
                };
            }
        } catch (e) { console.error(e); }
    }

    async function renderFolio(resId) {
        try {
            const folio = await fetchFolioTotal(resId);
            const charges = await fetchFolioCharges(resId);
            
            const summary = document.getElementById('pos-folio-summary');
            if (summary) {
                summary.innerHTML = `
                    <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
                        <span class="text-gray">Kamar:</span><b>${escapeHTML(fmt(folio.room_total))}</b>
                    </div>
                    <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
                        <span class="text-gray">Tambahan:</span><b>${escapeHTML(fmt(folio.charges_total))}</b>
                    </div>
                    <div style="display:flex;justify-content:space-between;margin-bottom:8px;border-top:1px solid #e5e7eb;padding-top:8px;">
                        <span>Total:</span><b>${escapeHTML(fmt(folio.grand_total))}</b>
                    </div>
                    <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
                        <span>Dibayar:</span><b style="color:#10b981;">${escapeHTML(fmt(folio.paid_total))}</b>
                    </div>
                    <div style="display:flex;justify-content:space-between;border-top:1px solid #e5e7eb;padding-top:8px;">
                        <b>Sisa:</b><b style="color:${folio.balance > 0 ? '#ef4444' : '#10b981'};">${escapeHTML(fmt(folio.balance))}</b>
                    </div>`;
            }
            
            const list = document.getElementById('pos-folio-list');
            if (list) {
                list.innerHTML = charges.length === 0
                    ? '<p class="text-gray text-center" style="padding:20px;font-size:12px;">Belum ada charge tambahan</p>'
                    : charges.map(c => `<div class="folio-item">
                        <div>
                            <b>${escapeHTML(c.description)}</b>
                            <div style="font-size:11px;color:#6b7280;">${escapeHTML(c.category)} × ${c.quantity}</div>
                        </div>
                        <b>${escapeHTML(fmt(c.total_price))}</b>
                    </div>`).join('');
            }
        } catch (e) { console.error(e); }
    }

    // ============ ANALYTICS ============
    async function loadAnalytics() {
        try {
            const kpi = await withTimeout(calculateKPI(), 8000, 'kpi');
            document.getElementById('kpi-occupancy').textContent = kpi.occupancy + '%';
            document.getElementById('kpi-adr').textContent = fmt(kpi.adr);
            document.getElementById('kpi-revpar').textContent = fmt(kpi.revpar);
        } catch (e) { console.error(e); }

        const canvas = document.getElementById('channelChart');
        if (!canvas || typeof Chart === 'undefined') return;
        
        try {
            const perf = await withTimeout(fetchChannelPerformance(), 8000, 'perf');
            const ctx = canvas.getContext('2d');
            if (channelChart) channelChart.destroy();
            
            channelChart = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: perf.length ? perf.map(p => p.channel) : ['Belum ada data'],
                    datasets: [{
                        label: 'Revenue (Juta Rp)',
                        data: perf.length ? perf.map(p => p.revenue) : [0],
                        backgroundColor: ['#6366f1','#8b5cf6','#ec4899','#f59e0b','#10b981','#3b82f6','#06b6d4'],
                        borderRadius: 8
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { grid: { display: false } },
                        y: { grid: { color: 'rgba(0,0,0,0.05)' } }
                    }
                }
            });
        } catch (e) { console.error(e); }
    }

    // ============ TEAMS ============
    async function loadTeams() {
        const tb = document.getElementById('staff-table-body');
        if (!tb) return;
        
        tb.innerHTML = `<tr><td colspan="6" class="text-center"><div class="skeleton-loading" style="height:20px;"></div></td></tr>`;
        
        try {
            const staff = await withTimeout(fetchStaff(), 8000, 'staff');
            if (staff.length === 0) {
                tb.innerHTML = `<tr><td colspan="6" class="text-center text-gray" style="padding:40px;">Belum ada staff. Klik "Add Staff".</td></tr>`;
                return;
            }
            
            tb.innerHTML = staff.map(s => {
                const rc = `role-${(s.role || 'staff').replace(/[^a-z]/g, '')}`;
                return `<tr>
                    <td><b>${escapeHTML(s.name)}</b></td>
                    <td><span class="tag ${escapeHTML(rc)}">${escapeHTML((s.role || 'staff').toUpperCase())}</span></td>
                    <td>${s.hotels?.name ? escapeHTML(s.hotels.name) : '<i class="text-gray">Pusat</i>'}</td>
                    <td>${escapeHTML(s.email || s.phone || '-')}</td>
                    <td>${s.is_active ? '<span class="tag green">Active</span>' : '<span class="tag red">Inactive</span>'}</td>
                    <td>
                        <button class="btn-icon-danger" data-action="delete-staff" data-id="${escapeHTML(s.id)}" title="Hapus">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </td>
                </tr>`;
            }).join('');
        } catch (e) {
            tb.innerHTML = `<tr><td colspan="6" class="text-center" style="color:#ef4444;">${escapeHTML(safeError(e))}</td></tr>`;
        }
    }

    function initStaffForm() {
        const btn = document.getElementById('btn-add-staff');
        const form = document.getElementById('form-add-staff');
        
        if (btn) btn.addEventListener('click', async () => {
            form?.reset();
            try {
                const hotels = await fetchHotels();
                const sel = document.getElementById('staff-hotel-select');
                if (sel) {
                    sel.innerHTML = '<option value="">- Pusat -</option>' +
                        hotels.map(h => `<option value="${escapeHTML(h.id)}">${escapeHTML(h.name)}</option>`).join('');
                }
            } catch (e) {}
            openM('modal-add-staff');
        });
        
        if (form) form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const sb = document.getElementById('btn-submit-staff');
            setBtn(sb, true);
            
            try {
                const fd = new FormData(form);
                await withTimeout(createStaff({
                    name: fd.get('name'),
                    email: fd.get('email'),
                    phone: fd.get('phone'),
                    role: fd.get('role'),
                    hotel_id: fd.get('hotel_id') || null
                }), 10000, 'staff');
                
                toast('Staff berhasil ditambahkan!', 'success');
                closeM('modal-add-staff');
                await loadTeams();
            } catch (err) {
                toast(safeError(err), 'error');
            } finally {
                setBtn(sb, false);
            }
        });
    }

    // ============ REPORTS ============
    let cachedReports = [];
    
    async function populateReportFilters() {
        try {
            const hotels = await fetchHotels();
            const sel = document.getElementById('report-hotel');
            if (sel) {
                sel.innerHTML = '<option value="">Semua Hotel</option>' +
                    hotels.map(h => `<option value="${escapeHTML(h.id)}">${escapeHTML(h.name)}</option>`).join('');
            }
        } catch (e) {}
    }

    async function loadReports() {
        const tb = document.getElementById('report-table-body');
        if (!tb) return;
        
        tb.innerHTML = `<tr><td colspan="7" class="text-center"><div class="skeleton-loading" style="height:20px;"></div></td></tr>`;
        
        const startDate = document.getElementById('report-start')?.value || '';
        const endDate = document.getElementById('report-end')?.value || '';
        const hotelId = document.getElementById('report-hotel')?.value || '';
        
        try {
            cachedReports = await withTimeout(fetchFinancialReport({ startDate, endDate, hotelId }), 10000, 'reports');
            
            if (cachedReports.length === 0) {
                tb.innerHTML = `<tr><td colspan="7" class="text-center text-gray" style="padding:40px;">Tidak ada transaksi pada filter ini</td></tr>`;
                document.getElementById('report-summary').textContent = '';
                return;
            }
            
            tb.innerHTML = cachedReports.map(r => `<tr>
                <td>${escapeHTML(fdate(r.created_at))}</td>
                <td>${escapeHTML(r.hotels?.name || '-')}</td>
                <td>${escapeHTML(r.guest_name)}</td>
                <td>${escapeHTML(r.channels?.name || 'Direct')}</td>
                <td>${escapeHTML(fmt(r.total_price))}</td>
                <td>${escapeHTML(fmt(r.commission_amount))}</td>
                <td>${r.payment_status === 'PAID' ? '<span class="tag green">PAID</span>' : '<span class="tag red">UNPAID</span>'}</td>
            </tr>`).join('');
            
            const totRev = cachedReports.reduce((s, r) => s + Number(r.total_price || 0), 0);
            const totCom = cachedReports.reduce((s, r) => s + Number(r.commission_amount || 0), 0);
            document.getElementById('report-summary').textContent = 
                `${cachedReports.length} transaksi • Total: ${fmt(totRev)} • Komisi: ${fmt(totCom)}`;
        } catch (e) {
            tb.innerHTML = `<tr><td colspan="7" class="text-center" style="color:#ef4444;">${escapeHTML(safeError(e))}</td></tr>`;
        }
    }

    function exportCSV() {
        if (!cachedReports.length) {
            toast('Tidak ada data untuk di-export', 'error');
            return;
        }
        
        const headers = ['Tanggal','Hotel','Guest','Channel','Total','Komisi','Status'];
        const rows = cachedReports.map(r => [
            fdate(r.created_at),
            r.hotels?.name || '-',
            r.guest_name,
            r.channels?.name || 'Direct',
            r.total_price,
            r.commission_amount,
            r.payment_status
        ]);
        
        const csv = [headers, ...rows]
            .map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
            .join('\n');
        
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `laporan-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast('CSV berhasil di-download!', 'success');
    }

    function initReports() {
        document.getElementById('btn-apply-filter')?.addEventListener('click', () => {
            loadReports().catch(e => toast(safeError(e), 'error'));
        });
        document.getElementById('btn-export-csv')?.addEventListener('click', exportCSV);
        document.getElementById('btn-print-pdf')?.addEventListener('click', () => {
            if (!cachedReports.length) {
                toast('Tidak ada data untuk dicetak', 'error');
                return;
            }
            window.print();
        });
    }

    // ============ SETTINGS ============
    async function loadSettings() {
        try {
            const org = await withTimeout(getDefaultOrganization(), 5000, 'org');
            if (org) {
                document.getElementById('current-commission').textContent = org.commission_percentage + '%';
                document.getElementById('setting-commission').value = org.commission_percentage;
            }
        } catch (e) {}
        
        try {
            const channels = await withTimeout(fetchChannels(), 5000, 'channels');
            const list = document.getElementById('channels-list');
            if (list) {
                if (channels.length === 0) {
                    list.innerHTML = '<p class="text-gray" style="font-size:12px;">Belum ada channel.</p>';
                } else {
                    list.innerHTML = channels.map(c => `
                        <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid rgba(0,0,0,0.05);">
                            <b style="font-size:14px;">${escapeHTML(c.name)}</b>
                            <label class="switch">
                                <input type="checkbox" ${c.is_active ? 'checked' : ''} data-ch-id="${escapeHTML(c.id)}">
                                <span class="slider"></span>
                            </label>
                        </div>
                    `).join('');
                    
                    list.querySelectorAll('input[data-ch-id]').forEach(cb => {
                        cb.addEventListener('change', async () => {
                            try {
                                await toggleChannel(cb.dataset.chId, cb.checked);
                                toast(`Channel ${cb.checked ? 'aktif' : 'nonaktif'}`, 'success');
                            } catch (err) {
                                toast(safeError(err), 'error');
                                cb.checked = !cb.checked;
                            }
                        });
                    });
                }
            }
        } catch (e) {}
    }

    async function loadOtaConnections() {
        const list = document.getElementById('ota-connections-list');
        if (!list) return;
        
        list.innerHTML = '<p class="text-gray text-center" style="padding:20px;font-size:13px;">Memuat...</p>';
        
        try {
            const conns = await withTimeout(fetchOtaConnections(), 5000, 'ota');
            if (conns.length === 0) {
                list.innerHTML = '<p class="text-gray text-center" style="padding:20px;font-size:13px;">Belum ada koneksi OTA. Klik "Add Connection".</p>';
                return;
            }
            
            list.innerHTML = conns.map(c => `
                <div class="ota-item">
                    <div class="ota-item-info">
                        <h4>${escapeHTML(c.channels?.name || 'Channel')} → ${escapeHTML(c.hotels?.name || 'Hotel')}</h4>
                        <p>${escapeHTML(c.connection_type)} • ${c.api_key_secret_id ? '🔒 API key di Vault' : '⚠️ Belum ada API key'}</p>
                    </div>
                    <div style="display:flex;align-items:center;gap:10px;">
                        <span class="tag ${c.is_active ? 'green' : 'red'}">${c.is_active ? 'Active' : 'Inactive'}</span>
                        <label class="switch">
                            <input type="checkbox" ${c.is_active ? 'checked' : ''} data-ota-id="${escapeHTML(c.id)}">
                            <span class="slider"></span>
                        </label>
                    </div>
                </div>
            `).join('');
            
            list.querySelectorAll('input[data-ota-id]').forEach(cb => {
                cb.addEventListener('change', async () => {
                    try {
                        await toggleOtaConnection(cb.dataset.otaId, cb.checked);
                        toast('Status diubah', 'success');
                    } catch (err) {
                        toast(safeError(err), 'error');
                        cb.checked = !cb.checked;
                    }
                });
            });
        } catch (e) {}
    }

    function initSettings() {
        document.getElementById('btn-save-commission')?.addEventListener('click', async () => {
            const pct = parseFloat(document.getElementById('setting-commission')?.value);
            if (isNaN(pct) || pct < 0 || pct > 100) {
                toast('Persentase harus 0-100', 'error');
                return;
            }
            
            const btn = document.getElementById('btn-save-commission');
            setBtn(btn, true);
            
            try {
                await withTimeout(updateCommission(pct), 10000, 'save');
                toast('Komisi berhasil disimpan!', 'success');
                await loadSettings();
            } catch (err) {
                toast(safeError(err), 'error');
            } finally {
                setBtn(btn, false);
            }
        });
    }

    function initOtaForm() {
        const btn = document.getElementById('btn-add-ota');
        const form = document.getElementById('form-add-ota');
        
        if (btn) btn.addEventListener('click', async () => {
            form?.reset();
            try {
                const [channels, hotels] = await Promise.all([fetchChannels(), fetchHotels()]);
                const cs = document.getElementById('ota-channel-select');
                const hs = document.getElementById('ota-hotel-select');
                if (cs) cs.innerHTML = channels.map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join('');
                if (hs) hs.innerHTML = hotels.map(h => `<option value="${escapeHTML(h.id)}">${escapeHTML(h.name)}</option>`).join('');
            } catch (e) {}
            openM('modal-add-ota');
        });
        
        if (form) form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const sb = document.getElementById('btn-submit-ota');
            setBtn(sb, true);
            
            try {
                const fd = new FormData(form);
                await withTimeout(upsertOtaConnection({
                    channel_id: fd.get('channel_id'),
                    hotel_id: fd.get('hotel_id'),
                    connection_type: fd.get('connection_type'),
                    api_endpoint: fd.get('api_endpoint'),
                    api_key: fd.get('api_key')
                }), 10000, 'ota');
                
                toast('Connection tersimpan! (API key di Vault)', 'success');
                closeM('modal-add-ota');
                await loadOtaConnections();
            } catch (err) {
                toast(safeError(err), 'error');
            } finally {
                setBtn(sb, false);
            }
        });
    }

    // ============ SEARCH ============
    function initSearch() {
        const input = document.getElementById('global-search');
        if (!input) return;
        
        input.addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase().trim();
            const active = document.querySelector('.view.active');
            if (!active) return;
            
            active.querySelectorAll('table tbody tr').forEach(r => {
                r.style.display = r.textContent.toLowerCase().includes(term) ? '' : 'none';
            });
        });
    }

    // ============ REALTIME ============
    function initRealtime() {
        try {
            subscribeToReservations(() => {
                const active = document.querySelector('.view.active')?.id;
                if (active === 'view-dashboard') { loadDashboard(); initChart(); }
                else if (active === 'view-frontdesk') loadFrontDesk();
            });
            
            subscribeToHotels(() => {
                if (document.getElementById('view-hotels')?.classList.contains('active')) loadHotels();
            });
            
            subscribeToRooms(() => {
                if (document.getElementById('view-housekeeping')?.classList.contains('active')) loadHousekeeping();
            });
        } catch (e) { console.warn('Realtime:', e); }
    }

    // ============ INIT ALL HANDLERS ============
    LOG('Wiring handlers...');
    initRouter();
    initModals();
    initAddHotelForm();
    initAddRoomForm();
    initRoomTypeForm();
    initStaffForm();
    initReports();
    initSettings();
    initOtaForm();
    initSearch();
    initRealtime();

    document.getElementById('btn-view-all-unpaid')?.addEventListener('click', openUnpaid);
    document.getElementById('btn-notif')?.addEventListener('click', openUnpaid);

    // Load initial data
    LOG('Loading initial data...');
    await loadDashboard();
    await initChart();
    
    toast(`Selamat datang, ${session.user.email}`, 'info');
    LOG('🎉 FULLY INITIALIZED');
}

// ============ BOOT ============
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}
