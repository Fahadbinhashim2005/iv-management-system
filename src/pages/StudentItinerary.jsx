import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Ticket } from "lucide-react";
import { itineraryApi } from "../features/itinerary/api/itineraryApi";
import { useItinerary } from "../features/itinerary/hooks/useItinerary";
import { useBusLocation } from "../features/itinerary/hooks/useBusLocation";
import ItineraryView from "../features/itinerary/components/ItineraryView";
import BusMarker from "../features/itinerary/components/BusMarker";

export default function StudentItinerary() {
  const [publishedList, setPublishedList] = useState([]);
  const [selectedId, setSelectedId] = useState(null);

  useEffect(() => {
    let active = true;
    itineraryApi
      .listPublished()
      .then((list) => {
        if (active && Array.isArray(list)) {
          setPublishedList(list);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const {
    data: itinerary,
    loading,
    error,
    refresh,
    isLive,
    isOffline,
    cachedAt,
  } = useItinerary(selectedId, { staffView: false });

  const {
    location: busLocation,
    status: busStatus,
    ageSeconds: busAgeSeconds,
  } = useBusLocation({
    itineraryId: itinerary?.id || null,
    enabled: Boolean(itinerary?.id),
  });

  return (
    <ItineraryView
      itinerary={itinerary}
      publishedList={publishedList}
      selectedItineraryId={selectedId}
      onSelectItinerary={(id) => setSelectedId(id)}
      loading={loading}
      error={error}
      onRetry={refresh}
      isLive={isLive}
      isOffline={isOffline}
      cachedAt={cachedAt}
      busLocation={busLocation}
      busStatus={busStatus}
      busAgeSeconds={busAgeSeconds}
      BusOverlayComponent={BusMarker}
      topRightAction={
        <Link
          to="/student/transport"
          className="inline-flex items-center gap-1.5 rounded-full bg-[#022018]/75 px-3 py-1.5 text-[11px] font-bold text-emerald-100 ring-1 ring-white/25 backdrop-blur-md hover:bg-[#065F46] transition"
        >
          <Ticket size={12} />
          <span>My Transport</span>
        </Link>
      }
      showStaffNote={false}
      emptyMessage="Itinerary not published yet"
    />
  );
}
