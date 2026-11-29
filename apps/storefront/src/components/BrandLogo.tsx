import React from "react";

export type LogoKind = "lockup" | "compact" | "stacked" | "mark" | "wordmark" | "mini";
export type LogoTheme = "color" | "reversed" | "ink" | "deep" | "cream";

const PATHS = {
  p1: "M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z",
  p2: "M119 112 C136 82 163 78 175 97 C185 113 169 128 119 112Z",
  p3: "M112 119 C142 136 146 163 127 175 C111 185 96 169 112 119Z",
  p4: "M105 112 C88 142 61 146 49 127 C39 111 55 96 105 112Z",
  thread: "M112 121 C106 143 88 151 91 169 C94 185 123 187 138 176 C151 166 148 151 136 147 C126 143 116 151 121 160",
  tail: "M91 169 C76 179 68 190 67 202",
  leaf: "M80 157 C65 150 55 153 51 166 C64 170 74 167 80 157Z",
  vein: "M56 164 C64 163 70 161 77 158",
  spark1: "M177 49 L177 63 M170 56 L184 56",
  spark2: "M44 82 L44 91 M39.5 86.5 L48.5 86.5",
} as const;

const mono = (c: string) => ({
  dots: c, ring: c, ringOp: 1, petalFill: "none", petalLine: c,
  center: c, centerLine: c, thread: c, leafFill: "none", leafLine: c,
  spark: c, word: c, tag: c, rule: c, ruleDot: c,
});

const THEMES = {
  color: {
    dots: "#E8D7D1", ring: "#D9B8B5", ringOp: 0.75, petalFill: "#F2D9D9", petalLine: "#C98791",
    center: "#C7A16E", centerLine: "#A98055", thread: "#76565B", leafFill: "#DCE4D7", leafLine: "#8D9B83",
    spark: "#C7A16E", word: "#76565B", tag: "#9A7778", rule: "#D9B8B5", ruleDot: "#C7A16E",
  },
  reversed: {
    dots: "#8B6B71", ring: "#A98287", ringOp: 0.8, petalFill: "#6A4C51", petalLine: "#E6B1B9",
    center: "#D9B27A", centerLine: "#B48A58", thread: "#F6E3DE", leafFill: "#6C7C65", leafLine: "#B2C0A8",
    spark: "#D9B27A", word: "#FBEFEA", tag: "#CDAAAC", rule: "#8B6B71", ruleDot: "#D9B27A",
  },
  ink: mono("#76565B"),
  deep: mono("#4A3135"),
  cream: mono("#FBF1EC"),
};

function Emblem({
  theme,
  r1 = 99,
  r2 = 88,
  w2 = 1.3,
  simple = false,
}: {
  theme: typeof THEMES.color;
  r1?: number;
  r2?: number;
  w2?: number;
  simple?: boolean;
}) {
  const k = simple ? 1.85 : 1;
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {!simple && (
        <g>
          <circle cx="112" cy="112" r={r1} stroke={theme.dots} strokeWidth="2.2" strokeDasharray="1 8" />
          <circle cx="112" cy="112" r={r2} stroke={theme.ring} strokeWidth={w2} opacity={theme.ringOp} />
        </g>
      )}
      <g fill={theme.petalFill} stroke={theme.petalLine} strokeWidth={3 * k}>
        <path d={PATHS.p1} />
        <path d={PATHS.p2} />
        <path d={PATHS.p3} />
        <path d={PATHS.p4} />
      </g>
      <circle
        cx="112"
        cy="112"
        r={simple ? 10.5 : 8.5}
        fill={theme.center}
        stroke={theme.centerLine}
        strokeWidth={simple ? 1.95 : 1.5}
      />
      <path d={PATHS.thread} stroke={theme.thread} strokeWidth={3.2 * k} />
      <path d={PATHS.tail} stroke={theme.thread} strokeWidth={3.2 * k} />
      <path d={PATHS.leaf} fill={theme.leafFill} stroke={theme.leafLine} strokeWidth={simple ? 3.1 : 2.4} />
      <path d={PATHS.vein} stroke={theme.leafLine} strokeWidth={simple ? 2.1 : 1.5} />
      {!simple && (
        <g stroke={theme.spark}>
          <path d={PATHS.spark1} strokeWidth="2.4" />
          <path d={PATHS.spark2} strokeWidth="2" />
        </g>
      )}
    </g>
  );
}

