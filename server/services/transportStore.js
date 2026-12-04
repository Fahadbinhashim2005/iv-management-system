import crypto from 'node:crypto';
import { getProfileUsername } from '../../shared/username.js';
import {
  formatSeatLabel,
  getBerthForSeat,
  isValidCoachLabel,
  normalizeCoachLabel,
  parseSeatNumbersSpec,
} from '../../shared/transport.js';

export function isMissingTransportSchemaError(err) {
  const msg = String(err?.message || '');
  return (
    /transport_units/i.test(msg) ||
    /transport_mode|train_name|train_number|coach_number|bus_name|bus_number|transport_unit_id/i.test(msg)
  );
}

export function isMissingCoachesSchemaError(err) {
  const msg = String(err?.message || '');
  return (
    /transport_coaches|transport_seats|tracking_url|coach_id|seat_id|create_coach_with_seats|assign_transport_seat|auto_assign_transport_seats/i.test(
      msg
    ) ||
    (err?.code === '42P01' && /transport_/i.test(msg)) ||
    (err?.code === 'PGRST202' && /transport|coach/i.test(msg))
  );
}

function makeError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function createSupabaseTransportStore(sb) {
  if (!sb) {
    throw makeError(503, 'Server missing SUPABASE_SERVICE_ROLE_KEY.');
  }

  return {
    async getOverview(user) {
      const role = String(user?.role || 'student').toLowerCase();
      const isStaff = role === 'admin' || role === 'coordinator';

      const { data: unitsData, error: unitsErr } = await sb
        .from('transport_units')
        .select('*')
        .order('mode', { ascending: true })
        .order('created_at', { ascending: false });

      if (unitsErr) {
        if (isMissingTransportSchemaError(unitsErr)) {
          throw makeError(
            503,
            'Transport allocation SQL migration (12_transport_allocation.sql) has not been applied yet.'
          );
        }
        throw unitsErr;
      }

      const units = unitsData || [];

      let coaches = [];
      let coachesSchemaReady = true;
      const { data: coachesData, error: coachesErr } = await sb
        .from('transport_coaches')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('label', { ascending: true });

      if (coachesErr) {
        if (isMissingCoachesSchemaError(coachesErr)) {
          coachesSchemaReady = false;
        } else {
          throw coachesErr;
        }
      } else {
        coaches = coachesData || [];
      }

      if (!isStaff) {
        const { data: myAssignment, error: myErr } = await sb
          .from('trip_assignments')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();
        if (myErr) throw myErr;

        const publishedUnits = units.filter((u) => u.is_published === true);
        const publishedUnitIds = new Set(publishedUnits.map((u) => u.id));
        const visibleAssignment =
          myAssignment &&
          (!myAssignment.transport_unit_id || publishedUnitIds.has(myAssignment.transport_unit_id))
            ? myAssignment
            : null;

        const coachesByUnit = new Map();
        for (const c of coaches) {
          if (!coachesByUnit.has(c.unit_id)) coachesByUnit.set(c.unit_id, []);
          coachesByUnit.get(c.unit_id).push(c);
        }

        return {
          coachesSchemaReady,
          units: publishedUnits.map((u) => {
            const unitCoaches = coachesByUnit.get(u.id) || [];
            const totalSeats = unitCoaches.reduce((sum, c) => sum + (Number(c.seat_count) || 0), 0);
            return { ...u, coaches: unitCoaches, totalSeats };
          }),
          myAssignment: visibleAssignment,
          participants: [],
        };
      }

      const [{ data: profilesData, error: profErr }, { data: assignData, error: assignErr }] =
        await Promise.all([
          sb
            .from('profiles')
            .select('*')
            .in('role', ['student', 'coordinator'])
            .order('full_name', { ascending: true }),
          sb.from('trip_assignments').select('*'),
        ]);

      if (profErr) throw profErr;
      if (assignErr) throw assignErr;

      const assignMap = new Map((assignData || []).map((a) => [a.user_id, a]));
      const coachAllocatedMap = new Map();
      const unitAllocatedMap = new Map();
      for (const a of assignData || []) {
        if (a.coach_id) {
          coachAllocatedMap.set(a.coach_id, (coachAllocatedMap.get(a.coach_id) || 0) + 1);
        }
        if (a.transport_unit_id) {
          unitAllocatedMap.set(
            a.transport_unit_id,
            (unitAllocatedMap.get(a.transport_unit_id) || 0) + 1
          );
        }
      }

      const coachesByUnit = new Map();
      for (const c of coaches) {
        if (!coachesByUnit.has(c.unit_id)) coachesByUnit.set(c.unit_id, []);
        coachesByUnit.get(c.unit_id).push({
          ...c,
          allocatedCount: coachAllocatedMap.get(c.id) || 0,
        });
      }

      const enrichedUnits = units.map((u) => {
        const unitCoaches = coachesByUnit.get(u.id) || [];
        const totalSeats = unitCoaches.reduce((sum, c) => sum + (Number(c.seat_count) || 0), 0);
        return {
          ...u,
          coaches: unitCoaches,
          totalSeats,
          allocatedSeats: unitAllocatedMap.get(u.id) || 0,
        };
      });

      const participants = (profilesData || [])
        .filter((p) => {
          const status = String(p.approval_status || 'approved').toLowerCase();
          return status === 'approved' && p.is_active !== false;
        })
        .map((p) => {
          const username = getProfileUsername(p);
          return {
            id: p.id,
            username,
            full_name: p.full_name || p.name || username || 'Participant',
            role: String(p.role || 'student').toLowerCase(),
            roll_no: p.roll_no || '',
            department: p.department || '',
            batch: p.batch || '',
            phone: p.phone || '',
            gender: p.gender || '',
            assignment: assignMap.get(p.id) || null,
          };
        });

      return {
        coachesSchemaReady,
        units: enrichedUnits,
        myAssignment: assignMap.get(user.id) || null,
        participants,
      };
    },

    async createUnit({
      mode,
      name,
      number,
      departurePoint = null,
      departureTime = null,
      trackingUrl = null,
      notes = null,
      coaches = [],
      busSeatCount = null,
      createdBy = null,
    }) {
      const insertRow = {
        mode,
        name,
        number,
        departure_point: departurePoint,
        departure_time: departureTime,
        notes,
        created_by: createdBy,
      };
      if (trackingUrl) insertRow.tracking_url = trackingUrl;

      let { data: unit, error } = await sb
        .from('transport_units')
        .insert(insertRow)
        .select('*')
        .single();

      if (error && isMissingCoachesSchemaError(error) && !trackingUrl) {
        delete insertRow.tracking_url;
        ({ data: unit, error } = await sb
          .from('transport_units')
          .insert(insertRow)
          .select('*')
          .single());
      } else if (error && isMissingCoachesSchemaError(error) && trackingUrl) {
        throw makeError(503, 'Run database/20_transport_coaches_seats.sql in Supabase first.');
      }

      if (error) {
        if (isMissingTransportSchemaError(error)) {
          throw makeError(503, 'Run database/12_transport_allocation.sql in Supabase first.');
        }
        throw error;
      }

      const createdCoaches = [];
      try {
        if (mode === 'train' && Array.isArray(coaches) && coaches.length > 0) {
          for (let i = 0; i < coaches.length; i++) {
            const c = coaches[i];
            const created = await this.createCoach(unit.id, {
              label: c.label,
              coachClass: c.coachClass || null,
              seatCount: Number(c.seatCount),
              seatNumbers: c.seatNumbers || null,
              useBerths: Boolean(c.useBerths),
              sortOrder: i + 1,
            });
            createdCoaches.push(created);
          }
        } else if (mode === 'bus' && busSeatCount) {
          const created = await this.createCoach(unit.id, {
            label: 'BUS',
            coachClass: null,
            seatCount: Number(busSeatCount),
            useBerths: false,
            sortOrder: 1,
          });
          createdCoaches.push(created);
        }
      } catch (coachErr) {
        // Roll back unit if initial coach creation fails so we don't leave partial state
        await sb.from('transport_units').delete().eq('id', unit.id);
        throw coachErr;
      }

      return { ...unit, coaches: createdCoaches };
    },

    async updateUnit(unitId, updates) {
      const { data: existing, error: fetchErr } = await sb
        .from('transport_units')
        .select('*')
        .eq('id', unitId)
        .maybeSingle();

      if (fetchErr) throw fetchErr;
      if (!existing) throw makeError(404, 'Transport unit not found.');

      let { data: updated, error: updErr } = await sb
        .from('transport_units')
        .update(updates)
        .eq('id', unitId)
        .select('*')
        .single();

      if (updErr && isMissingCoachesSchemaError(updErr) && 'tracking_url' in updates) {
        throw makeError(503, 'Run database/20_transport_coaches_seats.sql in Supabase first.');
      }
      if (updErr) throw updErr;

      if (updates.name || updates.number) {
        const syncPatch =
          updated.mode === 'train'
            ? {
                train_name: updated.name,
                train_number: updated.number,
                bus_no: updated.number,
              }
            : {
                bus_name: updated.name,
                bus_number: updated.number,
                bus_no: updated.number,
              };
        await sb
          .from('trip_assignments')
          .update(syncPatch)
          .eq('transport_unit_id', updated.id);
      }

      return updated;
    },

    async deleteUnit(unitId) {
      await sb
        .from('trip_assignments')
        .update({
          transport_unit_id: null,
          transport_mode: null,
          train_name: null,
          train_number: null,
          coach_number: null,
          coach_id: null,
          seat_id: null,
          berth: null,
          bus_name: null,
          bus_number: null,
          bus_no: null,
          seat_no: null,
        })
        .eq('transport_unit_id', unitId);

      const { error } = await sb.from('transport_units').delete().eq('id', unitId);
      if (error) throw error;
    },

    async getUnitCoachesWithSeats(unitId, callerRole) {
      const { data: unit, error: unitErr } = await sb
        .from('transport_units')
        .select('*')
        .eq('id', unitId)
        .maybeSingle();
      if (unitErr) throw unitErr;
      if (!unit) throw makeError(404, 'Transport unit not found.');

      const { data: coachesData, error: coachErr } = await sb
        .from('transport_coaches')
        .select('*')
        .eq('unit_id', unitId)
        .order('sort_order', { ascending: true })
        .order('label', { ascending: true });

      if (coachErr) {
        if (isMissingCoachesSchemaError(coachErr)) {
          throw makeError(503, 'Run database/20_transport_coaches_seats.sql in Supabase first.');
        }
        throw coachErr;
      }

      const coaches = coachesData || [];
      if (coaches.length === 0) {
        return { unit, coaches: [] };
      }

      const coachIds = coaches.map((c) => c.id);
      const { data: seatsData, error: seatErr } = await sb
        .from('transport_seats')
        .select('*')
        .in('coach_id', coachIds)
        .order('seat_number', { ascending: true });
      if (seatErr) throw seatErr;

      const { data: assignmentsData, error: assignErr } = await sb
        .from('trip_assignments')
        .select('user_id, seat_id, coach_id')
        .in('coach_id', coachIds);
      if (assignErr) throw assignErr;

      const isStaff = callerRole === 'admin' || callerRole === 'coordinator';
      const holderBySeatId = new Map();
      const holderIds = [];
      for (const a of assignmentsData || []) {
        if (a.seat_id) {
          holderBySeatId.set(a.seat_id, a.user_id);
          holderIds.push(a.user_id);
        }
      }

      const profileById = new Map();
      if (isStaff && holderIds.length > 0) {
        const { data: profs } = await sb
          .from('profiles')
          .select('id, full_name, roll_no, role, username')
          .in('id', holderIds);
        for (const p of profs || []) {
          profileById.set(p.id, {
            userId: p.id,
            fullName: p.full_name || p.username || 'Participant',
            rollNo: p.roll_no || '',
            role: p.role,
          });
        }
      }

      const seatsByCoach = new Map();
      for (const s of seatsData || []) {
        if (!seatsByCoach.has(s.coach_id)) seatsByCoach.set(s.coach_id, []);
        const holderUserId = holderBySeatId.get(s.id) || null;
        seatsByCoach.get(s.coach_id).push({
          ...s,
          isOccupied: Boolean(holderUserId),
          occupant: holderUserId && isStaff ? profileById.get(holderUserId) || { userId: holderUserId } : null,
        });
      }

      return {
        unit,
        coaches: coaches.map((c) => {
          const seats = seatsByCoach.get(c.id) || [];
          const allocatedCount = seats.filter((s) => s.isOccupied).length;
          return {
            ...c,
            allocatedCount,
            seats,
          };
        }),
      };
    },

    async createCoach(
      unitId,
      { label, coachClass = null, seatCount, seatNumbers = null, useBerths = false, sortOrder = null }
    ) {
      const cleanLabel = normalizeCoachLabel(label);
      if (!isValidCoachLabel(cleanLabel)) {
        throw makeError(400, 'Coach number must be alphanumeric (e.g. S1, B2, A1).');
      }

      let explicitSeats = null;
      if (Array.isArray(seatNumbers) && seatNumbers.length > 0) {
        explicitSeats = Array.from(
          new Set(seatNumbers.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 200))
        ).sort((a, b) => a - b);
        if (explicitSeats.length === 0 || explicitSeats.length > 200) {
          throw makeError(400, 'Explicit seat numbers must contain 1 to 200 valid seats.');
        }
      } else if (typeof seatNumbers === 'string' && seatNumbers.trim()) {
        const parsed = parseSeatNumbersSpec(seatNumbers);
        if (!parsed.valid) throw makeError(400, parsed.error);
        explicitSeats = parsed.seats;
      }

      const count = explicitSeats ? explicitSeats.length : Number(seatCount);
      if (!Number.isInteger(count) || count < 1 || count > 200) {
        throw makeError(400, 'Seat count must be an integer between 1 and 200.');
      }

      const { data, error } = await sb.rpc('create_coach_with_seats', {
        p_unit_id: unitId,
        p_label: cleanLabel,
        p_coach_class: coachClass ? String(coachClass).trim().toUpperCase().slice(0, 20) : null,
        p_seat_count: count,
        p_use_berths: Boolean(useBerths),
        p_sort_order: sortOrder,
        ...(explicitSeats ? { p_seat_numbers: explicitSeats } : {}),
      });

      if (error) {
        if (error.code === '23505' || /duplicate key/i.test(error.message || '')) {
          throw makeError(409, `Coach "${cleanLabel}" already exists on this unit.`);
        }
        if (isMissingCoachesSchemaError(error)) {
          throw makeError(503, 'Run database/20_transport_coaches_seats.sql in Supabase first.');
        }
        throw makeError(400, error.message || 'Failed to create coach.');
      }

      return data;
    },

    async bulkCreateCoaches(unitId, { prefix, count, seatCount, coachClass = null, useBerths = false, startIndex = 1 }) {
      const cleanPrefix = normalizeCoachLabel(prefix);
      if (!isValidCoachLabel(cleanPrefix)) {
        throw makeError(400, 'Coach prefix must be alphanumeric (e.g. S, B, A).');
      }
      const numCoaches = Number(count);
      if (!Number.isInteger(numCoaches) || numCoaches < 1 || numCoaches > 20) {
        throw makeError(400, 'Coach count must be between 1 and 20.');
      }
      const start = Number(startIndex);
      if (!Number.isInteger(start) || start < 0 || start > 100) {
        throw makeError(400, 'Start number must be between 0 and 100.');
      }

      const labels = [];
      for (let i = 0; i < numCoaches; i++) {
        const lbl = `${cleanPrefix}${start + i}`;
        if (!isValidCoachLabel(lbl)) {
          throw makeError(400, `Generated coach number "${lbl}" exceeds 20 alphanumeric characters.`);
        }
        labels.push(lbl);
      }

      const { data: existing, error: exErr } = await sb
        .from('transport_coaches')
        .select('label')
        .eq('unit_id', unitId)
        .in('label', labels);
      if (exErr) {
        if (isMissingCoachesSchemaError(exErr)) {
          throw makeError(503, 'Run database/20_transport_coaches_seats.sql in Supabase first.');
        }
        throw exErr;
      }
      if (existing && existing.length > 0) {
        throw makeError(
          409,
          `Coach(es) already exist: ${existing.map((c) => c.label).join(', ')}.`
        );
      }

      const created = [];
      for (const lbl of labels) {
        const row = await this.createCoach(unitId, {
          label: lbl,
          coachClass,
          seatCount,
          useBerths,
        });
        created.push(row);
      }
      return created;
    },

    async updateCoach(coachId, { label, coachClass, seatCount, useBerths }) {
      const { data: coach, error: fetchErr } = await sb
        .from('transport_coaches')
        .select('*')
        .eq('id', coachId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!coach) throw makeError(404, 'Coach not found.');

      const updates = {};
      if (label !== undefined) {
        const cleanLabel = normalizeCoachLabel(label);
        if (!isValidCoachLabel(cleanLabel)) {
          throw makeError(400, 'Coach number must be alphanumeric (e.g. S1, B2, A1).');
        }
        updates.label = cleanLabel;
      }
      if (coachClass !== undefined) {
        updates.coach_class = coachClass
          ? String(coachClass).trim().toUpperCase().slice(0, 20)
          : null;
      }

      if (seatCount !== undefined) {
        const nextCount = Number(seatCount);
        if (!Number.isInteger(nextCount) || nextCount < 1 || nextCount > 200) {
          throw makeError(400, 'Seat count must be an integer between 1 and 200.');
        }
        if (nextCount < coach.seat_count) {
          const { data: seats } = await sb
            .from('transport_seats')
            .select('id, seat_number')
            .eq('coach_id', coachId)
            .gt('seat_number', nextCount);

          const excessIds = (seats || []).map((s) => s.id);
          if (excessIds.length > 0) {
            const { data: occupied } = await sb
              .from('trip_assignments')
              .select('seat_id, seat_no')
              .in('seat_id', excessIds);
            if (occupied && occupied.length > 0) {
              throw makeError(
                400,
                `Cannot reduce seat count to ${nextCount} because ${occupied.length} seat(s) above #${nextCount} are already allocated.`
              );
            }
            const { error: delSeatErr } = await sb
              .from('transport_seats')
              .delete()
              .in('id', excessIds);
            if (delSeatErr) throw delSeatErr;
          }
        } else if (nextCount > coach.seat_count) {
          const { data: existingSample } = await sb
            .from('transport_seats')
            .select('berth')
            .eq('coach_id', coachId)
            .not('berth', 'is', null)
            .limit(1);
          const applyBerths =
            useBerths !== undefined ? Boolean(useBerths) : Boolean(existingSample?.length);
          const newSeats = [];
          for (let n = coach.seat_count + 1; n <= nextCount; n++) {
            newSeats.push({
              coach_id: coachId,
              seat_number: n,
              berth: getBerthForSeat(n, applyBerths),
            });
          }
          if (newSeats.length > 0) {
            const { error: insErr } = await sb.from('transport_seats').insert(newSeats);
            if (insErr) throw insErr;
          }
        }
        updates.seat_count = nextCount;
      }

      if (Object.keys(updates).length === 0) {
        throw makeError(400, 'No coach fields provided to update.');
      }

      const { data: updated, error: updErr } = await sb
        .from('transport_coaches')
        .update(updates)
        .eq('id', coachId)
        .select('*')
        .single();

      if (updErr) {
        if (updErr.code === '23505' || /duplicate key/i.test(updErr.message || '')) {
          throw makeError(409, `Coach "${updates.label}" already exists on this unit.`);
        }
        throw updErr;
      }

      if (updates.label && updates.label !== coach.label) {
        await sb
          .from('trip_assignments')
          .update({ coach_number: updates.label })
          .eq('coach_id', coachId);
      }

      return updated;
    },

    async deleteCoach(coachId) {
      const { data: coach, error: fetchErr } = await sb
        .from('transport_coaches')
        .select('*')
        .eq('id', coachId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!coach) throw makeError(404, 'Coach not found.');

      await sb
        .from('trip_assignments')
        .update({
          transport_unit_id: null,
          transport_mode: null,
          train_name: null,
          train_number: null,
          coach_number: null,
          coach_id: null,
          seat_id: null,
          berth: null,
          bus_name: null,
          bus_number: null,
          bus_no: null,
          seat_no: null,
        })
        .eq('coach_id', coachId);

      const { error: delErr } = await sb.from('transport_coaches').delete().eq('id', coachId);
      if (delErr) throw delErr;
      return { deletedCoach: coach };
    },

    async assignSeat({ userId, seatId, allocatedBy, pnr = null, boardingPoint = null }) {
      const { data, error } = await sb.rpc('assign_transport_seat', {
        p_user_id: userId,
        p_seat_id: seatId,
        p_allocated_by: allocatedBy || null,
        p_pnr: pnr ? String(pnr).trim().slice(0, 30) : null,
        p_boarding_point: boardingPoint ? String(boardingPoint).trim().slice(0, 200) : null,
      });

      if (error) {
        if (
          error.code === '23505' ||
          /seat already taken|unique/i.test(error.message || '')
        ) {
          throw makeError(409, 'Seat already taken');
        }
        if (isMissingCoachesSchemaError(error)) {
          throw makeError(503, 'Run database/20_transport_coaches_seats.sql in Supabase first.');
        }
        throw makeError(400, error.message || 'Failed to assign seat.');
      }

      return data;
    },

    async autoAssignSeats({ unitId, coachId = null, userIds, allocatedBy }) {
      const { data: unit, error: unitErr } = await sb
        .from('transport_units')
        .select('*')
        .eq('id', unitId)
        .maybeSingle();
      if (unitErr) throw unitErr;
      if (!unit) throw makeError(404, 'Transport unit not found.');

      const { count: coachCount, error: ccErr } = await sb
        .from('transport_coaches')
        .select('id', { count: 'exact', head: true })
        .eq('unit_id', unitId);
      if (ccErr) {
        if (isMissingCoachesSchemaError(ccErr)) {
          throw makeError(503, 'Run database/20_transport_coaches_seats.sql in Supabase first.');
        }
        throw ccErr;
      }
      if (!coachCount) {
        throw makeError(400, 'Add coaches first.');
      }

      const { data, error } = await sb.rpc('auto_assign_transport_seats', {
        p_unit_id: unitId,
        p_user_ids: userIds,
        p_coach_id: coachId || null,
        p_allocated_by: allocatedBy || null,
      });

      if (error) {
        if (/not enough available seats/i.test(error.message || '')) {
          throw makeError(409, error.message);
        }
        throw makeError(400, error.message || 'Auto-assign failed.');
      }

      return data || [];
    },

    async legacyAssign(upsertRows, unitIds) {
      const unitMap = new Map();
      if (unitIds.length > 0) {
        const { data: unitRows, error: unitErr } = await sb
          .from('transport_units')
          .select('*')
          .in('id', unitIds);
        if (unitErr) throw unitErr;
        (unitRows || []).forEach((u) => unitMap.set(u.id, u));
      }

      const finalRows = upsertRows(unitMap);
      const { data: saved, error: upsertErr } = await sb
        .from('trip_assignments')
        .upsert(finalRows, { onConflict: 'user_id' })
        .select('*');

      if (upsertErr) {
        if (isMissingTransportSchemaError(upsertErr)) {
          throw makeError(503, 'Run database/12_transport_allocation.sql in Supabase first.');
        }
        throw upsertErr;
      }

      return saved || [];
    },

    async clearAssignment(userId) {
      let { error } = await sb
        .from('trip_assignments')
        .update({
          transport_unit_id: null,
          transport_mode: null,
          train_name: null,
          train_number: null,
          coach_number: null,
          coach_id: null,
          seat_id: null,
          berth: null,
          pnr: null,
          boarding_point: null,
          bus_name: null,
          bus_number: null,
          bus_no: null,
          seat_no: null,
        })
        .eq('user_id', userId);

      if (error && isMissingCoachesSchemaError(error)) {
        ({ error } = await sb
          .from('trip_assignments')
          .update({
            transport_unit_id: null,
            transport_mode: null,
            train_name: null,
            train_number: null,
            coach_number: null,
            bus_name: null,
            bus_number: null,
            bus_no: null,
            seat_no: null,
          })
          .eq('user_id', userId));
      }

      if (error) throw error;
    },

    async logAudit(actorId, action, details) {
      try {
        await sb.from('audit_logs').insert({
          actor_id: actorId || null,
          action,
          resource_type: 'trip_assignments',
          details,
        });
      } catch {
        // Non-blocking audit log
      }
    },
  };
}

