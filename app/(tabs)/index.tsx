import { useEffect } from "react";
import { useRouter } from "expo-router";

/**
 * `index` es una pantalla oculta (`href: null` en (tabs)/_layout) que sólo
 * sirve de redirección al mapa.
 *
 * OJO: aquí NO vale `router.replace`. El `Tabs` de expo-router usa el
 * `TabRouter` vendado, que sólo acepta JUMP_TO / NAVIGATE / SET_PARAMS /
 * REPLACE_PARAMS / RESET — **no `REPLACE`** — y la conversión REPLACE→JUMP_TO
 * de `getNavigationAction.js` mira `type === 'expo-tab'` mientras este router
 * reporta `type: 'tab'`, así que nunca se dispara. El resultado era
 *
 *   ERROR The action 'REPLACE' with payload {"name":"trip-map","params":{}}
 *         was not handled by any navigator.
 *
 * con el redirect sin ejecutar. En un navegador de pestañas "replace" y
 * "navigate" significan lo mismo (saltar a la pestaña), y NAVIGATE sí lo
 * entiende el TabRouter.
 */
export default function IndexRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.navigate("/trip-map");
  }, []);

  return null;
}
