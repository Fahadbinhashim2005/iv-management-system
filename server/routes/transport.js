import { Router } from 'express';
import { requireAuth, requireRole, supabaseAdmin } from '../middleware/auth.js';
import { getProfileUsername } from '../../shared/username.js';

const router = Router();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_MODES = ['train', 'bus'];

function isValidUuid(val) {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

function getDbClient() {
  if (!supabaseAdmin) {
    const err = new Error('Server missing SUPABASE_SERVICE_ROLE_KEY.');
    err.statusCode = 503;
    throw err;
  }
  return supabaseAdmin;
}

function isMissingTransportSchemaError(err) {
  const msg = String(err?.message || '');
  return (
    /transport_units/i.test(msg) ||
    /transport_mode|train_name|train_number|coach_number|bus_name|bus_number|transport_unit_id/i.test(msg)
  );
}

router.use(requireAuth);

/**
 * GET /api/transport/overview
 * - Students: returns active transport units + their own assignment.
 * - Coordinators / Admins: returns transport units + full approved student & coordinator roster joined with assignments.
 */
router.get('/overview', async (req, res) => {
  try {
    const sb = getDbClient();
    const role = String(req.user?.role || 'student').toLowerCase();
    const isStaff = role === 'admin' || role === 'coordinator';

    const { data: unitsData, error: unitsErr } = await sb
      .from('transport_units')
      .select('*')
      .order('mode', { ascending: true })
      .order('created_at', { ascending: false });

    if (unitsErr) {
      if (isMissingTransportSchemaError(unitsErr)) {
        return res.status(503).json({
          ok: false,
          error: 'Transport allocation SQL migration (12_transport_allocation.sql) has not been applied yet.',
        });
      }
      throw unitsErr;
    }

    const units = unitsData || [];

    if (!isStaff) {
      const { data: myAssignment, error: myErr } = await sb
        .from('trip_assignments')
        .select('*')
        .eq('user_id', req.user.id)
        .maybeSingle();
      if (myErr) throw myErr;

      return res.json({
        ok: true,
        data: {
          units,
          myAssignment: myAssignment || null,
          participants: [],
        },
      });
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

    return res.json({
      ok: true,
      data: {
        units,
        participants,
      },
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to load transport overview.',
    });
  }
});

/**
 * POST /api/transport/units
 * Admin creates a Train (Train Name + Train Number) or Bus (Bus Name + Bus Number).
 */
router.post('/units', requireRole('admin'), async (req, res) => {
  try {
    const sb = getDbClient();
    const {
      mode,
      name,
      number,
      departurePoint = '',
      departureTime = '',
      notes = '',
    } = req.body || {};

    const cleanMode = String(mode || '').trim().toLowerCase();
    if (!VALID_MODES.includes(cleanMode)) {
      return res.status(400).json({ ok: false, error: 'Transport mode must be "train" or "bus".' });
    }

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanNumber = typeof number === 'string' ? number.trim() : '';
    if (cleanName.length < 2 || cleanName.length > 120) {
      return res.status(400).json({
        ok: false,
        error: `${cleanMode === 'train' ? 'Train' : 'Bus'} name must be 2–120 characters.`,
      });
    }
    if (!cleanNumber || cleanNumber.length > 60) {
      return res.status(400).json({
        ok: false,
        error: `${cleanMode === 'train' ? 'Train' : 'Bus'} number is required (max 60 chars).`,
      });
    }

    const { data, error } = await sb
      .from('transport_units')
      .insert({
        mode: cleanMode,
        name: cleanName,
        number: cleanNumber,
        departure_point: typeof departurePoint === 'string' && departurePoint.trim() ? departurePoint.trim().slice(0, 200) : null,
        departure_time: typeof departureTime === 'string' && departureTime.trim() ? departureTime.trim().slice(0, 100) : null,
        notes: typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : null,
        created_by: isValidUuid(req.user.id) ? req.user.id : null,
      })
      .select('*')
      .single();

    if (error) {
      if (isMissingTransportSchemaError(error)) {
        return res.status(503).json({
          ok: false,
          error: 'Run database/12_transport_allocation.sql in Supabase first.',
        });
      }
      throw error;
    }

    return res.status(201).json({ ok: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to create transport unit.',
    });
  }
});

/**
 * PATCH /api/transport/units/:id
 * Admin updates a Train or Bus unit and syncs assigned participants.
 */
router.patch('/units/:id', requireRole('admin'), async (req, res) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Invalid transport unit id.' });
    }
    const sb = getDbClient();
    const { data: existing, error: fetchErr } = await sb
      .from('transport_units')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Transport unit not found.' });
    }

    const { name, number, departurePoint, departureTime, notes } = req.body || {};
    const updates = {};

    if (name !== undefined) {
      const cleanName = typeof name === 'string' ? name.trim() : '';
      if (cleanName.length < 2 || cleanName.length > 120) {
        return res.status(400).json({ ok: false, error: 'Name must be 2–120 characters.' });
      }
      updates.name = cleanName;
    }
    if (number !== undefined) {
      const cleanNumber = typeof number === 'string' ? number.trim() : '';
      if (!cleanNumber || cleanNumber.length > 60) {
        return res.status(400).json({ ok: false, error: 'Number is required (max 60 chars).' });
      }
      updates.number = cleanNumber;
    }
    if (departurePoint !== undefined) {
      updates.departure_point = typeof departurePoint === 'string' && departurePoint.trim() ? departurePoint.trim().slice(0, 200) : null;
    }
    if (departureTime !== undefined) {
      updates.departure_time = typeof departureTime === 'string' && departureTime.trim() ? departureTime.trim().slice(0, 100) : null;
    }
    if (notes !== undefined) {
      updates.notes = typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : null;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ ok: false, error: 'No valid fields provided.' });
    }

    const { data: updated, error: updErr } = await sb
      .from('transport_units')
      .update(updates)
      .eq('id', req.params.id)
      .select('*')
      .single();

    if (updErr) throw updErr;

    // Keep linked trip_assignments in sync if name or number changed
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

    return res.json({ ok: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to update transport unit.',
    });
  }
});

