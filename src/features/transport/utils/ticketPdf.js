import { jsPDF } from "jspdf";
import QRCode from "qrcode";

function savePdfWithMobileFallback(doc, filename) {
  const blob = doc.output("blob");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Fallback for iOS/in-app mobile browsers that ignore <a download>
  const isIOS = /iPad|iPhone|iPod/i.test(navigator.userAgent || "");
  if (isIOS) {
    window.open(url, "_blank", "noopener,noreferrer");
  }
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function sanitizeFilePart(name) {
  return String(name || "Passenger")
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "Passenger";
}

export async function downloadTransportTicketPdf({
  passengerName = "Participant",
  role = "student",
  rollNo = "",
  mode = "train",
  unitName = "",
  unitNumber = "",
  coachNumber = "",
  seatNo = "",
  boardingPoint = "",
  departureTime = "",
  pnr = "",
  allocationId = "",
}) {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a5", // 148 x 210 mm
  });

  const isTrain = String(mode).toLowerCase() === "train";
  const pageW = doc.internal.pageSize.getWidth();

  // Header band (IV Connect emerald green)
  doc.setFillColor(6, 78, 59); // #064e3b
  doc.rect(0, 0, pageW, 34, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("IV CONNECT", 12, 15);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(209, 250, 229);
  doc.text(
    isTrain ? "OFFICIAL TRAIN BOARDING PASS" : "OFFICIAL BUS BOARDING PASS",
    12,
    22
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text(String(role || "STUDENT").toUpperCase(), pageW - 12, 16, { align: "right" });

  // Outer card border
  doc.setDrawColor(209, 213, 219);
  doc.setLineWidth(0.4);
  doc.roundedRect(10, 42, pageW - 20, 154, 4, 4);

  // Passenger block
  doc.setTextColor(107, 114, 128);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text("PASSENGER NAME", 16, 52);

  doc.setTextColor(6, 78, 59);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(String(passengerName || "Participant").slice(0, 34), 16, 59);

  if (rollNo) {
    doc.setTextColor(75, 85, 99);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.text(`ID / Roll No: ${rollNo}`, 16, 66);
  }

  doc.setDrawColor(229, 231, 235);
  doc.line(16, 72, pageW - 16, 72);

  // Unit block
  doc.setTextColor(107, 114, 128);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text(isTrain ? "TRAIN DETAILS" : "BUS DETAILS", 16, 81);

  doc.setTextColor(17, 24, 39);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(String(unitName || "Assigned Transport").slice(0, 32), 16, 88);

  doc.setTextColor(55, 65, 81);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(
    `${isTrain ? "Train No" : "Bus No"}: ${unitNumber || "—"}${pnr ? `   •   PNR: ${pnr}` : ""}`,
    16,
    95
  );

  // Highlighted Coach & Seat boxes
  const boxY = 104;
  if (isTrain) {
    doc.setFillColor(238, 242, 255);
    doc.roundedRect(16, boxY, 54, 24, 3, 3, "F");
    doc.setTextColor(67, 56, 202);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text("COACH", 21, boxY + 7);
    doc.setFontSize(16);
    doc.text(String(coachNumber || "—"), 21, boxY + 18);

    doc.setFillColor(236, 253, 245);
    doc.roundedRect(76, boxY, 56, 24, 3, 3, "F");
    doc.setTextColor(6, 95, 70);
    doc.setFontSize(8);
    doc.text("SEAT & BERTH", 81, boxY + 7);
    doc.setFontSize(15);
    doc.text(String(seatNo || "—").slice(0, 14), 81, boxY + 18);
  } else {
    doc.setFillColor(236, 253, 245);
    doc.roundedRect(16, boxY, pageW - 32, 24, 3, 3, "F");
    doc.setTextColor(6, 95, 70);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text("ALLOCATED SEAT", 21, boxY + 7);
    doc.setFontSize(15);
    doc.text(String(seatNo || "Open Seating"), 21, boxY + 18);
  }

  // Boarding details
  const infoY = 138;
  doc.setTextColor(107, 114, 128);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text("BOARDING POINT", 16, infoY);
  doc.text("DEPARTURE TIME", 80, infoY);

  doc.setTextColor(17, 24, 39);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(String(boardingPoint || "Will be announced").slice(0, 26), 16, infoY + 6);
  doc.text(String(departureTime || "Will be announced").slice(0, 24), 80, infoY + 6);

  // QR code encoding allocation id / verification payload
  const qrPayload = JSON.stringify({
    app: "IV-Connect",
    allocationId: allocationId || "unlinked",
    passenger: passengerName,
    mode,
    unit: unitNumber || unitName,
    coach: coachNumber || null,
    seat: seatNo || null,
  });

  try {
    const qrDataUrl = await QRCode.toDataURL(qrPayload, {
      width: 240,
      margin: 1,
      color: { dark: "#064e3b", light: "#ffffff" },
    });
    doc.addImage(qrDataUrl, "PNG", 16, 154, 32, 32);
  } catch {
    // Non-blocking fallback if QR generation fails
  }

  doc.setTextColor(107, 114, 128);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("Present this pass to your coordinator", 54, 165);
  doc.text("at the boarding point.", 54, 170);
  if (allocationId) {
    doc.setFontSize(7.5);
    doc.text(`Ref: ${String(allocationId).slice(0, 24)}`, 54, 178);
  }

  const filename = `IV-Ticket-${sanitizeFilePart(passengerName)}.pdf`;
  savePdfWithMobileFallback(doc, filename);
}

export function downloadCoordinatorManifestPdf({ unit, manifest = [] }) {
  if (!unit) return;
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });
  const isTrain = unit.mode === "train";
  const pageW = doc.internal.pageSize.getWidth();

  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, pageW, 24, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(`IV Connect — ${unit.name} (${unit.number || ""})`, 12, 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `Passenger Manifest (${manifest.length} passengers)${
      unit.pickupPoint ? ` • ${unit.pickupPoint}` : ""
    }`,
    12,
    19
  );

  let y = 34;
  doc.setTextColor(55, 65, 81);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(isTrain ? "Coach" : "#", 12, y);
  doc.text("Seat", isTrain ? 32 : 24, y);
  doc.text("Passenger", isTrain ? 58 : 52, y);
  doc.text("Role", 126, y);
  doc.text("Roll / ID", 154, y);
  y += 2;
  doc.setDrawColor(209, 213, 219);
  doc.line(12, y, pageW - 12, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);

  manifest.forEach((p, idx) => {
    if (y > 280) {
      doc.addPage();
      y = 18;
    }
    doc.setTextColor(17, 24, 39);
    doc.text(isTrain ? String(p.coach || "—") : String(idx + 1), 12, y);
    doc.text(String(p.seat || "—").slice(0, 14), isTrain ? 32 : 24, y);
    doc.text(String(p.student || "Participant").slice(0, 34), isTrain ? 58 : 52, y);
    doc.text(String(p.role || "student"), 126, y);
    doc.text(String(p.roll || "—").slice(0, 20), 154, y);
    y += 6.5;
  });

  const filename = `IV-Manifest-${sanitizeFilePart(unit.name)}.pdf`;
  savePdfWithMobileFallback(doc, filename);
}
