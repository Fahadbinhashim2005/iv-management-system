import { useState } from "react";
import toast from "react-hot-toast";
import { Bus, TrainFront, Copy, MapPin, Download, Navigation, Loader2 } from "lucide-react";
import { validateTrackingUrl } from "../../../../shared/transport";
import { downloadTransportTicketPdf } from "../utils/ticketPdf";

export default function MyTransportCard({
  assignment,
  linkedUnit = null,
  profile = null,
  busConfig = null,
  compact = false,
}) {
  const [downloading, setDownloading] = useState(false);

  const mode =
    assignment?.transport_mode ||
    (assignment?.train_name || assignment?.train_number
      ? "train"
      : assignment?.bus_name || assignment?.bus_number || assignment?.bus_no
        ? "bus"
        : null);

  const isTrain = mode === "train";
  const isBus = mode === "bus";
  const hasAssignment = isTrain || isBus;

  const unitName = isTrain
    ? assignment?.train_name || linkedUnit?.name || ""
    : assignment?.bus_name || linkedUnit?.name || busConfig?.name || assignment?.bus_no || "";

  const unitNumber = isTrain
    ? assignment?.train_number || linkedUnit?.number || ""
    : assignment?.bus_number || linkedUnit?.number || assignment?.bus_no || "";

  const coachNumber = isTrain ? assignment?.coach_number || "" : "";
  const seatNo = assignment?.seat_no || "";
  const pnr = isTrain ? assignment?.pnr || "" : "";
  const departurePoint = assignment?.boarding_point || linkedUnit?.departure_point || busConfig?.boardingPoint || "";
  const departureTime = linkedUnit?.departure_time || busConfig?.boardingTime || "";
  const boardingPoint = [departurePoint, departureTime].filter(Boolean).join(" • ");

  const rawTrackingUrl = linkedUnit?.tracking_url || "";
  const trackingCheck = validateTrackingUrl(rawTrackingUrl);
  const hasValidTracking = Boolean(rawTrackingUrl && trackingCheck.valid);

  const handleCopyNumber = async () => {
    if (!unitNumber) return;
    try {
      await navigator.clipboard.writeText(unitNumber);
      toast.success(`${isTrain ? "Train" : "Bus"} number ${unitNumber} copied.`);
    } catch {
      toast.error("Could not copy automatically.");
    }
  };

  const handleDownloadTicket = async () => {
    if (!hasAssignment || downloading) return;
    try {
      setDownloading(true);
      await downloadTransportTicketPdf({
        passengerName: profile?.full_name || "Participant",
        role: profile?.role || "student",
        rollNo: profile?.roll_no || "",
        mode,
        unitName,
        unitNumber,
        coachNumber,
        seatNo,
        boardingPoint: departurePoint,
        departureTime,
        pnr,
        allocationId: assignment?.seat_id || assignment?.user_id || profile?.id || "",
      });
      toast.success("Ticket PDF downloaded.");
    } catch (err) {
      toast.error(err?.message || "Failed to generate ticket PDF.");
    } finally {
      setDownloading(false);
    }
  };

  const handleTrackTrain = () => {
    if (!hasValidTracking) return;
    window.open(trackingCheck.value, "_blank", "noopener,noreferrer");
  };

  if (!hasAssignment) {
    return (
      <div
        className={`rounded-3xl bg-white text-center shadow-sm ring-1 ring-gray-100 ${
          compact ? "p-6" : "p-8 sm:p-10"
        }`}
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
          <Bus size={24} />
        </div>
        <h2 className="mt-3 text-base font-extrabold text-emerald-950 sm:text-lg">
          Seat not allocated yet
        </h2>
        <p className="mx-auto mt-1 max-w-md text-xs text-gray-500">
          Once the Administrator assigns your Train or Bus allocation, your coach, seat, and ticket will appear here automatically.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`rounded-3xl bg-white shadow-sm ring-1 ring-gray-100 space-y-4 ${
        compact ? "p-5" : "p-6 sm:p-8"
      }`}
    >
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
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
                <button
                  type="button"
                  onClick={handleCopyNumber}
                  title={`Copy ${isTrain ? "train" : "bus"} number`}
                  className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-0.5 font-mono text-xs font-bold text-gray-800 hover:bg-gray-200 transition"
                >
                  <span>#{unitNumber}</span>
                  <Copy size={11} className="text-gray-500" />
                </button>
              )}
              {pnr && (
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-mono text-xs font-bold text-amber-900">
                  PNR {pnr}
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
            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4 text-center min-w-[105px]">
              <p className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider">
                Coach
              </p>
              <p className="mt-1 text-2xl font-black text-indigo-950">{coachNumber}</p>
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

      {/* Actions: Download Ticket + Track Train */}
      <div className="flex flex-wrap items-center gap-2.5 border-t border-gray-100 pt-4">
        <button
          type="button"
          onClick={handleDownloadTicket}
          disabled={downloading}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-900 disabled:opacity-60"
        >
          {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          <span>{downloading ? "Generating Ticket..." : "Download Ticket (PDF)"}</span>
        </button>

        {isTrain && (
          <button
            type="button"
            onClick={handleTrackTrain}
            disabled={!hasValidTracking}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
              hasValidTracking
                ? "border border-indigo-200 bg-indigo-50 text-indigo-900 hover:bg-indigo-100"
                : "cursor-not-allowed border border-gray-200 bg-gray-100 text-gray-400"
            }`}
          >
            <Navigation size={14} />
            <span>{hasValidTracking ? "Track Train" : "Tracking link not added yet"}</span>
          </button>
        )}
      </div>
    </div>
  );
}
