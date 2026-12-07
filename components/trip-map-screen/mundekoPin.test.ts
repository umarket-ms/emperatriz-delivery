import {
  MUNDEKO_PIN_COLORS,
  darken,
  mundekoPinHtml,
  mundekoPinSvg,
  pinGeometry,
  pinTextColor,
} from "./mundekoPin";

/**
 * El isotipo Mundeko ya es un pin de mapa: el marcador se dibuja como SVG
 * inline dentro del HTML del WebView (sin assets ni requests). Estas pruebas
 * fijan la geometría (aspecto + ancla en la punta) y el contraste del label.
 */

describe("pinGeometry", () => {
  it("conserva el aspecto del lienzo (896×900) y ancla en la punta", () => {
    expect(pinGeometry(44)).toEqual({ width: 44, height: 44, anchor: [22, 42] });
    expect(pinGeometry(50)).toEqual({ width: 50, height: 50, anchor: [25, 48] });
  });

  it("la ancla queda centrada horizontalmente y en el borde inferior (la punta)", () => {
    for (const width of [32, 44, 50, 64]) {
      const geo = pinGeometry(width);
      expect(geo.anchor[0]).toBe(Math.round(width / 2));
      expect(geo.anchor[1]).toBeLessThan(geo.height);
      expect(geo.anchor[1]).toBeGreaterThan(geo.height * 0.9);
    }
  });
});

describe("mundekoPinSvg", () => {
  it("pinta el color de relleno y la órbita en el tono oscuro por defecto", () => {
    const svg = mundekoPinSvg({ fill: "#2196f3", uid: "t1" });
    expect(svg).toContain('fill="#2196f3"');
    expect(svg).toContain('stroke="#1971b6"');
  });

  it("sin label dibuja el monograma M de marca en blanco", () => {
    const svg = mundekoPinSvg({ fill: "#2196f3", uid: "t2" });
    expect(svg).toContain('stroke="#FFFFFF"');
    expect(svg).toContain("M350 518 L350 282 L512 432 L674 282 L674 518");
    expect(svg).not.toContain("<text");
  });

  it("con label reemplaza el monograma por el texto (destinos numerados)", () => {
    const svg = mundekoPinSvg({ fill: "#FFCC00", label: "7", uid: "t3" });
    expect(svg).toContain("<text");
    expect(svg).toContain(">7</text>");
    expect(svg).not.toContain("M350 518 L350 282");
    // Tinta sobre ámbar: el blanco no llega a 3:1 de contraste.
    expect(svg).toContain('fill="#111827"');
  });

  it("los ids de máscara son únicos por instancia (comparten el DOM del WebView)", () => {
    const a = mundekoPinSvg({ fill: "#10B981" });
    const b = mundekoPinSvg({ fill: "#10B981" });
    const idOf = (svg: string): string => /mask id="([^"]+)"/.exec(svg)?.[1] ?? "";
    expect(idOf(a)).not.toBe(idOf(b));
    expect(a).toContain(`mask="url(#${idOf(a)})"`);
  });

  it("el anillo de tinta opcional se pinta por debajo del halo (solo asoma por fuera)", () => {
    const withRing = mundekoPinSvg({ fill: "#FFCC00", label: "1", ring: true, uid: "t9" });
    // HALO_W (46) + 2 × INK_RING_W (16) = 78; el halo blanco (46) va después
    // y deja un filete de tinta de 16 unidades por fuera.
    expect(withRing).toContain('stroke-width="78"');
    expect(withRing.indexOf('stroke="#111827"')).toBeLessThan(
      withRing.indexOf('stroke="#FFFFFF"'),
    );

    const withoutRing = mundekoPinSvg({ fill: "#FFCC00", label: "1", uid: "t10" });
    expect(withoutRing).not.toContain('stroke-width="78"');

    const custom = mundekoPinSvg({
      fill: "#FFCC00",
      label: "1",
      ring: true,
      ringColor: "#0F172A",
      uid: "t11",
    });
    expect(custom).toContain('stroke="#0F172A"');
    expect(custom).not.toContain('stroke="#111827"');
  });

  it("escapa el label para no romper el markup", () => {
    expect(mundekoPinSvg({ fill: "#10B981", label: '<b>&"7"', uid: "t4" })).toContain(
      "&lt;b&gt;&amp;&quot;7&quot;",
    );
  });
});

describe("mundekoPinHtml", () => {
  it("el badge solo aparece cuando hay más de un envío en el punto", () => {
    expect(mundekoPinHtml({ fill: "#2196f3", badge: 3, uid: "t5" })).toContain(">3</div>");
    expect(mundekoPinHtml({ fill: "#2196f3", badge: 0, uid: "t6" })).not.toContain("#f44336");
    expect(mundekoPinHtml({ fill: "#2196f3", uid: "t7" })).not.toContain("#f44336");
  });

  it("el badge respeta el color propio cuando se pasa", () => {
    expect(
      mundekoPinHtml({ fill: "#2196f3", badge: 2, badgeColor: "#00bcd4", uid: "t8" }),
    ).toContain("#00bcd4");
  });
});

describe("color", () => {
  it("oscurece mezclando con negro y deja el original si no es #rrggbb", () => {
    expect(darken("#2196f3", 0.25)).toBe("#1971b6");
    expect(darken("red", 0.25)).toBe("red");
  });

  it("elige texto tinta sobre fondos claros y blanco sobre oscuros", () => {
    expect(pinTextColor("#FFCC00")).toBe("#111827");
    expect(pinTextColor("#00bcd4")).toBe("#111827");
    expect(pinTextColor("#9e9e9e")).toBe("#111827");
    expect(pinTextColor("#2196f3")).toBe("#FFFFFF");
    expect(pinTextColor("#f44336")).toBe("#FFFFFF");
    expect(pinTextColor("#10B981")).toBe("#111827");
    expect(pinTextColor("no-es-color")).toBe("#FFFFFF");
  });

  it("expone los presets de posición (azul intenso), mensajero y ubicación", () => {
    expect(MUNDEKO_PIN_COLORS.brand.fill).toBe("#0D6EFD");
    expect(MUNDEKO_PIN_COLORS.courier.fill).toBe("#0D6EFD");
    expect(MUNDEKO_PIN_COLORS.location.fill).toBe("#FFCC00");
    expect(MUNDEKO_PIN_COLORS.location.textColor).toBe("#111827");
  });
});
