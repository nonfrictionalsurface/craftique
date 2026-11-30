"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { StitchLoader } from "./BrandLoaders";
import { useCart } from "./CartContext";

const ANATOMY_PARTS = [
  {
    part: "ring",
    title: "Stitched ring",
    desc: "A running stitch drawn as a dotted circle, with a hairline ring inside. The seam that holds everything together.",
    side: "L" as const,
    y: 120,
    tx: [15, 120] as const,
  },
  {
    part: "petals",
    title: "Four petals",
    desc: "Softly rounded and turned like a pinwheel: Petal Blush fill, Dusty Rose outline.",
    side: "R" as const,
    y: 52,
    tx: [158, 106] as const,
  },
  {
    part: "center",
    title: "Gold bead",
    desc: "One antique-gold bead at the heart. On its own it becomes a bullet, a loader, a full stop.",
    side: "R" as const,
    y: 120,
    tx: [127.5, 120] as const,
  },
  {
    part: "thread",
    title: "The thread",
    desc: "One continuous line of Mulberry Ink: the maker's hand. It loops once and trails off, never tying a knot.",
    side: "R" as const,
    y: 192,
    tx: [154, 167] as const,
  },
  {
    part: "leaf",
    title: "Sage leaf",
    desc: "A small leaf for nature, patience and things that grow slowly.",
    side: "L" as const,
    y: 192,
    tx: [74, 168] as const,
  },
  {
    part: "sparkle",
    title: "Sparkles",
    desc: "Two small gold plus-marks: a little delight. Never more than three on any layout.",
    side: "L" as const,
    y: 52,
    tx: [52, 94.5] as const,
  },
];

const BRAND_SWATCHES = [
  { name: "Mulberry Ink", hex: "#76565B", role: "Wordmark, thread & body text" },
  { name: "Dusty Rose", hex: "#C98791", role: "Petal outlines & stitched accents" },
  { name: "Petal Blush", hex: "#F2D9D9", role: "Petal fill & soft washes" },
  { name: "Antique Gold", hex: "#C7A16E", role: "The bead, sparkles & seals" },
  { name: "Sage Leaf", hex: "#8D9B83", role: "The leaf & natural cues" },
];

