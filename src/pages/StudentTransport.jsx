import { useEffect, useState } from "react";
import { Bus, TrainFront, Copy, MapPin, Ticket } from "lucide-react";
import toast from "react-hot-toast";
import { useProfile } from "../hooks/useProfile";
import { transportApi } from "../features/transport/api/transportApi";
import { tripConfig } from "../config/tripConfig";

export default function StudentTransport() {
  const { profile, tripAssignment, loading: profileLoading } = useProfile();
  const [liveOverview, setLiveOverview] = useState(null);

  useEffect(() => {
    let active = true;
    transportApi
      .getOverview()
      .then((data) => {
        if (active && data) setLiveOverview(data);
      })
      .catch(() => {
        // Non-blocking fallback to tripAssignment from useProfile
      });
    return () => {
      active = false;
    };
  }, []);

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
    linkedUnit?.departure_point || busConfig?.boardingPoint,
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
            Your allocated Train or Bus details, coach, and seat assignment.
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
      ) : !hasAssignment ? (
        <div className="rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-gray-100 sm:p-10">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <Bus size={28} />
          </div>
          <h2 className="mt-4 text-lg font-extrabold text-emerald-950">
            Not assigned yet — your coordinator will confirm
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs text-gray-500 sm:text-sm">
            Once the Administrator assigns your Train or Bus allocation, your travel details and seat number will appear here automatically.
          </p>
        </div>
      ) : (
        <>
          <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-gray-100 sm:p-8">
            <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div className="flex items-start sm:items-center gap-4">
                <div
                  className={`flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-2xl text-white shadow-md ${
                    isTrain ? "bg-indigo-700" : "bg-emerald-600"
                  }`}
                >
                  {isTrain ? <TrainFront size={30} /> : <Bus size={30} />}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        isTrain ? "bg-indigo-100 text-indigo-800" : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {isTrain ? "Train Allocation" : "Bus Allocation"}
                    </span>
                    {unitNumber && (
                      <span className="rounded-full bg-gray-100 px-2.5 py-0.5 font-mono text-xs font-bold text-gray-800">
                        #{unitNumber}
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1.5 text-lg font-extrabold text-emerald-950 sm:text-2xl">
                    {unitName}
                  </h2>
                  {boardingPoint && (
                    <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <MapPin size={13} className="shrink-0" />
                      <span>{boardingPoint}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                {isTrain && coachNumber && (
                  <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4 text-center min-w-[110px]">
                    <p className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider">
                      Coach
                    </p>
                    <p className="mt-1 text-2xl font-black text-indigo-950">
                      {coachNumber}
                    </p>
                  </div>
                )}

                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 text-center min-w-[140px]">
                  <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
                    Allocated Seat
                  </p>
                  <p className="mt-1 text-2xl font-black text-emerald-950">
                    {seatNo || "Open Seating"}
                  </p>
                </div>
              </div>
            </div>
          </div>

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
        </>
      )}
    </div>
  );
}
