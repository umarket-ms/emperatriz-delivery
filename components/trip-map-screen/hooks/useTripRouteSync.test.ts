import { renderHook } from "@testing-library/react-native";
import { AssignmentType } from "@/utils/enum";
import { useTripRouteSync } from "./useTripRouteSync";
import { WaypointGroup } from "../types";

/**
 * Contrato entre React Native y el WebView del mapa: el HTML de los pines vive
 * en el WebView (leafletMapHtml.ts) y no puede importar módulos de RN, así que
 * el pin de cada destino se genera aquí con mundekoPin.ts y viaja en INIT_ROUTE
 * como `iconHtml`.
 */

const delivery = { id: "278" } as any;

const makeGroup = (over: Partial<WaypointGroup> = {}): WaypointGroup => ({
  coordinate: { latitude: 18.485, longitude: -69.938 },
  deliveries: [delivery],
  type: AssignmentType.DELIVERY,
  count: 1,
  isFirstInRoute: true,
  isLastInRoute: true,
  ...over,
});

const renderRouteSync = (groupedWaypoints: WaypointGroup[]) => {
  const sendToMap = jest.fn();
  renderHook(() =>
    useTripRouteSync({
      mapVersion: 1,
      sendToMap,
      routeCoordinates: [
        { latitude: 18.485, longitude: -69.938 },
        { latitude: 18.49, longitude: -69.94 },
      ],
      groupedWaypoints,
      currentPosition: null,
      currentIndex: 0,
      isTraveling: false,
      currentTargetGroupIndex: 0,
    }),
  );
  const init = sendToMap.mock.calls.find((call) => call[0]?.type === "INIT_ROUTE")?.[0];
  return { sendToMap, init };
};

describe("useTripRouteSync", () => {
  it("envía cada destino con su pin Mundeko ámbar y el número de orden dentro", () => {
    const { init } = renderRouteSync([makeGroup(), makeGroup({ isFirstInRoute: false })]);

    expect(init).toBeDefined();
    expect(init.waypoints).toHaveLength(2);

    expect(init.waypoints[0].iconHtml).toContain('fill="#FFCC00"');
    expect(init.waypoints[0].iconHtml).toContain(">1</text>");
    expect(init.waypoints[1].iconHtml).toContain(">2</text>");
    // El número va dentro del pin, no como M de marca.
    expect(init.waypoints[0].iconHtml).not.toContain(
      "M350 518 L350 282 L512 432 L674 282 L674 518",
    );
  });

  it("badge de grupo solo cuando hay más de un envío en el mismo punto", () => {
    const { init } = renderRouteSync([
      makeGroup(),
      makeGroup({ count: 3, isFirstInRoute: false }),
    ]);

    expect(init.waypoints[0].iconHtml).not.toContain("#f44336");
    expect(init.waypoints[1].iconHtml).toContain(">3</div>");
  });

  it("marca con anillo de tinta el primer y el último destino de la ruta", () => {
    const { init } = renderRouteSync([
      makeGroup({ isFirstInRoute: true, isLastInRoute: false }),
      makeGroup({ isFirstInRoute: false, isLastInRoute: false }),
      makeGroup({ isFirstInRoute: false, isLastInRoute: true }),
    ]);

    // stroke-width 78 = halo blanco (46) + 2 × filete de tinta (16)
    expect(init.waypoints[0].iconHtml).toContain('stroke-width="78"');
    expect(init.waypoints[1].iconHtml).not.toContain('stroke-width="78"');
    expect(init.waypoints[2].iconHtml).toContain('stroke-width="78"');
  });

  it("no envía INIT_ROUTE cuando la ruta está vacía", () => {
    const sendToMap = jest.fn();
    renderHook(() =>
      useTripRouteSync({
        mapVersion: 1,
        sendToMap,
        routeCoordinates: [],
        groupedWaypoints: [makeGroup()],
        currentPosition: null,
        currentIndex: 0,
        isTraveling: false,
        currentTargetGroupIndex: 0,
      }),
    );

    expect(sendToMap.mock.calls.some((call) => call[0]?.type === "INIT_ROUTE")).toBe(false);
  });
});