export function OurStoryClient({
  cmsHtml,
  cmsSlot,
}: {
  cmsHtml?: string | null;
  cmsSlot?: React.ReactNode;
}) {
  const { showToast } = useCart();
  const [activePart, setActivePart] = useState<string | null>(null);

  const partOpacity = (name: string) => (!activePart || activePart === name ? 1 : 0.14);

  const copySwatch = (name: string, hex: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(hex).catch(() => {});
    }
    showToast(`${name} · ${hex} copied`);
  };

  return (
    <>
      {/* 01 — OUR STORY & ESSENCE */}
      <section className="cq-sec" id="story-essence">
        <div className="cq-wrap">
          <header style={{ maxWidth: 820, marginBottom: "clamp(32px, 5vw, 56px)" }}>
            <p className="cq-eyebrow cq-eyebrow--numbered">
              <span className="cq-eyebrow-num">01</span>Our Story
            </p>
            <h1 className="cq-h1">
              Made slowly. Made by hand. Made with <em>heart.</em>
            </h1>
            <p className="cq-lead" style={{ marginTop: 22 }}>
              Craftique is a handmade studio built on a simple belief: the things we keep are the
              things someone cared enough to make. Our name pairs <em>craft</em> with the old-world{" "}
              <em>-ique</em> of boutique and antique — pieces made today, meant to be treasured for
              years.
            </p>
          </header>

          {cmsSlot}
          {cmsHtml && (
            <div className="cq-card cq-card--stitched" style={{ marginBottom: 32 }}>
              <div className="cq-prose" dangerouslySetInnerHTML={{ __html: cmsHtml }} />
            </div>
          )}

          <div className="cq-card cq-card--stitched cq-name-card" style={{ marginTop: 0 }}>
            <div className="cq-eq" aria-label="Craft plus ique equals Craftique">
              <div className="cq-eq-t">
                Craft<span className="cq-eq-c">the work of hands</span>
              </div>
              <div className="cq-eq-op" aria-hidden="true">+</div>
              <div className="cq-eq-t">
                <i>-ique</i>
                <span className="cq-eq-c">the old-world ending of boutique &amp; antique</span>
              </div>
              <div className="cq-eq-op" aria-hidden="true">=</div>
              <div className="cq-eq-t">
                Craftique<span className="cq-eq-c">a name for things made to be kept</span>
              </div>
            </div>
            <div className="cq-tagline-big">
              <q>Handmade with heart.</q>
              <span className="cq-small" style={{ maxWidth: "34em" }}>
                Our promise in three words — and the reason every Craftique parcel carries a little
                thread, a little leaf, and a little gold.
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 02 — OUR BAGS, PACKAGING & BRAND IN THE REAL WORLD */}
      <section className="cq-sec cq-sec--blush" id="story-packaging">
        <div className="cq-wrap">
          <div className="cq-sec-head">
            <div>
              <p className="cq-eyebrow cq-eyebrow--numbered">
                <span className="cq-eyebrow-num">02</span>Our Bags &amp; Packaging
              </p>
              <h2 className="cq-h2">
                Where our craft meets the <em>real</em> world.
              </h2>
              <p className="cq-lead" style={{ marginTop: 14 }}>
                Every order leaves the workbench wrapped like a keepsake — natural cotton totes,
                petal-drift gift boxes, handwritten hang tags, and floral wax seals.
              </p>
            </div>
            <Link href="/products" className="cq-btn cq-btn--stitch cq-btn--sm">
              <span>Shop the Collection</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="cq-apps">
            {/* Natural Cotton Tote Bag */}
            <div className="cq-app cq-app--tote">
              <svg viewBox="0 0 280 330" role="img" aria-label="Natural cotton Craftique tote bag">
                <defs>
                  <pattern id="cq-tote-weave" width="5" height="5" patternUnits="userSpaceOnUse">
                    <path d="M0 2.5H5M2.5 0V5" stroke="#B9A589" strokeWidth=".45" opacity=".45" />
                  </pattern>
                </defs>
                <path d="M88 104 C88 24 192 24 192 104" fill="none" stroke="#C9B497" strokeWidth="15" strokeLinecap="round" />
                <path d="M88 104 C88 24 192 24 192 104" fill="none" stroke="#E9DCC9" strokeWidth="10" strokeLinecap="round" />
                <path d="M38 100 H242 L254 312 Q254 320 246 320 H34 Q26 320 26 312 Z" fill="#EFE4D3" />
                <path d="M38 100 H242 L254 312 Q254 320 246 320 H34 Q26 320 26 312 Z" fill="url(#cq-tote-weave)" />
                <path d="M41 122 H239" stroke="#B9A589" strokeWidth="1.4" strokeDasharray="7 6" strokeLinecap="round" fill="none" />
                <g transform="translate(62 146) scale(0.278)">
                  <g transform="translate(168 6)" fill="none" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="112" cy="112" r="99" stroke="#76565B" strokeWidth="2.2" strokeDasharray="1 8" />
                    <circle cx="112" cy="112" r="88" stroke="#76565B" strokeWidth="1.3" />
                    <path d="M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z" stroke="#76565B" strokeWidth="3" />
                    <path d="M119 112 C136 82 163 78 175 97 C185 113 169 128 119 112Z" stroke="#76565B" strokeWidth="3" />
                    <path d="M112 119 C142 136 146 163 127 175 C111 185 96 169 112 119Z" stroke="#76565B" strokeWidth="3" />
                    <path d="M105 112 C88 142 61 146 49 127 C39 111 55 96 105 112Z" stroke="#76565B" strokeWidth="3" />
                    <circle cx="112" cy="112" r="8.5" fill="#76565B" />
                    <path d="M112 121 C106 143 88 151 91 169 C94 185 123 187 138 176 C151 166 148 151 136 147 C126 143 116 151 121 160" stroke="#76565B" strokeWidth="3.2" />
                    <path d="M91 169 C76 179 68 190 67 202" stroke="#76565B" strokeWidth="3.2" />
                    <path d="M80 157 C65 150 55 153 51 166 C64 170 74 167 80 157Z" stroke="#76565B" strokeWidth="2.4" />
                    <path d="M177 49 L177 63 M170 56 L184 56" stroke="#76565B" strokeWidth="2.4" />
                    <path d="M44 82 L44 91 M39.5 86.5 L48.5 86.5" stroke="#76565B" strokeWidth="2" />
                  </g>
                  <text x="280" y="306" fontSize="76" letterSpacing="1.4" textAnchor="middle" fill="#76565B" fontFamily="Georgia, serif">
                    Craftique
                  </text>
                  <path d="M130 336 H430" stroke="#76565B" strokeWidth="1.5" fill="none" />
                  <circle cx="118" cy="336" r="2.5" fill="#76565B" />
                  <circle cx="442" cy="336" r="2.5" fill="#76565B" />
                  <text x="280" y="372" fontSize="17" letterSpacing="4.2" textAnchor="middle" fill="#76565B" fontFamily="'Trebuchet MS', Arial, sans-serif" fontWeight="500">
                    HANDMADE WITH HEART
                  </text>
                </g>
              </svg>
              <span className="cq-app-cap">Natural cotton tote</span>
            </div>

            {/* Gift Box Lid */}
            <div className="cq-app cq-app--box">
              <div className="cq-giftbox" aria-label="Blush ribbon Craftique keepsake box">
                <i className="cq-giftbox-tw cq-giftbox-tw--v" />
                <i className="cq-giftbox-tw cq-giftbox-tw--h" />
                <div className="cq-giftbox-seal">
                  <div style={{ width: "70%" }}>
                    <BrandLogo kind="mini" theme="color" />
                  </div>
                </div>
              </div>
              <span className="cq-app-cap">Blush ribbon keepsake box</span>
            </div>

            {/* Rotating Round Seal Sticker */}
            <div className="cq-app cq-app--seal">
              <svg viewBox="0 0 220 220" role="img" aria-label="Round Craftique seal sticker">
                <defs>
                  <path id="cq-seal-path" d="M110 110 m-84 0 a84 84 0 1 1 168 0 a84 84 0 1 1 -168 0" />
                </defs>
                <circle cx="110" cy="110" r="106" fill="#F2D9D9" />
                <circle cx="110" cy="110" r="100" fill="none" stroke="#C98791" strokeWidth="1.5" strokeDasharray="1 6.2" strokeLinecap="round" />
                <circle cx="110" cy="110" r="62" fill="#FFFDFB" stroke="#D9B8B5" strokeWidth="1.5" />
                <g className="cq-seal-rot">
                  <text fontFamily="'Trebuchet MS', Arial, sans-serif" fontWeight="600" fontSize="12.5" fill="#76565B">
                    <textPath href="#cq-seal-path" textLength="515" lengthAdjust="spacing">
                      HANDMADE WITH HEART • CRAFTIQUE • HANDMADE WITH HEART •{" "}
                    </textPath>
                  </text>
                </g>
                <g transform="translate(110 111) scale(.43) translate(-112 -123)" fill="none" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="5.1" />
                  <path d="M119 112 C136 82 163 78 175 97 C185 113 169 128 119 112Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="5.1" />
                  <path d="M112 119 C142 136 146 163 127 175 C111 185 96 169 112 119Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="5.1" />
                  <path d="M105 112 C88 142 61 146 49 127 C39 111 55 96 105 112Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="5.1" />
                  <circle cx="112" cy="112" r="10.5" fill="#C7A16E" stroke="#A98055" strokeWidth="2" />
                  <path d="M112 121 C106 143 88 151 91 169 C94 185 123 187 138 176 C151 166 148 151 136 147 C126 143 116 151 121 160" stroke="#76565B" strokeWidth="5.4" />
                  <path d="M91 169 C76 179 68 190 67 202" stroke="#76565B" strokeWidth="5.4" />
                  <path d="M80 157 C65 150 55 153 51 166 C64 170 74 167 80 157Z" fill="#DCE4D7" stroke="#8D9B83" strokeWidth="3.2" />
                </g>
              </svg>
              <span className="cq-app-cap">Round seal sticker</span>
            </div>

            {/* Studio Business & Parcel Cards */}
            <div className="cq-app cq-app--cards">
              <div className="cq-bcards" aria-label="Craftique studio cards, front and back">
                <div className="cq-bc cq-bc--f">
                  <div className="cq-bc-em">
                    <BrandLogo kind="mark" theme="color" />
                  </div>
                  <div className="cq-bc-tx">
                    <b>Craftique Atelier</b>
                    <i>Handmade with Heart</i>
                    <span>
                      hello@craftique.com
                      <br />
                      Small-batch &amp; bespoke commissions
                      <br />
                      @craftique
                    </span>
                  </div>
                </div>
                <div className="cq-bc cq-bc--b">
                  <div style={{ width: "66%" }}>
                    <BrandLogo kind="compact" theme="reversed" />
                  </div>
                </div>
              </div>
              <span className="cq-app-cap">Parcel cards &middot; 3.5 &times; 2 in</span>
            </div>

            {/* Swaying Handwritten Hang Tag */}
            <div className="cq-app cq-app--tag">
              <div className="cq-tagwrap" aria-label="Handcrafted Craftique hang tag">
                <svg viewBox="0 0 120 160" aria-hidden="true">
                  <path d="M55 151 C38 118 18 98 28 58 C37 26 84 20 92 54 C99 82 72 100 65 151" fill="none" stroke="#A98055" strokeWidth="2.4" strokeLinecap="round" />
                  <path d="M55 151 C58 156 63 156 65 151" fill="none" stroke="#A98055" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
                <div className="cq-htag">
                  <div style={{ width: 90, marginBottom: 12 }}>
                    <BrandLogo kind="mark" theme="color" />
                  </div>
                  <b>Handmade with heart</b>
                  <hr />
                  <div className="cq-htag-f">Made by</div>
                  <div className="cq-htag-f">Piece №</div>
                  <div className="cq-htag-w">Craftique</div>
                </div>
              </div>
              <span className="cq-app-cap">Numbered hang tag</span>
            </div>

            {/* Social Trio + Embroidery Hoop */}
            <div className="cq-app cq-app--soc">
              <div className="cq-soc">
                <div className="cq-post cq-post--q">
                  <q>
                    Made by hand,
                    <br />
                    just for you.
                  </q>
                </div>

                <div className="cq-post cq-post--p">
                  <svg viewBox="0 0 240 252" role="img" aria-label="Embroidery hoop with stitched Craftique flower">
                    <defs>
                      <pattern id="cq-hoop-weave" width="5" height="5" patternUnits="userSpaceOnUse">
                        <path d="M0 2.5H5M2.5 0V5" stroke="#B9A589" strokeWidth=".45" opacity=".5" />
                      </pattern>
                    </defs>
                    <rect x="104" y="2" width="32" height="30" rx="6" fill="#A98055" />
                    <rect x="112" y="-4" width="16" height="12" rx="4" fill="#8C6A3A" />
                    <circle cx="120" cy="138" r="106" fill="none" stroke="#B58E63" strokeWidth="12" />
                    <circle cx="120" cy="138" r="100" fill="none" stroke="#D8B88C" strokeWidth="2.2" />
                    <circle cx="120" cy="138" r="97" fill="#F4EBDD" />
                    <circle cx="120" cy="138" r="97" fill="url(#cq-hoop-weave)" />
                    <g transform="translate(120 140) scale(.7) translate(-112 -116)" fill="none" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="112" cy="112" r="99" stroke="#E8D7D1" strokeWidth="2.2" strokeDasharray="1 8" />
                      <circle cx="112" cy="112" r="88" stroke="#D9B8B5" strokeWidth="1.3" opacity=".75" />
                      <path d="M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="3" />
                      <path d="M119 112 C136 82 163 78 175 97 C185 113 169 128 119 112Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="3" />
                      <path d="M112 119 C142 136 146 163 127 175 C111 185 96 169 112 119Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="3" />
                      <path d="M105 112 C88 142 61 146 49 127 C39 111 55 96 105 112Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="3" />
                      <circle cx="112" cy="112" r="8.5" fill="#C7A16E" stroke="#A98055" strokeWidth="1.5" />
                      <path d="M112 121 C106 143 88 151 91 169 C94 185 123 187 138 176 C151 166 148 151 136 147 C126 143 116 151 121 160" stroke="#76565B" strokeWidth="3.2" />
                      <path d="M91 169 C76 179 68 190 67 202" stroke="#76565B" strokeWidth="3.2" />
                      <path d="M80 157 C65 150 55 153 51 166 C64 170 74 167 80 157Z" fill="#DCE4D7" stroke="#8D9B83" strokeWidth="2.4" />
                    </g>
                  </svg>
                  <div className="cq-post-bar">
                    <span>Hand-stitched blooms</span>
                    <span>In the studio</span>
                  </div>
                </div>

                <div className="cq-story-card">
                  <div className="cq-story-top">
                    <i />
                    <i />
                    <i />
                  </div>
                  <div style={{ width: "60%" }}>
                    <BrandLogo kind="stacked" theme="reversed" />
                  </div>
                  <p style={{ margin: 0, font: "italic 400 1.05rem/1.3 var(--cq-serif)", color: "#FBEFEA" }}>
                    Now stitching…
                  </p>
                  <StitchLoader dark width={140} />
                </div>
              </div>
              <span className="cq-app-cap">From the workbench</span>
            </div>
          </div>
        </div>
      </section>

      {/* 03 — INTERACTIVE EMBLEM ANATOMY */}
      <section className="cq-sec" id="story-mark">
        <div className="cq-wrap">
          <div style={{ maxWidth: 780, marginBottom: 32 }}>
            <p className="cq-eyebrow cq-eyebrow--numbered">
              <span className="cq-eyebrow-num">03</span>Our Mark
            </p>
            <h2 className="cq-h2">
              A small garden, <em>stitched</em> in one line.
            </h2>
            <p className="cq-lead" style={{ marginTop: 14 }}>
              Hover or tap any numbered part below to inspect the six details inside our emblem.
            </p>
          </div>

          <div className="cq-card cq-anat">
            <div className="cq-anat-fig">
              <svg viewBox="-80 -8 400 256" role="img" aria-label="Interactive anatomy of the Craftique emblem">
                <g transform="translate(8 8)" fill="none" strokeLinecap="round" strokeLinejoin="round">
                  <g className="cq-anat-part" style={{ opacity: partOpacity("ring") }}>
                    <circle cx="112" cy="112" r="105" stroke="#E8D7D1" strokeWidth="2.2" strokeDasharray="1 8" />
                    <circle cx="112" cy="112" r="92" stroke="#D9B8B5" strokeWidth="1.5" opacity=".8" />
                  </g>
                  <g className="cq-anat-part" style={{ opacity: partOpacity("petals") }}>
                    <path d="M112 105 C82 88 78 61 97 49 C113 39 128 55 112 105Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="3" />
                    <path d="M119 112 C136 82 163 78 175 97 C185 113 169 128 119 112Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="3" />
                    <path d="M112 119 C142 136 146 163 127 175 C111 185 96 169 112 119Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="3" />
                    <path d="M105 112 C88 142 61 146 49 127 C39 111 55 96 105 112Z" fill="#F2D9D9" stroke="#C98791" strokeWidth="3" />
                  </g>
                  <g className="cq-anat-part" style={{ opacity: partOpacity("center") }}>
                    <circle cx="112" cy="112" r="8.5" fill="#C7A16E" stroke="#A98055" strokeWidth="1.5" />
                  </g>
                  <g className="cq-anat-part" style={{ opacity: partOpacity("thread") }}>
                    <path d="M112 121 C106 143 88 151 91 169 C94 185 123 187 138 176 C151 166 148 151 136 147 C126 143 116 151 121 160" stroke="#76565B" strokeWidth="3.2" />
                    <path d="M91 169 C76 179 68 190 67 202" stroke="#76565B" strokeWidth="3.2" />
                  </g>
                  <g className="cq-anat-part" style={{ opacity: partOpacity("leaf") }}>
                    <path d="M80 157 C65 150 55 153 51 166 C64 170 74 167 80 157Z" fill="#DCE4D7" stroke="#8D9B83" strokeWidth="2.4" />
                    <path d="M56 164 C64 163 70 161 77 158" stroke="#8D9B83" strokeWidth="1.5" />
                  </g>
                  <g className="cq-anat-part" style={{ opacity: partOpacity("sparkle") }}>
                    <path d="M177 49 L177 63 M170 56 L184 56" stroke="#C7A16E" strokeWidth="2.4" />
                    <path d="M44 82 L44 91 M39.5 86.5 L48.5 86.5" stroke="#C7A16E" strokeWidth="2" />
                  </g>
                </g>

                {ANATOMY_PARTS.map((p, idx) => {
                  const px = p.side === "L" ? -50 : 290;
                  const lx = p.side === "L" ? -36 : 276;
                  const on = activePart === p.part;
                  return (
                    <g
                      key={p.part}
                      className={`cq-pin${on ? " is-on" : ""}`}
                      tabIndex={0}
                      role="button"
                      aria-label={`${idx + 1}: ${p.title}`}
                      onMouseEnter={() => setActivePart(p.part)}
                      onMouseLeave={() => setActivePart(null)}
                      onFocus={() => setActivePart(p.part)}
                      onBlur={() => setActivePart(null)}
                      onClick={() => setActivePart(on ? null : p.part)}
                    >
                      <line className="cq-lead-line" x1={lx} y1={p.y} x2={p.tx[0]} y2={p.tx[1]} />
                      <circle cx={p.tx[0]} cy={p.tx[1]} r="2.6" fill="#76565B" />
                      <circle className="b" cx={px} cy={p.y} r="13" />
                      <text x={px} y={p.y + 0.5}>{idx + 1}</text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <ol className="cq-anat-list">
              {ANATOMY_PARTS.map((p, idx) => {
                const on = activePart === p.part;
                return (
                  <li
                    key={p.part}
                    className={on ? "is-on" : undefined}
                    tabIndex={0}
                    onMouseEnter={() => setActivePart(p.part)}
                    onMouseLeave={() => setActivePart(null)}
                    onFocus={() => setActivePart(p.part)}
                    onBlur={() => setActivePart(null)}
                    onClick={() => setActivePart(on ? null : p.part)}
                  >
                    <span className="cq-anat-num">{idx + 1}</span>
                    <div>
                      <h3 className="cq-h3" style={{ fontSize: "1.1rem", marginBottom: 3 }}>
                        {p.title}
                      </h3>
                      <p className="cq-small" style={{ margin: 0 }}>
                        {p.desc}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </section>

      {/* 04 — BRAND PALETTE & VOICE */}
      <section className="cq-sec cq-sec--sage" id="story-palette">
        <div className="cq-wrap">
          <div style={{ maxWidth: 740, marginBottom: 32 }}>
            <p className="cq-eyebrow cq-eyebrow--numbered">
              <span className="cq-eyebrow-num">04</span>Our Palette
            </p>
            <h2 className="cq-h2">
              A flower bed and a spool of <em>thread.</em>
            </h2>
            <p className="cq-lead" style={{ marginTop: 14 }}>
              Five shades lifted straight from the logo. Click any swatch to copy its HEX code.
            </p>
          </div>

          <div className="cq-swatch-grid">
            {BRAND_SWATCHES.map((sw) => (
              <button
                key={sw.hex}
                type="button"
                className="cq-swatch"
                onClick={() => copySwatch(sw.name, sw.hex)}
              >
                <span className="cq-swatch-chip" style={{ background: sw.hex }} />
                <span className="cq-swatch-meta">
                  <span className="cq-swatch-name">{sw.name}</span>
                  <span className="cq-swatch-role">{sw.role}</span>
                  <span className="cq-swatch-hex">{sw.hex}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 05 — OUR VOICE (Mulberry Deep) */}
      <section className="cq-sec cq-sec--deep" id="story-voice">
        <div className="cq-wrap">
          <div style={{ maxWidth: 760, marginBottom: 36 }}>
            <p className="cq-eyebrow cq-eyebrow--numbered">
              <span className="cq-eyebrow-num">05</span>Our Voice
            </p>
            <h2 className="cq-h2">
              Like a handwritten note in the <em>parcel.</em>
            </h2>
            <p className="cq-lead" style={{ marginTop: 14 }}>
              We talk the way we make: unhurried, warm, and plain-spoken.
            </p>
          </div>

          <div className="cq-grid-2">
            <div className="cq-card" style={{ background: "rgba(255,255,255,.06)", borderColor: "rgba(255,255,255,.12)" }}>
              <h3 className="cq-h3" style={{ marginBottom: 16 }}>We say</h3>
              <ul className="cq-say-list">
                <li>&ldquo;Made by hand, just for you.&rdquo;</li>
                <li>&ldquo;Each piece is a little different — that&rsquo;s the charm.&rdquo;</li>
                <li>&ldquo;Thank you for choosing something handmade.&rdquo;</li>
                <li>&ldquo;It takes us a few days. Good things do.&rdquo;</li>
              </ul>
            </div>

            <div className="cq-card" style={{ background: "rgba(255,255,255,.06)", borderColor: "rgba(255,255,255,.12)" }}>
              <h3 className="cq-h3" style={{ marginBottom: 16 }}>We don&rsquo;t</h3>
              <ul className="cq-say-list cq-say-list--no">
                <li>&ldquo;SHOP NOW!!! Limited-time mega deal!&rdquo;</li>
                <li>&ldquo;Flawless, factory-perfect finish.&rdquo;</li>
                <li>&ldquo;Our premium artisanal offering…&rdquo;</li>
                <li>&ldquo;Act fast or you&rsquo;ll miss out.&rdquo;</li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}