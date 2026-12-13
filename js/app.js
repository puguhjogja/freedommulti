// ============================================
// FREEDOM-MULTI - Secure App
// ============================================

const DEBUG = false;
const LOG = DEBUG ? (m, d) => console.log(`[APP] ${m}`, d || '') : () => {};

if (location.protocol === 'file:') {
    document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;max-width:600px;margin:0 auto;">
        <h2 style="color:#ef4444;">⚠️ Buka via HTTP Server</h2>
        <p>Gunakan Live Server atau: <code>python -m http.server 8000</code></p>
        <p>Lalu buka <code>http://localhost:8000</code></p>
    </div>`;
    throw new Error('ES Modules require http/https');
}

const escapeHTML = (str) => {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
};

const safeError = (err) => {
    console.error('[INTERNAL]', err);
    if (!err) return 'Terjadi kesalahan';
    const code = err.code;
    if (code === '23505') return 'Data sudah ada';
    if (code === '23503') return 'Data terkait tidak ditemukan';
    if (code === '23502') return 'Field wajib belum diisi';
    if (code === '42501') return 'Anda tidak punya akses untuk aksi ini';
    if (code === 'PGRST116') return 'Data tidak ditemukan';
    const msg = (err.message || '').toLowerCase();
    if (msg.includes('jwt') || msg.includes('auth')) return 'Sesi habis, silakan login ulang';
    if (msg.includes('unauthorized')) return 'Anda tidak punya akses';
    if (msg.includes('duplicate')) return 'Data sudah ada';
    if (msg.includes('timeout')) return 'Koneksi lambat, coba lagi';
    if (msg.includes('network') || msg.includes('fetch')) return 'Koneksi bermasalah';
    return 'Terjadi kesalahan, coba lagi';
};

let watchdogActive = true;
setTimeout(() => {
    if (watchdogActive && !window.__APP_INITIALIZED__) {
        document.body.insertAdjacentHTML('beforeend', `
            <div style="position:fixed;bottom:0;left:0;right:0;background:#ef4444;color:#fff;padding:16px;z-index:99999;font-family:monospace;font-size:13px;">
                ⚠️ Gagal init. Buka DevTools (F12) → Console.
            </div>`);
    }
}, 8000);

async function initApp() {
    LOG('Starting boot...');

    let db;
    try {
        db = await import('./db.js');
    } catch (err) {
        console.error('db.js load error:', err);
        document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;">
            <h2 style="color:#ef4444;">Gagal load aplikasi</h2>
            <pre>${escapeHTML(err.message)}</pre>
        </div>`;
        return;
    }

    const {
        SUPABASE_URL, SUPABASE_ANON_KEY,
        supabase, signOut, getSession, getMyRole,
        fetchDashboardData, fetchMonthlyRevenue,
        fetchUnpaidCommissions, countUnpaidCommissions, fetchRecentActivity,
        fetchHotels, createHotel, getDefaultOrganization,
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

    // Cek config
    if (!SUPABASE_URL || SUPABASE_URL.includes('YOUR-PROJECT') || !SUPABASE_ANON_KEY || SUPABASE_ANON_KEY.length < 20) {
        document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;max-width:600px;margin:0 auto;">
            <h2 style="color:#ef4444;">⚠️ Setup Config</h2>
            <p>Isi <code>js/config.js</code> dengan URL & Key Supabase.</p>
            <p><a href="https://supabase.com/dashboard" target="_blank">Buka Supabase Dashboard</a></p>
        </div>`;
        return;
    }

    // Auth check
    const session = await getSession();
    if (!session) { window.location.href = './login.html'; return; }
    const myRole = await getMyRole();
    if (!myRole || myRole.role === 'pending') {
        await signOut();
        window.location.href = './login.html?reason=pending';
        return;
    }

    document.getElementById('current-user-email').textContent = session.user.email;

    window.__APP_INITIALIZED__ = true;
    watchdogActive = false;
    LOG('Auth OK, role:', myRole.role);

    const fmt = (n) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(n || 0);
    const fdate = (s) => !s ? '-' : new Date(s).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

    const toast = (msg, type = 'success') => {
        const c = document.getElementById('toast-container'); if (!c) return;
        const t = document.createElement('div'); t.className = `toast ${type}`;
        const icon = document.createElement('i');
        icon.className = `fa-solid ${type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-circle-exclamation' : 'fa-info-circle'}`;
        t.appendChild(icon);
        t.appendChild(document.createTextNode(' ' + msg));
        c.appendChild(t);
        setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3000);
    };

    const setBtn = (btn, ld, txt = 'Loading...') => {
        if (!btn) return;
        if (ld) { btn.disabled = true; btn.dataset.orig = btn.innerHTML; btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${escapeHTML(txt)}`; }
        else { btn.disabled = false; if (btn.dataset.orig) btn.innerHTML = btn.dataset.orig; }
    };

    const withTimeout = (promise, ms = 8000, label = 'op') => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
        promise.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
    });

    const openM = (id) => document.getElementById(id)?.classList.add('active');
    const closeM = (id) => document.getElementById(id)?.classList.remove('active');

    // Logout
    document.getElementById('btn-logout')?.addEventListener('click', async () => {
        if (!confirm('Logout?')) return;
        await signOut();
        window.location.href = './login.html';
    });

    // Router
    async function navigateTo(t) {
        document.querySelectorAll('.menu-item').forEach(m => m.classList.remove('active'));
        document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
        const menu = document.querySelector(`.menu-item[data-target="${t}"]`);
        const view = document.getElementById(`view-${t}`);
        if (menu) menu.classList.add('active');
        if (view) view.classList.add('active');
        try {
            if (t === 'dashboard') { await loadDashboard(); await initChart(); }
            else if (t === 'frontdesk') await loadFrontDesk();
            else if (t === 'hotels') await loadHotels();
            else if (t === 'housekeeping') await loadHousekeeping();
            else if (t === 'pos') await loadPos();
            else if (t === 'analytics') await loadAnalytics();
            else if (t === 'teams') await loadTeams();
            else if (t === 'reports') { await populateReportFilters(); await loadReports(); }
            else if (t === 'settings') { await loadSettings(); await loadOtaConnections(); }
        } catch (e) { console.error(e); toast(safeError(e), 'error'); }
    }

    function initRouter() {
        document.querySelectorAll('.menu-item').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const t = item.getAttribute('data-target');
                if (t) navigateTo(t);
            });
        });
    }

    function initModals() {
        document.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', (e) => { e.preventDefault(); closeM(btn.getAttribute('data-close')); });
        });
        document.querySelectorAll('.modal').forEach(m => {
            m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('active'); });
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') document.querySelectorAll('.modal.active').forEach(m => m.classList.remove('active'));
        });
    }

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
                    datasets: [{ label: 'Revenue', data: monthly.length ? monthly.map(m => m.value) : [0,0,0,0,0,0],
                        borderColor: '#6366f1', backgroundColor: grad, borderWidth: 3, tension: 0.4, fill: true,
                        pointBackgroundColor: '#fff', pointBorderColor: '#6366f1', pointBorderWidth: 2, pointRadius: 4 }]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
                    scales: { x: { grid: { display: false } }, y: { grid: { color: 'rgba(0,0,0,0.05)' } } } }
            });
        } catch (e) { console.error(e); }
    }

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
            if (b) { if (c > 0) { b.textContent = c; b.classList.remove('hidden'); } else b.classList.add('hidden'); }
        } catch (e) {}

        try {
            const list = document.getElementById('unpaid-list');
            const data = await withTimeout(fetchUnpaidCommissions(3), 5000, 'unpaid');
            if (list) {
                if (data.length === 0) list.innerHTML = '<p class="text-gray text-center" style="font-size:12px;padding:20px 0;">Tidak ada tagihan 🎉</p>';
                else list.innerHTML = data.map(i => `<div class="list-item">
                    <div class="list-icon" style="background:#ef4444;"></div>
                    <div class="list-details"><h4>${escapeHTML(i.hotels?.name || 'Unknown')}</h4><p>${escapeHTML(i.guest_name)} • ${escapeHTML(fdate(i.created_at))}</p></div>
                    <span class="tag red">${escapeHTML(fmt(i.commission_amount))}</span></div>`).join('');
            }
        } catch (e) {}

        try {
            const list = document.getElementById('recent-activity');
            const data = await withTimeout(fetchRecentActivity(), 5000, 'act');
            if (list) {
                if (data.length === 0) list.innerHTML = '<p class="text-gray text-center" style="font-size:12px;padding:20px 0;">Belum ada aktivitas</p>';
                else {
                    const colors = ['blue','purple','orange'];
                    list.innerHTML = data.map((i, idx) => {
                        const mins = Math.floor((new Date() - new Date(i.created_at)) / 60000);
                        const tt = mins < 1 ? 'Baru saja' : mins < 60 ? `${mins}m lalu` : `${Math.floor(mins/60)}j lalu`;
                        return `<div class="activity-item">
                            <div class="activity-icon ${colors[idx % 3]}"><i class="fa-solid fa-check"></i></div>
                            <p class="activity-text">Booking <b>${escapeHTML(i.guest_name)}</b> (${escapeHTML(i.room_types?.name || 'Room')}).</p>
                            <span class="activity-time">${escapeHTML(tt)}</span></div>`;
                    }).join('');
                }
            }
        } catch (e) {}
    }

    async function loadFrontDesk() {
        try {
            const [arrivals, inhouse, departures] = await Promise.all([fetchArrivalsToday(), fetchInHouse(), fetchDeparturesToday()]);
            document.getElementById('fd-arrivals').textContent = arrivals.length;
            document.getElementById('fd-inhouse').textContent = inhouse.length;
            document.getElementById('fd-departures').textContent = departures.length;

            const ab = document.getElementById('fd-arrivals-body');
            if (ab) ab.innerHTML = arrivals.length === 0
                ? '<tr><td colspan="5" class="text-center text-gray" style="padding:20px;">Tidak ada arrival</td></tr>'
                : arrivals.map(r => `<tr>
                    <td><b>${escapeHTML(r.guest_name)}</b></td>
                    <td>${escapeHTML(r.room_types?.name || '-')}</td>
                    <td>${escapeHTML(fdate(r.check_out))}</td>
                    <td>${escapeHTML(fmt(r.total_price))}</td>
                    <td><button class="btn-primary" style="width:auto;padding:6px 14px;font-size:12px;" data-action="checkin" data-id="${escapeHTML(r.id)}">Check-In</button></td>
                </tr>`).join('');

            const ib = document.getElementById('fd-inhouse-body');
            if (ib) {
                if (inhouse.length === 0) ib.innerHTML = '<tr><td colspan="5" class="text-center text-gray" style="padding:20px;">Tidak ada tamu in-house</td></tr>';
                else {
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
                if (departures.length === 0) db2.innerHTML = '<tr><td colspan="4" class="text-center text-gray" style="padding:20px;">Tidak ada departure</td></tr>';
                else {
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

    // Event delegation untuk aksi dinamis
    document.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const { action, id } = btn.dataset;
        if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;

        if (action === 'checkin') {
            if (!confirm('Proses check-in?')) return;
            try { await checkInReservation(id); toast('Check-in berhasil', 'success'); await loadFrontDesk(); }
            catch (err) { toast(safeError(err), 'error'); }
        }
        if (action === 'checkout') {
            if (!confirm('Proses check-out?')) return;
            try { await checkOutReservation(id); toast('Check-out berhasil', 'success'); await loadFrontDesk(); }
            catch (err) { toast(safeError(err), 'error'); }
        }
        if (action === 'delete-staff') {
            if (!confirm('Hapus staff ini?')) return;
            try { await deleteStaff(id); toast('Staff dihapus', 'success'); await loadTeams(); }
            catch (err) { toast(safeError(err), 'error'); }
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

    async function loadHotels() {
        const tbody = document.getElementById('hotels-table-body'); if (!tbody) return;
        tbody.innerHTML = `<tr><td colspan="4" class="text-center"><div class="skeleton-loading" style="height:20px;"></div></td></tr>`;
        try {
            const hotels = await withTimeout(fetchHotels(), 5000, 'hotels');
            if (hotels.length === 0) { tbody.innerHTML = `<tr><td colspan="4" class="text-center text-gray" style="padding:40px;">Belum ada hotel</td></tr>`; return; }
            tbody.innerHTML = hotels.map(h => `<tr>
                <td><b>${escapeHTML(h.name)}</b></td>
                <td>${escapeHTML(h.owner_phone || '-')}</td>
                <td>${escapeHTML(h.address || '-')}</td>
                <td><span class="tag green">Active</span></td></tr>`).join('');
        } catch (e) { tbody.innerHTML = `<tr><td colspan="4" class="text-center" style="color:#ef4444;">${escapeHTML(safeError(e))}</td></tr>`; }
    }

    function initAddHotelForm() {
        const btn = document.getElementById('btn-add-hotel');
        const form = document.getElementById('form-add-hotel');
        if (btn) btn.addEventListener('click', () => { form?.reset(); openM('modal-add-hotel'); });
        if (form) form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const sb = document.getElementById('btn-submit-hotel'); setBtn(sb, true);
            try {
                const fd = new FormData(form);
                await withTimeout(createHotel({ name: fd.get('name'), owner_phone: fd.get('owner_phone'), address: fd.get('address') }), 10000, 'create');
                toast('Hotel ditambahkan!', 'success');
                closeM('modal-add-hotel');
                await loadHotels();
                await loadDashboard();
            } catch (err) { toast(safeError(err), 'error'); }
            finally { setBtn(sb, false); }
        });
    }

    function initAddRoomForm() {
    const btn = document.getElementById('btn-add-room');
    const form = document.getElementById('form-add-room');
    
    if (!btn) return;
    
    btn.addEventListener('click', async () => {
        form?.reset();
        
        // Reset dropdowns
        const hs = document.getElementById('room-hotel-select');
        const rs = document.getElementById('room-type-select');
        if (hs) hs.innerHTML = '<option value="">Memuat...</option>';
        if (rs) rs.innerHTML = '<option value="">- Pilih Hotel dulu -</option>';
        
        // Load hotels
        try {
            const hotels = await withTimeout(fetchHotels(), 5000, 'hotels');
            
            if (!hotels || hotels.length === 0) {
                // ❌ TIDAK ADA HOTEL — tampilkan panduan
                openM('modal-add-room');
                if (hs) hs.innerHTML = '<option value="">⚠️ Belum ada hotel</option>';
                
                setTimeout(() => {
                    toast('Belum ada hotel. Tambahkan hotel dulu!', 'error');
                    // Auto redirect ke modal add hotel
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
            
            // Load room types saat hotel dipilih
            if (hs && rs) {
                hs.onchange = async () => {
                    const hotelId = hs.value;
                    if (!hotelId) {
                        rs.innerHTML = '<option value="">- Pilih Hotel dulu -</option>';
                        return;
                    }
                    rs.innerHTML = '<option value="">Memuat...</option>';
                    try {
                        const { data } = await supabase.from('room_types')
                            .select('id, name, total_rooms')
                            .eq('hotel_id', hotelId);
                        if (data && data.length > 0) {
                            rs.innerHTML = '<option value="">- Tanpa Tipe (bebas) -</option>' +
                                data.map(rt => `<option value="${escapeHTML(rt.id)}">${escapeHTML(rt.name)} (${rt.total_rooms} kamar)</option>`).join('');
                        } else {
                            rs.innerHTML = '<option value="">- Belum ada tipe kamar -</option>';
                        }
                    } catch (e) {
                        rs.innerHTML = '<option value="">- Error load tipe -</option>';
                    }
                };
            }
            
            openM('modal-add-room');
        } catch (e) {
            toast('Gagal memuat hotel: ' + safeError(e), 'error');
        }
    });
    
    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const sb = document.getElementById('btn-submit-room');
            setBtn(sb, true);
            
            try {
                const fd = new FormData(form);
                const hotel_id = fd.get('hotel_id');
                const room_number = (fd.get('room_number') || '').trim();
                const room_type_id = fd.get('room_type_id') || null;
                const floor = parseInt(fd.get('floor') || 1);
                
                // Validasi manual dengan pesan jelas
                if (!hotel_id) throw new Error('Pilih hotel terlebih dahulu');
                if (!room_number) throw new Error('Room number wajib diisi');
                if (room_number.length > 20) throw new Error('Room number maksimal 20 karakter');
                if (floor < 1 || floor > 100) throw new Error('Floor harus 1-100');
                
                await withTimeout(createRoom({
                    hotel_id,
                    room_type_id,
                    room_number,
                    floor
                }), 10000, 'createRoom');
                
                toast(`Kamar ${room_number} berhasil ditambahkan!`, 'success');
                closeM('modal-add-room');
                
                // Refresh housekeeping view jika sedang aktif
                if (document.getElementById('view-housekeeping')?.classList.contains('active')) {
                    await loadHousekeeping();
                }
            } catch (err) {
                // Deteksi error spesifik
                const code = err.code || '';
                const msg = (err.message || '').toLowerCase();
                
                let friendlyMsg = safeError(err);
                if (code === '23505' || msg.includes('duplicate') || msg.includes('unique')) {
                    friendlyMsg = 'Nomor kamar sudah ada di hotel ini. Gunakan nomor lain.';
                } else if (code === '42501' || msg.includes('row-level security') || msg.includes('policy')) {
                    friendlyMsg = 'Anda tidak punya akses untuk menambah kamar di hotel ini.';
                } else if (code === '23503' || msg.includes('foreign key')) {
                    friendlyMsg = 'Hotel atau room type tidak valid.';
                }
                
                toast('Gagal: ' + friendlyMsg, 'error');
                console.error('[Add Room Error]', err);
            } finally {
                setBtn(sb, false);
            }
        });
    }
}

    async function openUnpaid() {
        openM('modal-unpaid');
        const tb = document.getElementById('all-unpaid-body'); if (!tb) return;
        tb.innerHTML = `<tr><td colspan="4" class="text-center"><div class="skeleton-loading" style="height:20px;"></div></td></tr>`;
        try {
            const d = await withTimeout(fetchUnpaidCommissions(null), 5000, 'unpaid');
            if (d.length === 0) tb.innerHTML = `<tr><td colspan="4" class="text-center text-gray" style="padding:30px;">Tidak ada tunggakan 🎉</td></tr>`;
            else tb.innerHTML = d.map(r => `<tr>
                <td><b>${escapeHTML(r.hotels?.name || '-')}</b></td>
                <td>${escapeHTML(r.guest_name)}</td>
                <td>${escapeHTML(fdate(r.created_at))}</td>
                <td><span class="tag red">${escapeHTML(fmt(r.commission_amount))}</span></td></tr>`).join('');
        } catch (e) { tb.innerHTML = `<tr><td colspan="4" class="text-center" style="color:#ef4444;">${escapeHTML(safeError(e))}</td></tr>`; }
    }

    async function loadHousekeeping() {
        try {
            const rooms = await fetchRooms();
            const grid = document.getElementById('hk-rooms-grid');
            if (grid) {
                if (rooms.length === 0) grid.innerHTML = '<p class="text-gray" style="grid-column:1/-1;text-align:center;padding:40px;">Belum ada kamar.</p>';
                else {
                    const colors = { clean: '#d1fae5', dirty: '#fee2e2', inspected: '#dbeafe', out_of_order: '#fef3c7', blocked: '#e5e7eb' };
                    grid.innerHTML = rooms.map(r => `
                        <div class="card" style="padding:15px;background:${colors[r.status] || '#f3f4f6'};cursor:pointer;" data-action="toggle-room" data-id="${escapeHTML(r.id)}">
                            <div style="font-size:20px;font-weight:700;color:#1f2937;">${escapeHTML(r.room_number)}</div>
                            <div style="font-size:11px;color:#6b7280;margin-top:5px;">${escapeHTML(r.room_types?.name || '-')}</div>
                            <div style="font-size:10px;font-weight:700;margin-top:8px;text-transform:uppercase;">${escapeHTML((r.status || 'clean').replace('_', ' '))}</div>
                        </div>`).join('');
                }
            }
            const maint = await fetchMaintenanceLogs();
            const mt = document.getElementById('hk-maintenance-body');
            if (mt) mt.innerHTML = maint.length === 0
                ? '<tr><td colspan="5" class="text-center text-gray" style="padding:20px;">Belum ada log</td></tr>'
                : maint.map(m => `<tr>
                    <td><b>${escapeHTML(m.rooms?.room_number || '-')}</b></td>
                    <td>${escapeHTML(m.title)}</td>
                    <td><span class="tag ${m.priority === 'urgent' || m.priority === 'high' ? 'red' : 'green'}">${escapeHTML(m.priority || 'normal')}</span></td>
                    <td>${escapeHTML(m.status || 'open')}</td>
                    <td>${escapeHTML(fdate(m.created_at))}</td>
                </tr>`).join('');
        } catch (e) { console.error(e); }
    }

    let currentPosReservation = null;
    async function loadPos() {
        try {
            const reservations = await fetchActiveReservations();
            const sel = document.getElementById('pos-reservation');
            if (sel) sel.innerHTML = '<option value="">- Pilih Tamu -</option>' +
                reservations.map(r => `<option value="${escapeHTML(r.id)}">${escapeHTML(r.guest_name)} (${escapeHTML(r.room_types?.name || '-')})</option>`).join('');

            document.getElementById('btn-pos-load').onclick = async () => {
                const id = sel.value;
                if (!id || !/^[0-9a-f-]{36}$/i.test(id)) { toast('Pilih reservasi', 'error'); return; }
                currentPosReservation = id;
                await renderFolio(id);
                document.getElementById('btn-pos-submit').disabled = false;
            };

            const form = document.getElementById('form-pos-charge');
            if (form) form.onsubmit = async (e) => {
                e.preventDefault();
                if (!currentPosReservation) { toast('Pilih reservasi', 'error'); return; }
                const b = document.getElementById('btn-pos-submit'); setBtn(b, true);
                try {
                    const qty = parseInt(document.getElementById('pos-qty').value);
                    const price = parseFloat(document.getElementById('pos-price').value);
                    if (qty < 1 || qty > 1000) throw new Error('Qty tidak valid');
                    if (price < 0 || price > 1000000000) throw new Error('Harga tidak valid');
                    await addFolioCharge({
                        reservation_id: currentPosReservation,
                        category: document.getElementById('pos-category').value,
                        description: document.getElementById('pos-description').value.slice(0, 255),
                        quantity: qty, unit_price: price
                    });
                    toast('Charge ditambahkan!', 'success');
                    form.reset(); document.getElementById('pos-qty').value = '1';
                    await renderFolio(currentPosReservation);
                } catch (err) { toast(safeError(err), 'error'); }
                finally { setBtn(b, false); }
            };
        } catch (e) { console.error(e); }
    }

    async function renderFolio(resId) {
        try {
            const folio = await fetchFolioTotal(resId);
            const charges = await fetchFolioCharges(resId);
            const summary = document.getElementById('pos-folio-summary');
            if (summary) summary.innerHTML = `
                <div style="display:flex;justify-content:space-between;margin-bottom:8px;"><span class="text-gray">Kamar:</span><b>${escapeHTML(fmt(folio.room_total))}</b></div>
                <div style="display:flex;justify-content:space-between;margin-bottom:8px;"><span class="text-gray">Tambahan:</span><b>${escapeHTML(fmt(folio.charges_total))}</b></div>
                <div style="display:flex;justify-content:space-between;margin-bottom:8px;border-top:1px solid #e5e7eb;padding-top:8px;"><span>Total:</span><b>${escapeHTML(fmt(folio.grand_total))}</b></div>
                <div style="display:flex;justify-content:space-between;margin-bottom:8px;"><span>Dibayar:</span><b style="color:#10b981;">${escapeHTML(fmt(folio.paid_total))}</b></div>
                <div style="display:flex;justify-content:space-between;border-top:1px solid #e5e7eb;padding-top:8px;"><b>Sisa:</b><b style="color:${folio.balance > 0 ? '#ef4444' : '#10b981'};">${escapeHTML(fmt(folio.balance))}</b></div>`;
            const list = document.getElementById('pos-folio-list');
            if (list) list.innerHTML = charges.length === 0
                ? '<p class="text-gray text-center" style="padding:20px;font-size:12px;">Belum ada charge</p>'
                : charges.map(c => `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid rgba(0,0,0,0.05);font-size:13px;">
                    <div><b>${escapeHTML(c.description)}</b><div style="font-size:11px;color:#6b7280;">${escapeHTML(c.category)} × ${escapeHTML(c.quantity)}</div></div>
                    <b>${escapeHTML(fmt(c.total_price))}</b></div>`).join('');
        } catch (e) { console.error(e); }
    }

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
                data: { labels: perf.length ? perf.map(p => p.channel) : ['Belum ada data'],
                    datasets: [{ label: 'Revenue (Juta)', data: perf.length ? perf.map(p => p.revenue) : [0],
                        backgroundColor: ['#6366f1','#8b5cf6','#ec4899','#f59e0b','#10b981','#3b82f6','#06b6d4'], borderRadius: 8 }] },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
                    scales: { x: { grid: { display: false } }, y: { grid: { color: 'rgba(0,0,0,0.05)' } } } }
            });
        } catch (e) { console.error(e); }
    }

    async function loadTeams() {
        const tb = document.getElementById('staff-table-body'); if (!tb) return;
        tb.innerHTML = `<tr><td colspan="6" class="text-center"><div class="skeleton-loading" style="height:20px;"></div></td></tr>`;
        try {
            const staff = await withTimeout(fetchStaff(), 8000, 'staff');
            if (staff.length === 0) { tb.innerHTML = `<tr><td colspan="6" class="text-center text-gray" style="padding:40px;">Belum ada staff</td></tr>`; return; }
            tb.innerHTML = staff.map(s => {
                const rc = `role-${(s.role || 'staff').replace(/[^a-z]/g, '')}`;
                return `<tr>
                    <td><b>${escapeHTML(s.name)}</b></td>
                    <td><span class="tag ${escapeHTML(rc)}">${escapeHTML((s.role || 'staff').toUpperCase())}</span></td>
                    <td>${s.hotels?.name ? escapeHTML(s.hotels.name) : '<i class="text-gray">Pusat</i>'}</td>
                    <td>${escapeHTML(s.email || s.phone || '-')}</td>
                    <td>${s.is_active ? '<span class="tag green">Active</span>' : '<span class="tag red">Inactive</span>'}</td>
                    <td><button class="btn-icon-danger" data-action="delete-staff" data-id="${escapeHTML(s.id)}"><i class="fa-solid fa-trash"></i></button></td>
                </tr>`;
            }).join('');
        } catch (e) { tb.innerHTML = `<tr><td colspan="6" class="text-center" style="color:#ef4444;">${escapeHTML(safeError(e))}</td></tr>`; }
    }

    function initStaffForm() {
        const btn = document.getElementById('btn-add-staff');
        const form = document.getElementById('form-add-staff');
        if (btn) btn.addEventListener('click', async () => {
            form?.reset();
            try {
                const hotels = await fetchHotels();
                const sel = document.getElementById('staff-hotel-select');
                if (sel) sel.innerHTML = '<option value="">- Pusat -</option>' +
                    hotels.map(h => `<option value="${escapeHTML(h.id)}">${escapeHTML(h.name)}</option>`).join('');
            } catch (e) {}
            openM('modal-add-staff');
        });
        if (form) form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const sb = document.getElementById('btn-submit-staff'); setBtn(sb, true);
            try {
                const fd = new FormData(form);
                await withTimeout(createStaff({
                    name: fd.get('name'), email: fd.get('email'), phone: fd.get('phone'),
                    role: fd.get('role'), hotel_id: fd.get('hotel_id') || null
                }), 10000, 'staff');
                toast('Staff ditambahkan!', 'success');
                closeM('modal-add-staff');
                await loadTeams();
            } catch (err) { toast(safeError(err), 'error'); }
            finally { setBtn(sb, false); }
        });
    }

    let cachedReports = [];
    async function populateReportFilters() {
        try {
            const hotels = await fetchHotels();
            const sel = document.getElementById('report-hotel');
            if (sel) sel.innerHTML = '<option value="">Semua Hotel</option>' +
                hotels.map(h => `<option value="${escapeHTML(h.id)}">${escapeHTML(h.name)}</option>`).join('');
        } catch (e) {}
    }

    async function loadReports() {
        const tb = document.getElementById('report-table-body'); if (!tb) return;
        tb.innerHTML = `<tr><td colspan="7" class="text-center"><div class="skeleton-loading" style="height:20px;"></div></td></tr>`;
        const startDate = document.getElementById('report-start')?.value || '';
        const endDate = document.getElementById('report-end')?.value || '';
        const hotelId = document.getElementById('report-hotel')?.value || '';
        try {
            cachedReports = await withTimeout(fetchFinancialReport({ startDate, endDate, hotelId }), 10000, 'reports');
            if (cachedReports.length === 0) {
                tb.innerHTML = `<tr><td colspan="7" class="text-center text-gray" style="padding:40px;">Tidak ada transaksi</td></tr>`;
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
            document.getElementById('report-summary').textContent = `${cachedReports.length} transaksi • Total: ${fmt(totRev)} • Komisi: ${fmt(totCom)}`;
        } catch (e) { tb.innerHTML = `<tr><td colspan="7" class="text-center" style="color:#ef4444;">${escapeHTML(safeError(e))}</td></tr>`; }
    }

    function exportCSV() {
        if (!cachedReports.length) { toast('Tidak ada data', 'error'); return; }
        const headers = ['Tanggal','Hotel','Guest','Channel','Total','Komisi','Status'];
        const rows = cachedReports.map(r => [fdate(r.created_at), r.hotels?.name || '-', r.guest_name, r.channels?.name || 'Direct', r.total_price, r.commission_amount, r.payment_status]);
        const csv = [headers, ...rows].map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `laporan-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link); link.click(); document.body.removeChild(link);
        toast('CSV berhasil di-download!', 'success');
    }

    function initReports() {
        document.getElementById('btn-apply-filter')?.addEventListener('click', () => loadReports().catch(e => toast(safeError(e), 'error')));
        document.getElementById('btn-export-csv')?.addEventListener('click', exportCSV);
        document.getElementById('btn-print-pdf')?.addEventListener('click', () => {
            if (!cachedReports.length) { toast('Tidak ada data', 'error'); return; }
            window.print();
        });
    }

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
                if (channels.length === 0) list.innerHTML = '<p class="text-gray" style="font-size:12px;">Belum ada channel.</p>';
                else {
                    list.innerHTML = channels.map(c => `<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid rgba(0,0,0,0.05);">
                        <b style="font-size:14px;">${escapeHTML(c.name)}</b>
                        <label class="switch"><input type="checkbox" ${c.is_active ? 'checked' : ''} data-ch-id="${escapeHTML(c.id)}"><span class="slider"></span></label>
                    </div>`).join('');
                    list.querySelectorAll('input[data-ch-id]').forEach(cb => {
                        cb.addEventListener('change', async () => {
                            try { await toggleChannel(cb.dataset.chId, cb.checked); toast(`Channel ${cb.checked ? 'aktif' : 'nonaktif'}`, 'success'); }
                            catch (err) { toast(safeError(err), 'error'); cb.checked = !cb.checked; }
                        });
                    });
                }
            }
        } catch (e) {}
    }

    async function loadOtaConnections() {
        const list = document.getElementById('ota-connections-list'); if (!list) return;
        list.innerHTML = '<p class="text-gray text-center" style="padding:20px;font-size:13px;">Memuat...</p>';
        try {
            const conns = await withTimeout(fetchOtaConnections(), 5000, 'ota');
            if (conns.length === 0) { list.innerHTML = '<p class="text-gray text-center" style="padding:20px;font-size:13px;">Belum ada koneksi OTA.</p>'; return; }
            list.innerHTML = conns.map(c => `
                <div class="ota-item">
                    <div class="ota-item-info">
                        <h4>${escapeHTML(c.channels?.name || 'Channel')} → ${escapeHTML(c.hotels?.name || 'Hotel')}</h4>
                        <p>${escapeHTML(c.connection_type)} • ${c.api_key_secret_id ? '🔒 API key di Vault' : '⚠️ Belum ada API key'}</p>
                    </div>
                    <div style="display:flex;align-items:center;gap:10px;">
                        <span class="tag ${c.is_active ? 'green' : 'red'}">${c.is_active ? 'Active' : 'Inactive'}</span>
                        <label class="switch"><input type="checkbox" ${c.is_active ? 'checked' : ''} data-ota-id="${escapeHTML(c.id)}"><span class="slider"></span></label>
                    </div>
                </div>`).join('');
            list.querySelectorAll('input[data-ota-id]').forEach(cb => {
                cb.addEventListener('change', async () => {
                    try { await toggleOtaConnection(cb.dataset.otaId, cb.checked); toast('Status diubah', 'success'); }
                    catch (err) { toast(safeError(err), 'error'); cb.checked = !cb.checked; }
                });
            });
        } catch (e) {}
    }

    function initSettings() {
        document.getElementById('btn-save-commission')?.addEventListener('click', async () => {
            const pct = parseFloat(document.getElementById('setting-commission')?.value);
            if (isNaN(pct) || pct < 0 || pct > 100) { toast('Persentase 0-100', 'error'); return; }
            const btn = document.getElementById('btn-save-commission'); setBtn(btn, true);
            try {
                await withTimeout(updateCommission(pct), 10000, 'save');
                toast('Komisi tersimpan!', 'success');
                await loadSettings();
            } catch (err) { toast(safeError(err), 'error'); }
            finally { setBtn(btn, false); }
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
            const sb = document.getElementById('btn-submit-ota'); setBtn(sb, true);
            try {
                const fd = new FormData(form);
                await withTimeout(upsertOtaConnection({
                    channel_id: fd.get('channel_id'), hotel_id: fd.get('hotel_id'),
                    connection_type: fd.get('connection_type'),
                    api_endpoint: fd.get('api_endpoint'), api_key: fd.get('api_key')
                }), 10000, 'ota');
                toast('Connection tersimpan! (API key di Vault)', 'success');
                closeM('modal-add-ota');
                await loadOtaConnections();
            } catch (err) { toast(safeError(err), 'error'); }
            finally { setBtn(sb, false); }
        });
    }

    function initSearch() {
        const input = document.getElementById('global-search'); if (!input) return;
        input.addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase().trim();
            const active = document.querySelector('.view.active'); if (!active) return;
            active.querySelectorAll('table tbody tr').forEach(r => {
                r.style.display = r.textContent.toLowerCase().includes(term) ? '' : 'none';
            });
        });
    }

    function initRealtime() {
        try {
            subscribeToReservations(() => {
                const a = document.querySelector('.view.active')?.id;
                if (a === 'view-dashboard') { loadDashboard(); initChart(); }
                else if (a === 'view-frontdesk') loadFrontDesk();
            });
            subscribeToHotels(() => {
                if (document.getElementById('view-hotels')?.classList.contains('active')) loadHotels();
            });
            subscribeToRooms(() => {
                if (document.getElementById('view-housekeeping')?.classList.contains('active')) loadHousekeeping();
            });
        } catch (e) { console.warn(e); }
    }

    initRouter();
    initModals();
    initAddHotelForm();
    initAddRoomForm();
    initStaffForm();
    initReports();
    initSettings();
    initOtaForm();
    initSearch();
    initRealtime();

    document.getElementById('btn-view-all-unpaid')?.addEventListener('click', openUnpaid);
    document.getElementById('btn-notif')?.addEventListener('click', openUnpaid);

    await loadDashboard();
    await initChart();
    toast(`Selamat datang, ${session.user.email}`, 'info');
    LOG('FULLY INITIALIZED');
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}
