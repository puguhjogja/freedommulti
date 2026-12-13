import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export { SUPABASE_URL, SUPABASE_ANON_KEY };

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: window.localStorage
    }
});

// ============ AUTH ============
export async function signIn(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
}
export async function signUp(email, password) {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return data;
}
export async function signOut() { await supabase.auth.signOut(); }
export async function getSession() {
    const { data: { session } } = await supabase.auth.getSession();
    return session;
}
export async function getMyRole() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase.from('user_roles')
        .select('role, organization_id, hotel_id').eq('user_id', user.id).single();
    return data;
}

// ============ DASHBOARD ============
export async function fetchDashboardData() {
    try {
        const { count: hotelCount } = await supabase.from('hotels').select('*', { count: 'exact', head: true });
        const { data: res } = await supabase.from('reservations').select('total_price');
        return {
            hotelCount: hotelCount || 0,
            totalBookings: res?.length || 0,
            totalRevenue: (res || []).reduce((s, r) => s + Number(r.total_price || 0), 0)
        };
    } catch (e) { return { hotelCount: 0, totalBookings: 0, totalRevenue: 0 }; }
}

export async function fetchMonthlyRevenue() {
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const now = new Date();
    const result = [];
    try {
        const { data } = await supabase.from('reservations').select('total_price, check_in');
        for (let i = 5; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const total = (data || []).filter(r => {
                if (!r.check_in) return false;
                const rd = new Date(r.check_in);
                return rd.getMonth() === d.getMonth() && rd.getFullYear() === d.getFullYear();
            }).reduce((s, r) => s + Number(r.total_price || 0), 0);
            result.push({ label: months[d.getMonth()], value: Number((total / 1000000).toFixed(1)) });
        }
    } catch (e) {}
    return result;
}

export async function fetchUnpaidCommissions(limit = 3) {
    try {
        let q = supabase.from('reservations')
            .select('id, guest_name, commission_amount, created_at, hotels (name)')
            .eq('payment_status', 'UNPAID').order('created_at', { ascending: false });
        if (limit) q = q.limit(limit);
        const { data, error } = await q;
        if (error) throw error;
        return data || [];
    } catch (e) { return []; }
}

export async function countUnpaidCommissions() {
    try {
        const { count } = await supabase.from('reservations')
            .select('*', { count: 'exact', head: true }).eq('payment_status', 'UNPAID');
        return count || 0;
    } catch (e) { return 0; }
}

export async function fetchRecentActivity() {
    try {
        const { data } = await supabase.from('reservations')
            .select('id, guest_name, created_at, status, room_types (name)')
            .order('created_at', { ascending: false }).limit(3);
        return data || [];
    } catch (e) { return []; }
}

// ============ HOTELS ============
export async function fetchHotels() {
    try {
        const { data } = await supabase.from('hotels').select('*').order('created_at', { ascending: false });
        return data || [];
    } catch (e) { return []; }
}
export async function getDefaultOrganization() {
    try {
        const { data } = await supabase.from('organizations').select('*').limit(1);
        return (data && data.length) ? data[0] : null;
    } catch (e) { return null; }
}
export async function createHotel({ name, owner_phone, address }) {
    const org = await getDefaultOrganization();
    if (!org) throw new Error('Organisasi pusat tidak ditemukan.');
    const { data, error } = await supabase.from('hotels')
        .insert({ name: name.trim(), owner_phone: owner_phone?.trim() || null, address: address?.trim() || null, organization_id: org.id })
        .select().single();
    if (error) throw error;
    return data;
}

// ============ ROOM TYPES ============
export async function fetchRoomTypes() {
    try {
        const { data } = await supabase.from('room_types')
            .select('*, hotels(name)').order('created_at', { ascending: false });
        return data || [];
    } catch (e) { return []; }
}
export async function fetchRoomTypesByHotel(hotelId) {
    try {
        const { data } = await supabase.from('room_types')
            .select('id, name, total_rooms, base_price').eq('hotel_id', hotelId);
        return data || [];
    } catch (e) { return []; }
}
export async function createRoomType({ hotel_id, name, total_rooms, base_price }) {
    if (!hotel_id) throw new Error('Pilih hotel terlebih dahulu');
    if (!name || !name.trim()) throw new Error('Nama room type wajib diisi');
    if (!total_rooms || total_rooms < 1) throw new Error('Total rooms minimal 1');
    const { data, error } = await supabase.from('room_types').insert({
        hotel_id, name: name.trim(),
        total_rooms: parseInt(total_rooms),
        base_price: parseFloat(base_price) || 0
    }).select().single();
    if (error) {
        const enriched = new Error(error.message);
        enriched.code = error.code;
        throw enriched;
    }
    return data;
}
export async function deleteRoomType(id) {
    const { error } = await supabase.from('room_types').delete().eq('id', id);
    if (error) throw error;
    return true;
}