/**
 * DELETE /api/transport/units/:id
 * Admin deletes a Train or Bus unit and clears transport allocations linked to it.
 */
router.delete('/units/:id', requireRole('admin'), async (req, res) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Invalid transport unit id.' });
    }
    const sb = getDbClient();

    await sb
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
      .eq('transport_unit_id', req.params.id);

    const { error } = await sb.from('transport_units').delete().eq('id', req.params.id);
    if (error) throw error;

    return res.json({ ok: true });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to delete transport unit.',
    });
  }
});

/**
 * POST /api/transport/assign
 * Admin assigns transport (Train or Bus) to one or multiple users (students & coordinators).
 * - Train requires: trainName, trainNumber, coachNumber, seatNo
 * - Bus requires: busName, busNumber (seatNo is OPTIONAL)
 */
router.post('/assign', requireRole('admin'), async (req, res) => {
  try {
    const body = req.body || {};
    const items = Array.isArray(body.assignments)
      ? body.assignments
      : body.userId
        ? [body]
        : [];

    if (items.length === 0 || items.length > 200) {
      return res.status(400).json({
        ok: false,
        error: 'Provide 1 to 200 transport assignment entries.',
      });
    }

    // Pre-validate basic shape & required fields before touching DB
    const unitIds = [];
    for (const raw of items) {
      const userId = String(raw.userId || '').trim();
      if (!isValidUuid(userId)) {
        return res.status(400).json({ ok: false, error: 'Every assignment requires a valid userId.' });
      }
      const unitId = raw.unitId || body.unitId || null;
      if (unitId) {
        if (!isValidUuid(unitId)) {
          return res.status(400).json({ ok: false, error: 'Invalid transport unitId.' });
        }
        if (!unitIds.includes(unitId)) unitIds.push(unitId);
      } else {
        const mode = String(raw.mode || body.mode || '').trim().toLowerCase();
        if (!VALID_MODES.includes(mode)) {
          return res.status(400).json({ ok: false, error: 'Mode must be "train" or "bus".' });
        }
        if (mode === 'train') {
          const trainName = String(raw.trainName ?? body.trainName ?? '').trim();
          const trainNumber = String(raw.trainNumber ?? body.trainNumber ?? '').trim();
          const coachNumber = String(raw.coachNumber ?? body.coachNumber ?? '').trim();
          const seatNo = String(raw.seatNo ?? '').trim();
          if (!trainName || !trainNumber || !coachNumber || !seatNo) {
            return res.status(400).json({
              ok: false,
              error: 'Train allocation requires Train Name, Train Number, Coach Number, and Seat Number.',
            });
          }
        } else {
          const busName = String(raw.busName ?? body.busName ?? '').trim();
          const busNumber = String(raw.busNumber ?? body.busNumber ?? '').trim();
          if (!busName || !busNumber) {
            return res.status(400).json({
              ok: false,
              error: 'Bus allocation requires Bus Name and Bus Number.',
            });
          }
        }
      }
    }

    const sb = getDbClient();

    // Load referenced transport units if any
    const unitMap = new Map();
    if (unitIds.length > 0) {
      const { data: unitRows, error: unitErr } = await sb
        .from('transport_units')
        .select('*')
        .in('id', unitIds);
      if (unitErr) throw unitErr;
      (unitRows || []).forEach((u) => unitMap.set(u.id, u));
    }

    const upsertRows = [];
    for (const raw of items) {
      const userId = String(raw.userId || '').trim();
      if (!isValidUuid(userId)) {
        return res.status(400).json({ ok: false, error: 'Every assignment requires a valid userId.' });
      }

      const unitId = raw.unitId || body.unitId || null;
      const unit = unitId ? unitMap.get(unitId) || null : null;
      if (unitId && !unit) {
        return res.status(404).json({ ok: false, error: 'Referenced transport unit not found.' });
      }

      const mode = String(unit?.mode || raw.mode || body.mode || '').trim().toLowerCase();
      if (!VALID_MODES.includes(mode)) {
        return res.status(400).json({ ok: false, error: 'Mode must be "train" or "bus".' });
      }

      if (mode === 'train') {
        const trainName = String(raw.trainName ?? body.trainName ?? unit?.name ?? '').trim();
        const trainNumber = String(raw.trainNumber ?? body.trainNumber ?? unit?.number ?? '').trim();
        const coachNumber = String(raw.coachNumber ?? body.coachNumber ?? '').trim();
        const seatNo = String(raw.seatNo ?? '').trim();

        if (!trainName || !trainNumber || !coachNumber || !seatNo) {
          return res.status(400).json({
            ok: false,
            error: 'Train allocation requires Train Name, Train Number, Coach Number, and Seat Number.',
          });
        }

        upsertRows.push({
          user_id: userId,
          transport_unit_id: unit?.id || null,
          transport_mode: 'train',
          train_name: trainName.slice(0, 120),
          train_number: trainNumber.slice(0, 60),
          coach_number: coachNumber.slice(0, 30),
          seat_no: seatNo.slice(0, 40),
          bus_name: null,
          bus_number: null,
          bus_no: trainNumber.slice(0, 60),
        });
      } else {
        const busName = String(raw.busName ?? body.busName ?? unit?.name ?? '').trim();
        const busNumber = String(raw.busNumber ?? body.busNumber ?? unit?.number ?? '').trim();
        const seatNo = String(raw.seatNo ?? '').trim();

        if (!busName || !busNumber) {
          return res.status(400).json({
            ok: false,
            error: 'Bus allocation requires Bus Name and Bus Number.',
          });
        }

        upsertRows.push({
          user_id: userId,
          transport_unit_id: unit?.id || null,
          transport_mode: 'bus',
          bus_name: busName.slice(0, 120),
          bus_number: busNumber.slice(0, 60),
          seat_no: seatNo ? seatNo.slice(0, 40) : null,
          train_name: null,
          train_number: null,
          coach_number: null,
          bus_no: busNumber.slice(0, 60),
        });
      }
    }

    const { data: saved, error: upsertErr } = await sb
      .from('trip_assignments')
      .upsert(upsertRows, { onConflict: 'user_id' })
      .select('*');

    if (upsertErr) {
      if (isMissingTransportSchemaError(upsertErr)) {
        return res.status(503).json({
          ok: false,
          error: 'Run database/12_transport_allocation.sql in Supabase first.',
        });
      }
      throw upsertErr;
    }

    try {
      await sb.from('audit_logs').insert({
        actor_id: isValidUuid(req.user.id) ? req.user.id : null,
        action: 'transport_assigned',
        target_type: 'trip_assignments',
        details: { count: upsertRows.length, mode: upsertRows[0]?.transport_mode },
      });
    } catch {
      // Non-blocking audit log
    }

    return res.json({ ok: true, data: saved || [] });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to save transport allocation.',
    });
  }
});

/**
 * DELETE /api/transport/assign/:userId
 * Admin clears a user's transport allocation.
 */
router.delete('/assign/:userId', requireRole('admin'), async (req, res) => {
  try {
    if (!isValidUuid(req.params.userId)) {
      return res.status(400).json({ ok: false, error: 'Invalid userId.' });
    }
    const sb = getDbClient();
    const { error } = await sb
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
      .eq('user_id', req.params.userId);

    if (error) throw error;
    return res.json({ ok: true });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to clear transport allocation.',
    });
  }
});

export default router;