/**
 * In-memory transport store for automated Node tests (mirrors Supabase constraints & RPC semantics).
 */
export function createMemoryTransportStore(initialProfiles = []) {
  const units = new Map();
  const coaches = new Map();
  const seats = new Map();
  const assignments = new Map(); // user_id -> assignment
  const profiles = new Map(initialProfiles.map((p) => [p.id, p]));

  return {
    profiles,
    units,
    coaches,
    seats,
    assignments,

    async getOverview(user) {
      const role = String(user?.role || 'student').toLowerCase();
      const isStaff = role === 'admin' || role === 'coordinator';
      const unitList = Array.from(units.values());
      const coachList = Array.from(coaches.values());

      if (!isStaff) {
        const publishedUnits = unitList.filter((u) => u.is_published === true);
        const publishedIds = new Set(publishedUnits.map((u) => u.id));
        const rawAssign = assignments.get(user.id) || null;
        const visibleAssign =
          rawAssign && (!rawAssign.transport_unit_id || publishedIds.has(rawAssign.transport_unit_id))
            ? rawAssign
            : null;
        return {
          coachesSchemaReady: true,
          units: publishedUnits.map((u) => {
            const unitCoaches = coachList
              .filter((c) => c.unit_id === u.id)
              .sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label));
            const totalSeats = unitCoaches.reduce((s, c) => s + c.seat_count, 0);
            return { ...u, coaches: unitCoaches, totalSeats };
          }),
          myAssignment: visibleAssign,
          participants: [],
        };
      }

      const enrichedUnits = unitList.map((u) => {
        const unitCoaches = coachList
          .filter((c) => c.unit_id === u.id)
          .sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label))
          .map((c) => ({
            ...c,
            allocatedCount: Array.from(assignments.values()).filter((a) => a.coach_id === c.id)
              .length,
          }));
        const totalSeats = unitCoaches.reduce((s, c) => s + c.seat_count, 0);
        const allocatedSeats = Array.from(assignments.values()).filter(
          (a) => a.transport_unit_id === u.id
        ).length;
        return { ...u, coaches: unitCoaches, totalSeats, allocatedSeats };
      });

      const participants = Array.from(profiles.values())
        .filter((p) => ['student', 'coordinator'].includes(String(p.role).toLowerCase()))
        .map((p) => ({
          ...p,
          assignment: assignments.get(p.id) || null,
        }));

      return {
        coachesSchemaReady: true,
        units: enrichedUnits,
        myAssignment: assignments.get(user.id) || null,
        participants,
      };
    },

    async createUnit({
      mode,
      name,
      number,
      departurePoint = null,
      departureTime = null,
      trackingUrl = null,
      notes = null,
      coaches: initCoaches = [],
      busSeatCount = null,
      createdBy = null,
    }) {
      const id = crypto.randomUUID();
      const unit = {
        id,
        mode,
        name,
        number,
        departure_point: departurePoint,
        departure_time: departureTime,
        tracking_url: trackingUrl,
        is_published: false,
        notes,
        created_by: createdBy,
        created_at: new Date().toISOString(),
      };
      units.set(id, unit);

      const createdCoaches = [];
      try {
        if (mode === 'train' && Array.isArray(initCoaches)) {
          for (let i = 0; i < initCoaches.length; i++) {
            const c = initCoaches[i];
            createdCoaches.push(
              await this.createCoach(id, {
                label: c.label,
                coachClass: c.coachClass || null,
                seatCount: Number(c.seatCount),
                seatNumbers: c.seatNumbers || null,
                useBerths: Boolean(c.useBerths),
                sortOrder: i + 1,
              })
            );
          }
        } else if (mode === 'bus' && busSeatCount) {
          createdCoaches.push(
            await this.createCoach(id, {
              label: 'BUS',
              coachClass: null,
              seatCount: Number(busSeatCount),
              useBerths: false,
              sortOrder: 1,
            })
          );
        }
      } catch (err) {
        await this.deleteUnit(id);
        throw err;
      }

      return { ...unit, coaches: createdCoaches };
    },

    async updateUnit(unitId, updates) {
      const existing = units.get(unitId);
      if (!existing) throw makeError(404, 'Transport unit not found.');
      const updated = { ...existing, ...updates };
      units.set(unitId, updated);
      for (const [uid, a] of assignments.entries()) {
        if (a.transport_unit_id === unitId) {
          assignments.set(uid, {
            ...a,
            ...(updated.mode === 'train'
              ? { train_name: updated.name, train_number: updated.number, bus_no: updated.number }
              : { bus_name: updated.name, bus_number: updated.number, bus_no: updated.number }),
          });
        }
      }
      return updated;
    },

    async deleteUnit(unitId) {
      for (const [uid, a] of assignments.entries()) {
        if (a.transport_unit_id === unitId) {
          assignments.delete(uid);
        }
      }
      for (const [cid, c] of coaches.entries()) {
        if (c.unit_id === unitId) {
          for (const [sid, s] of seats.entries()) {
            if (s.coach_id === cid) seats.delete(sid);
          }
          coaches.delete(cid);
        }
      }
      units.delete(unitId);
    },

    async getUnitCoachesWithSeats(unitId, callerRole) {
      const unit = units.get(unitId);
      if (!unit) throw makeError(404, 'Transport unit not found.');
      const isStaff = callerRole === 'admin' || callerRole === 'coordinator';
      const unitCoaches = Array.from(coaches.values())
        .filter((c) => c.unit_id === unitId)
        .sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label));

      const holderBySeatId = new Map();
      for (const a of assignments.values()) {
        if (a.seat_id) holderBySeatId.set(a.seat_id, a.user_id);
      }

      return {
        unit,
        coaches: unitCoaches.map((c) => {
          const coachSeats = Array.from(seats.values())
            .filter((s) => s.coach_id === c.id)
            .sort((a, b) => a.seat_number - b.seat_number)
            .map((s) => {
              const holderId = holderBySeatId.get(s.id) || null;
              const p = holderId ? profiles.get(holderId) : null;
              return {
                ...s,
                isOccupied: Boolean(holderId),
                occupant:
                  holderId && isStaff
                    ? {
                        userId: holderId,
                        fullName: p?.full_name || 'Participant',
                        rollNo: p?.roll_no || '',
                        role: p?.role || 'student',
                      }
                    : null,
              };
            });
          return {
            ...c,
            allocatedCount: coachSeats.filter((s) => s.isOccupied).length,
            seats: coachSeats,
          };
        }),
      };
    },

    async createCoach(
      unitId,
      { label, coachClass = null, seatCount, seatNumbers = null, useBerths = false, sortOrder = null }
    ) {
      if (!units.has(unitId)) throw makeError(404, 'Transport unit not found.');
      const cleanLabel = normalizeCoachLabel(label);
      if (!isValidCoachLabel(cleanLabel)) {
        throw makeError(400, 'Coach number must be alphanumeric (e.g. S1, B2, A1).');
      }

      let seatNumsToCreate = null;
      if (Array.isArray(seatNumbers) && seatNumbers.length > 0) {
        seatNumsToCreate = Array.from(
          new Set(seatNumbers.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 200))
        ).sort((a, b) => a - b);
        if (seatNumsToCreate.length === 0 || seatNumsToCreate.length > 200) {
          throw makeError(400, 'Explicit seat numbers must contain 1 to 200 valid seats.');
        }
      } else if (typeof seatNumbers === 'string' && seatNumbers.trim()) {
        const parsed = parseSeatNumbersSpec(seatNumbers);
        if (!parsed.valid) throw makeError(400, parsed.error);
        seatNumsToCreate = parsed.seats;
      }

      const count = seatNumsToCreate ? seatNumsToCreate.length : Number(seatCount);
      if (!Number.isInteger(count) || count < 1 || count > 200) {
        throw makeError(400, 'Seat count must be an integer between 1 and 200.');
      }
      if (!seatNumsToCreate) {
        seatNumsToCreate = Array.from({ length: count }, (_, idx) => idx + 1);
      }

      const existing = Array.from(coaches.values()).find(
        (c) => c.unit_id === unitId && c.label === cleanLabel
      );
      if (existing) {
        throw makeError(409, `Coach "${cleanLabel}" already exists on this unit.`);
      }
      const maxSort = Array.from(coaches.values())
        .filter((c) => c.unit_id === unitId)
        .reduce((m, c) => Math.max(m, c.sort_order), 0);
      const coachId = crypto.randomUUID();
      const coach = {
        id: coachId,
        unit_id: unitId,
        label: cleanLabel,
        coach_class: coachClass ? String(coachClass).trim().toUpperCase() : null,
        seat_count: count,
        sort_order: sortOrder ?? maxSort + 1,
      };
      coaches.set(coachId, coach);
      for (const n of seatNumsToCreate) {
        const sid = crypto.randomUUID();
        seats.set(sid, {
          id: sid,
          coach_id: coachId,
          seat_number: n,
          berth: getBerthForSeat(n, Boolean(useBerths)),
        });
      }
      return coach;
    },

    async bulkCreateCoaches(unitId, { prefix, count, seatCount, coachClass = null, useBerths = false, startIndex = 1 }) {
      const cleanPrefix = normalizeCoachLabel(prefix);
      if (!isValidCoachLabel(cleanPrefix)) {
        throw makeError(400, 'Coach prefix must be alphanumeric.');
      }
      const nCount = Number(count);
      const start = Number(startIndex);
      const labels = Array.from({ length: nCount }, (_, i) => `${cleanPrefix}${start + i}`);
      for (const lbl of labels) {
        const dup = Array.from(coaches.values()).find(
          (c) => c.unit_id === unitId && c.label === lbl
        );
        if (dup) throw makeError(409, `Coach "${lbl}" already exists on this unit.`);
      }
      const created = [];
      for (const lbl of labels) {
        created.push(await this.createCoach(unitId, { label: lbl, coachClass, seatCount, useBerths }));
      }
      return created;
    },

    async updateCoach(coachId, { label, coachClass, seatCount, useBerths }) {
      const coach = coaches.get(coachId);
      if (!coach) throw makeError(404, 'Coach not found.');

      let nextLabel = coach.label;
      if (label !== undefined) {
        nextLabel = normalizeCoachLabel(label);
        if (!isValidCoachLabel(nextLabel)) {
          throw makeError(400, 'Coach number must be alphanumeric.');
        }
        const dup = Array.from(coaches.values()).find(
          (c) => c.unit_id === coach.unit_id && c.id !== coachId && c.label === nextLabel
        );
        if (dup) throw makeError(409, `Coach "${nextLabel}" already exists on this unit.`);
      }

      let nextCount = coach.seat_count;
      if (seatCount !== undefined) {
        nextCount = Number(seatCount);
        if (!Number.isInteger(nextCount) || nextCount < 1 || nextCount > 200) {
          throw makeError(400, 'Seat count must be an integer between 1 and 200.');
        }
        if (nextCount < coach.seat_count) {
          const excessSeats = Array.from(seats.values()).filter(
            (s) => s.coach_id === coachId && s.seat_number > nextCount
          );
          const occupiedExcess = excessSeats.filter((s) =>
            Array.from(assignments.values()).some((a) => a.seat_id === s.id)
          );
          if (occupiedExcess.length > 0) {
            throw makeError(
              400,
              `Cannot reduce seat count to ${nextCount} because seat(s) above #${nextCount} are already allocated.`
            );
          }
          excessSeats.forEach((s) => seats.delete(s.id));
        } else if (nextCount > coach.seat_count) {
          const hasBerths =
            useBerths !== undefined
              ? Boolean(useBerths)
              : Array.from(seats.values()).some((s) => s.coach_id === coachId && s.berth);
          for (let n = coach.seat_count + 1; n <= nextCount; n++) {
            const sid = crypto.randomUUID();
            seats.set(sid, {
              id: sid,
              coach_id: coachId,
              seat_number: n,
              berth: getBerthForSeat(n, hasBerths),
            });
          }
        }
      }

      const updated = {
        ...coach,
        label: nextLabel,
        coach_class:
          coachClass !== undefined
            ? coachClass
              ? String(coachClass).trim().toUpperCase()
              : null
            : coach.coach_class,
        seat_count: nextCount,
      };
      coaches.set(coachId, updated);
      if (nextLabel !== coach.label) {
        for (const [uid, a] of assignments.entries()) {
          if (a.coach_id === coachId) {
            assignments.set(uid, { ...a, coach_number: nextLabel });
          }
        }
      }
      return updated;
    },

    async deleteCoach(coachId) {
      const coach = coaches.get(coachId);
      if (!coach) throw makeError(404, 'Coach not found.');
      for (const [uid, a] of assignments.entries()) {
        if (a.coach_id === coachId) assignments.delete(uid);
      }
      for (const [sid, s] of seats.entries()) {
        if (s.coach_id === coachId) seats.delete(sid);
      }
      coaches.delete(coachId);
      return { deletedCoach: coach };
    },

    async assignSeat({ userId, seatId, pnr = null, boardingPoint = null }) {
      const seat = seats.get(seatId);
      if (!seat) throw makeError(400, 'Seat not found.');
      const coach = coaches.get(seat.coach_id);
      const unit = units.get(coach.unit_id);
      for (const [uid, a] of assignments.entries()) {
        if (a.seat_id === seatId && uid !== userId) {
          throw makeError(409, 'Seat already taken');
        }
      }
      const existing = assignments.get(userId);
      const row = {
        user_id: userId,
        transport_unit_id: unit.id,
        transport_mode: unit.mode,
        train_name: unit.mode === 'train' ? unit.name : null,
        train_number: unit.mode === 'train' ? unit.number : null,
        coach_number: unit.mode === 'train' ? coach.label : null,
        coach_id: coach.id,
        seat_id: seat.id,
        berth: seat.berth,
        pnr: pnr !== null ? (String(pnr).trim() || null) : (existing?.pnr || null),
        boarding_point:
          boardingPoint !== null
            ? (String(boardingPoint).trim() || null)
            : (existing?.boarding_point || null),
        bus_name: unit.mode === 'bus' ? unit.name : null,
        bus_number: unit.mode === 'bus' ? unit.number : null,
        bus_no: unit.number,
        seat_no: formatSeatLabel(seat.seat_number, seat.berth),
      };
      assignments.set(userId, row);
      return row;
    },

    async autoAssignSeats({ unitId, coachId = null, userIds }) {
      const unit = units.get(unitId);
      if (!unit) throw makeError(404, 'Transport unit not found.');
      const unitCoaches = Array.from(coaches.values())
        .filter((c) => c.unit_id === unitId && (!coachId || c.id === coachId))
        .sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label));
      if (unitCoaches.length === 0) {
        throw makeError(400, 'Add coaches first.');
      }

      // Free target users' seats first
      const userSet = new Set(userIds);
      const takenSeatIds = new Set(
        Array.from(assignments.values())
          .filter((a) => a.seat_id && !userSet.has(a.user_id))
          .map((a) => a.seat_id)
      );

      const freeSeats = [];
      for (const c of unitCoaches) {
        const cSeats = Array.from(seats.values())
          .filter((s) => s.coach_id === c.id && !takenSeatIds.has(s.id))
          .sort((a, b) => a.seat_number - b.seat_number);
        freeSeats.push(...cSeats);
      }

      if (freeSeats.length < userIds.length) {
        throw makeError(
          409,
          `Not enough available seats (${freeSeats.length} available, ${userIds.length} needed).`
        );
      }

      const assigned = [];
      for (let i = 0; i < userIds.length; i++) {
        assigned.push(await this.assignSeat({ userId: userIds[i], seatId: freeSeats[i].id }));
      }
      return assigned;
    },

    async legacyAssign(upsertRows) {
      const rows = upsertRows(units);
      for (const r of rows) {
        assignments.set(r.user_id, r);
      }
      return rows;
    },

    async clearAssignment(userId) {
      assignments.delete(userId);
    },

    async logAudit() {},
  };
}