// ============ ANALYTICS ============
export async function fetchChannelPerformance() {
    try {
        const { data } = await supabase.from('reservations').select('total_price, channels(name)');
        const map = {};
        (data || []).forEach(r => {
            const name = r.channels?.name || 'Direct';
            map[name] = (map[name] || 0) + Number(r.total_price || 0);
        });
        return Object.entries(map).map(([channel, revenue]) => ({ channel, revenue: Number((revenue / 1000000).toFixed(2)) }))
            .sort((a, b) => b.revenue - a.revenue);
    } catch (e) { return []; }
}

export async function calculateKPI() {
    try {
        const cutoff = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
        const { data: reservations } = await supabase.from('reservations')
            .select('total_price, check_in, check_out, status')
            .gte('check_in', cutoff).neq('status', 'CANCELLED');
        const { data: rooms } = await supabase.from('room_types').select('total_rooms');
        const totalRooms = (rooms || []).reduce((s, r) => s + (r.total_rooms || 0), 0);
        const availNights = totalRooms * 30;
        const totalRev = (reservations || []).reduce((s, r) => s + Number(r.total_price || 0), 0);
        const roomNights = (reservations || []).reduce((s, r) => {
            if (!r.check_in || !r.check_out) return s;
            return s + Math.max(1, Math.ceil((new Date(r.check_out) - new Date(r.check_in)) / 86400000));
        }, 0);
        return {
            occupancy: availNights > 0 ? (roomNights / availNights * 100).toFixed(1) : '0.0',
            adr: roomNights > 0 ? totalRev / roomNights : 0,
            revpar: availNights > 0 ? totalRev / availNights : 0,
            totalRev, roomNights, totalRooms
        };
    } catch (e) { return { occupancy: '0.0', adr: 0, revpar: 0, totalRev: 0, roomNights: 0, totalRooms: 0 }; }
}

// ============ TEAMS ============
export async function fetchStaff() {
    try {
        const { data } = await supabase.from('staff').select('*, hotels(name)').order('created_at', { ascending: false });
        return data || [];
    } catch (e) { return []; }
}
export async function createStaff({ name, email, phone, role, hotel_id }) {
    const { data, error } = await supabase.from('staff').insert({
        name: name.trim(), email: email?.trim() || null, phone: phone?.trim() || null,
        role: role || 'staff', hotel_id: hotel_id || null
    }).select().single();
    if (error) throw error;
    return data;
}
export async function deleteStaff(id) {
    const { error } = await supabase.from('staff').delete().eq('id', id);
    if (error) throw error;
    return true;
}

// ============ REPORTS ============
export async function fetchFinancialReport({ startDate, endDate, hotelId } = {}) {
    try {
        let q = supabase.from('reservations')
            .select('*, hotels(name), channels(name), room_types(name)')
            .order('created_at', { ascending: false });
        if (startDate) q = q.gte('check_in', startDate);
        if (endDate) q = q.lte('check_in', endDate);
        if (hotelId) q = q.eq('hotel_id', hotelId);
        const { data, error } = await q;
        if (error) throw error;
        return data || [];
    } catch (e) { return []; }
}

// ============ SETTINGS ============
export async function updateCommission(pct) {
    const org = await getDefaultOrganization();
    if (!org) throw new Error('Organisasi pusat tidak ditemukan.');
    const { error } = await supabase.from('organizations').update({ commission_percentage: Number(pct) }).eq('id', org.id);
    if (error) throw error;
}
export async function fetchChannels() {
    try {
        const { data } = await supabase.from('channels').select('*').order('name');
        return data || [];
    } catch (e) { return []; }
}
export async function toggleChannel(id, active) {
    const { error } = await supabase.from('channels').update({ is_active: active }).eq('id', id);
    if (error) throw error;
}

// ============ FRONT DESK ============
export async function fetchArrivalsToday() {
    const today = new Date().toISOString().slice(0, 10);
    const { data } = await supabase.from('reservations')
        .select('*, room_types(name), rooms(room_number)')
        .eq('check_in', today).eq('status', 'CONFIRMED');
    return data || [];
}
export async function fetchInHouse() {
    const { data } = await supabase.from('reservations')
        .select('*, room_types(name), rooms(room_number)').eq('status', 'CHECKED_IN');
    return data || [];
}
export async function fetchDeparturesToday() {
    const today = new Date().toISOString().slice(0, 10);
    const { data } = await supabase.from('reservations')
        .select('*, room_types(name), rooms(room_number)')
        .eq('check_out', today).eq('status', 'CHECKED_IN');
    return data || [];
}
export async function checkInReservation(resId, roomId = null) {
    const update = { status: 'CHECKED_IN', checked_in_at: new Date().toISOString() };
    if (roomId) update.room_id = roomId;
    const { error } = await supabase.from('reservations').update(update).eq('id', resId);
    if (error) throw error;
    if (roomId) await supabase.from('rooms').update({ status: 'dirty' }).eq('id', roomId);
}
export async function checkOutReservation(resId) {
    const { data: res } = await supabase.from('reservations').select('room_id').eq('id', resId).single();
    const { error } = await supabase.from('reservations')
        .update({ status: 'CHECKED_OUT', checked_out_at: new Date().toISOString() }).eq('id', resId);
    if (error) throw error;
    if (res?.room_id) await supabase.from('rooms').update({ status: 'dirty' }).eq('id', res.room_id);
}
export async function fetchFolioTotal(resId) {
    const { data, error } = await supabase.rpc('get_folio_total', { p_reservation_id: resId });
    if (error) throw error;
    return data;
}

