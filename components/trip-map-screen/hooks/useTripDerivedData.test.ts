import { renderHook } from "@testing-library/react-native";
import { AssignmentType } from "@/utils/enum";
import { useTripDerivedData } from "./useTripDerivedData";

const delivery = {
  id: "278",
  type: AssignmentType.DELIVERY,
  deliveryStatus: { title: "asignado" },
  destinyNominatimLat: 18.4851703,
  destinyNominatimLng: -69.9389296,
} as any;

describe("useTripDerivedData", () => {
  it("muestra el grupo aunque no haya tripData (ruta sin geometría)", () => {
    const { result } = renderHook(() => useTripDerivedData(null, [delivery]));

    expect(result.current.groupedWaypoints).toHaveLength(1);
    expect(result.current.groupedWaypoints[0].deliveries[0].id).toBe("278");
    expect(result.current.groupedWaypoints[0].coordinate).toEqual({
      latitude: 18.4851703,
      longitude: -69.9389296,
    });
  });

  it("usa los waypoints del backend cuando están disponibles", () => {
    const tripData = {
      trips: [{ geometry: { coordinates: [] }, distance: 0, duration: 0 }],
      waypoints: [{ assignmentId: 278, location: [-69.9, 18.4], waypoint_index: 0 }],
    };
    const { result } = renderHook(() => useTripDerivedData(tripData, [delivery]));

    expect(result.current.groupedWaypoints).toHaveLength(1);
    expect(result.current.groupedWaypoints[0].coordinate).toEqual({
      latitude: 18.4,
      longitude: -69.9,
    });
  });
});
