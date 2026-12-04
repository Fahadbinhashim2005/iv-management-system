import { useEffect, useState } from "react";
import { Copy, Ticket } from "lucide-react";
import toast from "react-hot-toast";
import { useProfile } from "../hooks/useProfile";
import { transportApi } from "../features/transport/api/transportApi";
import { tripConfig } from "../config/tripConfig";
import MyTransportCard from "../features/transport/components/MyTransportCard";

const TRANSPORT_CACHE_PREFIX = "iv_cached_transport_v1_";

function readTransportCache(userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(`${TRANSPORT_CACHE_PREFIX}${userId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function StudentTransport() {
  const { profile, tripAssignment, loading: profileLoading } = useProfile();
  const [liveOverview, setLiveOverview] = useState(() => readTransportCache(profile?.id));

  useEffect(() => {
    let active = true;
    transportApi
      .getOverview()
      .then((data) => {
        if (!active || !data) return;
        setLiveOverview(data);
        if (profile?.id) {
          try {
            localStorage.setItem(`${TRANSPORT_CACHE_PREFIX}${profile.id}`, JSON.stringify(data));
          } catch {
            // Ignore storage quota errors
          }
        }
      })
      .catch(() => {
        // Non-blocking fallback to cached overview or tripAssignment from useProfile
      });
    return () => {
      active = false;
    };
  }, [profile?.id]);

  const effectiveAssignment = liveOverview?.myAssignment || tripAssignment || null;
  const units = liveOverview?.units || [];
  const linkedUnit =
    units.find((u) => u.id === effectiveAssignment?.transport_unit_id) || null;

  const mode =
    effectiveAssignment?.transport_mode ||
    (effectiveAssignment?.train_name || effectiveAssignment?.train_number
      ? "train"
      : effectiveAssignment?.bus_name || effectiveAssignment?.bus_number || effectiveAssignment?.bus_no
        ? "bus"
        : null);

  const isTrain = mode === "train";
  const isBus = mode === "bus";
  const hasAssignment = isTrain || isBus;

  const busConfig = effectiveAssignment?.bus_no
    ? tripConfig.buses[effectiveAssignment.bus_no] || null
    : null;

  const unitName = isTrain
    ? effectiveAssignment?.train_name || linkedUnit?.name || ""
    : effectiveAssignment?.bus_name || linkedUnit?.name || busConfig?.name || effectiveAssignment?.bus_no || "";

  const unitNumber = isTrain
    ? effectiveAssignment?.train_number || linkedUnit?.number || ""
    : effectiveAssignment?.bus_number || linkedUnit?.number || effectiveAssignment?.bus_no || "";

  const coachNumber = isTrain ? effectiveAssignment?.coach_number || "" : "";
  const seatNo = effectiveAssignment?.seat_no || "";

  const boardingPoint = [
    effectiveAssignment?.boarding_point || linkedUnit?.departure_point || busConfig?.boardingPoint,
    linkedUnit?.departure_time || busConfig?.boardingTime,
  ]
    .filter(Boolean)
    .join(" • ");

  const copyBoardingPass = async () => {
    if (!hasAssignment) return;
    const passText = [
      `IV Connect Boarding Pass`,
      `Passenger: ${profile?.full_name || "Participant"}`,
      `Mode: ${isTrain ? "Train" : "Bus"}`,
      `${isTrain ? "Train" : "Bus"}: ${unitName}${unitNumber ? ` (${unitNumber})` : ""}`,
      isTrain && coachNumber ? `Coach: ${coachNumber}` : null,
      seatNo ? `Seat: ${seatNo}` : isBus ? `Seat: Open Seating` : null,
      boardingPoint ? `Boarding: ${boardingPoint}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(passText);
      toast.success("Boarding details copied to clipboard.");
    } catch {
      toast.error("Could not copy automatically. Please copy manually.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-emerald-700">Travel &amp; Logistics</p>
          <h1 className="mt-1 text-2xl font-extrabold text-emerald-950 sm:text-3xl">
            Assigned Transport
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Your allocated Train or Bus details, coach, seat, and downloadable ticket.
          </p>
        </div>

        <button
          type="button"
          onClick={copyBoardingPass}
          disabled={!hasAssignment}
          className="inline-flex items-center justify-center gap-1.5 self-start rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-xs font-bold text-emerald-800 shadow-xs transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 sm:self-auto"
        >
          <Copy size={14} />
          <span>Copy Boarding Pass</span>
        </button>
      </div>

      {profileLoading && !hasAssignment ? (
        <div className="h-48 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-gray-100 motion-safe:animate-pulse" />
      ) : (
        <>
          <MyTransportCard
            assignment={effectiveAssignment}
            linkedUnit={linkedUnit}
            profile={profile}
            busConfig={busConfig}
          />

          {hasAssignment && (
            <div className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm">
              <h3 className="font-bold text-emerald-950 flex items-center gap-2">
                <Ticket size={16} className="text-emerald-700" />
                <span>Boarding &amp; Transit Guidelines</span>
              </h3>
              <ul className="mt-3 space-y-2 text-xs text-gray-600 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-600">•</span>
                  Arrive at the boarding point at least 20 minutes before scheduled departure.
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-600">•</span>
                  {isTrain
                    ? `Board Coach ${coachNumber || "assigned"} and occupy Seat ${seatNo || "assigned"} promptly.`
                    : "Keep your college ID and essentials handy during bus boarding."}
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-emerald-600">•</span>
                  Follow your assigned coordinator&apos;s instructions at every stop.
                </li>
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