export function BrandLogo({
  kind = "compact",
  theme = "color",
  className,
}: {
  kind?: LogoKind;
  theme?: LogoTheme;
  className?: string;
}) {
  const t = THEMES[theme];
  const serif = "Georgia, 'Times New Roman', serif";
  const sans = "'Trebuchet MS', Arial, sans-serif";

  if (kind === "mark") {
    return (
      <svg viewBox="0 0 240 240" role="img" aria-label="Craftique emblem" className={className}>
        <g transform="translate(8 8)">
          <Emblem theme={t} r1={105} r2={92} w2={1.5} />
        </g>
      </svg>
    );
  }

  if (kind === "mini") {
    return (
      <svg viewBox="10 16 204 204" role="img" aria-label="Craftique mark" className={className}>
        <circle cx="112" cy="118" r="96" fill="#FFFDFB" stroke="#E8D7D1" strokeWidth="4" />
        <Emblem theme={t} simple />
      </svg>
    );
  }

  if (kind === "compact") {
    return (
      <svg viewBox="0 0 620 224" role="img" aria-label="Craftique" className={className}>
        <Emblem theme={t} />
        <text x="252" y="139" fontSize="76" letterSpacing="1.4" fill={t.word} fontFamily={serif} fontWeight="400">
          Craftique
        </text>
      </svg>
    );
  }

  if (kind === "stacked") {
    return (
      <svg viewBox="0 0 560 400" role="img" aria-label="Craftique — handmade with heart" className={className}>
        <g transform="translate(168 6)">
          <Emblem theme={t} />
        </g>
        <text x="280" y="306" fontSize="76" letterSpacing="1.4" textAnchor="middle" fill={t.word} fontFamily={serif}>
          Craftique
        </text>
        <path d="M130 336 H430" stroke={t.rule} strokeWidth="1.5" fill="none" />
        <circle cx="118" cy="336" r="2.5" fill={t.ruleDot} />
        <circle cx="442" cy="336" r="2.5" fill={t.ruleDot} />
        <text x="280" y="372" fontSize="17" letterSpacing="4.2" textAnchor="middle" fill={t.tag} fontFamily={sans} fontWeight="500">
          HANDMADE WITH HEART
        </text>
      </svg>
    );
  }

  if (kind === "wordmark") {
    return (
      <svg viewBox="0 0 560 190" role="img" aria-label="Craftique — handmade with heart" className={className}>
        <text x="280" y="84" fontSize="76" letterSpacing="1.4" textAnchor="middle" fill={t.word} fontFamily={serif}>
          Craftique
        </text>
        <path d="M130 116 H430" stroke={t.rule} strokeWidth="1.5" fill="none" />
        <circle cx="118" cy="116" r="2.5" fill={t.ruleDot} />
        <circle cx="442" cy="116" r="2.5" fill={t.ruleDot} />
        <text x="280" y="152" fontSize="17" letterSpacing="4.2" textAnchor="middle" fill={t.tag} fontFamily={sans} fontWeight="500">
          HANDMADE WITH HEART
        </text>
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 1000 300" role="img" aria-label="Craftique — handmade with heart" className={className}>
      <g transform="translate(48 35)">
        <Emblem theme={t} />
      </g>
      <text x="300" y="148" fontSize="76" letterSpacing="1.4" fill={t.word} fontFamily={serif}>
        Craftique
      </text>
      <path d="M304 178 H820" stroke={t.rule} strokeWidth="1.5" fill="none" />
      <circle cx="292" cy="178" r="2.5" fill={t.ruleDot} />
      <circle cx="832" cy="178" r="2.5" fill={t.ruleDot} />
      <text x="560" y="216" fontSize="17" letterSpacing="4.2" textAnchor="middle" fill={t.tag} fontFamily={sans} fontWeight="500">
        HANDMADE WITH HEART
      </text>
    </svg>
  );
}