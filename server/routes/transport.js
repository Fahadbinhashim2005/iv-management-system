import { Router } from 'express';
import { requireAuth, requireRole, supabaseAdmin } from '../middleware/auth.js';
import {
  isValidCoachLabel,
  normalizeCoachLabel,
  parseSeatNumbersSpec,
  validateTrackingUrl,
} from '../../shared/transport.js';
import { createSupabaseTransportStore } from '../services/transportStore.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_MODES = ['train', 'bus'];

function isValidUuid(val) {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export function createTransportRouter({
  store = null,
  requireAuthMiddleware = requireAuth,
  requireRoleMiddleware = requireRole,
} = {}) {
  const router = Router();
  const getStore = () => store || createSupabaseTransportStore(supabaseAdmin);

  router.use(requireAuthMiddleware);

  /**
   * GET /api/transport/overview
   * - Students: returns transport units (with coach counts) + their own assignment.
   * - Coordinators / Admins: returns transport units + full approved student & coordinator roster joined with assignments.
   */
  router.get('/overview', async (req, res) => {
    try {
      const data = await getStore().getOverview(req.user);
      return res.json({ ok: true, data });
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message || 'Failed to load transport overview.',
      });
    }
  });

  /**
   * POST /api/transport/units
   * Admin creates a Train or Bus (with optional trackingUrl, initial coaches for Train, or busSeatCount for Bus).
   */
  router.post('/units', requireRoleMiddleware('admin'), async (req, res) => {
    try {
      const {
        mode,
        name,
        number,
        departurePoint = '',
        departureTime = '',
        trackingUrl = '',
        notes = '',
        coaches = [],
        busSeatCount = null,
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

      const trackingCheck = validateTrackingUrl(trackingUrl);
      if (!trackingCheck.valid) {
        return res.status(400).json({ ok: false, error: trackingCheck.error });
      }

      const validatedCoaches = [];
      if (cleanMode === 'train' && Array.isArray(coaches) && coaches.length > 0) {
        const seenLabels = new Set();
        for (const rawCoach of coaches) {
          const lbl = normalizeCoachLabel(rawCoach?.label);
          if (!isValidCoachLabel(lbl)) {
            return res.status(400).json({
              ok: false,
              error: 'Every coach number must be alphanumeric (e.g. S1, B2, A1).',
            });
          }
          if (seenLabels.has(lbl)) {
            return res.status(400).json({
              ok: false,
              error: `Duplicate coach number "${lbl}" in initial coaches list.`,
            });
          }
          seenLabels.add(lbl);
          let parsedSeatNumbers = null;
          if (Array.isArray(rawCoach?.seatNumbers) && rawCoach.seatNumbers.length > 0) {
            parsedSeatNumbers = Array.from(
              new Set(
                rawCoach.seatNumbers
                  .map((n) => Number(n))
                  .filter((n) => Number.isInteger(n) && n >= 1 && n <= 200)
              )
            ).sort((a, b) => a - b);
            if (parsedSeatNumbers.length === 0 || parsedSeatNumbers.length > 200) {
              return res.status(400).json({
                ok: false,
                error: `Coach "${lbl}" must have 1 to 200 valid seat numbers.`,
              });
            }
          } else if (typeof rawCoach?.seatNumbers === 'string' && rawCoach.seatNumbers.trim()) {
            const parsed = parseSeatNumbersSpec(rawCoach.seatNumbers);
            if (!parsed.valid) {
              return res.status(400).json({ ok: false, error: `Coach "${lbl}": ${parsed.error}` });
            }
            parsedSeatNumbers = parsed.seats;
          }

          const sc = parsedSeatNumbers ? parsedSeatNumbers.length : Number(rawCoach?.seatCount);
          if (!Number.isInteger(sc) || sc < 1 || sc > 200) {
            return res.status(400).json({
              ok: false,
              error: `Seat count for coach "${lbl}" must be between 1 and 200.`,
            });
          }
          validatedCoaches.push({
            label: lbl,
            coachClass: rawCoach?.coachClass ? String(rawCoach.coachClass).trim().slice(0, 20) : null,
            seatCount: sc,
            seatNumbers: parsedSeatNumbers,
            useBerths: Boolean(rawCoach?.useBerths),
          });
        }
      }

      let cleanBusSeatCount = null;
      if (cleanMode === 'bus' && busSeatCount !== null && busSeatCount !== '' && busSeatCount !== undefined) {
        const sc = Number(busSeatCount);
        if (!Number.isInteger(sc) || sc < 1 || sc > 200) {
          return res.status(400).json({
            ok: false,
            error: 'Bus seat count must be between 1 and 200.',
          });
        }
        cleanBusSeatCount = sc;
      }

      const created = await getStore().createUnit({
        mode: cleanMode,
        name: cleanName,
        number: cleanNumber,
        departurePoint:
          typeof departurePoint === 'string' && departurePoint.trim()
            ? departurePoint.trim().slice(0, 200)
            : null,
        departureTime:
          typeof departureTime === 'string' && departureTime.trim()
            ? departureTime.trim().slice(0, 100)
            : null,
        trackingUrl: trackingCheck.value,
        notes: typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : null,
        coaches: validatedCoaches,
        busSeatCount: cleanBusSeatCount,
        createdBy: isValidUuid(req.user?.id) ? req.user.id : null,
      });

      return res.status(201).json({ ok: true, data: created });
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message || 'Failed to create transport unit.',
      });
    }
  });

  /**
   * PATCH /api/transport/units/:id
   * Admin updates a Train or Bus unit (including trackingUrl) and syncs assigned participants.
   */
  router.patch('/units/:id', requireRoleMiddleware('admin'), async (req, res) => {
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ ok: false, error: 'Invalid transport unit id.' });
      }

      const { name, number, departurePoint, departureTime, trackingUrl, isPublished, notes } = req.body || {};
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
        updates.departure_point =
          typeof departurePoint === 'string' && departurePoint.trim()
            ? departurePoint.trim().slice(0, 200)
            : null;
      }
      if (departureTime !== undefined) {
        updates.departure_time =
          typeof departureTime === 'string' && departureTime.trim()
            ? departureTime.trim().slice(0, 100)
            : null;
      }
      if (trackingUrl !== undefined) {
        const trackingCheck = validateTrackingUrl(trackingUrl);
        if (!trackingCheck.valid) {
          return res.status(400).json({ ok: false, error: trackingCheck.error });
        }
        updates.tracking_url = trackingCheck.value;
      }
      if (isPublished !== undefined) {
        updates.is_published = Boolean(isPublished);
      }
      if (notes !== undefined) {
        updates.notes =
          typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : null;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ ok: false, error: 'No valid fields provided.' });
      }

      const updated = await getStore().updateUnit(req.params.id, updates);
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
  router.delete('/units/:id', requireRoleMiddleware('admin'), async (req, res) => {
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ ok: false, error: 'Invalid transport unit id.' });
      }
      await getStore().deleteUnit(req.params.id);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message || 'Failed to delete transport unit.',
      });
    }
  });

  /**
   * GET /api/transport/units/:id/coaches
   * Lists coaches and seat grid for a unit.
   * Students receive seat occupancy booleans without other students' personal details.
   */
  router.get('/units/:id/coaches', async (req, res) => {
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ ok: false, error: 'Invalid transport unit id.' });
      }
      const role = String(req.user?.role || 'student').toLowerCase();
      const data = await getStore().getUnitCoachesWithSeats(req.params.id, role);
      return res.json({ ok: true, data });
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message || 'Failed to load coaches and seats.',
      });
    }
  });

  /**
   * POST /api/transport/units/:id/coaches
   * Admin adds a single coach or bulk-adds multiple coaches (e.g. S1..S6) with seats.
   */
  router.post('/units/:id/coaches', requireRoleMiddleware('admin'), async (req, res) => {
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ ok: false, error: 'Invalid transport unit id.' });
      }

      const body = req.body || {};
      if (body.bulk && typeof body.bulk === 'object') {
        const {
          prefix = '',
          count = 1,
          seatCount = 72,
          coachClass = null,
          useBerths = false,
          startIndex = 1,
        } = body.bulk;
        const created = await getStore().bulkCreateCoaches(req.params.id, {
          prefix,
          count,
          seatCount,
          coachClass,
          useBerths,
          startIndex,
        });
        return res.status(201).json({ ok: true, data: created });
      }

      const { label, coachClass = null, seatCount = 72, seatNumbers = null, useBerths = false } = body;
      const created = await getStore().createCoach(req.params.id, {
        label,
        coachClass,
        seatCount,
        seatNumbers,
        useBerths,
      });
      return res.status(201).json({ ok: true, data: created });
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message || 'Failed to add coach.',
      });
    }
  });

  /**
   * PATCH /api/transport/coaches/:coachId
   * Admin updates coach number, class, or seat count (blocked if reducing below occupied seats).
   */
  router.patch('/coaches/:coachId', requireRoleMiddleware('admin'), async (req, res) => {
    try {
      if (!isValidUuid(req.params.coachId)) {
        return res.status(400).json({ ok: false, error: 'Invalid coach id.' });
      }
      const { label, coachClass, seatCount, useBerths } = req.body || {};
      const updated = await getStore().updateCoach(req.params.coachId, {
        label,
        coachClass,
        seatCount,
        useBerths,
      });
      return res.json({ ok: true, data: updated });
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message || 'Failed to update coach.',
      });
    }
  });

  /**
   * DELETE /api/transport/coaches/:coachId
   * Admin deletes a coach and unassigns anyone seated in it.
   */
  router.delete('/coaches/:coachId', requireRoleMiddleware('admin'), async (req, res) => {
    try {
      if (!isValidUuid(req.params.coachId)) {
        return res.status(400).json({ ok: false, error: 'Invalid coach id.' });
      }
      const result = await getStore().deleteCoach(req.params.coachId);
      return res.json({ ok: true, data: result });
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message || 'Failed to delete coach.',
      });
    }
  });

  /**
   * POST /api/transport/assign
   * Supports 3 modes:
   * 1) Structured seat selection: { userId, seatId }
   * 2) Transactional auto-assign: { autoAssign: true, unitId, coachId?, userIds: [...] }
   * 3) Legacy/open-seating fallback: { userId, unitId?, mode, ... } or { assignments: [...] }
   */
  router.post('/assign', requireRoleMiddleware('admin'), async (req, res) => {
    try {
      const body = req.body || {};
      const actorId = isValidUuid(req.user?.id) ? req.user.id : null;

      // 1) Structured single-seat assignment
      if (body.seatId) {
        const userId = String(body.userId || '').trim();
        const seatId = String(body.seatId || '').trim();
        if (!isValidUuid(userId) || !isValidUuid(seatId)) {
          return res.status(400).json({ ok: false, error: 'Valid userId and seatId are required.' });
        }
        const saved = await getStore().assignSeat({
          userId,
          seatId,
          allocatedBy: actorId,
          pnr: body.pnr ?? null,
          boardingPoint: body.boardingPoint ?? null,
        });
        await getStore().logAudit(actorId, 'transport_seat_assigned', { userId, seatId });
        return res.json({ ok: true, data: [saved] });
      }

      // 2) Transactional bulk auto-assign
      if (body.autoAssign) {
        const unitId = String(body.unitId || '').trim();
        const coachId = body.coachId ? String(body.coachId).trim() : null;
        const userIds = Array.isArray(body.userIds)
          ? Array.from(new Set(body.userIds.map((x) => String(x || '').trim()).filter(Boolean)))
          : [];

        if (!isValidUuid(unitId)) {
          return res.status(400).json({ ok: false, error: 'Valid unitId is required.' });
        }
        if (coachId && !isValidUuid(coachId)) {
          return res.status(400).json({ ok: false, error: 'Invalid coachId.' });
        }
        if (userIds.length === 0 || userIds.length > 200 || !userIds.every(isValidUuid)) {
          return res.status(400).json({
            ok: false,
            error: 'Provide 1 to 200 valid userIds for auto-assign.',
          });
        }

        const saved = await getStore().autoAssignSeats({
          unitId,
          coachId,
          userIds,
          allocatedBy: actorId,
        });
        await getStore().logAudit(actorId, 'transport_auto_assigned', {
          unitId,
          coachId,
          count: saved.length,
        });
        return res.json({ ok: true, data: saved });
      }

      // 3) Legacy / manual fallback (used for open-seating buses or custom manual entry)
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
            const coachNumber = normalizeCoachLabel(raw.coachNumber ?? body.coachNumber ?? '');
            const seatNo = String(raw.seatNo ?? '').trim();
            if (!trainName || !trainNumber || !coachNumber || !seatNo) {
              return res.status(400).json({
                ok: false,
                error:
                  'Train allocation requires Train Name, Train Number, Coach Number, and Seat Number.',
              });
            }
            if (!isValidCoachLabel(coachNumber)) {
              return res.status(400).json({
                ok: false,
                error: 'Coach number must be alphanumeric (e.g. S1, B2, A1).',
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

      const saved = await getStore().legacyAssign((unitMap) => {
        const upsertRows = [];
        for (const raw of items) {
          const userId = String(raw.userId || '').trim();
          const unitId = raw.unitId || body.unitId || null;
          const unit = unitId ? unitMap.get(unitId) || null : null;
          if (unitId && !unit) {
            const err = new Error('Referenced transport unit not found.');
            err.statusCode = 404;
            throw err;
          }

          const mode = String(unit?.mode || raw.mode || body.mode || '').trim().toLowerCase();
          if (!VALID_MODES.includes(mode)) {
            const err = new Error('Mode must be "train" or "bus".');
            err.statusCode = 400;
            throw err;
          }

          if (mode === 'train') {
            const trainName = String(raw.trainName ?? body.trainName ?? unit?.name ?? '').trim();
            const trainNumber = String(raw.trainNumber ?? body.trainNumber ?? unit?.number ?? '').trim();
            const coachNumber = normalizeCoachLabel(raw.coachNumber ?? body.coachNumber ?? '');
            const seatNo = String(raw.seatNo ?? '').trim();

            if (!trainName || !trainNumber || !coachNumber || !seatNo) {
              const err = new Error(
                'Train allocation requires Train Name, Train Number, Coach Number, and Seat Number.'
              );
              err.statusCode = 400;
              throw err;
            }
            if (!isValidCoachLabel(coachNumber)) {
              const err = new Error('Coach number must be alphanumeric (e.g. S1, B2, A1).');
              err.statusCode = 400;
              throw err;
            }

            upsertRows.push({
              user_id: userId,
              transport_unit_id: unit?.id || null,
              transport_mode: 'train',
              train_name: trainName.slice(0, 120),
              train_number: trainNumber.slice(0, 60),
              coach_number: coachNumber.slice(0, 20),
              coach_id: null,
              seat_id: null,
              berth: null,
              pnr: raw.pnr ?? body.pnr ? String(raw.pnr ?? body.pnr).trim().slice(0, 30) : null,
              boarding_point:
                raw.boardingPoint ?? body.boardingPoint
                  ? String(raw.boardingPoint ?? body.boardingPoint).trim().slice(0, 200)
                  : null,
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
              const err = new Error('Bus allocation requires Bus Name and Bus Number.');
              err.statusCode = 400;
              throw err;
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
              coach_id: null,
              seat_id: null,
              berth: null,
              pnr: null,
              boarding_point:
                raw.boardingPoint ?? body.boardingPoint
                  ? String(raw.boardingPoint ?? body.boardingPoint).trim().slice(0, 200)
                  : null,
              bus_no: busNumber.slice(0, 60),
            });
          }
        }
        return upsertRows;
      }, unitIds);

      await getStore().logAudit(actorId, 'transport_assigned', { count: saved.length });
      return res.json({ ok: true, data: saved });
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
  router.delete('/assign/:userId', requireRoleMiddleware('admin'), async (req, res) => {
    try {
      if (!isValidUuid(req.params.userId)) {
        return res.status(400).json({ ok: false, error: 'Invalid userId.' });
      }
      await getStore().clearAssignment(req.params.userId);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message || 'Failed to clear transport allocation.',
      });
    }
  });

  return router;
}

export default createTransportRouter();