// ============ HOUSEKEEPING ============
export async function fetchRooms() {
    const { data } = await supabase.from('rooms')
        .select('*, hotels(name), room_types(name)').order('room_number');
    return data || [];
}
export async function updateRoomStatus(roomId, status) {
    const { error } = await supabase.rpc('update_room_status', { p_room_id: roomId, p_status: status });
    if (error) throw error;
}
export async function fetchMaintenanceLogs() {
    const { data } = await supabase.from('maintenance_logs')
        .select('*, rooms(room_number)').order('created_at', { ascending: false }).limit(20);
    return data || [];
}
export async function createRoom({ hotel_id, room_type_id, room_number, floor }) {
    if (!hotel_id) throw new Error('Pilih hotel');
    if (!room_number || !room_number.trim()) throw new Error('Room number wajib');
    
    // Auto-assign default room type jika tidak ada
    let finalRoomType = room_type_id;
    if (!finalRoomType) {
        const { data: defRt } = await supabase.rpc('ensure_default_room_type', { p_hotel_id: hotel_id });
        finalRoomType = defRt;
    }
    
    const { data, error } = await supabase.from('rooms').insert({
        hotel_id, room_type_id: finalRoomType,
        room_number: room_number.trim(), floor: parseInt(floor) || 1, status: 'clean'
    }).select().single();
    if (error) {
        const enriched = new Error(error.message);
        enriched.code = error.code;
        throw enriched;
    }
    return data;
}

// ============ POS ============
export async function fetchActiveReservations() {
    const { data } = await supabase.from('reservations')
        .select('id, guest_name, room_types(name)')
        .in('status', ['CONFIRMED', 'CHECKED_IN']).order('created_at', { ascending: false });
    return data || [];
}
export async function addFolioCharge({ reservation_id, category, description, quantity, unit_price }) {
    const { error } = await supabase.from('folio_charges').insert({
        reservation_id, category, description, quantity,
        unit_price, total_price: quantity * unit_price, created_by: 'POS'
    });
    if (error) throw error;
}
export async function fetchFolioCharges(resId) {
    const { data } = await supabase.from('folio_charges')
        .select('*').eq('reservation_id', resId).order('created_at', { ascending: false });
    return data || [];
}

// ============ OTA ============
export async function fetchOtaConnections() {
    const { data } = await supabase.from('ota_connections')
        .select('id, channel_id, hotel_id, connection_type, api_endpoint, is_active, last_sync, api_key_secret_id, channels(name), hotels(name)')
        .order('created_at', { ascending: false });
    return data || [];
}
export async function upsertOtaConnection({ channel_id, hotel_id, connection_type, api_endpoint, api_key }) {
    if (api_endpoint && !/^https?:\/\//i.test(api_endpoint)) throw new Error('Endpoint harus diawali http:// atau https://');
    const { data, error } = await supabase.from('ota_connections').upsert({
        channel_id, hotel_id, connection_type: connection_type || 'channel_manager',
        api_endpoint: api_endpoint || null, is_active: true
    }, { onConflict: 'channel_id,hotel_id' }).select('id').single();
    if (error) throw error;
    if (api_key && api_key.length >= 8 && data) {
        const { error: sErr } = await supabase.rpc('store_ota_secret', { p_connection_id: data.id, p_api_key: api_key });
        if (sErr) throw new Error('Gagal simpan API key: ' + sErr.message);
    }
    return data;
}
export async function toggleOtaConnection(id, active) {
    const { error } = await supabase.from('ota_connections').update({ is_active: active }).eq('id', id);
    if (error) throw error;
}

// ============ REALTIME ============
export function subscribeToReservations(cb) {
    return supabase.channel('res-rt').on('postgres_changes', { event: '*', schema: 'public', table: 'reservations' }, cb).subscribe();
}
export function subscribeToHotels(cb) {
    return supabase.channel('hot-rt').on('postgres_changes', { event: '*', schema: 'public', table: 'hotels' }, cb).subscribe();
}
export function subscribeToRooms(cb) {
    return supabase.channel('rooms-rt').on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, cb).subscribe();
}
