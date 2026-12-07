// Leaflet map HTML — palette-derived colors
// Palette: #111827 #FFFFFF #E53935
//
// Los marcadores no son divs con estilos: son el isotipo Mundeko generado por
// `mundekoPin.ts` e inyectado como SVG inline. El pin del mensajero se precalcula
// aquí (es constante) y el de cada destino viaja en el mensaje INIT_ROUTE como
// `waypoint.iconHtml`, porque el HTML vive en el WebView y no puede importar
// módulos de React Native.
import { MUNDEKO_PIN_COLORS, mundekoPinHtml, pinGeometry } from './mundekoPin';

/** Pin azul del mensajero: un poco más grande que los destinos para destacar. */
const COURIER_PIN_HTML = mundekoPinHtml({ ...MUNDEKO_PIN_COLORS.courier });
const COURIER_PIN = pinGeometry(50);
/** Pin ámbar de los destinos de la ruta. */
const WAYPOINT_PIN = pinGeometry(44);

export const LEAFLET_MAP_HTML = `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    * { margin: 0; padding: 0; }
    html, body, #map { width: 100%; height: 100%; }
    /* Cada pin lleva sus estilos en línea (ver mundekoPin.ts). */
    .custom-marker { text-align: center; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var map = L.map('map', { zoomControl: false, attributionControl: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    // Al entrar/salir de Picture-in-Picture (o rotar) el contenedor cambia de
    // tamaño; sin invalidateSize() Leaflet dibuja las tiles desalineadas.
    var resizeTimer = null;
    window.addEventListener('resize', function() {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function() {
        map.invalidateSize();
        // Al cambiar de tamaño (entrada a PiP) re-centramos en el conductor,
        // salvo que el usuario haya movido el mapa manualmente.
        if (followDriver && courierMarker) {
          map.setView(courierMarker.getLatLng(), driverZoom());
        }
      }, 120);
    });

    var routePolylines = [];
    var courierMarker = null;
    var traveledPolyline = null;
    var waypointMarkers = [];

    // ===== Seguimiento del conductor =====================================
    // Por defecto el mapa permanece centrado en la posición del courier.
    // Si el usuario interactúa (arrastra o hace zoom), se desactiva el
    // seguimiento y la vista queda libre; el botón de centrar (SET_VIEW con
    // follow:true) lo vuelve a activar.
    var followDriver = true;

    map.on('dragstart', function() { followDriver = false; });
    map.on('zoomstart', function(e) {
      // e.originalEvent solo existe en zooms iniciados por el usuario
      // (rueda, pinch, double-tap); setView/zoomTo programáticos no lo traen.
      if (e.originalEvent) followDriver = false;
    });

    function driverZoom() {
      var z = map.getZoom();
      return (z === undefined || z === null) ? 15 : z;
    }

    function handleMessage(data) {
      var msg = typeof data === 'string' ? JSON.parse(data) : data;
      switch(msg.type) {
        case 'INIT_ROUTE':
          routePolylines.forEach(function(l) { map.removeLayer(l); });
          routePolylines = [];
          if (traveledPolyline) { map.removeLayer(traveledPolyline); traveledPolyline = null; }
          waypointMarkers.forEach(function(m) { map.removeLayer(m); });
          waypointMarkers = [];

          msg.segmentCoordinates.forEach(function(seg, i) {
            var latlngs = seg.map(function(c) { return [c[0], c[1]]; });
            var polyline = L.polyline(latlngs, { color: '#111827', weight: 4, opacity: 0.7 }).addTo(map);
            routePolylines.push(polyline);
          });

          var bounds = L.latLngBounds();
          msg.waypoints.forEach(function(wp, i) {
            if (!wp.latitude || !wp.longitude) return;
            var latlng = [wp.latitude, wp.longitude];
            bounds.extend(latlng);
            // wp.iconHtml es el pin Mundeko ámbar con el número de orden;
            // lo genera React Native (useTripRouteSync) con mundekoPin.ts.
            var icon = L.divIcon({
              className: 'custom-marker',
              html: wp.iconHtml,
              iconSize: [${WAYPOINT_PIN.width}, ${WAYPOINT_PIN.height}],
              iconAnchor: [${WAYPOINT_PIN.anchor[0]}, ${WAYPOINT_PIN.anchor[1]}]
            });
            var marker = L.marker(latlng, { icon: icon }).addTo(map);
            marker.on('click', function() {
              window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'MARKER_CLICK', deliveryId: wp.deliveryId }));
            });
            waypointMarkers.push(marker);
          });
          // Centro por defecto: el conductor (no los puntos de entrega).
          // - Si aún no hay posición GPS, se ajusta a la ruta como fallback
          //   (además bounds.isValid() evita el crash "Bounds are not valid"
          //   cuando la ruta llega vacía).
          // - Si el usuario movió el mapa, no se toca la vista.
          if (followDriver) {
            if (courierMarker) {
              map.setView(courierMarker.getLatLng(), driverZoom());
            } else if (bounds.isValid()) {
              map.fitBounds(bounds, { padding: [40, 40] });
            }
          }
          break;

        case 'UPDATE_POSITION':
          if (courierMarker) {
            courierMarker.setLatLng([msg.latitude, msg.longitude]);
          } else {
            var icon = L.divIcon({
              className: 'custom-marker',
              html: ${JSON.stringify(COURIER_PIN_HTML)},
              iconSize: [${COURIER_PIN.width}, ${COURIER_PIN.height}],
              iconAnchor: [${COURIER_PIN.anchor[0]}, ${COURIER_PIN.anchor[1]}]
            });
            // El pin del mensajero siempre por encima de los destinos.
            courierMarker = L.marker([msg.latitude, msg.longitude], { icon: icon, zIndexOffset: 800 }).addTo(map);
          }
          // Mantener el mapa centrado en el conductor en cada actualización
          // de GPS, salvo que el usuario haya interactuado con el mapa.
          if (followDriver) {
            if (map.getZoom() === undefined || map.getZoom() === null) {
              map.setView([msg.latitude, msg.longitude], 15);
            } else {
              map.panTo([msg.latitude, msg.longitude], { animate: true, duration: 0.5 });
            }
          }
          break;

        case 'SET_VIEW':
          // follow:true = el usuario pidió centrar (botón "centrar en mi
          // posición") → reactiva el seguimiento. Sin esa bandera solo se
          // centra si el seguimiento sigue activo: el GPS no debe arrastrar
          // el mapa si el usuario lo movió manualmente.
          if (msg.follow === true) followDriver = true;
          if (followDriver) {
            map.setView([msg.latitude, msg.longitude], msg.zoom || 15);
          }
          break;

        case 'UPDATE_TRAVELED':
          if (traveledPolyline) { map.removeLayer(traveledPolyline); }
          var latlngs = msg.traveledCoords.map(function(c) { return [c[0], c[1]]; });
          traveledPolyline = L.polyline(latlngs, { color: '#E53935', weight: 5, opacity: 0.9 }).addTo(map);
          break;

        case 'UPDATE_TARGET':
          waypointMarkers.forEach(function(m, i) {
            if (i === msg.groupIndex) {
              m.setZIndexOffset(1000);
            } else {
              m.setZIndexOffset(0);
            }
          });
          break;

        default:
          break;
      }
    }

    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'MAP_READY' }));
  </script>
</body>
</html>
`;
